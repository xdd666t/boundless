import type {
  BatchExportFileItem,
  BatchExportResult,
  ClipboardImageResult,
  CopyImagePayload,
  ImportedImageFile,
  OpenImagesDialogOptions,
  PlatformBridge,
  SaveFileDialogOptions,
  SyncDocResult,
  SyncDocument,
} from './types';
import { createWebSearchOps } from './webSearchFallback';

const STORAGE_PREFIX = 'upm:doc:';
const ACCEPT_IMAGE_EXTS =
  'image/*,.png,.jpg,.jpeg,.webp,.avif,.gif,.bmp,.tif,.tiff,.ico,.svg,.heic,.heif,.jxl,.qoi';

function getStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function toBlobPart(content: Uint8Array | string): BlobPart {
  if (typeof content === 'string') return content;
  const copy = new Uint8Array(content.byteLength);
  copy.set(content);
  return copy.buffer;
}

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openWebFilePicker(options?: OpenImagesDialogOptions): Promise<ImportedImageFile[]> {
  if (typeof document === 'undefined') return Promise.resolve([]);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = options?.multiple !== false;
    input.accept = ACCEPT_IMAGE_EXTS;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      const results: ImportedImageFile[] = [];
      for (const file of files) {
        const buffer = await file.arrayBuffer();
        results.push({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          bytes: new Uint8Array(buffer),
        });
      }
      resolve(results);
    };
    input.oncancel = () => resolve([]);
    input.click();
  });
}

async function saveFileInWeb(options: SaveFileDialogOptions): Promise<string | null> {
  const fileName = options.defaultFileName || 'image-output.png';
  const blob = new Blob([toBlobPart(options.content)], { type: 'application/octet-stream' });
  triggerBrowserDownload(blob, fileName);
  return fileName;
}

async function exportBatchAsZipInWeb(items: BatchExportFileItem[]): Promise<BatchExportResult> {
  if (items.length === 0) {
    return { directory: '浏览器下载', savedCount: 0, files: [], savedFileNames: [], failedItems: [] };
  }
  const entries: Record<string, Uint8Array> = {};
  const encoder = new TextEncoder();
  for (const item of items) {
    entries[item.fileName] =
      typeof item.content === 'string' ? encoder.encode(item.content) : item.content;
  }
  const { packZipAsync } = await import('../wasm');
  const zipped = await packZipAsync(entries, 6);
  triggerBrowserDownload(
    new Blob([toBlobPart(zipped)], { type: 'application/zip' }),
    `picture-master-batch-${Date.now()}.zip`
  );
  const fileNames = items.map((i) => i.fileName);
  return {
    directory: '浏览器下载',
    savedCount: items.length,
    files: fileNames,
    savedFileNames: fileNames,
    failedItems: [],
  };
}

function isPngMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function inferImageMimeFromMagic(bytes: Uint8Array, fallback?: string): string {
  if (isPngMagicBytes(bytes)) return 'image/png';
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.byteLength >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif';
  }
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return fallback || 'image/png';
}

async function convertBlobToFullResPng(sourceBlob: Blob): Promise<Blob> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return sourceBlob;
  const objUrl = URL.createObjectURL(sourceBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法解码原图用于剪贴板无损复制'));
      el.src = objUrl;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width <= 0 || height <= 0) throw new Error('原图尺寸无效');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D 上下文不可用');
    ctx.drawImage(img, 0, 0, width, height);
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png')
    );
    if (!pngBlob) throw new Error('离屏 PNG 编码失败');
    return pngBlob;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

function inferFormatFromMimeOrMagic(bytes: Uint8Array, mimeType?: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('qoi')) return 'qoi';
  if (lower.includes('tiff') || lower.includes('tif')) return 'tiff';
  if (lower.includes('jxl')) return 'jxl';
  if (lower.includes('heic') || lower.includes('heif')) return 'heic';
  if (lower.includes('avif')) return 'avif';
  if (bytes.byteLength >= 4 && bytes[0] === 0x71 && bytes[1] === 0x6f && bytes[2] === 0x69 && bytes[3] === 0x66) {
    return 'qoi';
  }
  if (bytes.byteLength >= 4 && ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) || (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))) {
    return 'tiff';
  }
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0x0a) return 'jxl';
  if (bytes.byteLength >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (brand === 'heic' || brand === 'heix' || brand === 'mif1') return 'heic';
  }
  return 'png';
}

async function resolveClipboardPngBlob(payload: CopyImagePayload): Promise<Blob> {
  if (typeof payload === 'string') {
    const fetched = await (await fetch(payload)).blob();
    return fetched.type === 'image/png' ? fetched : convertBlobToFullResPng(fetched);
  }
  const rawBytes = payload instanceof Uint8Array ? payload : payload.bytes;
  const hintMime = payload instanceof Uint8Array ? undefined : payload.mimeType;
  if (isPngMagicBytes(rawBytes)) {
    return new Blob([toBlobPart(rawBytes)], { type: 'image/png' });
  }
  const sourceMime = inferImageMimeFromMagic(rawBytes, hintMime);
  try {
    return await convertBlobToFullResPng(new Blob([toBlobPart(rawBytes)], { type: sourceMime }));
  } catch {
    const fmt = inferFormatFromMimeOrMagic(rawBytes, hintMime);
    const { decodeImageToImageData, imageDataToPreviewPngBlob } = await import('../wasm');
    const decoded = await decodeImageToImageData(rawBytes, fmt, hintMime || sourceMime);
    return imageDataToPreviewPngBlob(decoded.imageData);
  }
}

async function copyImageInWeb(payload: CopyImagePayload): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.write) return false;
  if (typeof ClipboardItem === 'undefined') return false;
  try {
    const pngBlob = await resolveClipboardPngBlob(payload);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

function parseSyncDocumentRaw<T extends SyncDocument>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function createWebStorageOps() {
  return {
    readSyncDocumentSync<T extends SyncDocument = SyncDocument>(id: string): T | null {
      return parseSyncDocumentRaw<T>(getStorage()?.getItem(`${STORAGE_PREFIX}${id}`));
    },
    async readSyncDocument<T extends SyncDocument = SyncDocument>(id: string): Promise<T | null> {
      return parseSyncDocumentRaw<T>(getStorage()?.getItem(`${STORAGE_PREFIX}${id}`));
    },
    async putSyncDocument(doc: SyncDocument): Promise<SyncDocResult> {
      const store = getStorage();
      if (!store) return { id: doc._id, ok: false, error: true, message: 'localStorage unavailable' };
      const rev = `1-${Date.now()}`;
      store.setItem(`${STORAGE_PREFIX}${doc._id}`, JSON.stringify({ ...doc, _rev: rev }));
      return { id: doc._id, ok: true, rev };
    },
    async removeSyncDocument(id: string): Promise<SyncDocResult> {
      getStorage()?.removeItem(`${STORAGE_PREFIX}${id}`);
      return { id, ok: true };
    },
    async listSyncDocuments<T extends SyncDocument = SyncDocument>(idPrefix = ''): Promise<T[]> {
      const store = getStorage();
      if (!store) return [];
      const docs: T[] = [];
      const fullPrefix = `${STORAGE_PREFIX}${idPrefix}`;
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        const raw = key?.startsWith(fullPrefix) ? store.getItem(key) : null;
        if (!raw) continue;
        try {
          docs.push(JSON.parse(raw) as T);
        } catch {
          // ignore malformed entry
        }
      }
      return docs;
    },
  };
}

async function readClipboardImageInWeb(): Promise<ClipboardImageResult | null> {
  if (typeof navigator === 'undefined' || typeof navigator.clipboard?.read !== 'function') {
    return null;
  }
  const items = await navigator.clipboard.read();
  for (const item of items) {
    const imgType = item.types.find((t) => t.startsWith('image/'));
    if (!imgType) continue;
    const blob = await item.getType(imgType);
    if (!blob || blob.size === 0) continue;
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mimeType: imgType,
      width: 0,
      height: 0,
    };
  }
  return null;
}

export function createWebPlatformBridge(): PlatformBridge {
  return {
    isUtools: false,
    pluginVersion: '1.0.0',
    ...createWebStorageOps(),
    readBundledAsset: async () => null,
    openImagesDialog: openWebFilePicker,
    readEnteredFiles: async () => [],
    saveFileDialog: saveFileInWeb,
    exportBatchToDirectory: exportBatchAsZipInWeb,
    copyText: async (text) => {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
    },
    copyImage: copyImageInWeb,
    readClipboardImage: readClipboardImageInWeb,
    showNotification: () => {},
    setExpendHeight: () => {},
    hideWindow: () => {},
    outPlugin: () => {},
    isDarkTheme: () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches,
    consumePendingPluginEnter: () => null,
    consumePendingDbPulls: () => [],
    ...createWebSearchOps(),
  };
}
