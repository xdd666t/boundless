import type { OfficeFileItem } from '../../business';

export type PptStudioTab = 'compress' | 'extract' | 'images-to-ppt';

export type PptCompressLevel = 'light' | 'balanced' | 'extreme';

export type PptLayoutPreset = '16x9' | '4x3';

export type PptImageFitMode = 'contain' | 'cover';

export type PptNotesViewMode = 'notes-only' | 'full' | 'outline-only';

export interface PptMediaEntry {
  path: string;
  name: string;
  extension: string;
  kind: 'image' | 'audio' | 'video' | 'other';
  size: number;
  previewUrl: string | null;
  file: OfficeFileItem;
}

export interface PptSlideTextSummary {
  slideNumber: number;
  slideText: string;
  speakerNotes: string;
}

export interface PptSizeBreakdown {
  totalBytes: number;
  imageBytes: number;
  avBytes: number;
  otherBytes: number;
}

export interface PptScanReport {
  slideCount: number;
  mediaEntries: PptMediaEntry[];
  slides: PptSlideTextSummary[];
  notesMarkdown: string;
  sizeBreakdown: PptSizeBreakdown;
}

export interface PptCompressOutcome {
  outputFile: OfficeFileItem;
  beforeBytes: number;
  afterBytes: number;
  compressedImages: number;
  keptOriginalImages: number;
  convertedPngToJpg: number;
  preventedInflation: boolean;
}

export interface StagedPptImage {
  uid: string;
  file: OfficeFileItem;
  previewUrl: string;
}

export const PPT_COMPRESS_PRESETS: Record<
  PptCompressLevel,
  { label: string; desc: string; maxDim: number; quality: number }
> = {
  light: { label: '轻度保真', desc: '最长边 1920px · 85% 画质，投影无损观感', maxDim: 1920, quality: 0.85 },
  balanced: { label: '均衡推荐', desc: '最长边 1600px · 75% 画质，大幅瘦身兼顾清晰', maxDim: 1600, quality: 0.75 },
  extreme: { label: '极限瘦身', desc: '最长边 1280px · 60% 画质，适合微信/邮件秒发', maxDim: 1280, quality: 0.6 },
};
