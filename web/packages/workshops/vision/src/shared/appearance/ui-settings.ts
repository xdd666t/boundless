/**
 * UI typography and interface scale configuration & runtime DOM helpers.
 * Uses CSS root font-size (rem scaling) for UI scale and `--upm-font-scale`
 * CSS variable for independent text font size adjustment (Chromium 108+ safe).
 */

export const BASE_UI_FONT_SIZE = 12;

export const MIN_UI_FONT_SIZE = 12;
export const MAX_UI_FONT_SIZE = 20;
export const DEFAULT_UI_FONT_SIZE = 12;

export const MIN_UI_SCALE = 85;
export const MAX_UI_SCALE = 135;
export const DEFAULT_UI_SCALE = 100;

export const MIN_WINDOW_HEIGHT = 480;
export const MAX_WINDOW_HEIGHT = 960;
export const DEFAULT_WINDOW_HEIGHT = 700;

export const MIN_SIDEBAR_WIDTH = 168;
export const MAX_SIDEBAR_WIDTH = 280;
export const DEFAULT_SIDEBAR_WIDTH = 192;
export const NARROW_VIEWPORT_PX = 1040;

export const UI_FONT_SIZE_PRESETS = [
  { value: 12, label: '标准 12px' },
  { value: 13, label: '舒适 13px' },
  { value: 15, label: '大号 15px' },
  { value: 17, label: '特大 17px' },
] as const;

export const UI_SCALE_PRESETS = [
  { value: 90, label: '90%' },
  { value: 100, label: '100%' },
  { value: 110, label: '110%' },
  { value: 120, label: '120%' },
] as const;

export const WINDOW_HEIGHT_PRESETS = [
  { value: 560, label: '紧凑 560px' },
  { value: 700, label: '标准 700px' },
  { value: 800, label: '宽松 800px' },
  { value: 900, label: '大屏 900px' },
] as const;

export function normalizeUiFontSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_UI_FONT_SIZE;
  return Math.min(MAX_UI_FONT_SIZE, Math.max(MIN_UI_FONT_SIZE, Math.round(value)));
}

export function normalizeUiScale(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_UI_SCALE;
  return Math.min(MAX_UI_SCALE, Math.max(MIN_UI_SCALE, Math.round(value)));
}

export function normalizeWindowHeight(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_WINDOW_HEIGHT;
  return Math.min(MAX_WINDOW_HEIGHT, Math.max(MIN_WINDOW_HEIGHT, Math.round(value)));
}

export function normalizeSidebarWidth(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SIDEBAR_WIDTH;
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(value)));
}

export function applyUiSettings(uiFontSize?: unknown, uiScale?: unknown): void {
  if (typeof document === 'undefined') return;
  const resolvedFontSize = normalizeUiFontSize(uiFontSize);
  const resolvedUiScale = normalizeUiScale(uiScale);

  const rootFontSizePx = Number(((16 * resolvedUiScale) / 100).toFixed(3));
  const fontScale = Number((resolvedFontSize / BASE_UI_FONT_SIZE).toFixed(4));

  const root = document.documentElement;
  root.style.fontSize = `${rootFontSizePx}px`;
  root.style.setProperty('--upm-font-scale', String(fontScale));
  root.dataset.uiFontSize = String(resolvedFontSize);
  root.dataset.uiScale = String(resolvedUiScale);
}
