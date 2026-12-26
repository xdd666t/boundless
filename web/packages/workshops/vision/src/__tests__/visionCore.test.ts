import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackendRpcError, moteToast } from '@boundless/workshop-sdk';
import { createPictureStore } from '../app/store/usePictureStore';
import {
  buildOutputFileName,
  dedupeExportFileNames,
  DEFAULT_TOOL_NAV_ORDER,
  normalizeNavItemOrder,
  normalizePreferences,
  TOOL_IDS,
  TOOL_META_MAP,
} from '../business';
import {
  computeEffectiveUpscaleFactor,
  computeUpscaleForecast,
} from '../features/ai-upscale';
import { saveBytesWithToast } from '../app/adapters/imageClipboardIo';
import { createMotePlatformBridge } from '../shared/platform';
import {
  buildMultiFrameIco,
  detectMagicImageFormat,
  encodeBmpRgba,
} from '../shared/wasm';
import {
  applyColorAdjustmentsCpu,
  computeRgbHistogram,
  DEFAULT_COLOR_ADJUSTMENTS,
  FILM_STYLE_PRESETS,
} from '../shared/webgl';

describe('vision-ui business entities & preferences', () => {
  it('registers all 8 local studios including GPU upscale', () => {
    expect(TOOL_IDS).toContain('upscale');
    expect(TOOL_IDS).toHaveLength(8);
    expect(TOOL_META_MAP.upscale.label).toBe('GPU AI 超分');
    expect(normalizeNavItemOrder(['upscale', 'compress'])).toEqual([
      'upscale',
      'compress',
      ...DEFAULT_TOOL_NAV_ORDER.filter((t) => t !== 'upscale' && t !== 'compress'),
    ]);
  });

  it('normalizes rename patterns and dedupes conflicting names', () => {
    const out = buildOutputFileName('hero.png', 'webp', '{name}_{w}x{h}_{index}', {
      index: 2,
      width: 1200,
      height: 800,
    });
    expect(out).toBe('hero_1200x800_2.webp');
    const deduped = dedupeExportFileNames([
      { fileName: 'photo.webp', size: 1 },
      { fileName: 'photo.webp', size: 2 },
    ]);
    expect(deduped.map((i) => i.fileName)).toEqual(['photo.webp', 'photo_1.webp']);
  });

  it('persists and clamps upscale defaults inside preferences', () => {
    const prefs = normalizePreferences({
      lastToolDefaults: {
        upscaleModelId: 'ultrasharp',
        upscaleScale: 4,
        upscaleDouble: true,
        upscaleTta: true,
        upscaleFormat: 'webp',
        upscaleCompression: 88,
        upscaleTileSize: 256,
        upscaleGpuId: '0',
      },
    });
    expect(prefs.lastToolDefaults?.upscaleModelId).toBe('ultrasharp');
    expect(prefs.lastToolDefaults?.upscaleScale).toBe(4);
    expect(prefs.lastToolDefaults?.upscaleDouble).toBe(true);
    expect(prefs.lastToolDefaults?.upscaleTta).toBe(true);
    expect(prefs.lastToolDefaults?.upscaleFormat).toBe('webp');
    expect(prefs.lastToolDefaults?.upscaleTileSize).toBe(256);
  });
});

describe('vision-ui binary containers, color pipeline & upscale forecast', () => {
  it('encodes BMP & multi-frame ICO and detects magic headers accurately', () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4).fill(255);
    const bmp = encodeBmpRgba(rgba, 4, 4);
    expect(detectMagicImageFormat(bmp)).toBe('bmp');

    const pngStub = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(detectMagicImageFormat(pngStub)).toBe('png');

    const ico = buildMultiFrameIco([{ width: 16, height: 16, pngBytes: pngStub }]);
    expect(detectMagicImageFormat(ico)).toBe('ico');
  });

  it('applies CPU color pipeline and computes 256-bin RGB histogram', () => {
    const src = new Uint8ClampedArray([
      120, 80, 40, 255,
      200, 150, 100, 255,
      30, 60, 90, 255,
      255, 255, 255, 255,
    ]);
    const adjusted = applyColorAdjustmentsCpu(
      { data: src, width: 2, height: 2 } as ImageData,
      {
        ...DEFAULT_COLOR_ADJUSTMENTS,
        brightness: 15,
        contrast: 10,
        saturation: 12,
      }
    );
    expect(adjusted.data).toHaveLength(src.length);
    expect(adjusted.data[0]).toBeGreaterThan(src[0]!);

    const hist = computeRgbHistogram(adjusted);
    expect(hist.r).toHaveLength(256);
    expect(hist.luma).toHaveLength(256);
    expect(FILM_STYLE_PRESETS.length).toBeGreaterThanOrEqual(8);
  });

  it('computes effective upscale factor and VRAM risk forecast', () => {
    expect(computeEffectiveUpscaleFactor(4, false)).toBe(4);
    expect(computeEffectiveUpscaleFactor(4, true)).toBe(16);
    const small = computeUpscaleForecast(800, 600, 4, false);
    expect(small.outWidth).toBe(3200);
    expect(small.outHeight).toBe(2400);
    expect(small.vramRisk).toBe('safe');

    const huge = computeUpscaleForecast(1000, 1000, 4, true);
    expect(huge.outWidth).toBe(16000);
    expect(huge.vramRisk).toBe('high');
  });
});

describe('createMotePlatformBridge', () => {
  it('routes SQLite KV, online search, and cross-workshop doc relays cleanly', async () => {
    const kvStore = new Map<string, string>();
    const relaySpy = vi.fn();
    const callSpy = vi.fn(async (method: string, params: Record<string, unknown>) => {
      if (method === 'vision.kvPut') {
        kvStore.set(String(params.key), String(params.payload));
        return { ok: true };
      }
      if (method === 'vision.kvGet') {
        const val = kvStore.get(String(params.key));
        return val ? { found: true, payload: val } : { found: false };
      }
      if (method === 'vision.onlineSearch') {
        return {
          items: [
            {
              id: 'b1',
              provider: 'bing',
              title: 'Alpine Lake',
              thumbUrl: 'https://example.com/t.jpg',
              imageUrl: 'https://example.com/f.jpg',
              width: 1920,
              height: 1080,
              token: 'tok_demo',
            },
          ],
          hasMore: true,
        };
      }
      return {};
    });

    const stageFileSpy = vi.fn(async (file: File) => ({
      token: 't1',
      path: `C:\\temp\\${file.name}`,
      name: file.name,
      sizeBytes: file.size,
      ext: 'png',
      mimeType: 'image/png',
    }));

    const env = {
      backend: {
        isUsingNativeIPC: vi.fn(() => true),
        call: callSpy,
        stageFile: stageFileSpy,
        registerLocalFiles: vi.fn(async () => []),
        resolveStreamUrl: vi.fn(() => 'http://127.0.0.1:18180/api/files/stream?token=t1'),
        resolveApiUrl: vi.fn((p: string) => `http://127.0.0.1:18180${p}`),
        fetchBinaryResponse: vi.fn(),
        subscribeEvents: vi.fn(() => () => {}),
      },
    } as unknown as Parameters<typeof createMotePlatformBridge>[0];

    const nav = {
      navigate: vi.fn(),
      addToFileTray: vi.fn(),
      relayToWorkshop: relaySpy,
      openCommandPalette: vi.fn(),
    } as unknown as Parameters<typeof createMotePlatformBridge>[1];

    const { bridge, extras } = createMotePlatformBridge(env, nav);
    await bridge.putSyncDocument({ _id: 'upm:test:v1', flag: 42 });
    const cached = bridge.readSyncDocumentSync?.('upm:test:v1');
    expect(cached?.flag).toBe(42);
    const loaded = await bridge.readSyncDocument('upm:test:v1');
    expect(loaded?.flag).toBe(42);

    const search = await bridge.searchOnlineImages({ query: 'lake', provider: 'bing', page: 1 });
    expect(search.items).toHaveLength(1);
    expect(search.items[0]?.title).toBe('Alpine Lake');

    const relayed = await extras.relayToDocWorkshop(
      [{ name: 'scan.png', mimeType: 'image/png', bytes: new Uint8Array([1, 2, 3]) }],
      'doc-ocr'
    );
    expect(relayed).toBe(1);
    expect(relaySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        targetRoute: 'doc',
        subTab: 'doc-ocr',
      })
    );

    (env.backend.fetchBinaryResponse as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new TypeError('Failed to fetch')
    );
    await expect(
      bridge.fetchOnlineImageBinary({ assetToken: 'tok_demo' })
    ).rejects.toThrow('本地后端连接异常');
  });

  it('preserves browser-renderable compatibility preview blobUrl when replacing source with non-native output (QOI)', () => {
    const qoiBytes = new Uint8Array([0x71, 0x6f, 0x69, 0x66, 0, 0, 0, 4, 0, 0, 0, 4, 4, 0]);
    const pictureStore = createPictureStore();
    pictureStore.setState({
      assets: [
        {
          id: 'asset-qoi-1',
          name: 'demo.png',
          format: 'png',
          mimeType: 'image/png',
          originalBytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
          originalSize: 4,
          originalUrl: 'blob:orig-png',
          thumbUrl: 'blob:orig-thumb',
          width: 4,
          height: 4,
          hasAlpha: true,
          addedAt: 1,
          status: 'done',
          output: {
            bytes: qoiBytes,
            blobUrl: 'blob:compat-png-preview-for-qoi',
            thumbUrl: 'blob:qoi-compat-thumb',
            format: 'qoi',
            mimeType: 'image/qoi',
            size: qoiBytes.byteLength,
            width: 4,
            height: 4,
            toolId: 'format',
            summary: '转换为 QOI',
            durationMs: 10,
            createdAt: 2,
          },
        },
      ],
      activeAssetId: 'asset-qoi-1',
    });

    pictureStore.getState().replaceAssetSource('asset-qoi-1', {
      bytes: qoiBytes,
      format: 'qoi',
      mimeType: 'image/qoi',
      width: 4,
      height: 4,
    });

    const updated = pictureStore.getState().assets[0];
    expect(updated?.format).toBe('qoi');
    expect(updated?.originalUrl).toBe('blob:compat-png-preview-for-qoi');
    expect(updated?.thumbUrl).toBe('blob:qoi-compat-thumb');
  });

  it('does not let async preference hydration override explicit navigation from relay', async () => {
    const pictureStore = createPictureStore();
    const { setActivePlatformBridge } = await import('../shared/platform');
    let resolveDoc!: (val: { _id: string; preferences: { lastActiveTool: string; lastActiveView: string } }) => void;
    setActivePlatformBridge({
      isUtools: false,
      readSyncDocument: vi.fn((id: string) =>
        id === 'upm:prefs:v1'
          ? new Promise((resolve) => {
              resolveDoc = resolve;
            })
          : Promise.resolve(null),
      ),
      putSyncDocument: vi.fn(async () => ({ id: 'ok', ok: true })),
    } as unknown as Parameters<typeof setActivePlatformBridge>[0]);

    const hydratePromise = pictureStore.getState().hydrateFromPlatform();
    // 模拟冷启动投递显式定向到 compress
    pictureStore.getState().setActiveTool('compress');
    // 异步历史偏好稍后返回 upscale，不得覆盖 compress
    resolveDoc({
      _id: 'upm:prefs:v1',
      preferences: { lastActiveTool: 'upscale', lastActiveView: 'tool' },
    });
    await hydratePromise;

    expect(pictureStore.getState().activeTool).toBe('compress');
  });

  it('exportBatchToDirectory reports exact succeeded and failed items without silently falling back to ZIP', async () => {
    const fetchBinaryResponse = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({ result: { path: 'D:\\out\\a.png' } }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        json: async () => ({ error: '目录无写入权限' }),
      })
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const env = {
      backend: {
        isUsingNativeIPC: () => true,
        call: vi.fn(async (method: string) => {
          if (method === 'host.pickDirectory') return { path: 'D:\\out' };
          return {};
        }),
        fetchBinaryResponse,
        registerLocalFiles: vi.fn(async () => []),
        stageFile: vi.fn(),
        subscribe: vi.fn(() => () => {}),
      },
    } as unknown as Parameters<typeof createMotePlatformBridge>[0];
    const nav = {
      navigate: vi.fn(),
      addToFileTray: vi.fn(),
      relayToWorkshop: vi.fn(),
      openCommandPalette: vi.fn(),
      canOpenFileTray: false,
    } as unknown as Parameters<typeof createMotePlatformBridge>[1];

    const { bridge, extras } = createMotePlatformBridge(env, nav);
    expect(extras.canOpenFileTray).toBe(false);

    const res = await bridge.exportBatchToDirectory([
      { fileName: 'a.png', content: new Uint8Array([1]) },
      { fileName: 'b.png', content: new Uint8Array([2]) },
      { fileName: 'c.png', content: new Uint8Array([3]) },
    ]);

    expect(res).toEqual({
      directory: 'D:\\out',
      savedCount: 1,
      files: ['D:\\out\\a.png'],
      savedFileNames: ['a.png'],
      failedItems: [
        { fileName: 'b.png', reason: '目录无写入权限' },
        { fileName: 'c.png', reason: 'Failed to fetch' },
      ],
    });
  });

  it('R4-P1-01: saveFileDialog downgrades to browser download only on no-bridge RPC_ERROR and rethrows real errors', async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const infoSpy = vi.spyOn(moteToast, 'info').mockImplementation(() => 't-info');
    URL.createObjectURL = vi.fn(() => 'blob:mock-dl');
    URL.revokeObjectURL = vi.fn();

    try {
      const callMock = vi.fn().mockRejectedValueOnce(
        new BackendRpcError(
          'RPC_ERROR',
          '当前独立守护模式未接入桌面对话框桥接，请由宿主或浏览器完成文件选取',
        ),
      );
      const fetchBinaryMock = vi.fn();
      const env = {
        backend: {
          isUsingNativeIPC: () => true,
          call: callMock,
          fetchBinaryResponse: fetchBinaryMock,
          registerLocalFiles: vi.fn(async () => []),
          stageFile: vi.fn(),
          subscribe: vi.fn(() => () => {}),
        },
      } as unknown as Parameters<typeof createMotePlatformBridge>[0];
      const nav = {
        navigate: vi.fn(),
        addToFileTray: vi.fn(),
        relayToWorkshop: vi.fn(),
        openCommandPalette: vi.fn(),
      } as unknown as Parameters<typeof createMotePlatformBridge>[1];

      const { bridge } = createMotePlatformBridge(env, nav);
      const savedName = await bridge.saveFileDialog({
        defaultFileName: 'shot.png',
        filters: [{ name: 'PNG', extensions: ['png'] }],
        content: new Uint8Array([1, 2, 3]),
      });
      expect(savedName).toBe('shot.png');
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(infoSpy).toHaveBeenCalledWith('已通过浏览器下载 shot.png', expect.anything());

      // 传入 onDownloadFallback 时由调用方统一弹回执，bridge 不再重复弹 Toast
      infoSpy.mockClear();
      callMock.mockRejectedValueOnce(
        new BackendRpcError(
          'RPC_ERROR',
          '当前独立守护模式未接入桌面对话框桥接，请由宿主或浏览器完成文件选取',
        ),
      );
      const pushToastSpy = vi.fn();
      const savedOk = await saveBytesWithToast(bridge, pushToastSpy, {
        bytes: new Uint8Array([4, 5, 6]),
        fileName: 'clip.png',
        ext: 'png',
      });
      expect(savedOk).toBe(true);
      expect(clickSpy).toHaveBeenCalledTimes(2);
      expect(infoSpy).not.toHaveBeenCalled();
      expect(pushToastSpy).toHaveBeenCalledTimes(1);
      expect(pushToastSpy).toHaveBeenCalledWith('已通过浏览器下载 clip.png', 'info');

      // 真实 HTTP 500 错误绝不降级下载
      callMock.mockRejectedValueOnce(new BackendRpcError('HTTP_500', '内部服务器错误'));
      await expect(
        bridge.saveFileDialog({
          defaultFileName: 'shot2.png',
          content: new Uint8Array([1, 2, 3]),
        }),
      ).rejects.toThrow('内部服务器错误');
      expect(clickSpy).toHaveBeenCalledTimes(2);

      // 选路成功但写盘 500 绝不降级下载
      callMock.mockResolvedValueOnce({ path: 'D:\\out\\shot3.png' });
      fetchBinaryMock.mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: '磁盘已满' }),
      });
      await expect(
        bridge.saveFileDialog({
          defaultFileName: 'shot3.png',
          content: new Uint8Array([1, 2, 3]),
        }),
      ).rejects.toThrow('磁盘已满');
      expect(clickSpy).toHaveBeenCalledTimes(2);
    } finally {
      clickSpy.mockRestore();
      infoSpy.mockRestore();
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('R4-P0-01: subscribeJobs unwraps { job, activeCount } envelope and ignores malformed payloads', () => {
    let listener: ((payload: unknown) => void) | null = null;
    const env = {
      backend: {
        isUsingNativeIPC: () => true,
        subscribe: vi.fn((topic: string, cb: (payload: unknown) => void) => {
          if (topic === 'jobs.updated') listener = cb;
          return () => {
            listener = null;
          };
        }),
        call: vi.fn(),
        fetchBinaryResponse: vi.fn(),
      },
      traceManager: { get: () => '', set: vi.fn() },
    };
    const nav = {
      navigate: vi.fn(),
      addToFileTray: vi.fn(),
      relayToWorkshop: vi.fn(),
      openCommandPalette: vi.fn(),
    };

    const { extras } = createMotePlatformBridge(env as never, nav as never);
    const received: unknown[] = [];
    const unsub = extras.subscribeJobs((ev) => received.push(ev));

    // 真实服务端 SSE 信封 { job, activeCount }
    listener?.({
      job: { id: 'job-env-1', status: 'running', progress: 42, stage: 'GPU' },
      activeCount: 1,
    });
    // 兼容扁平 mock 载荷
    listener?.({ id: 'job-flat-2', status: 'succeeded', progress: 100 });
    // 非法/缺字段载荷必须忽略
    listener?.(null);
    listener?.({ activeCount: 0 });
    listener?.({ job: { progress: 10 } });

    expect(received).toEqual([
      { id: 'job-env-1', status: 'running', progress: 42, stage: 'GPU' },
      { id: 'job-flat-2', status: 'succeeded', progress: 100 },
    ]);
    unsub();
  });
});
