export type StampTabMode = 'watermark' | 'header-footer' | 'stamp';

export type PageScopeMode = 'all' | 'first' | 'range';

export type StampScopeMode = 'current' | 'last' | 'all' | 'first' | 'custom' | 'range';

export type EnabledLayersMap = Record<StampTabMode, boolean>;

export interface WatermarkConfig {
  kind: 'text' | 'image';
  text: string;
  imageDataUrl: string | null;
  layout: 'tile' | 'center';
  fontSize: number;
  imageScale: number;
  color: string;
  opacity: number;
  angleDeg: number;
  gapPx: number;
  scope: PageScopeMode;
  rangeText: string;
}

export type HeaderFooterPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface HeaderFooterConfig {
  position: HeaderFooterPosition;
  template: string;
  startNumber: number;
  skipPages: number;
  fontSize: number;
  color: string;
  marginPt: number;
}

export interface StampConfig {
  sourceKind: 'draw' | 'upload';
  rawDataUrl?: string | null;
  drawnDataUrl: string | null;
  uploadedDataUrl: string | null;
  removeWhiteBg: boolean;
  whiteThreshold: number;
  opacity: number;
  placementMode: 'single' | 'straddle';
  posXRatio: number;
  posYRatio: number;
  widthPt: number;
  scope: StampScopeMode;
  rangeText: string;
  straddleStartPage: number;
  straddleEndPage: number;
  straddleTopRatio: number;
}

export interface PdfPreviewSnapshot {
  imageUrl: string;
  pageNum: number;
  totalPages: number;
  widthPt: number;
  heightPt: number;
}

export interface SavedStampItem {
  id: string;
  label: string;
  dataUrl: string;
  createdAt: number;
  sizeBytes: number;
}

export const DEFAULT_ENABLED_LAYERS: EnabledLayersMap = {
  watermark: true,
  'header-footer': false,
  stamp: false,
};

export const DEFAULT_WATERMARK_CONFIG: WatermarkConfig = {
  kind: 'text',
  text: '内部机密 · 严禁外传',
  imageDataUrl: null,
  layout: 'tile',
  fontSize: 28,
  imageScale: 0.35,
  color: '#475569',
  opacity: 0.18,
  angleDeg: -30,
  gapPx: 190,
  scope: 'all',
  rangeText: '1',
};

export const DEFAULT_HEADER_FOOTER_CONFIG: HeaderFooterConfig = {
  position: 'bottom-center',
  template: '第 {n} 页 / 共 {total} 页',
  startNumber: 1,
  skipPages: 0,
  fontSize: 11,
  color: '#475569',
  marginPt: 26,
};

export const DEFAULT_STAMP_CONFIG: StampConfig = {
  sourceKind: 'draw',
  rawDataUrl: null,
  drawnDataUrl: null,
  uploadedDataUrl: null,
  removeWhiteBg: true,
  whiteThreshold: 228,
  opacity: 0.9,
  placementMode: 'single',
  posXRatio: 0.76,
  posYRatio: 0.8,
  widthPt: 115,
  scope: 'current',
  rangeText: '1',
  straddleStartPage: 1,
  straddleEndPage: 2,
  straddleTopRatio: 0.48,
};
