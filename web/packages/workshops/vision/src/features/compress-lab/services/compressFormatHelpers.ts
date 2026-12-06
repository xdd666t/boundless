import type { ImageAsset } from '../../../business';
import type { EncodeImageOptions } from '../../../shared/wasm';
import {
  COMPRESS_PRESETS,
  type ArenaEngineId,
  type CompressEngineMode,
  type CompressParams,
  type CompressPresetId,
  type CompressRunResult,
  type EffectiveCompressEngine,
  type SsimQualityRating,
  type TargetKbValidation,
} from '../types';

export function createCompressObjectUrl(bytes: Uint8Array, mimeType: string): string {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return URL.createObjectURL(new Blob([copy.buffer], { type: mimeType }));
}

export function revokeCompressResultUrls(res: CompressRunResult | null | undefined): void {
  if (!res || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
  if (res.blobUrl?.startsWith('blob:')) URL.revokeObjectURL(res.blobUrl);
  if (res.heatmapUrl?.startsWith('blob:')) URL.revokeObjectURL(res.heatmapUrl);
}

export const MIN_TARGET_KB = 5;
export const MAX_TARGET_KB = 10240;
export const LIVE_PREVIEW_MAX_PIXELS = 12_000_000;

export function normalizeFormatKey(format: string): string {
  const lower = format.trim().toLowerCase().replace(/^\./, '');
  return lower === 'jpeg' ? 'jpg' : lower;
}

export function isSameImageFormat(sourceFormat: string, targetFormat: string): boolean {
  return normalizeFormatKey(sourceFormat) === normalizeFormatKey(targetFormat);
}

export function resolveEffectiveEngine(
  asset: ImageAsset,
  mode: CompressEngineMode
): EffectiveCompressEngine {
  const fmt = normalizeFormatKey(asset.format);
  if (mode === 'svgo' && fmt !== 'svg') return 'png-lossy';
  if (mode !== 'auto') return mode;
  if (fmt === 'svg') return 'svgo';
  if (fmt === 'jpg') return 'mozjpeg';
  if (fmt === 'webp') return 'webp';
  if (fmt === 'avif') return 'avif';
  return 'png-lossy';
}

export function buildEncodeOptions(
  engine: ArenaEngineId,
  params: CompressParams,
  qualityOverride?: number,
  fastPreview = false
): { encodeOpts: EncodeImageOptions; label: string } {
  const quality = qualityOverride ?? params.quality;
  if (engine === 'mozjpeg') {
    return {
      label: 'JPG 智能压缩',
      encodeOpts: { format: 'jpg', quality, progressive: params.progressive, chromaSubsample: params.chromaSubsample, trellisMultipass: !fastPreview },
    };
  }
  if (engine === 'png-lossy') {
    return {
      label: 'PNG 智能压缩',
      encodeOpts: {
        format: 'png',
        quality,
        pngLossy: true,
        pngColors: params.pngColors,
        pngDither: params.pngDither,
        pngQuantSpeed: fastPreview ? 6 : 4,
        oxipngLevel: fastPreview ? Math.min(params.oxipngLevel, 1) : params.oxipngLevel,
      },
    };
  }
  if (engine === 'png-lossless') {
    const level = params.losslessLevel ?? params.oxipngLevel;
    return { label: 'PNG 无损压缩', encodeOpts: { format: 'png', pngLossy: false, oxipngLevel: level } };
  }
  if (engine === 'webp-lossless') {
    return {
      label: 'WebP 无损压缩',
      encodeOpts: {
        format: 'webp',
        lossless: true,
        quality: 75,
        webpMethod: Math.min(params.webpMethod, 4),
        alphaQuality: 100,
      },
    };
  }
  if (engine === 'webp') {
    return {
      label: 'WebP 压缩',
      encodeOpts: {
        format: 'webp',
        quality,
        webpMethod: fastPreview ? Math.min(params.webpMethod, 2) : params.webpMethod,
        alphaQuality: Math.min(100, quality + 10),
      },
    };
  }
  return { label: 'AVIF 压缩', encodeOpts: { format: 'avif', quality, avifSpeed: params.avifSpeed } };
}

export function validateTargetKb(raw: string): TargetKbValidation {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return { valid: false, value: null, error: `请输入 ${MIN_TARGET_KB}–${MAX_TARGET_KB} KB` };
  }
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < MIN_TARGET_KB || num > MAX_TARGET_KB) {
    return { valid: false, value: null, error: `请输入 ${MIN_TARGET_KB}–${MAX_TARGET_KB} KB` };
  }
  return { valid: true, value: num };
}

export function getSsimQualityRating(ssim: number): SsimQualityRating {
  if (ssim >= 0.99) return { label: '视觉无损', tone: 'emerald' };
  if (ssim >= 0.97) return { label: '肉眼难辨', tone: 'sky' };
  if (ssim >= 0.94) return { label: '轻度有损', tone: 'amber' };
  return { label: '画质偏糊', tone: 'rose' };
}

export function canAutoLivePreview(
  asset: Pick<ImageAsset, 'width' | 'height'>,
  effectiveEngine: EffectiveCompressEngine,
  oxipngLevel: number
): boolean {
  if (asset.width * asset.height > LIVE_PREVIEW_MAX_PIXELS) return false;
  if (effectiveEngine === 'avif') return false;
  if (effectiveEngine === 'png-lossless' && oxipngLevel >= 4) return false;
  return true;
}

export function detectMatchingPreset(params: CompressParams): CompressPresetId | null {
  const found = COMPRESS_PRESETS.find(
    (p) =>
      p.quality === params.quality &&
      p.pngColors === params.pngColors &&
      p.oxipngLevel === params.oxipngLevel
  );
  return found?.id ?? null;
}
