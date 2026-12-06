const DEFAULT_THUMB_MAX_EDGE = 96;

function isJsdom(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
}

async function blobFromCanvas(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), mime, quality);
  });
}

async function encodeScaledCanvasToBlobUrl(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxEdge: number
): Promise<string | undefined> {
  if (srcW <= 0 || srcH <= 0) return undefined;
  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const off = new OffscreenCanvas(w, h);
      const ctx = off.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'medium';
        ctx.drawImage(source, 0, 0, w, h);
        const blob = await off.convertToBlob({ type: 'image/webp', quality: 0.78 });
        return URL.createObjectURL(blob);
      }
    } catch {
      // Fall through to HTMLCanvasElement
    }
  }

  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(source, 0, 0, w, h);
  const blob =
    (await blobFromCanvas(canvas, 'image/webp', 0.78)) ??
    (await blobFromCanvas(canvas, 'image/jpeg', 0.78));
  canvas.width = 0;
  canvas.height = 0;
  return blob ? URL.createObjectURL(blob) : undefined;
}

/**
 * Generates a <= 96px thumbnail Blob URL from an already browser-renderable
 * display URL (e.g. PNG compatibility preview URL of QOI/TIFF/JXL/HEIC assets).
 */
export async function generateThumbnailFromDisplayUrl(
  displayUrl: string,
  maxEdge = DEFAULT_THUMB_MAX_EDGE
): Promise<string | undefined> {
  if (
    !displayUrl ||
    isJsdom() ||
    typeof Image === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return undefined;
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('display url thumbnail decode failed'));
      el.src = displayUrl;
    });
    return await encodeScaledCanvasToBlobUrl(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      maxEdge
    );
  } catch {
    return undefined;
  }
}

/**
 * Generates a lightweight memory-only <= 96px thumbnail Blob URL so queue lists
 * and header switchers never decode full-resolution 4K textures into tiny 32px boxes.
 * Callers must revoke via revokeSafeObjectUrl().
 */
export async function generateThumbnailBlobUrl(
  bytes: Uint8Array,
  mimeType: string,
  maxEdge = DEFAULT_THUMB_MAX_EDGE
): Promise<string | undefined> {
  if (isJsdom() || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return undefined;
  }
  const lower = (mimeType || '').toLowerCase();
  if (!bytes.byteLength || lower === 'image/svg+xml') return undefined;

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: lower || 'image/png' });

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        return await encodeScaledCanvasToBlobUrl(bitmap, bitmap.width, bitmap.height, maxEdge);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to Image fallback
    }
  }

  if (typeof Image === 'undefined') return undefined;
  const tempUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('thumbnail decode failed'));
      el.src = tempUrl;
    });
    return await encodeScaledCanvasToBlobUrl(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      maxEdge
    );
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}
