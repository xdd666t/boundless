import type { SavedStampItem } from '../types';

export const SAVED_STAMPS_STORAGE_KEY = 'om_saved_stamps_v1';
export const MAX_SAVED_STAMPS = 4;
export const MAX_SAVED_STAMP_BYTES = 25 * 1024;
const MAX_SAVED_STAMP_EDGE = 240;

export function estimateDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  const payload = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  return Math.ceil((payload.length * 3) / 4);
}

export function loadSavedStamps(): SavedStampItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_STAMPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (it): it is SavedStampItem =>
          Boolean(it) &&
          typeof it.id === 'string' &&
          typeof it.label === 'string' &&
          typeof it.dataUrl === 'string' &&
          it.dataUrl.startsWith('data:image/') &&
          estimateDataUrlBytes(it.dataUrl) <= MAX_SAVED_STAMP_BYTES
      )
      .slice(0, MAX_SAVED_STAMPS);
  } catch {
    return [];
  }
}

function persistSavedStamps(items: readonly SavedStampItem[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(SAVED_STAMPS_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_SAVED_STAMPS)));
}

function loadImgForCompress(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法读取印章图像'));
    img.src = src;
  });
}

export async function compactStampDataUrlForVault(dataUrl: string): Promise<string> {
  if (!dataUrl.startsWith('data:image/')) throw new Error('印章数据格式无效');
  if (typeof document === 'undefined') {
    if (estimateDataUrlBytes(dataUrl) > MAX_SAVED_STAMP_BYTES) {
      throw new Error('印章体积超过 25KB 限制');
    }
    return dataUrl;
  }

  const img = await loadImgForCompress(dataUrl);
  const edges = [MAX_SAVED_STAMP_EDGE, 192, 156, 124, 96];
  for (const maxEdge of edges) {
    const scale = Math.min(1, maxEdge / Math.max(1, img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法初始化图像压缩上下文');
      ctx.drawImage(img, 0, 0, w, h);
      const webp = canvas.toDataURL('image/webp', 0.85);
      if (webp.startsWith('data:image/webp') && estimateDataUrlBytes(webp) <= MAX_SAVED_STAMP_BYTES) {
        return webp;
      }
      const png = canvas.toDataURL('image/png');
      if (estimateDataUrlBytes(png) <= MAX_SAVED_STAMP_BYTES) {
        return png;
      }
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  throw new Error('该印章纹理过复杂，压缩后仍大于 25KB 上限，建议裁剪后重试');
}

export function upsertSavedStamp(params: {
  label: string;
  dataUrl: string;
}): SavedStampItem[] {
  const sizeBytes = estimateDataUrlBytes(params.dataUrl);
  if (sizeBytes > MAX_SAVED_STAMP_BYTES) {
    throw new Error('常用签章单枚不可超过 25KB');
  }
  const existing = loadSavedStamps().filter((it) => it.dataUrl !== params.dataUrl);
  const nextItem: SavedStampItem = {
    id: `stamp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label: params.label.trim() || '常用签章',
    dataUrl: params.dataUrl,
    createdAt: Date.now(),
    sizeBytes,
  };
  const nextList = [nextItem, ...existing].slice(0, MAX_SAVED_STAMPS);
  persistSavedStamps(nextList);
  return nextList;
}

export function deleteSavedStamp(id: string): SavedStampItem[] {
  const next = loadSavedStamps().filter((it) => it.id !== id);
  persistSavedStamps(next);
  return next;
}
