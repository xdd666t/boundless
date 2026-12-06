import { ADAPTIVE_BG_ID, MOCKUP_BACKGROUNDS, type MockupConfig } from '../types';

export interface AdaptiveMockupPalette {
  primaryStops: [string, string];
  complementStops: [string, string];
  recommendedFrameTheme: 'light' | 'dark';
  edgeLuminance: number;
}

export interface MockupResolvedAppearance {
  stops: readonly [string, string];
  angleDeg: number;
  resolvedTheme: 'light' | 'dark';
  barFill: string;
  barBorder: string;
  pillFill: string;
  textFill: string;
  frameBaseFill: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h * 360, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const lig = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function sampleEdgeAndDominantStats(imageData: ImageData) {
  const { width, height, data } = imageData;
  const edgeMarginX = Math.max(1, Math.floor(width * 0.15));
  const edgeMarginY = Math.max(1, Math.floor(height * 0.15));
  let edgeLumSum = 0;
  let edgeCount = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let weightSum = 0;

  for (let y = 0; y < height; y += 1) {
    const isEdgeY = y < edgeMarginY || y >= height - edgeMarginY;
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      if (data[idx + 3] < 32) continue;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const isEdge = isEdgeY || x < edgeMarginX || x >= width - edgeMarginX;
      if (isEdge) {
        edgeLumSum += lum;
        edgeCount += 1;
      }
      const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
      const weight = 0.25 + chroma * 2.4 + (isEdge ? 0.35 : 0);
      rSum += r * weight;
      gSum += g * weight;
      bSum += b * weight;
      weightSum += weight;
    }
  }
  return { edgeLumSum, edgeCount, rSum, gSum, bSum, weightSum };
}

/**
 * 从 32×32（或任意尺寸）采样图像中提取边缘平均亮度与和谐双套智能渐变，并推荐浅/深窗体主题。
 */
export function extractAdaptiveMockupPalette(imageData: ImageData): AdaptiveMockupPalette {
  const s = sampleEdgeAndDominantStats(imageData);
  if (s.weightSum <= 0) {
    return {
      primaryStops: ['#6366f1', '#06b6d4'],
      complementStops: ['#ec4899', '#f59e0b'],
      recommendedFrameTheme: 'dark',
      edgeLuminance: 60,
    };
  }
  const edgeLuminance = s.edgeCount > 0 ? s.edgeLumSum / s.edgeCount : 128;
  const recommendedFrameTheme: 'light' | 'dark' = edgeLuminance >= 145 ? 'light' : 'dark';
  const [h, sat, lig] = rgbToHsl(s.rSum / s.weightSum, s.gSum / s.weightSum, s.bSum / s.weightSum);

  if (sat < 0.09) {
    const primaryStops: [string, string] =
      recommendedFrameTheme === 'light' ? ['#dbeafe', '#e2e8f0'] : ['#1e293b', '#475569'];
    const complementStops: [string, string] =
      recommendedFrameTheme === 'light' ? ['#fde68a', '#fbcfe8'] : ['#312e81', '#0f766e'];
    return { primaryStops, complementStops, recommendedFrameTheme, edgeLuminance };
  }

  const baseSat = clamp(sat * 0.92 + 0.14, 0.38, 0.78);
  const baseLig = recommendedFrameTheme === 'light' ? clamp(lig * 0.5 + 0.38, 0.56, 0.78) : clamp(lig * 0.45 + 0.2, 0.28, 0.52);
  const primaryStops: [string, string] = [
    hslToHex(h - 8, baseSat, baseLig),
    hslToHex(h + 28, clamp(baseSat + 0.06, 0.4, 0.84), clamp(baseLig + 0.08, 0.34, 0.84)),
  ];
  const complementStops: [string, string] = [
    hslToHex(h + 150, clamp(baseSat * 0.88, 0.36, 0.74), clamp(baseLig + 0.02, 0.32, 0.78)),
    hslToHex(h + 196, clamp(baseSat * 0.95, 0.4, 0.8), clamp(baseLig + 0.1, 0.36, 0.84)),
  ];
  return { primaryStops, complementStops, recommendedFrameTheme, edgeLuminance };
}

export function sampleImageToSmallImageData(
  img: HTMLImageElement,
  size = 32
): ImageData | null {
  if (typeof document === 'undefined' || !img.naturalWidth || !img.naturalHeight) return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size);
}

/**
 * 将 CSS linear-gradient 风格角度（0deg=向上，90deg=向右，135deg=向右下）
 * 统一转换为 Konva 与 Canvas 2D 通用的精确起止坐标点。
 */
export function computeLinearGradientPoints(
  width: number,
  height: number,
  angleDeg: number
): { x0: number; y0: number; x1: number; y1: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const halfLen = (Math.abs(width * cos) + Math.abs(height * sin)) / 2;
  const cx = width / 2;
  const cy = height / 2;
  return {
    x0: cx - cos * halfLen,
    y0: cy - sin * halfLen,
    x1: cx + cos * halfLen,
    y1: cy + sin * halfLen,
  };
}

export function resolveMockupAppearance(
  mockup: MockupConfig,
  recommendedTheme: 'light' | 'dark' = 'dark'
): MockupResolvedAppearance {
  const preset = MOCKUP_BACKGROUNDS.find((b) => b.id === mockup.backgroundId) ?? MOCKUP_BACKGROUNDS[0];
  const useCustom = mockup.backgroundId === ADAPTIVE_BG_ID && mockup.customGradient;
  const stops: readonly [string, string] = useCustom ? mockup.customGradient! : preset.stops;
  const angleDeg = useCustom ? 135 : preset.angleDeg;
  const themeSetting = mockup.frameTheme ?? 'auto';
  const resolvedTheme: 'light' | 'dark' = themeSetting === 'auto' ? recommendedTheme : themeSetting;

  if (resolvedTheme === 'light') {
    return {
      stops,
      angleDeg,
      resolvedTheme,
      barFill: '#f8fafc',
      barBorder: 'rgba(15, 23, 42, 0.08)',
      pillFill: 'rgba(15, 23, 42, 0.06)',
      textFill: 'rgba(15, 23, 42, 0.78)',
      frameBaseFill: '#f8fafc',
    };
  }
  return {
    stops,
    angleDeg,
    resolvedTheme,
    barFill: '#1e293b',
    barBorder: 'rgba(255, 255, 255, 0.08)',
    pillFill: 'rgba(255, 255, 255, 0.12)',
    textFill: 'rgba(226, 232, 240, 0.88)',
    frameBaseFill: '#0f172a',
  };
}
