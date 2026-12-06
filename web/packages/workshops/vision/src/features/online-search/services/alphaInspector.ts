import type { AlphaInspectionResult } from '../types';

const MAX_SCAN_EDGE = 256;

interface CornerBounds {
  x0: number;
  y0: number;
  w: number;
  h: number;
}

function getCornerPatches(width: number, height: number, ratio: number, maxBox: number): CornerBounds[] {
  const bw = Math.min(maxBox, Math.max(4, Math.floor(width * ratio)));
  const bh = Math.min(maxBox, Math.max(4, Math.floor(height * ratio)));
  return [
    { x0: 0, y0: 0, w: bw, h: bh },
    { x0: Math.max(0, width - bw), y0: 0, w: bw, h: bh },
    { x0: 0, y0: Math.max(0, height - bh), w: bw, h: bh },
    { x0: Math.max(0, width - bw), y0: Math.max(0, height - bh), w: bw, h: bh },
  ];
}

function measureTransparentRatio(rgba: Uint8ClampedArray, totalPixels: number): number {
  let transparent = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 250) transparent += 1;
  }
  return totalPixels > 0 ? transparent / totalPixels : 0;
}

function isSolidWhiteCorners(rgba: Uint8ClampedArray, width: number, height: number): boolean {
  const patches = getCornerPatches(width, height, 0.08, 16);
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  let nearWhiteCount = 0;

  for (const box of patches) {
    for (let y = box.y0; y < box.y0 + box.h; y += 1) {
      for (let x = box.x0; x < box.x0 + box.w; x += 1) {
        const idx = (y * width + x) * 4;
        const r = rgba[idx];
        const g = rgba[idx + 1];
        const b = rgba[idx + 2];
        rSum += r;
        gSum += g;
        bSum += b;
        count += 1;
        if (r >= 238 && g >= 238 && b >= 238) nearWhiteCount += 1;
      }
    }
  }
  if (count === 0) return false;
  return (
    rSum / count >= 242 &&
    gSum / count >= 242 &&
    bSum / count >= 242 &&
    nearWhiteCount / count >= 0.9
  );
}

function classifyCheckerPixel(rgba: Uint8ClampedArray, width: number, x: number, y: number): number {
  const idx = (y * width + x) * 4;
  const r = rgba[idx];
  const g = rgba[idx + 1];
  const b = rgba[idx + 2];
  if (Math.max(r, g, b) - Math.min(r, g, b) > 16) return 0;
  const lum = (r + g + b) / 3;
  if (lum >= 224) return 2;
  if (lum >= 160 && lum <= 220) return 1;
  return 0;
}

function isPatchFakeCheckerboard(
  rgba: Uint8ClampedArray,
  width: number,
  box: CornerBounds
): boolean {
  let total = 0;
  let neutral = 0;
  let lightSum = 0;
  let lightCount = 0;
  let graySum = 0;
  let grayCount = 0;
  let hTrans = 0;
  let vTrans = 0;

  for (let y = box.y0; y < box.y0 + box.h; y += 1) {
    for (let x = box.x0; x < box.x0 + box.w; x += 1) {
      total += 1;
      const cls = classifyCheckerPixel(rgba, width, x, y);
      const idx = (y * width + x) * 4;
      const lum = (rgba[idx] + rgba[idx + 1] + rgba[idx + 2]) / 3;
      if (Math.max(rgba[idx], rgba[idx + 1], rgba[idx + 2]) - Math.min(rgba[idx], rgba[idx + 1], rgba[idx + 2]) <= 16) {
        neutral += 1;
      }
      if (cls === 2) { lightSum += lum; lightCount += 1; }
      else if (cls === 1) { graySum += lum; grayCount += 1; }
      if (x > box.x0 && cls > 0) {
        const prev = classifyCheckerPixel(rgba, width, x - 1, y);
        if (prev > 0 && prev !== cls) hTrans += 1;
      }
      if (y > box.y0 && cls > 0) {
        const prev = classifyCheckerPixel(rgba, width, x, y - 1);
        if (prev > 0 && prev !== cls) vTrans += 1;
      }
    }
  }
  if (total === 0 || neutral / total < 0.82) return false;
  if (lightCount / total < 0.22 || grayCount / total < 0.22) return false;
  return lightSum / lightCount - graySum / grayCount >= 18 && hTrans >= 2 && vTrans >= 2;
}

export function inspectImageDataAlpha(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): AlphaInspectionResult {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsed = () =>
    Math.max(0, Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt) * 100) / 100);

  const totalPixels = Math.max(0, width * height);
  if (totalPixels === 0 || rgba.length < totalPixels * 4) {
    return { verdict: 'opaque', transparentPercent: 0, durationMs: elapsed() };
  }

  const ratio = measureTransparentRatio(rgba, totalPixels);
  if (ratio >= 0.01) {
    return {
      verdict: 'true-alpha',
      transparentPercent: Math.max(1, Math.round(ratio * 100)),
      durationMs: elapsed(),
    };
  }

  if (isSolidWhiteCorners(rgba, width, height)) {
    return { verdict: 'solid-white-bg', transparentPercent: 0, durationMs: elapsed() };
  }

  const checkerPatches = getCornerPatches(width, height, 0.16, 32);
  let checkerHits = 0;
  for (const box of checkerPatches) {
    if (isPatchFakeCheckerboard(rgba, width, box)) checkerHits += 1;
  }
  if (checkerHits >= 2) {
    return { verdict: 'fake-checkerboard', transparentPercent: 0, durationMs: elapsed() };
  }

  return { verdict: 'opaque', transparentPercent: 0, durationMs: elapsed() };
}

function loadBitmapOrImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Image decode failed for alpha inspection'));
    };
    img.src = url;
  });
}

export async function inspectImageBytesAlpha(
  bytes: Uint8Array,
  mimeType: string
): Promise<AlphaInspectionResult> {
  if (mimeType.includes('svg')) {
    return { verdict: 'true-alpha', transparentPercent: 50, durationMs: 0.2 };
  }
  if (typeof document === 'undefined') {
    return { verdict: 'opaque', transparentPercent: 0, durationMs: 0 };
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const img = await loadBitmapOrImage(new Blob([copy.buffer], { type: mimeType }));
  const natW = img.naturalWidth || img.width || 1;
  const natH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, MAX_SCAN_EDGE / Math.max(natW, natH));
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { verdict: 'opaque', transparentPercent: 0, durationMs: 0 };
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  return inspectImageDataAlpha(imageData.data, w, h);
}
