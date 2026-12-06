export interface RgbHistogramData {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  /** Peak excluding bin 0 and bin 255 extremes (fallback to full max if interior is empty) */
  displayMaxCount: number;
  maxCount: number;
  pixelCount: number;
}

export function normalizeHistogramPeak(
  r: Uint32Array,
  g: Uint32Array,
  b: Uint32Array,
  luma: Uint32Array
): number {
  let interiorMax = 0;
  for (let bin = 1; bin <= 254; bin += 1) {
    const peak = Math.max(r[bin], g[bin], b[bin], luma[bin]);
    if (peak > interiorMax) interiorMax = peak;
  }
  if (interiorMax > 0) return interiorMax;

  let fullMax = 1;
  for (const bin of [0, 255]) {
    const peak = Math.max(r[bin], g[bin], b[bin], luma[bin]);
    if (peak > fullMax) fullMax = peak;
  }
  return fullMax;
}

export function computeRgbHistogram(imageData: ImageData): RgbHistogramData {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);
  const { data } = imageData;
  let pixelCount = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const rv = data[i];
    const gv = data[i + 1];
    const bv = data[i + 2];
    const lv = Math.min(255, Math.round(0.2126 * rv + 0.7152 * gv + 0.0722 * bv));
    r[rv] += 1;
    g[gv] += 1;
    b[bv] += 1;
    luma[lv] += 1;
    pixelCount += 1;
  }

  let maxCount = 1;
  for (let bin = 0; bin < 256; bin += 1) {
    const peak = Math.max(r[bin], g[bin], b[bin], luma[bin]);
    if (peak > maxCount) maxCount = peak;
  }

  const displayMaxCount = normalizeHistogramPeak(r, g, b, luma);
  return { r, g, b, luma, displayMaxCount, maxCount, pixelCount };
}
