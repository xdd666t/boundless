export type CompressEngineMode =
  | 'auto'
  | 'mozjpeg'
  | 'png-lossy'
  | 'png-lossless'
  | 'webp'
  | 'avif'
  | 'svgo';

export type EffectiveCompressEngine = Exclude<CompressEngineMode, 'auto'>;

export type CompressPresetId = 'high' | 'balanced' | 'extreme';

export interface CompressPresetOption {
  id: CompressPresetId;
  label: string;
  desc: string;
  quality: number;
  pngColors: number;
  oxipngLevel: number;
}

export const COMPRESS_PRESETS: readonly CompressPresetOption[] = [
  { id: 'high', label: '高保真', desc: 'Q90 · 256色 · Lv.2', quality: 90, pngColors: 256, oxipngLevel: 2 },
  { id: 'balanced', label: '均衡推荐', desc: 'Q80 · 128色 · Lv.2', quality: 80, pngColors: 128, oxipngLevel: 2 },
  { id: 'extreme', label: '极致瘦身', desc: 'Q62 · 64色 · Lv.3', quality: 62, pngColors: 64, oxipngLevel: 3 },
];

export interface CompressParams {
  engine: CompressEngineMode;
  quality: number;
  pngColors: number;
  pngDither: number;
  oxipngLevel: number;
  losslessLevel: number;
  progressive: boolean;
  chromaSubsample: boolean;
  stripExif: boolean;
  webpMethod: number;
  avifSpeed: number;
}

export const DEFAULT_COMPRESS_PARAMS: CompressParams = {
  engine: 'auto',
  quality: 80,
  pngColors: 128,
  pngDither: 0.85,
  oxipngLevel: 2,
  losslessLevel: 2,
  progressive: true,
  chromaSubsample: true,
  stripExif: true,
  webpMethod: 4,
  avifSpeed: 6,
};

export interface CompressRunResult {
  bytes: Uint8Array;
  blobUrl: string;
  mimeType: string;
  format: string;
  width: number;
  height: number;
  size: number;
  durationMs: number;
  engineLabel: string;
  ssim?: number;
  psnr?: number;
  diffRatio?: number;
  heatmapUrl?: string;
  targetReached?: boolean;
  targetIterations?: number;
  resolvedQuality?: number;
  keptOriginal?: boolean;
  rawEncodedSize?: number;
}

export type ArenaEngineId =
  | 'mozjpeg'
  | 'png-lossy'
  | 'png-lossless'
  | 'webp'
  | 'webp-lossless'
  | 'avif';

export interface ArenaCandidateResult {
  engine: ArenaEngineId;
  label: string;
  format: string;
  lossless?: boolean;
  result: CompressRunResult | null;
  savedPercent: number;
  isWinner: boolean;
  error?: string;
}

export type SsimRatingTone = 'emerald' | 'sky' | 'amber' | 'rose';

export interface SsimQualityRating {
  label: string;
  tone: SsimRatingTone;
}

export interface TargetKbValidation {
  valid: boolean;
  value: number | null;
  error?: string;
}
