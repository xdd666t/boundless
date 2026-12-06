import type { ImageAsset } from '../../../business';
import {
  applyColorAdjustmentsAsync,
  createImageDataCompat,
  decodeImageToImageData,
  encodeImageData,
  generateColorPresetThumbsAsync,
  imageDataToCanvas,
} from '../../../shared/wasm';
import {
  applyColorAdjustmentsCpu,
  normalizeColorAdjustments,
  type ColorAdjustments,
  type FilmStylePreset,
} from '../../../shared/webgl';
import type { ColorRetouchExportResult } from '../types';

function toBlobUrl(bytes: Uint8Array, mimeType: string): string {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return URL.createObjectURL(new Blob([copy.buffer], { type: mimeType }));
}

export function revokeRetouchBlobUrl(url: string | null | undefined): void {
  if (!url || !url.startsWith('blob:')) return;
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

export function downscaleImageDataNearest(source: ImageData, maxEdge: number): ImageData {
  const longest = Math.max(source.width, source.height);
  if (longest <= maxEdge) return source;
  const scale = maxEdge / longest;
  const tw = Math.max(1, Math.round(source.width * scale));
  const th = Math.max(1, Math.round(source.height * scale));
  if (typeof document !== 'undefined') {
    try {
      const srcCanvas = imageDataToCanvas(source);
      const dst = document.createElement('canvas');
      dst.width = tw;
      dst.height = th;
      const ctx = dst.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(srcCanvas, 0, 0, tw, th);
        return ctx.getImageData(0, 0, tw, th);
      }
    } catch {
      // Fallback to software sampling
    }
  }
  const out = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y += 1) {
    const sy = Math.min(source.height - 1, Math.floor((y * source.height) / th));
    for (let x = 0; x < tw; x += 1) {
      const sx = Math.min(source.width - 1, Math.floor((x * source.width) / tw));
      const si = (sy * source.width + sx) * 4;
      const di = (y * tw + x) * 4;
      out[di] = source.data[si];
      out[di + 1] = source.data[si + 1];
      out[di + 2] = source.data[si + 2];
      out[di + 3] = source.data[si + 3];
    }
  }
  return createImageDataCompat(out, tw, th);
}

export async function decodeAssetForRetouch(asset: ImageAsset): Promise<{
  full: ImageData;
  preview: ImageData;
  thumb: ImageData;
}> {
  const decoded = await decodeImageToImageData(
    asset.originalBytes,
    asset.format,
    asset.mimeType
  );
  const preview = downscaleImageDataNearest(decoded.imageData, 1440);
  const thumb = downscaleImageDataNearest(preview, 112);
  return { full: decoded.imageData, preview, thumb };
}

export function generatePresetThumbnails(
  thumbSource: ImageData,
  presets: readonly FilmStylePreset[]
): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const map: Record<string, string> = {};
  const canvas = document.createElement('canvas');
  canvas.width = thumbSource.width;
  canvas.height = thumbSource.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return map;

  for (const preset of presets) {
    const adjusted = applyColorAdjustmentsCpu(
      thumbSource,
      normalizeColorAdjustments(preset.adjustments)
    );
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.putImageData(adjusted, 0, 0);
    map[preset.id] = canvas.toDataURL('image/png');
  }
  return map;
}

export async function generatePresetThumbnailsAsync(
  thumbSource: ImageData,
  presets: readonly FilmStylePreset[],
  signal?: AbortSignal
): Promise<Record<string, string>> {
  if (typeof document === 'undefined') return {};
  const computed = await generateColorPresetThumbsAsync(
    thumbSource,
    presets.map((p) => ({ id: p.id, adjustments: normalizeColorAdjustments(p.adjustments) })),
    signal
  );
  const map: Record<string, string> = {};
  const canvas = document.createElement('canvas');
  canvas.width = thumbSource.width;
  canvas.height = thumbSource.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return map;
  for (const item of computed) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.putImageData(item.imageData, 0, 0);
    map[item.id] = canvas.toDataURL('image/png');
  }
  return map;
}

export async function exportRetouchedImage(
  sourceData: ImageData,
  adjustments: ColorAdjustments,
  signal?: AbortSignal
): Promise<ColorRetouchExportResult> {
  const start = performance.now();
  const { imageData: adjusted } = await applyColorAdjustmentsAsync(sourceData, adjustments, { signal });
  const encoded = await encodeImageData(
    adjusted,
    { format: 'png', pngLossy: false, oxipngLevel: 2 },
    signal
  );
  return {
    bytes: encoded.bytes,
    blobUrl: toBlobUrl(encoded.bytes, encoded.mimeType),
    mimeType: encoded.mimeType,
    format: encoded.format,
    width: encoded.width,
    height: encoded.height,
    durationMs: Math.max(1, Math.round(performance.now() - start)),
  };
}
