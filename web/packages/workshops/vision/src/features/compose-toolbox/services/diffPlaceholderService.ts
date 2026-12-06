import type { ImageAsset } from '../../../business';
import {
  computeImageQualityMetricsAsync,
  createImageDataCompat,
  decodeImageToImageData,
  encodeImageData,
} from '../../../shared/wasm';
import type {
  DualImageDiffResult,
  PlaceholderConfig,
  PlaceholderDimensionValidation,
} from '../types';

export const PLACEHOLDER_MIN_DIM = 16;
export const PLACEHOLDER_MAX_DIM = 4096;

export function validatePlaceholderDimension(
  draft: string,
  fieldLabel: string
): PlaceholderDimensionValidation {
  const trimmed = draft.trim();
  if (!trimmed) {
    return { valid: false, value: 0, error: `请输入${fieldLabel}（${PLACEHOLDER_MIN_DIM}–${PLACEHOLDER_MAX_DIM} px）` };
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return { valid: false, value: 0, error: `${fieldLabel}需为整数像素值` };
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < PLACEHOLDER_MIN_DIM || num > PLACEHOLDER_MAX_DIM) {
    return {
      valid: false,
      value: num,
      error: `${fieldLabel}需在 ${PLACEHOLDER_MIN_DIM}–${PLACEHOLDER_MAX_DIM} px 之间`,
    };
  }
  return { valid: true, value: num, error: null };
}

function toBlobUrl(bytes: Uint8Array, mimeType: string): string {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return URL.createObjectURL(new Blob([copy.buffer], { type: mimeType }));
}

function padRgbaToSize(src: ImageData, width: number, height: number): Uint8ClampedArray {
  if (src.width === width && src.height === height) return src.data;
  const out = new Uint8ClampedArray(width * height * 4);
  const copyRowBytes = Math.min(src.width, width) * 4;
  const copyRows = Math.min(src.height, height);
  for (let y = 0; y < copyRows; y += 1) {
    out.set(src.data.subarray(y * src.width * 4, y * src.width * 4 + copyRowBytes), y * width * 4);
  }
  return out;
}

export async function computeDualImageDiff(
  assetA: ImageAsset,
  assetB: ImageAsset,
  threshold = 0.1
): Promise<DualImageDiffResult> {
  const [decA, decB] = await Promise.all([
    decodeImageToImageData(assetA.originalBytes, assetA.format, assetA.mimeType),
    decodeImageToImageData(assetB.originalBytes, assetB.format, assetB.mimeType),
  ]);
  const width = Math.max(decA.width, decB.width);
  const height = Math.max(decA.height, decB.height);
  const bufA = padRgbaToSize(decA.imageData, width, height);
  const bufB = padRgbaToSize(decB.imageData, width, height);
  const metrics = await computeImageQualityMetricsAsync({
    original: createImageDataCompat(bufA, width, height),
    processed: createImageDataCompat(bufB, width, height),
    includeDiffImage: true,
    threshold: Math.max(0, Math.min(1, threshold)),
    diffColor: [239, 68, 68],
  });
  const totalPixels = width * height;
  const diffRatio = totalPixels > 0 ? metrics.diffPixels / totalPixels : 0;
  let heatmapBytes = metrics.heatmapPngBytes;
  if (!heatmapBytes) {
    const diffData = metrics.diffImageData ?? createImageDataCompat(new Uint8ClampedArray(width * height * 4), width, height);
    heatmapBytes = (
      await encodeImageData(diffData, { format: 'png', pngLossy: false, oxipngLevel: 1 })
    ).bytes;
  }
  return {
    width,
    height,
    diffPixels: metrics.diffPixels,
    totalPixels,
    diffRatio,
    heatmapBytes,
    heatmapUrl: toBlobUrl(heatmapBytes, 'image/png'),
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = Number.parseInt(full, 16);
  return Number.isNaN(n) ? [226, 232, 240] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function buildFallbackPlaceholderData(cfg: PlaceholderConfig, w: number, h: number): ImageData {
  const c1 = hexToRgb(cfg.bgColor);
  const c2 = hexToRgb(cfg.bgColorEnd);
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const t = cfg.pattern === 'gradient' ? (x + y) / Math.max(1, w + h - 2) : 0;
      const gridLine = cfg.pattern === 'grid' && (x % 32 === 0 || y % 32 === 0);
      const idx = (y * w + x) * 4;
      buf[idx] = Math.round(gridLine ? c1[0] * 0.85 : c1[0] + (c2[0] - c1[0]) * t);
      buf[idx + 1] = Math.round(gridLine ? c1[1] * 0.85 : c1[1] + (c2[1] - c1[1]) * t);
      buf[idx + 2] = Math.round(gridLine ? c1[2] * 0.85 : c1[2] + (c2[2] - c1[2]) * t);
      buf[idx + 3] = 255;
    }
  }
  return createImageDataCompat(buf, w, h);
}

export function renderPlaceholderToCanvas(
  ctx: CanvasRenderingContext2D,
  cfg: PlaceholderConfig,
  drawWidth: number,
  drawHeight: number
): void {
  const w = Math.max(PLACEHOLDER_MIN_DIM, Math.min(PLACEHOLDER_MAX_DIM, Math.round(cfg.width)));
  const h = Math.max(PLACEHOLDER_MIN_DIM, Math.min(PLACEHOLDER_MAX_DIM, Math.round(cfg.height)));
  const label = cfg.label.trim() || `${w} × ${h}`;

  if (cfg.pattern === 'gradient') {
    const g = ctx.createLinearGradient(0, 0, drawWidth, drawHeight);
    g.addColorStop(0, cfg.bgColor);
    g.addColorStop(1, cfg.bgColorEnd);
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = cfg.bgColor;
  }
  ctx.fillRect(0, 0, drawWidth, drawHeight);

  if (cfg.pattern === 'grid') {
    const scaleX = drawWidth / Math.max(1, w);
    const scaleY = drawHeight / Math.max(1, h);
    const stepX = Math.max(8, 32 * scaleX);
    const stepY = Math.max(8, 32 * scaleY);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    for (let x = 0; x < drawWidth; x += stepX) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, drawHeight);
      ctx.stroke();
    }
    for (let y = 0; y < drawHeight; y += stepY) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(drawWidth, y);
      ctx.stroke();
    }
  }
  const fontScale = drawWidth / Math.max(1, w);
  const rawFont = Math.max(14, Math.min(72, Math.round(Math.min(w, h) * 0.14)));
  const fontSize = Math.max(10, Math.round(rawFont * fontScale));
  ctx.fillStyle = cfg.textColor;
  ctx.font = `700 ${fontSize}px Inter, "PingFang SC", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, drawWidth / 2, drawHeight / 2);
}

export async function generatePlaceholderPng(
  cfg: PlaceholderConfig
): Promise<{ bytes: Uint8Array; blobUrl: string; width: number; height: number }> {
  const w = Math.max(PLACEHOLDER_MIN_DIM, Math.min(PLACEHOLDER_MAX_DIM, Math.round(cfg.width)));
  const h = Math.max(PLACEHOLDER_MIN_DIM, Math.min(PLACEHOLDER_MAX_DIM, Math.round(cfg.height)));
  let imageData: ImageData | null = null;

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      renderPlaceholderToCanvas(ctx, { ...cfg, width: w, height: h }, w, h);
      imageData = ctx.getImageData(0, 0, w, h);
    }
  }

  const encoded = await encodeImageData(
    imageData ?? buildFallbackPlaceholderData(cfg, w, h),
    { format: 'png', pngLossy: false, oxipngLevel: 2 }
  );
  return { bytes: encoded.bytes, blobUrl: toBlobUrl(encoded.bytes, 'image/png'), width: w, height: h };
}
