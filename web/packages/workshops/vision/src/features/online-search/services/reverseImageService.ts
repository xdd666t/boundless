import type { ImageAsset } from '../../../business';
import type {
  OnlineImageBinaryResult,
  OnlineSearchAspectFilter,
  OnlineSearchSceneFilter,
  PlatformBridge,
  RawReverseImageItem,
} from '../../../shared/platform';
import type { OnlineImageItem, ReverseCardBadge } from '../types';
import {
  matchesAspectFilter,
  matchesSceneFilter,
  normalizeUrlDedupKey,
  rawToOnlineImageItem,
} from './searchAggregator';
import {
  extractCleanReverseKeywords,
  isAcceptableReverseCandidate,
} from './searchResultSanitizer';

export { extractCleanReverseKeywords };

export type ReverseImageInputSource =
  | { kind: 'file'; file: File }
  | { kind: 'bytes'; bytes: Uint8Array; mimeType?: string; name?: string; width?: number; height?: number }
  | { kind: 'onlineItem'; item: OnlineImageItem; preloaded?: OnlineImageBinaryResult | null }
  | { kind: 'asset'; asset: ImageAsset };

export interface PreparedReverseImage {
  previewUrl: string;
  uploadBytes: Uint8Array;
  uploadMimeType: string;
  width: number;
  height: number;
  label: string;
}

const MAX_INPUT_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_UPLOAD_SIDE_PX = 640;

function toOwnedBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function readBlobAsBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer().then((buf) => new Uint8Array(buf));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(reader.result instanceof ArrayBuffer ? new Uint8Array(reader.result) : new Uint8Array(0));
    reader.onerror = () => reject(reader.error ?? new Error('读取图片文件失败'));
    reader.readAsArrayBuffer(blob);
  });
}

async function resolveInputBytes(
  source: ReverseImageInputSource,
  bridge: PlatformBridge
): Promise<{
  bytes: Uint8Array;
  mimeType: string;
  label: string;
  widthHint?: number;
  heightHint?: number;
}> {
  if (source.kind === 'file') {
    if (source.file.size > MAX_INPUT_IMAGE_BYTES) {
      throw new Error('图片超过 15MB 限制，请选择更小的图片');
    }
    return {
      bytes: await readBlobAsBytes(source.file),
      mimeType: source.file.type || 'image/png',
      label: source.file.name || '本地图片',
    };
  }
  if (source.kind === 'bytes') {
    if (source.bytes.byteLength > MAX_INPUT_IMAGE_BYTES) {
      throw new Error('图片超过 15MB 限制');
    }
    return {
      bytes: source.bytes,
      mimeType: source.mimeType || 'image/png',
      label: source.name || '剪贴板图片',
      widthHint: source.width,
      heightHint: source.height,
    };
  }
  if (source.kind === 'asset') {
    const bytes = source.asset.originalBytes;
    if (bytes.byteLength > MAX_INPUT_IMAGE_BYTES) {
      throw new Error('队列图片超过 15MB 限制，请先压缩或缩放后再试');
    }
    return {
      bytes,
      mimeType: source.asset.mimeType || 'image/png',
      label: source.asset.name,
      widthHint: source.asset.width,
      heightHint: source.asset.height,
    };
  }
  const { item, preloaded } = source;
  const bin =
    preloaded && preloaded.bytes.byteLength > 0
      ? preloaded
      : await bridge.fetchOnlineImageBinary({ assetToken: item.assetToken });
  return {
    bytes: bin.bytes,
    mimeType: bin.mimeType || 'image/png',
    label: item.title || '选中图片',
    widthHint: bin.width || item.width,
    heightHint: bin.height || item.height,
  };
}

async function compressViaOffscreenCanvas(
  bytes: Uint8Array,
  mimeType: string
): Promise<{ bytes: Uint8Array; mimeType: string; width: number; height: number } | null> {
  if (typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') {
    return null;
  }
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(new Blob([toOwnedBuffer(bytes)], { type: mimeType }));
    const width = bitmap.width || 0;
    const height = bitmap.height || 0;
    if (width <= 0 || height <= 0) return null;
    const scale = Math.min(1, MAX_UPLOAD_SIDE_PX / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = new OffscreenCanvas(targetW, targetH);
    const ctx = canvas.getContext('2d');
    if (!ctx) return { bytes, mimeType, width, height };
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
    if (!blob || blob.size === 0) return { bytes, mimeType, width, height };
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mimeType: 'image/jpeg',
      width,
      height,
    };
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

function loadHtmlImage(url: string, timeoutMs = 5000): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (val: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = url;
  });
}

async function compressViaDomCanvas(
  previewUrl: string,
  fallbackBytes: Uint8Array,
  fallbackMime: string
): Promise<{ bytes: Uint8Array; mimeType: string; width: number; height: number } | null> {
  if (typeof document === 'undefined') return null;
  const img = await loadHtmlImage(previewUrl);
  if (!img) return null;
  const width = img.naturalWidth || img.width || 0;
  const height = img.naturalHeight || img.height || 0;
  if (width <= 0 || height <= 0) return null;
  try {
    const scale = Math.min(1, MAX_UPLOAD_SIDE_PX / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { bytes: fallbackBytes, mimeType: fallbackMime, width, height };
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.86)
    );
    if (!blob || blob.size === 0) return { bytes: fallbackBytes, mimeType: fallbackMime, width, height };
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mimeType: 'image/jpeg',
      width,
      height,
    };
  } catch {
    return { bytes: fallbackBytes, mimeType: fallbackMime, width, height };
  }
}

export async function prepareReverseSearchImage(
  source: ReverseImageInputSource,
  bridge: PlatformBridge
): Promise<PreparedReverseImage> {
  const { bytes, mimeType, label, widthHint, heightHint } = await resolveInputBytes(source, bridge);
  if (!bytes || bytes.byteLength === 0) {
    throw new Error('未能读取到有效的图片内容');
  }
  const previewUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(new Blob([toOwnedBuffer(bytes)], { type: mimeType }))
      : '';

  const offscreen = await compressViaOffscreenCanvas(bytes, mimeType);
  if (offscreen) {
    return {
      previewUrl,
      uploadBytes: offscreen.bytes,
      uploadMimeType: offscreen.mimeType,
      width: offscreen.width || widthHint || 0,
      height: offscreen.height || heightHint || 0,
      label,
    };
  }

  const dom = previewUrl ? await compressViaDomCanvas(previewUrl, bytes, mimeType) : null;
  if (dom) {
    return {
      previewUrl,
      uploadBytes: dom.bytes,
      uploadMimeType: dom.mimeType,
      width: dom.width || widthHint || 0,
      height: dom.height || heightHint || 0,
      label,
    };
  }

  return {
    previewUrl,
    uploadBytes: bytes,
    uploadMimeType: mimeType,
    width: widthHint ?? 0,
    height: heightHint ?? 0,
    label,
  };
}

interface RankedReverseEntry {
  item: OnlineImageItem;
  tier: number;
  area: number;
  isExact: boolean;
}

export function rankAndFilterReverseResults(params: {
  remoteItems: readonly RawReverseImageItem[];
  queryWidth: number;
  queryHeight: number;
  sceneFilter: OnlineSearchSceneFilter;
  aspectFilter: OnlineSearchAspectFilter;
}): {
  items: OnlineImageItem[];
  originalCount: number;
  similarCount: number;
} {
  const queryArea =
    params.queryWidth > 0 && params.queryHeight > 0 ? params.queryWidth * params.queryHeight : 0;

  const entries: RankedReverseEntry[] = params.remoteItems.map((raw) => {
    const base = rawToOnlineImageItem(raw);
    const area = base.width * base.height;
    const isExact = raw.matchKind === 'exact-original';
    const isHdOriginal =
      isExact && ((queryArea > 0 && area >= queryArea * 1.2) || Math.max(base.width, base.height) >= 1920);
    const reverseBadge: ReverseCardBadge | undefined = isHdOriginal
      ? 'hd-original'
      : isExact
        ? 'original'
        : undefined;
    const item: OnlineImageItem = {
      ...base,
      reverseMatchKind: raw.matchKind,
      reverseBadge,
      sourceDomain: raw.sourceDomain,
    };
    return {
      item,
      tier: isHdOriginal ? 0 : isExact ? 1 : 2,
      area,
      isExact,
    };
  });

  entries.sort((a, b) => a.tier - b.tier || b.area - a.area);

  const seen = new Set<string>();
  const items: OnlineImageItem[] = [];
  let originalCount = 0;
  let similarCount = 0;

  for (const entry of entries) {
    if (!isAcceptableReverseCandidate(entry.item)) continue;
    if (!matchesSceneFilter(entry.item, params.sceneFilter)) continue;
    if (!matchesAspectFilter(entry.item, params.aspectFilter)) continue;
    const key = normalizeUrlDedupKey(entry.item.origUrl || entry.item.thumbUrl);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push(entry.item);
    if (entry.isExact) originalCount += 1;
    else similarCount += 1;
  }

  return { items, originalCount, similarCount };
}
