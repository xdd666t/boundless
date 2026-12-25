import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImageAsset } from '../business';
import { AiUpscaleWorkspace, type AiUpscaleHostPort } from '../features/ai-upscale';
import {
  PlatformProvider,
  type MoteVisionExtras,
  type VisionEngineAvailability,
  type VisionJobUpdate,
} from '../shared/platform';

function makeAsset(overrides?: Partial<ImageAsset>): ImageAsset {
  return {
    id: 'asset-1',
    name: 'sample.png',
    format: 'png',
    mimeType: 'image/png',
    originalBytes: new Uint8Array([137, 80, 78, 71]),
    originalUrl: 'blob:orig-1',
    originalSize: 240_000,
    width: 800,
    height: 600,
    hasAlpha: false,
    addedAt: Date.now(),
    status: 'idle',
    output: null,
    sourcePath: 'C:\\images\\sample.png',
    ...overrides,
  };
}

function makePort(overrides?: Partial<AiUpscaleHostPort>): AiUpscaleHostPort {
  const asset = makeAsset();
  return {
    assets: [asset],
    activeAsset: asset,
    selectedAssetIds: [],
    activeTool: 'upscale',
    sidebarCollapsed: false,
    inspectorCollapsed: false,
    onToggleSidebar: vi.fn(),
    onToggleInspector: vi.fn(),
    onImportFiles: vi.fn(),
    onPasteClipboard: vi.fn(),
    onOpenExport: vi.fn(),
    onApplyOutput: vi.fn(),
    onSetAssetStatus: vi.fn(),
    onReplaceSource: vi.fn(),
    onSaveBytes: vi.fn(async () => true),
    onCopyBytes: vi.fn(async () => {}),
    onPushToast: vi.fn(),
    ...overrides,
  };
}

function makeExtras(avail: VisionEngineAvailability) {
  let jobListener: ((ev: VisionJobUpdate) => void) | null = null;
  const extras: MoteVisionExtras = {
    isDesktopNative: true,
    getAvailability: vi.fn(async () => avail),
    discoverUpscaleModels: vi.fn(async () => avail.upscaylModelInfo),
    pickDirectory: vi.fn(async () => null),
    pickAndBindUpscaleBinary: vi.fn(async () => null),
    installEngine: vi.fn(async () => ({ jobId: 'job-install-1' })),
    subscribeJobs: vi.fn((fn) => {
      jobListener = fn;
      return () => {
        jobListener = null;
      };
    }),
    cancelJob: vi.fn(async () => true),
    submitUpscaleBatch: vi.fn(async () => ({ jobId: 'job-upscale-1' })),
    stageImageToDisk: vi.fn(async () => ({
      token: 't1',
      path: 'C:\\temp\\staged.png',
      name: 'staged.png',
      sizeBytes: 4,
      ext: 'png',
      mimeType: 'image/png',
      streamUrl: 'http://127.0.0.1:18180/api/files/stream?token=t1',
      addedAt: Date.now(),
    })),
    readLocalFileBytes: vi.fn(async () => ({
      bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      mimeType: 'image/png',
      fileName: 'sample_4x.png',
      filePath: 'C:\\out\\sample_4x.png',
    })),
    scrubExifWithExifTool: vi.fn(async () => ({ succeeded: 0, items: [] })),
    showInFolder: vi.fn(async () => {}),
    pinToFileTray: vi.fn(async () => 1),
    relayToDocWorkshop: vi.fn(async () => 1),
    openEngineHub: vi.fn(),
    openMoteSettings: vi.fn(),
    openCommandPalette: vi.fn(),
  };
  return {
    extras,
    emitJob: (ev: VisionJobUpdate) => jobListener?.(ev),
  };
}

describe('AiUpscaleWorkspace', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:upscaled-result'),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows in-place Upscayl GPU setup card when engine is missing and streams install progress', async () => {
    const { extras, emitJob } = makeExtras({
      upscaylReady: false,
      upscaylModels: [],
      upscaylModelInfo: [],
      exifToolReady: false,
    });
    const port = makePort({ assets: [], activeAsset: null });

    render(
      <PlatformProvider extras={extras}>
        <AiUpscaleWorkspace port={port} />
      </PlatformProvider>
    );

    const installBtn = await screen.findByTestId('upscale-install-btn');
    fireEvent.click(installBtn);

    await waitFor(() => {
      expect(extras.installEngine).toHaveBeenCalledWith('upscayl-ncnn');
    });

    act(() => {
      emitJob({
        id: 'job-install-1',
        status: 'running',
        progress: 48,
        stage: '下载 upscayl-ncnn 中...',
      });
    });

    expect(await screen.findByText(/48%/)).toBeTruthy();
  });

  it('safely ignores undefined initialUpscaleDefaults keys without rendering NaN', async () => {
    const { extras } = makeExtras({
      upscaylReady: true,
      upscaylModels: ['realesrgan-x4plus'],
      upscaylModelInfo: [
        {
          id: 'realesrgan-x4plus',
          displayName: 'Real-ESRGAN 通用写真',
          category: 'photo',
          nativeScale: 4,
          summary: '真实照片重建',
          source: 'builtin',
        },
      ],
      exifToolReady: false,
    });
    const port = makePort({
      initialUpscaleDefaults: {
        modelId: undefined,
        scale: undefined,
        doubleUpscale: undefined,
        ttaMode: undefined,
        outputFormat: undefined,
        compression: undefined,
        tileSize: undefined,
        gpuId: undefined,
      },
    });

    render(
      <PlatformProvider extras={extras}>
        <AiUpscaleWorkspace port={port} />
      </PlatformProvider>
    );

    const card = await screen.findByTestId('upscale-forecast-card');
    expect(card.textContent).toContain('3200×2400');
    expect(card.textContent).not.toContain('NaN');
    expect(screen.getByTestId('upscale-run-single-btn').textContent).toContain('4×');
  });

  it('updates live resolution forecast, submits Vulkan upscale job, and applies output on completion', async () => {
    const { extras, emitJob } = makeExtras({
      upscaylReady: true,
      upscaylPath: 'C:\\mote\\engines\\upscayl-bin.exe',
      upscaylModels: ['realesrgan-x4plus', 'ultrasharp'],
      upscaylModelInfo: [
        {
          id: 'realesrgan-x4plus',
          displayName: 'Real-ESRGAN 通用写真',
          category: 'photo',
          nativeScale: 4,
          summary: '真实照片重建',
          source: 'builtin',
        },
        {
          id: 'ultrasharp',
          displayName: '4x-UltraSharp 高清锐化',
          category: 'sharp',
          nativeScale: 4,
          summary: '文字与细节锐化',
          source: 'builtin',
        },
      ],
      exifToolReady: false,
    });
    const port = makePort();

    render(
      <PlatformProvider extras={extras}>
        <AiUpscaleWorkspace port={port} />
      </PlatformProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('upscale-engine-pill').textContent).toContain('Vulkan 就绪');
    });

    expect(screen.getByTestId('upscale-forecast-card').textContent).toContain('3200×2400');

    fireEvent.click(screen.getByTestId('upscale-model-ultrasharp'));
    fireEvent.click(screen.getByTestId('upscale-double-toggle'));
    expect(screen.getByTestId('upscale-forecast-card').textContent).toContain('12800×9600');

    fireEvent.click(screen.getByTestId('upscale-run-single-btn'));

    await waitFor(() => {
      expect(extras.submitUpscaleBatch).toHaveBeenCalledWith(
        expect.objectContaining({
          inputPaths: ['C:\\images\\sample.png'],
          modelName: 'ultrasharp',
          scale: 4,
          doubleUpscale: true,
          outputFormat: 'png',
        })
      );
    });

    act(() => {
      emitJob({
        id: 'job-upscale-1',
        status: 'running',
        progress: 62,
        stage: 'Vulkan GPU 第 2/2 轮超分...',
      });
    });

    expect(await screen.findByTestId('upscale-progress-pill')).toBeTruthy();

    act(() => {
      emitJob({
        id: 'job-upscale-1',
        status: 'succeeded',
        progress: 100,
        outputPath: 'C:\\out\\sample_4x.png',
        detail: JSON.stringify([
          {
            inputPath: 'C:\\images\\sample.png',
            outputPath: 'C:\\out\\sample_4x.png',
            width: 12800,
            height: 9600,
          },
        ]),
      });
    });

    await waitFor(() => {
      expect(extras.readLocalFileBytes).toHaveBeenCalledWith('C:\\out\\sample_4x.png');
      expect(port.onApplyOutput).toHaveBeenCalledWith(
        'asset-1',
        expect.objectContaining({
          toolId: 'upscale',
          width: 12800,
          height: 9600,
        })
      );
    });
  });

  it('cancels an in-flight GPU upscale job cleanly', async () => {
    const { extras } = makeExtras({
      upscaylReady: true,
      upscaylModels: ['realesrgan-x4plus'],
      upscaylModelInfo: [
        {
          id: 'realesrgan-x4plus',
          displayName: 'Real-ESRGAN 通用写真',
          category: 'photo',
          nativeScale: 4,
          summary: '真实照片重建',
          source: 'builtin',
        },
      ],
      exifToolReady: false,
    });
    const port = makePort();

    render(
      <PlatformProvider extras={extras}>
        <AiUpscaleWorkspace port={port} />
      </PlatformProvider>
    );

    await waitFor(() => {
      expect((screen.getByTestId('upscale-run-single-btn') as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.click(screen.getByTestId('upscale-run-single-btn'));
    const cancelBtn = await screen.findByTestId('upscale-cancel-btn');
    fireEvent.click(cancelBtn);

    await waitFor(() => {
      expect(extras.cancelJob).toHaveBeenCalledWith('job-upscale-1');
    });
  });

  it('hydrates all batch upscale outputs from backend { outputs } manifest and surfaces backend errorMessage', async () => {
    const avail: VisionEngineAvailability = {
      upscaylReady: true,
      upscaylModels: ['realesrgan-x4plus'],
      upscaylModelInfo: [
        {
          id: 'realesrgan-x4plus',
          displayName: 'Real-ESRGAN 通用写真',
          category: 'photo',
          nativeScale: 4,
          summary: '真实照片重建',
          source: 'builtin',
        },
      ],
      exifToolReady: false,
    };
    const { extras, emitJob } = makeExtras(avail);
    const asset1 = makeAsset({ id: 'asset-1', name: 'a.png', sourcePath: 'C:\\images\\a.png' });
    const asset2 = makeAsset({ id: 'asset-2', name: 'b.png', sourcePath: 'C:\\images\\b.png' });
    const port = makePort({ assets: [asset1, asset2], activeAsset: asset1 });

    render(
      <PlatformProvider extras={extras}>
        <AiUpscaleWorkspace port={port} />
      </PlatformProvider>
    );

    await waitFor(() => {
      expect((screen.getByTestId('upscale-run-batch-btn') as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.click(screen.getByTestId('upscale-run-batch-btn'));
    await screen.findByTestId('upscale-cancel-btn');

    act(() => {
      emitJob({
        id: 'job-upscale-1',
        status: 'succeeded',
        progress: 100,
        outputPath: 'C:\\out\\a_upscale_4x.png',
        detail: JSON.stringify({
          outputs: ['C:\\out\\a_upscale_4x.png', 'C:\\out\\b_upscale_4x.png'],
        }),
      });
    });

    await waitFor(() => {
      expect(port.onApplyOutput).toHaveBeenCalledTimes(2);
    });
    expect(port.onApplyOutput).toHaveBeenNthCalledWith(1, 'asset-1', expect.objectContaining({ toolId: 'upscale' }));
    expect(port.onApplyOutput).toHaveBeenNthCalledWith(2, 'asset-2', expect.objectContaining({ toolId: 'upscale' }));

    // Also verify backend errorMessage is surfaced on failure
    fireEvent.click(screen.getByTestId('upscale-run-single-btn'));
    await screen.findByTestId('upscale-cancel-btn');
    act(() => {
      emitJob({
        id: 'job-upscale-1',
        status: 'failed',
        progress: 0,
        errorMessage: 'Vulkan 显存不足 (OOM)',
      });
    });
    await waitFor(() => {
      expect(port.onPushToast).toHaveBeenCalledWith('Vulkan 显存不足 (OOM)', 'error');
    });
  });

  it('shows disconnected local engine state without install/bind buttons in pure-web mode', async () => {
    const { extras } = makeExtras({
      upscaylReady: false,
      upscaylModels: [],
      upscaylModelInfo: [],
      exifToolReady: false,
    });
    const webExtras: MoteVisionExtras = { ...extras, isDesktopNative: false };
    const port = makePort({ assets: [], activeAsset: null });

    render(
      <PlatformProvider extras={webExtras}>
        <AiUpscaleWorkspace port={port} />
      </PlatformProvider>,
    );

    const card = await screen.findByTestId('upscale-engine-setup-card');
    expect(card.textContent).toContain('未连接本地引擎');
    expect(screen.queryByTestId('upscale-install-btn')).toBeNull();
    expect(screen.queryByText(/绑定本地程序/)).toBeNull();
    expect(webExtras.getAvailability).not.toHaveBeenCalled();
  });
});
