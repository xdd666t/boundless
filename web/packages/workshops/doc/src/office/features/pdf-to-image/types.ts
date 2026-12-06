import type { OfficeFileItem } from '../../business';

export type ImageExportFormat = 'png' | 'jpeg' | 'webp';
export type DpiPreset = 72 | 144 | 216 | 300;
export type ExportMode = 'per-page' | 'long-image' | 'extract-images';
export type LongImageBackground = '#f1f5f9' | '#ffffff' | 'transparent';

export interface PageThumbnailItem {
  pageNumber: number;
  thumbUrl: string;
  widthPt: number;
  heightPt: number;
}

export interface PdfLoadErrorInfo {
  code: 'password' | 'corrupt' | 'unknown';
  message: string;
}

export interface PdfToImageOptions {
  selectedPages: number[];
  format: ImageExportFormat;
  dpi: DpiPreset;
  quality: number;
  mode: ExportMode;
  longBg: LongImageBackground;
  longGapPx: number;
}

export interface RenderedImageResult {
  file: OfficeFileItem;
  previewUrl: string;
  width: number;
  height: number;
  label: string;
}

export interface PdfToImageExportOutcome {
  results: RenderedImageResult[];
  autoSegmented: boolean;
  segmentCount: number;
  emptyExtract?: boolean;
}
