export type UpscaleCategoryFilter = 'all' | 'photo' | 'anime' | 'sharp' | 'fast' | 'custom';

export type UpscaleOutputFormat = 'png' | 'webp' | 'jpg';

export interface UpscaleSettings {
  modelId: string;
  scale: 2 | 3 | 4;
  doubleUpscale: boolean;
  ttaMode: boolean;
  outputFormat: UpscaleOutputFormat;
  compression: number;
  tileSize: number;
  gpuId: string;
  customModelsDir: string;
}

export interface UpscaleActiveJob {
  jobId: string;
  mode: 'single' | 'batch';
  assetIds: string[];
  totalCount: number;
  progress: number;
  stage: string;
  startedAt: number;
}

export interface EngineInstallProgress {
  jobId: string;
  progress: number;
  stage: string;
}

export interface UpscaleOutputManifestItem {
  inputPath?: string;
  outputPath?: string;
  outputBytes?: number;
  width?: number;
  height?: number;
  error?: string;
}

export const DEFAULT_UPSCALE_SETTINGS: UpscaleSettings = {
  modelId: 'realesrgan-x4plus',
  scale: 4,
  doubleUpscale: false,
  ttaMode: false,
  outputFormat: 'png',
  compression: 92,
  tileSize: 0,
  gpuId: 'auto',
  customModelsDir: '',
};

export function computeEffectiveUpscaleFactor(scale: 2 | 3 | 4, doubleUpscale: boolean): number {
  const safeScale = scale === 2 || scale === 3 || scale === 4 ? scale : 4;
  return doubleUpscale ? safeScale * safeScale : safeScale;
}

export function computeUpscaleForecast(
  width: number,
  height: number,
  scale: 2 | 3 | 4,
  doubleUpscale: boolean
): { outWidth: number; outHeight: number; megapixels: number; vramRisk: 'safe' | 'warn' | 'high' } {
  const factor = computeEffectiveUpscaleFactor(scale, doubleUpscale);
  const outWidth = Math.max(0, Math.round(width * factor));
  const outHeight = Math.max(0, Math.round(height * factor));
  const megapixels = (outWidth * outHeight) / 1_000_000;
  const vramRisk = megapixels >= 96 ? 'high' : megapixels >= 48 ? 'warn' : 'safe';
  return { outWidth, outHeight, megapixels, vramRisk };
}
