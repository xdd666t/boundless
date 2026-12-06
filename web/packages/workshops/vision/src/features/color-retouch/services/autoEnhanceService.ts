import {
  DEFAULT_COLOR_ADJUSTMENTS,
  normalizeColorAdjustments,
  type ColorAdjustments,
} from '../../../shared/webgl';

interface ImageToneStats {
  validPixels: number;
  lumaBins: Uint32Array;
  meanR: number;
  meanG: number;
  meanB: number;
  meanLuma: number;
  meanSat: number;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

function collectToneStats(imageData: ImageData): ImageToneStats {
  const { data } = imageData;
  const lumaBins = new Uint32Array(256);
  let validPixels = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumLuma = 0;
  let sumSat = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 16) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const luma = Math.min(255, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b));
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    lumaBins[luma] += 1;
    sumR += r;
    sumG += g;
    sumB += b;
    sumLuma += luma;
    sumSat += maxC > 0 ? (maxC - minC) / maxC : 0;
    validPixels += 1;
  }

  if (validPixels === 0) {
    return { validPixels: 0, lumaBins, meanR: 0, meanG: 0, meanB: 0, meanLuma: 0, meanSat: 0 };
  }
  return {
    validPixels,
    lumaBins,
    meanR: sumR / validPixels,
    meanG: sumG / validPixels,
    meanB: sumB / validPixels,
    meanLuma: sumLuma / validPixels / 255,
    meanSat: sumSat / validPixels,
  };
}

function findPercentileLuma(bins: Uint32Array, total: number, quantile: number): number {
  const target = Math.max(1, Math.floor(total * quantile));
  let acc = 0;
  for (let bin = 0; bin < 256; bin += 1) {
    acc += bins[bin];
    if (acc >= target) return bin / 255;
  }
  return 1;
}

function computeWhiteBalance(stats: ImageToneStats): { temperature: number; tint: number } {
  const avg = (stats.meanR + stats.meanG + stats.meanB) / 3;
  if (avg < 12) return { temperature: 0, tint: 0 };
  const denom = Math.max(24, avg);
  const tempDiff = (stats.meanB - stats.meanR) / denom;
  const tintDiff = (stats.meanG - (stats.meanR + stats.meanB) * 0.5) / denom;
  const temperature = Math.abs(tempDiff) < 0.04 ? 0 : clampInt(tempDiff * 36, -18, 18);
  const tint = Math.abs(tintDiff) < 0.04 ? 0 : clampInt(tintDiff * 30, -14, 14);
  return { temperature, tint };
}

/**
 * 本地智能光影与灰世界白平衡分析（零网络、纯像素统计）。
 * 输出克制自然的推荐参数：曝光严格限幅 ±20，对比/高光/阴影/色温/自然饱和度温和校正。
 */
export function computeAutoEnhanceAdjustments(imageData: ImageData): ColorAdjustments {
  const stats = collectToneStats(imageData);
  if (stats.validPixels === 0) return { ...DEFAULT_COLOR_ADJUSTMENTS };

  const p2 = findPercentileLuma(stats.lumaBins, stats.validPixels, 0.02);
  const p98 = findPercentileLuma(stats.lumaBins, stats.validPixels, 0.98);
  const spread = p98 - p2;

  const rawExposure = (0.48 - stats.meanLuma) * 52;
  const exposure = Math.abs(rawExposure) < 2 ? 0 : clampInt(rawExposure, -20, 20);

  let contrast = 0;
  if (spread < 0.72) contrast = clampInt((0.78 - spread) * 40, 0, 22);
  else if (spread > 0.95 && p2 < 0.03 && p98 > 0.97) contrast = -6;

  let highlights = 0;
  if (p98 > 0.9) highlights = clampInt(-((p98 - 0.86) * 140), -24, -6);
  else if (p98 < 0.72) highlights = clampInt((0.76 - p98) * 32, 4, 10);

  let shadows = 0;
  if (p2 < 0.15 && stats.meanLuma < 0.44) shadows = clampInt((0.46 - stats.meanLuma) * 60, 8, 28);
  else if (p2 > 0.18 && stats.meanLuma > 0.48) shadows = clampInt(-((p2 - 0.14) * 52), -14, -4);

  const { temperature, tint } = computeWhiteBalance(stats);
  let vibrance = 0;
  if (stats.meanSat < 0.36) vibrance = clampInt((0.42 - stats.meanSat) * 46, 4, 20);
  else if (stats.meanSat > 0.7) vibrance = -4;

  return normalizeColorAdjustments({
    ...DEFAULT_COLOR_ADJUSTMENTS,
    exposure,
    contrast,
    highlights,
    shadows,
    temperature,
    tint,
    vibrance,
  });
}

/**
 * 按 0–100 百分比强度对基准调色预设进行线性插值缩放。
 */
export function scaleColorAdjustments(
  base: ColorAdjustments,
  intensityPercent: number
): ColorAdjustments {
  const ratio = Math.min(100, Math.max(0, intensityPercent)) / 100;
  if (ratio <= 0) return { ...DEFAULT_COLOR_ADJUSTMENTS };
  if (ratio >= 1) return normalizeColorAdjustments(base);
  const scale = (v: number) => Math.round(v * ratio);
  return normalizeColorAdjustments({
    exposure: scale(base.exposure),
    brightness: scale(base.brightness),
    contrast: scale(base.contrast),
    highlights: scale(base.highlights),
    shadows: scale(base.shadows),
    temperature: scale(base.temperature),
    tint: scale(base.tint),
    vibrance: scale(base.vibrance),
    saturation: scale(base.saturation),
    sharpen: scale(base.sharpen),
    vignette: scale(base.vignette),
    grain: scale(base.grain),
    grayscale: scale(base.grayscale),
    invert: scale(base.invert),
  });
}
