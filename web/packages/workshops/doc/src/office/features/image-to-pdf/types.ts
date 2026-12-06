import type { OfficeFileItem } from '../../business';

export type ImageToPdfMode = 'general' | 'id-card';
export type PageSizePreset = 'a4' | 'a3' | 'fit';
export type PageOrientation = 'auto' | 'portrait' | 'landscape';
export type MarginPreset = 'none' | 'narrow' | 'standard';
export type IdCardSizeMode = 'standard-1to1' | 'enlarged-125';

export interface StagedImageItem {
  id: string;
  file: OfficeFileItem;
  previewUrl: string;
  rotation: 0 | 90 | 180 | 270;
  width?: number;
  height?: number;
}

export interface GeneralPdfBuildOptions {
  pageSize: PageSizePreset;
  orientation: PageOrientation;
  margin: MarginPreset;
}

export interface IdCardOptions {
  sizeMode: IdCardSizeMode;
  grayscaleCopy: boolean;
}

export const DEFAULT_ID_CARD_OPTIONS: IdCardOptions = {
  sizeMode: 'standard-1to1',
  grayscaleCopy: false,
};

export interface IdCardWatermarkConfig {
  enabled: boolean;
  text: string;
  opacity: number;
  angleDeg: number;
  fontSize: number;
  color: string;
}

export const DEFAULT_ID_WATERMARK: IdCardWatermarkConfig = {
  enabled: true,
  text: '仅供办理 XX 业务使用，他用无效',
  opacity: 0.2,
  angleDeg: -28,
  fontSize: 22,
  color: '#475569',
};
