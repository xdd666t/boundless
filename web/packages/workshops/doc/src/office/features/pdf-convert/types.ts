import type { OfficeFileItem } from '../../business';

export type ConvertTarget = 'word' | 'ppt' | 'text' | 'images';

export type WordConvertMode = 'editable' | 'visual';

export type PptAspectMode = '16x9' | 'auto';

export type PptScalePreset = 1.5 | 2;

export interface StructuredBlock {
  kind: 'heading1' | 'heading2' | 'paragraph';
  text: string;
}

export interface PageStructuredContent {
  pageNum: number;
  blocks: StructuredBlock[];
  plainText: string;
}

export interface ExtractedImageItem {
  id: string;
  pageNum: number;
  width: number;
  height: number;
  previewUrl: string;
  file: OfficeFileItem;
}

export interface ConvertProgress {
  current: number;
  total: number;
  stage: string;
}

export interface PdfConvertLoadError {
  code: 'encrypted' | 'corrupted' | 'unknown';
  message: string;
}

export interface ScanDetectionSummary {
  totalPages: number;
  emptyTextPages: number;
  effectiveTextPages: number;
  isLikelyScanned: boolean;
}
