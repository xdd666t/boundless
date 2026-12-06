import {
  DEFAULT_ENABLED_LAYERS,
  DEFAULT_HEADER_FOOTER_CONFIG,
  DEFAULT_STAMP_CONFIG,
  DEFAULT_WATERMARK_CONFIG,
  type EnabledLayersMap,
  type HeaderFooterConfig,
  type HeaderFooterPosition,
  type PageScopeMode,
  type StampConfig,
  type StampScopeMode,
  type StampTabMode,
  type WatermarkConfig,
} from '../types';

export interface WatermarkStampPersistedPrefs extends Record<string, unknown> {
  activeTab: StampTabMode;
  layerWatermark: boolean;
  layerHeaderFooter: boolean;
  layerStamp: boolean;
  wmText: string;
  wmLayout: 'tile' | 'center';
  wmFontSize: number;
  wmColor: string;
  wmOpacity: number;
  wmAngleDeg: number;
  wmGapPx: number;
  wmScope: PageScopeMode;
  hfPosition: HeaderFooterPosition;
  hfTemplate: string;
  hfStartNumber: number;
  hfSkipPages: number;
  hfFontSize: number;
  hfColor: string;
  hfMarginPt: number;
  stampScope: StampScopeMode;
  stampOpacity: number;
  stampPlacementMode: 'single' | 'straddle';
  stampWidthPt: number;
  stampRemoveWhiteBg: boolean;
  stampWhiteThreshold: number;
}

export const DEFAULT_WATERMARK_STAMP_PREFS: WatermarkStampPersistedPrefs = {
  activeTab: 'watermark',
  layerWatermark: DEFAULT_ENABLED_LAYERS.watermark,
  layerHeaderFooter: DEFAULT_ENABLED_LAYERS['header-footer'],
  layerStamp: DEFAULT_ENABLED_LAYERS.stamp,
  wmText: DEFAULT_WATERMARK_CONFIG.text,
  wmLayout: DEFAULT_WATERMARK_CONFIG.layout,
  wmFontSize: DEFAULT_WATERMARK_CONFIG.fontSize,
  wmColor: DEFAULT_WATERMARK_CONFIG.color,
  wmOpacity: DEFAULT_WATERMARK_CONFIG.opacity,
  wmAngleDeg: DEFAULT_WATERMARK_CONFIG.angleDeg,
  wmGapPx: DEFAULT_WATERMARK_CONFIG.gapPx,
  wmScope: DEFAULT_WATERMARK_CONFIG.scope,
  hfPosition: DEFAULT_HEADER_FOOTER_CONFIG.position,
  hfTemplate: DEFAULT_HEADER_FOOTER_CONFIG.template,
  hfStartNumber: DEFAULT_HEADER_FOOTER_CONFIG.startNumber,
  hfSkipPages: DEFAULT_HEADER_FOOTER_CONFIG.skipPages,
  hfFontSize: DEFAULT_HEADER_FOOTER_CONFIG.fontSize,
  hfColor: DEFAULT_HEADER_FOOTER_CONFIG.color,
  hfMarginPt: DEFAULT_HEADER_FOOTER_CONFIG.marginPt,
  stampScope: DEFAULT_STAMP_CONFIG.scope,
  stampOpacity: DEFAULT_STAMP_CONFIG.opacity,
  stampPlacementMode: DEFAULT_STAMP_CONFIG.placementMode,
  stampWidthPt: DEFAULT_STAMP_CONFIG.widthPt,
  stampRemoveWhiteBg: DEFAULT_STAMP_CONFIG.removeWhiteBg,
  stampWhiteThreshold: DEFAULT_STAMP_CONFIG.whiteThreshold,
};

const VALID_TABS: readonly StampTabMode[] = ['watermark', 'header-footer', 'stamp'];
const VALID_WM_SCOPES: readonly PageScopeMode[] = ['all', 'first', 'range'];
const VALID_HF_POS: readonly HeaderFooterPosition[] = [
  'top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right',
];
const VALID_STAMP_SCOPES: readonly StampScopeMode[] = ['current', 'last', 'all', 'first', 'custom', 'range'];
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function clamp(raw: unknown, min: number, max: number, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : fallback;
}

function safeStr(raw: unknown, maxLen: number, fallback: string): string {
  return typeof raw === 'string' && raw.length <= maxLen && !/data:image\//i.test(raw) ? raw : fallback;
}

function safeColor(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw) ? raw : fallback;
}

export function sanitizeWatermarkStampPrefs(
  raw: Record<string, unknown>,
  d: WatermarkStampPersistedPrefs
): WatermarkStampPersistedPrefs {
  return {
    activeTab: VALID_TABS.includes(raw.activeTab as StampTabMode) ? (raw.activeTab as StampTabMode) : d.activeTab,
    layerWatermark: typeof raw.layerWatermark === 'boolean' ? raw.layerWatermark : d.layerWatermark,
    layerHeaderFooter: typeof raw.layerHeaderFooter === 'boolean' ? raw.layerHeaderFooter : d.layerHeaderFooter,
    layerStamp: typeof raw.layerStamp === 'boolean' ? raw.layerStamp : d.layerStamp,
    wmText: safeStr(raw.wmText, 120, d.wmText),
    wmLayout: raw.wmLayout === 'tile' || raw.wmLayout === 'center' ? raw.wmLayout : d.wmLayout,
    wmFontSize: Math.round(clamp(raw.wmFontSize, 10, 96, d.wmFontSize)),
    wmColor: safeColor(raw.wmColor, d.wmColor),
    wmOpacity: clamp(raw.wmOpacity, 0.05, 1, d.wmOpacity),
    wmAngleDeg: Math.round(clamp(raw.wmAngleDeg, -90, 90, d.wmAngleDeg)),
    wmGapPx: Math.round(clamp(raw.wmGapPx, 60, 420, d.wmGapPx)),
    wmScope: VALID_WM_SCOPES.includes(raw.wmScope as PageScopeMode) ? (raw.wmScope as PageScopeMode) : d.wmScope,
    hfPosition: VALID_HF_POS.includes(raw.hfPosition as HeaderFooterPosition) ? (raw.hfPosition as HeaderFooterPosition) : d.hfPosition,
    hfTemplate: safeStr(raw.hfTemplate, 120, d.hfTemplate),
    hfStartNumber: Math.round(clamp(raw.hfStartNumber, 1, 9999, d.hfStartNumber)),
    hfSkipPages: Math.round(clamp(raw.hfSkipPages, 0, 99, d.hfSkipPages)),
    hfFontSize: Math.round(clamp(raw.hfFontSize, 7, 32, d.hfFontSize)),
    hfColor: safeColor(raw.hfColor, d.hfColor),
    hfMarginPt: Math.round(clamp(raw.hfMarginPt, 8, 96, d.hfMarginPt)),
    stampScope: VALID_STAMP_SCOPES.includes(raw.stampScope as StampScopeMode) ? (raw.stampScope as StampScopeMode) : d.stampScope,
    stampOpacity: clamp(raw.stampOpacity, 0.2, 1, d.stampOpacity),
    stampPlacementMode: raw.stampPlacementMode === 'single' || raw.stampPlacementMode === 'straddle' ? raw.stampPlacementMode : d.stampPlacementMode,
    stampWidthPt: Math.round(clamp(raw.stampWidthPt, 50, 220, d.stampWidthPt)),
    stampRemoveWhiteBg: typeof raw.stampRemoveWhiteBg === 'boolean' ? raw.stampRemoveWhiteBg : d.stampRemoveWhiteBg,
    stampWhiteThreshold: Math.round(clamp(raw.stampWhiteThreshold, 160, 248, d.stampWhiteThreshold)),
  };
}

export function extractWatermarkPatch(next: WatermarkConfig): Partial<WatermarkStampPersistedPrefs> {
  return {
    wmText: next.text,
    wmLayout: next.layout,
    wmFontSize: next.fontSize,
    wmColor: next.color,
    wmOpacity: next.opacity,
    wmAngleDeg: next.angleDeg,
    wmGapPx: next.gapPx,
    wmScope: next.scope,
  };
}

export function extractHeaderFooterPatch(next: HeaderFooterConfig): Partial<WatermarkStampPersistedPrefs> {
  return {
    hfPosition: next.position,
    hfTemplate: next.template,
    hfStartNumber: next.startNumber,
    hfSkipPages: next.skipPages,
    hfFontSize: next.fontSize,
    hfColor: next.color,
    hfMarginPt: next.marginPt,
  };
}

export function extractStampPatch(next: StampConfig): Partial<WatermarkStampPersistedPrefs> {
  return {
    stampScope: next.scope,
    stampOpacity: next.opacity,
    stampPlacementMode: next.placementMode,
    stampWidthPt: next.widthPt,
    stampRemoveWhiteBg: next.removeWhiteBg,
    stampWhiteThreshold: next.whiteThreshold,
  };
}

export function buildLayersMapFromPrefs(p: WatermarkStampPersistedPrefs): EnabledLayersMap {
  return {
    watermark: p.layerWatermark,
    'header-footer': p.layerHeaderFooter,
    stamp: p.layerStamp,
  };
}
