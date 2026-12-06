import type { ColorAdjustments } from './colorTypes';

function createImageDataLocal(
  data: Uint8ClampedArray,
  width: number,
  height: number
): ImageData {
  if (typeof ImageData === 'function') {
    const copy = new Uint8ClampedArray(data.byteLength);
    copy.set(data);
    return new ImageData(copy, width, height);
  }
  return { data, width, height, colorSpace: 'srgb' } as ImageData;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hashNoise(x: number, y: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function applyColorAndToneFinish(
  rIn: number,
  gIn: number,
  bIn: number,
  adj: ColorAdjustments
): [number, number, number] {
  const temp = (adj.temperature / 100) * 0.16;
  const tint = (adj.tint / 100) * 0.14;
  let r = rIn + temp + tint * 0.3;
  let g = gIn - tint * 0.6;
  let b = bIn - temp + tint * 0.3;

  const avg = (r + g + b) / 3;
  const mx = Math.max(r, g, b);
  const vibAmt = (adj.vibrance / 100) * (1 - Math.min(1, Math.abs(mx - avg) * 2.5));
  const satFactor = Math.max(0, 1 + adj.saturation / 100 + vibAmt);
  const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  r = gray + (r - gray) * satFactor;
  g = gray + (g - gray) * satFactor;
  b = gray + (b - gray) * satFactor;

  if (adj.grayscale > 0) {
    const gMix = adj.grayscale / 100;
    const bw = 0.299 * r + 0.587 * g + 0.114 * b;
    r += (bw - r) * gMix;
    g += (bw - g) * gMix;
    b += (bw - b) * gMix;
  }
  if (adj.invert > 0) {
    const iMix = adj.invert / 100;
    r += (1 - clamp01(r) - r) * iMix;
    g += (1 - clamp01(g) - g) * iMix;
    b += (1 - clamp01(b) - b) * iMix;
  }
  return [clamp01(r), clamp01(g), clamp01(b)];
}

function adjustSinglePixel(
  rIn: number,
  gIn: number,
  bIn: number,
  adj: ColorAdjustments
): [number, number, number] {
  const expMul = Math.pow(2, adj.exposure / 50);
  const cFactor = (100 + adj.contrast) / 100;
  let r = (rIn * expMul + adj.brightness / 200 - 0.5) * cFactor + 0.5;
  let g = (gIn * expMul + adj.brightness / 200 - 0.5) * cFactor + 0.5;
  let b = (bIn * expMul + adj.brightness / 200 - 0.5) * cFactor + 0.5;

  const lum = 0.2126 * clamp01(r) + 0.7152 * clamp01(g) + 0.0722 * clamp01(b);
  const shadowWeight = Math.pow(1 - lum, 2);
  const highlightWeight = Math.pow(lum, 2);
  const toneShift = (adj.shadows / 100) * 0.45 * shadowWeight + (adj.highlights / 100) * 0.45 * highlightWeight;
  return applyColorAndToneFinish(r + toneShift, g + toneShift, b + toneShift, adj);
}

function sampleSharpenDelta(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
  channel: number
): number {
  const idx = (y * w + x) * 4 + channel;
  const xl = Math.max(0, x - 1);
  const xr = Math.min(w - 1, x + 1);
  const yt = Math.max(0, y - 1);
  const yb = Math.min(h - 1, y + 1);
  const neighbors =
    src[(y * w + xl) * 4 + channel] +
    src[(y * w + xr) * 4 + channel] +
    src[(yt * w + x) * 4 + channel] +
    src[(yb * w + x) * 4 + channel];
  return (src[idx] * 4 - neighbors) / 255;
}

function applySpatialEffects(
  rgb: [number, number, number],
  coords: { x: number; y: number; dx: number; dy: number },
  vigAmt: number,
  grainAmt: number
): [number, number, number] {
  let [r, g, b] = rgb;
  if (vigAmt > 0) {
    const dist = Math.sqrt(coords.dx * coords.dx + coords.dy * coords.dy) * 1.4142;
    const falloff = Math.max(0, 1 - vigAmt * dist * dist * 0.92);
    r *= falloff;
    g *= falloff;
    b *= falloff;
  }
  if (grainAmt > 0) {
    const n = (hashNoise(coords.x, coords.y) - 0.5) * grainAmt;
    r = clamp01(r + n);
    g = clamp01(g + n);
    b = clamp01(b + n);
  }
  return [r, g, b];
}

export function applyColorAdjustmentsCpu(
  source: ImageData,
  adj: ColorAdjustments
): ImageData {
  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data.length);
  const sharpenAmt = (adj.sharpen / 100) * 0.85;
  const vigAmt = adj.vignette / 100;
  const grainAmt = (adj.grain / 100) * 0.14;

  for (let y = 0; y < height; y += 1) {
    const dy = height > 1 ? y / (height - 1) - 0.5 : 0;
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      let r = data[idx] / 255;
      let g = data[idx + 1] / 255;
      let b = data[idx + 2] / 255;
      if (sharpenAmt > 0) {
        r += sampleSharpenDelta(data, width, height, x, y, 0) * sharpenAmt;
        g += sampleSharpenDelta(data, width, height, x, y, 1) * sharpenAmt;
        b += sampleSharpenDelta(data, width, height, x, y, 2) * sharpenAmt;
      }
      const dx = width > 1 ? x / (width - 1) - 0.5 : 0;
      [r, g, b] = applySpatialEffects(adjustSinglePixel(r, g, b, adj), { x, y, dx, dy }, vigAmt, grainAmt);
      out[idx] = Math.round(clamp01(r) * 255);
      out[idx + 1] = Math.round(clamp01(g) * 255);
      out[idx + 2] = Math.round(clamp01(b) * 255);
      out[idx + 3] = data[idx + 3];
    }
  }
  return createImageDataLocal(out, width, height);
}
