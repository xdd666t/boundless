import type { CodecFormat } from '../../shared/wasm';

export type FormatFactoryTab = 'convert' | 'icons' | 'pdf-base64';

export type ConvertTargetFormat = CodecFormat;

export interface BatchConvertOptions {
  targetFormat: ConvertTargetFormat;
  quality: number;
  backgroundColor: string;
  svgScale: number;
  lossless: boolean;
}

export const DEFAULT_CONVERT_OPTIONS: BatchConvertOptions = {
  targetFormat: 'webp',
  quality: 84,
  backgroundColor: '#ffffff',
  svgScale: 2,
  lossless: false,
};

export const ICON_KIT_ALL_SIZES = [16, 32, 48, 64, 128, 180, 192, 256, 512] as const;

export type IconFitMode = 'contain' | 'cover';

export interface IconKitBuildOptions {
  fitMode?: IconFitMode;
  backgroundColor?: string;
  paddingPercent?: number;
}

export const DEFAULT_ICON_KIT_OPTIONS: Required<IconKitBuildOptions> = {
  fitMode: 'contain',
  backgroundColor: 'transparent',
  paddingPercent: 8,
};

export const NON_BROWSER_PREVIEW_FORMATS = new Set(['jxl', 'tiff', 'tif', 'qoi', 'heic', 'heif']);

export type PdfPagePreset = 'fit' | 'a4' | 'letter';

export interface PdfBuildOptions {
  pagePreset: PdfPagePreset;
  marginPt: number;
  quality: number;
}

export const DEFAULT_PDF_OPTIONS: PdfBuildOptions = {
  pagePreset: 'a4',
  marginPt: 24,
  quality: 85,
};
