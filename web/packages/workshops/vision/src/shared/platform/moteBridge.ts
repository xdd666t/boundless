import { showMoteToast, type AppEnvironment } from '@boundless/workshop-sdk';
import type { LocalFileRef } from '@boundless/workshop-sdk';
import { MainRouteIds, type NavigationContextValue } from '@boundless/workshop-sdk';
import type {
  MoteVisionExtras,
  MoteVisionRelayItem,
  UpscaleBatchParams,
  UpscaleModelInfo,
  VisionEngineAvailability,
  VisionJobUpdate,
} from './moteExtras';
import type {
  BatchExportFileItem,
  BatchExportResult,
  ImportedImageFile,
  OnlineImageBinaryParams,
  OnlineImageBinaryResult,
  OnlineSearchQueryParams,
  OnlineSearchQueryResult,
  PlatformBridge,
  ReverseImageSearchParams,
  ReverseImageSearchResult,
  SaveFileDialogOptions,
  SyncDocResult,
  SyncDocument,
} from './types';
import { createWebPlatformBridge } from './webBridge';

const CACHE_PREFIX = 'mote:vision:kv:';
const NO_DESKTOP_BRIDGE_MSG = '当前独立守护模式未接入桌面对话框桥接';
const MEMORY_MIRROR = new Map<string, SyncDocument>();

function isNoDesktopBridgeError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
      ? err.code
      : '';
  if (code && code !== 'RPC_ERROR') {
    return false;
  }
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return msg.includes(NO_DESKTOP_BRIDGE_MSG);
}
const ALL_IMAGE_EXTS = [
  'png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp', 'tif', 'tiff', 'ico', 'svg', 'heic', 'heif', 'jxl', 'qoi',
];

function mirrorGet<T extends SyncDocument>(id: string): T | null {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(CACHE_PREFIX + id) : null;
    if (raw) return JSON.parse(raw) as T;
  } catch {
    // fall back to in-memory mirror
  }
  return (MEMORY_MIRROR.get(id) as T | undefined) ?? null;
}

function mirrorSet(id: string, doc: SyncDocument): void {
  MEMORY_MIRROR.set(id, doc);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(CACHE_PREFIX + id, JSON.stringify(doc));
    }
  } catch {
    // ignore quota/private storage errors
  }
}

function mirrorRemove(id: string): void {
  MEMORY_MIRROR.delete(id);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.removeItem(CACHE_PREFIX + id);
    }
  } catch {
    // ignore
  }
}

function formatLocalFetchError(err: unknown, fallback: string): Error {
  if (err instanceof Error) {
    if (!err.message || err.message === 'Failed to fetch' || err.message.startsWith('NetworkError')) {
      return new Error(`${fallback}：本地后端连接异常，请稍后重试`);
    }
    return err;
  }
  return new Error(fallback);
}

function toExactUint8Array(content: Uint8Array | string): Uint8Array<ArrayBuffer> {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

async function ensureLocalFileRefs(
  env: AppEnvironment,
  items: readonly MoteVisionRelayItem[],
): Promise<LocalFileRef[]> {
  const refs: LocalFileRef[] = [];
  for (const item of items) {
    if (item.sourcePath) {
      const reg = await env.backend.registerLocalFiles([item.sourcePath]).catch(() => []);
      if (reg[0]) {
        refs.push(reg[0]);
        continue;
      }
    }
    const copy = toExactUint8Array(item.bytes);
    const file = new File([copy.buffer], item.name || 'vision_output.png', {
      type: item.mimeType || 'image/png',
    });
    const staged = await env.backend.stageFile(file);
    refs.push(staged);
  }
  return refs;
}

export function createMotePlatformBridge(
  env: AppEnvironment,
  nav: NavigationContextValue,
): { bridge: PlatformBridge; extras: MoteVisionExtras } {
  const webFallback = createWebPlatformBridge();
  const isNative =
    typeof env.backend.isNativeBackendAvailable === 'function'
      ? env.backend.isNativeBackendAvailable()
      : env.backend.isUsingNativeIPC();

  const readLocalFileBytes = async (absPath: string) => {
    const regs = await env.backend.registerLocalFiles([absPath]);
    const ref = regs[0];
    if (!ref) throw new Error(`无法读取本地文件: ${absPath}`);
    const url = env.backend.resolveStreamUrl(ref);
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`流式读取失败 (${resp.status})`);
    const buf = await resp.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      mimeType: ref.mimeType || 'application/octet-stream',
      fileName: ref.name,
      filePath: ref.path,
    };
  };

  const bridge: PlatformBridge = {
    ...webFallback,
    isUtools: false,
    pluginVersion: '2.0.0-mote',

    readSyncDocumentSync<T extends SyncDocument = SyncDocument>(id: string): T | null {
      return mirrorGet<T>(id);
    },

    async readSyncDocument<T extends SyncDocument = SyncDocument>(id: string): Promise<T | null> {
      try {
        const res = await env.backend.call('vision.kvGet', { key: id });
        if (res.found && res.payload) {
          const parsed = JSON.parse(res.payload) as T;
          mirrorSet(id, parsed);
          return parsed;
        }
      } catch {
        // 后端不可用时回退本地镜像
      }
      return mirrorGet<T>(id);
    },

    async putSyncDocument(doc: SyncDocument): Promise<SyncDocResult> {
      const next: SyncDocument = { ...doc, _rev: `mote-${Date.now()}` };
      mirrorSet(doc._id, next);
      try {
        await env.backend.call('vision.kvPut', {
          key: doc._id,
          payload: JSON.stringify(next),
        });
        return { id: doc._id, ok: true, rev: next._rev };
      } catch (err) {
        return {
          id: doc._id,
          ok: true,
          rev: next._rev,
          message: err instanceof Error ? err.message : undefined,
        };
      }
    },

    async removeSyncDocument(id: string): Promise<SyncDocResult> {
      mirrorRemove(id);
      try {
        await env.backend.call('vision.kvDelete', { key: id });
      } catch {
        // ignore
      }
      return { id, ok: true };
    },

    async listSyncDocuments<T extends SyncDocument = SyncDocument>(idPrefix = ''): Promise<T[]> {
      try {
        const res = await env.backend.call('vision.kvList', { prefix: idPrefix });
        const out: T[] = [];
        for (const entry of res.entries ?? []) {
          try {
            out.push(JSON.parse(entry.payload) as T);
          } catch {
            // ignore malformed
          }
        }
        return out;
      } catch {
        return webFallback.listSyncDocuments<T>(idPrefix);
      }
    },

    async openImagesDialog(options): Promise<ImportedImageFile[]> {
      try {
        const exts = options?.filters?.flatMap((f) => f.extensions) ?? ALL_IMAGE_EXTS;
        const picked = await env.backend.call('host.pickFiles', {
          title: options?.title || '选择本地图片（支持多选批处理）',
          extensions: exts.length > 0 ? exts : ALL_IMAGE_EXTS,
        });
        if (picked.paths && picked.paths.length > 0) {
          const out: ImportedImageFile[] = [];
          let lastReadErr: unknown = null;
          for (const p of picked.paths) {
            try {
              out.push(await readLocalFileBytes(p));
            } catch (err) {
              lastReadErr = err;
            }
          }
          if (out.length === 0 && lastReadErr) {
            throw formatLocalFetchError(lastReadErr, '读取本地图片失败');
          }
          return out;
        }
        if (isNative) return [];
      } catch (err) {
        if (isNative) throw err;
        // 浏览器开发态无原生对话框时回退标准文件选择器
      }
      return webFallback.openImagesDialog(options);
    },

    async saveFileDialog(options: SaveFileDialogOptions): Promise<string | null> {
      let pickedPath: string | null = null;
      try {
        const exts = options.filters?.flatMap((f) => f.extensions);
        const picked = await env.backend.call('vision.pickSavePath', {
          title: options.title || '另存图片',
          defaultName: options.defaultFileName || 'mote_output.png',
          extensions: exts,
        });
        pickedPath = picked.path ?? null;
      } catch (err) {
        if (isNoDesktopBridgeError(err)) {
          const downloaded = await webFallback.saveFileDialog(options);
          if (downloaded) {
            if (options.onDownloadFallback) {
              options.onDownloadFallback(downloaded);
            } else {
              showMoteToast(`已通过浏览器下载 ${downloaded}`, { tone: 'info' });
            }
          }
          return downloaded;
        }
        if (isNative) throw err;
        return webFallback.saveFileDialog(options);
      }

      if (pickedPath) {
        const bytes = toExactUint8Array(options.content);
        const resp = await env.backend.fetchBinaryResponse('/api/vision/write-file', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Vision-Target-Path': encodeURIComponent(pickedPath),
            'X-Vision-File-Name': encodeURIComponent(options.defaultFileName || 'output.png'),
          },
          body: bytes.buffer,
        });
        if (!resp.ok) {
          const errJson = (await resp.json().catch(() => null)) as { error?: string } | null;
          throw new Error(errJson?.error || `写入文件失败 (${resp.status})`);
        }
        return pickedPath;
      }
      if (isNative) return null;
      return webFallback.saveFileDialog(options);
    },

    async exportBatchToDirectory(
      items: BatchExportFileItem[],
      title?: string,
    ): Promise<BatchExportResult | null> {
      if (items.length === 0) {
        return { directory: '', savedCount: 0, files: [], savedFileNames: [], failedItems: [] };
      }
      let pickedPath: string | null = null;
      try {
        const picked = await env.backend.call('host.pickDirectory', {
          title: title || '选择批量导出目录',
        });
        pickedPath = picked.path ?? null;
      } catch (err) {
        if (isNative) {
          throw formatLocalFetchError(err, '选择导出目录失败');
        }
        return webFallback.exportBatchToDirectory(items, title);
      }

      if (!pickedPath) {
        if (isNative) return null;
        return webFallback.exportBatchToDirectory(items, title);
      }

      const savedFiles: string[] = [];
      const savedFileNames: string[] = [];
      const failedItems: Array<{ fileName: string; reason: string }> = [];

      for (const item of items) {
        try {
          const bytes = toExactUint8Array(item.content);
          const resp = await env.backend.fetchBinaryResponse('/api/vision/write-file', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-Vision-Dir': encodeURIComponent(pickedPath),
              'X-Vision-File-Name': encodeURIComponent(item.fileName),
            },
            body: bytes.buffer,
          });
          if (resp.ok) {
            const body = (await resp.json().catch(() => null)) as { result?: { path?: string } } | null;
            savedFiles.push(body?.result?.path || item.fileName);
            savedFileNames.push(item.fileName);
          } else {
            const errBody = (await resp.json().catch(() => null)) as {
              error?: string | { message?: string };
              message?: string;
            } | null;
            const parsedErr =
              typeof errBody?.error === 'string'
                ? errBody.error
                : typeof errBody?.error?.message === 'string'
                  ? errBody.error.message
                  : typeof errBody?.message === 'string'
                    ? errBody.message
                    : '';
            const reason = parsedErr.trim() || resp.statusText || `HTTP ${resp.status}`;
            failedItems.push({ fileName: item.fileName, reason });
          }
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err || '写入文件失败');
          failedItems.push({ fileName: item.fileName, reason: reason || '写入文件失败' });
        }
      }

      return {
        directory: pickedPath,
        savedCount: savedFiles.length,
        files: savedFiles,
        savedFileNames,
        failedItems,
      };
    },

    async copyText(text: string): Promise<void> {
      try {
        await env.backend.call('host.writeClipboard', { text });
        return;
      } catch {
        // fallback below
      }
      await webFallback.copyText(text);
    },

    isDarkTheme(): boolean {
      if (typeof document !== 'undefined') {
        return document.documentElement.dataset.theme === 'dark';
      }
      return webFallback.isDarkTheme();
    },

    async searchOnlineImages(params: OnlineSearchQueryParams): Promise<OnlineSearchQueryResult> {
      const res = await env.backend.call('vision.onlineSearch', {
        provider: params.provider,
        query: params.query,
        page: params.page ?? 1,
        sceneFilter: params.sceneFilter ?? 'all',
        aspectFilter: params.aspectFilter ?? 'all',
      });
      return res as unknown as OnlineSearchQueryResult;
    },

    async fetchSearchSuggestions(params: { query: string }): Promise<string[]> {
      const res = await env.backend.call('vision.onlineSuggest', { query: params.query });
      return Array.isArray(res.suggestions) ? res.suggestions : [];
    },

    async fetchOnlineImageBinary(params: OnlineImageBinaryParams): Promise<OnlineImageBinaryResult> {
      const qs = new URLSearchParams({
        token: params.assetToken,
        preferThumb: params.preferThumb ? '1' : '0',
        strictOriginal: params.strictOriginal ? '1' : '0',
      });
      let resp: Response;
      try {
        resp = await env.backend.fetchBinaryResponse(`/api/vision/online-binary?${qs.toString()}`);
      } catch (err) {
        throw formatLocalFetchError(err, '下载在线图片失败');
      }
      if (!resp.ok) {
        const errBody = (await resp.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || `下载在线图片失败 (HTTP ${resp.status})`);
      }
      const buf = await resp.arrayBuffer();
      const bytes = new Uint8Array(buf);
      return {
        bytes,
        mimeType: resp.headers.get('Content-Type') || 'image/jpeg',
        ext: resp.headers.get('X-Mote-Ext') || 'jpg',
        width: Number(resp.headers.get('X-Mote-Width') || 0),
        height: Number(resp.headers.get('X-Mote-Height') || 0),
        size: bytes.byteLength,
        degradedToThumb: resp.headers.get('X-Mote-Degraded-To-Thumb') === '1',
      };
    },

    async searchOnlineImagesByImage(params: ReverseImageSearchParams): Promise<ReverseImageSearchResult> {
      const bytes = toExactUint8Array(params.bytes);
      let resp: Response;
      try {
        resp = await env.backend.fetchBinaryResponse('/api/vision/reverse-search', {
          method: 'POST',
          headers: { 'Content-Type': params.mimeType || 'image/jpeg' },
          body: bytes.buffer,
        });
      } catch (err) {
        throw formatLocalFetchError(err, '以图搜图失败');
      }
      const parsed = (await resp.json().catch(() => null)) as
        | (ReverseImageSearchResult & { error?: string })
        | null;
      if (!resp.ok || !parsed || !Array.isArray(parsed.items)) {
        throw new Error(parsed?.error || `以图搜图服务暂不可用 (HTTP ${resp.status})`);
      }
      return parsed;
    },
  };

  const extras: MoteVisionExtras = {
    isDesktopNative: isNative,
    canOpenSettings: nav.canOpenSettings ?? true,
    canOpenFileTray: nav.canOpenFileTray ?? true,

    async getAvailability(): Promise<VisionEngineAvailability> {
      const raw = (await env.backend.call('vision.availability', {})) as Partial<VisionEngineAvailability>;
      return {
        upscaylReady: Boolean(raw.upscaylReady),
        upscaylPath: raw.upscaylPath,
        upscaylModelsDir: raw.upscaylModelsDir,
        upscaylModels: Array.isArray(raw.upscaylModels) ? raw.upscaylModels : [],
        upscaylModelInfo: Array.isArray(raw.upscaylModelInfo) ? raw.upscaylModelInfo : [],
        exifToolReady: Boolean(raw.exifToolReady),
        exifToolPath: raw.exifToolPath,
      };
    },

    async discoverUpscaleModels(customDir?: string): Promise<UpscaleModelInfo[]> {
      const res = await env.backend.call('vision.discoverUpscaleModels', { customDir: customDir || '' });
      return Array.isArray(res.models) ? (res.models as UpscaleModelInfo[]) : [];
    },

    async pickDirectory(title?: string): Promise<string | null> {
      const res = await env.backend.call('host.pickDirectory', { title: title || '选择目录' });
      return res.path ?? null;
    },

    async pickAndBindUpscaleBinary(): Promise<VisionEngineAvailability | null> {
      const picked = await env.backend.call('host.pickFile', {
        title: '选择本地 upscayl-bin / realesrgan-ncnn-vulkan 可执行文件',
      });
      if (!picked.path) return null;
      await env.backend.call('engines.bindCustomPath', {
        engineId: 'upscayl-ncnn',
        binaryPath: picked.path,
      });
      return extras.getAvailability();
    },

    async installEngine(engineId: 'upscayl-ncnn' | 'exiftool'): Promise<{ jobId: string }> {
      const res = (await env.backend.call('engines.install', { engineId })) as { id?: string; installJobId?: string };
      return { jobId: String(res.id || res.installJobId || '') };
    },

    subscribeJobs(handler: (ev: VisionJobUpdate) => void): () => void {
      return env.backend.subscribe('jobs.updated', (payload) => {
        if (!payload || typeof payload !== 'object') return;
        const envelope = payload as { job?: unknown };
        const candidate =
          envelope.job && typeof envelope.job === 'object'
            ? (envelope.job as Partial<VisionJobUpdate>)
            : (payload as Partial<VisionJobUpdate>);
        if (candidate.id && candidate.status) {
          handler(candidate as VisionJobUpdate);
        }
      });
    },

    async cancelJob(jobId: string): Promise<boolean> {
      const res = await env.backend.call('jobs.cancel', { jobId });
      return Boolean(res.cancelled);
    },

    async submitUpscaleBatch(params: UpscaleBatchParams): Promise<{ jobId: string }> {
      const res = (await env.backend.call('vision.upscaleBatch', params as unknown as Record<string, unknown>)) as { id?: string };
      return { jobId: String(res.id || '') };
    },

    async stageImageToDisk(item: MoteVisionRelayItem): Promise<LocalFileRef> {
      const refs = await ensureLocalFileRefs(env, [item]);
      if (!refs[0]) throw new Error('暂存图片至本地磁盘失败');
      return refs[0];
    },

    readLocalFileBytes,

    async scrubExifWithExifTool(paths: string[]) {
      const res = (await env.backend.call('vision.scrubExif', { paths })) as {
        succeeded?: number;
        items?: Array<{ inputPath: string; outputPath: string; afterBytes: number; error?: string }>;
      };
      return {
        succeeded: Number(res.succeeded || 0),
        items: Array.isArray(res.items) ? res.items : [],
      };
    },

    async showInFolder(absPath: string): Promise<void> {
      await env.backend.call('host.showInFolder', { path: absPath });
    },

    async pinToFileTray(items: readonly MoteVisionRelayItem[]): Promise<number> {
      if (nav.canOpenFileTray === false) return 0;
      const refs = await ensureLocalFileRefs(env, items);
      if (refs.length > 0) nav.addToFileTray(refs, '视觉 AI 工坊');
      return refs.length;
    },

    async relayToDocWorkshop(
      items: readonly MoteVisionRelayItem[],
      subTab: 'image-to-pdf' | 'doc-ocr',
    ): Promise<number> {
      const refs = await ensureLocalFileRefs(env, items);
      if (refs.length > 0) {
        nav.relayToWorkshop({
          targetRoute: 'doc',
          subTab,
          files: refs,
          sourceLabel: '视觉 AI 工坊',
        });
      }
      return refs.length;
    },

    openEngineHub(engineId?: string): void {
      nav.navigate(MainRouteIds.engines, engineId ? { highlightEngineId: engineId } : undefined);
    },

    openMoteSettings(): void {
      nav.navigate(MainRouteIds.settings);
    },

    openCommandPalette(): void {
      nav.openCommandPalette();
    },
  };

  return { bridge, extras };
}
