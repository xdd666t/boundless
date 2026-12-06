export type ToolboxTabId =
  | 'collage'
  | 'slice'
  | 'gif'
  | 'exif'
  | 'palette-qr'
  | 'diff-placeholder';

export type CollageMode = 'vertical' | 'horizontal' | 'grid';

export interface CollageConfig {
  mode: CollageMode;
  columns: number;
  gap: number;
  padding: number;
  borderRadius: number;
  backgroundColor: string;
  targetEdge: number;
}

export interface CollagePlacement {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CollageLayoutResult {
  totalWidth: number;
  totalHeight: number;
  placements: CollagePlacement[];
}

export interface SliceRect {
  row: number;
  col: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SquareCropBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  cellSize: number;
}

export interface DecodedGifFrame {
  index: number;
  delayMs: number;
  width: number;
  height: number;
  imageData: ImageData;
  previewUrl: string;
}

export type GifFitMode = 'contain' | 'cover';
export type GifFrameKeepStride = 1 | 2 | 3;

export interface GifEncodeOptions {
  speedMultiplier?: number;
  reverse?: boolean;
  maxColors?: number;
  repeat?: number;
  defaultDelayMs?: number;
  backgroundColor?: string;
}

export interface GifComposeOptions {
  targetWidth: number;
  fps: number;
  maxColors: number;
  repeat: number;
  fitMode?: GifFitMode;
  backgroundColor?: string;
}

export interface ExifReport {
  hasExif: boolean;
  camera: string;
  lens: string;
  focalLength: string;
  aperture: string;
  shutter: string;
  iso: string;
  dateTime: string;
  colorSpace: string;
  orientation: string;
  gps: { latitude: number; longitude: number; label: string } | null;
  tagCount: number;
}

export interface PaletteColorItem {
  hex: string;
  rgb: string;
  hsl: string;
  percent: number;
  r: number;
  g: number;
  b: number;
}

export type PaletteCopyFormat = 'hex' | 'rgb' | 'hsl';

export type QrErrorLevel = 'L' | 'M' | 'Q' | 'H';

export interface QrGenerateOptions {
  text: string;
  size: number;
  fgColor: string;
  bgColor: string;
  errorCorrectionLevel: QrErrorLevel;
  logoImage?: HTMLImageElement | null;
}

export type UiDiffViewMode = 'heatmap' | 'overlay' | 'split';

export interface DualImageDiffResult {
  width: number;
  height: number;
  diffPixels: number;
  totalPixels: number;
  diffRatio: number;
  heatmapBytes: Uint8Array;
  heatmapUrl: string;
}

export type PlaceholderPattern = 'solid' | 'gradient' | 'grid';

export interface PlaceholderConfig {
  width: number;
  height: number;
  pattern: PlaceholderPattern;
  bgColor: string;
  bgColorEnd: string;
  textColor: string;
  label: string;
}

export interface PlaceholderDimensionValidation {
  valid: boolean;
  value: number;
  error: string | null;
}
