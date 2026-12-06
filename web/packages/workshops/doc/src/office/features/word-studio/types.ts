import type { OfficeFileItem } from '../../business';

export type WordStudioTab = 'preview' | 'md-to-word' | 'merge' | 'media';

export type WordStylePreset = 'modern' | 'official' | 'academic';

export type WordTextExportKind = 'markdown' | 'html' | 'text';

export interface WordMediaAsset {
  id: string;
  name: string;
  extension: string;
  previewUrl: string;
  file: OfficeFileItem;
}

export interface WordConvertedTexts {
  cleanHtml: string;
  markdown: string;
  plainText: string;
}

export interface SkippedWordFile {
  fileName: string;
  reason: string;
}

export interface WordMergeOutcome {
  file: OfficeFileItem;
  mergedCount: number;
  skippedFiles: SkippedWordFile[];
}
