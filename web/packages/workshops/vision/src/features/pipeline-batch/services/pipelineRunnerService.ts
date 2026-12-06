import { zipSync } from 'fflate';
import { dedupeExportFileNames, type ColorPreset, type ImageAsset, type PipelineStep } from '../../../business';
import { extractErrorMessage } from '../../../shared/utils';
import {
  applyColorAdjustmentsAsync,
  autoTrimImageDataAsync,
  ConcurrentTaskPool,
  decodeImageToImageData,
  encodeImageData,
  imageDataToCanvas,
  packZipAsync,
  padImageDataAsync,
  resizeImageData,
  type EncodeImageOptions,
} from '../../../shared/wasm';
import {
  FILM_STYLE_PRESETS,
  normalizeColorAdjustments,
} from '../../../shared/webgl';
import type { PipelineItemResult } from '../types';
import {
  clampPipelineDimension,
  clampPipelineNumber,
  inferPipelineStepType,
  renderBatchFileName,
  resolveEffectiveColorPresetId,
} from './renameAndRecipeService';

export function createPipelineBlobUrl(bytes: Uint8Array, mimeType: string): string {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return URL.createObjectURL(new Blob([copy.buffer], { type: mimeType }));
}

export function revokePipelineBlobUrl(url: string | null | undefined): void {
  if (!url || !url.startsWith('blob:')) return;
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore invalid url
    }
  }
}

async function applyResizeStep(
  img: ImageData,
  params: Record<string, string | number | boolean>,
  signal?: AbortSignal
): Promise<ImageData> {
  const mode = String(params.mode || 'max-width');
  const reqW = clampPipelineDimension(params.width ?? params.maxWidth, 1920);
  const reqH = clampPipelineDimension(params.height ?? params.maxHeight, 1080);
  const onlyShrink = params.onlyShrink !== false;
  let tw = img.width;
  let th = img.height;

  if (mode === 'max-width') {
    if (!onlyShrink || img.width > reqW) {
      tw = reqW;
      th = Math.max(1, Math.round((img.height * reqW) / Math.max(1, img.width)));
    }
  } else if (mode === 'max-height') {
    if (!onlyShrink || img.height > reqH) {
      th = reqH;
      tw = Math.max(1, Math.round((img.width * reqH) / Math.max(1, img.height)));
    }
  } else {
    if (!onlyShrink || img.width > reqW || img.height > reqH) {
      tw = reqW;
      th = reqH;
    }
  }

  tw = clampPipelineDimension(tw, img.width);
  th = clampPipelineDimension(th, img.height);
  if (tw === img.width && th === img.height) return img;
  const resizeOpts = { width: tw, height: th, method: 'lanczos3' as const, linearRGB: true };
  return signal ? resizeImageData(img, resizeOpts, signal) : resizeImageData(img, resizeOpts);
}

async function applyPadStep(
  img: ImageData,
  params: Record<string, string | number | boolean>,
  signal?: AbortSignal
): Promise<ImageData> {
  const ratioKey = String(params.ratio || '1:1');
  const bg = String(params.backgroundColor || '#ffffff');
  const ratioMap: Record<string, number> = { '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9, '3:4': 3 / 4 };
  const targetRatio = ratioMap[ratioKey] ?? 1;
  let targetWidth = img.width;
  let targetHeight = img.height;
  if (img.width / Math.max(1, img.height) < targetRatio) {
    targetWidth = Math.max(img.width, Math.round(img.height * targetRatio));
  } else {
    targetHeight = Math.max(img.height, Math.round(img.width / targetRatio));
  }
  return padImageDataAsync(img, { targetWidth, targetHeight, backgroundColor: bg }, signal);
}

async function applyColorPresetStep(
  img: ImageData,
  params: Record<string, string | number | boolean>,
  customPresets: readonly ColorPreset[],
  signal?: AbortSignal
): Promise<ImageData> {
  const presetId = resolveEffectiveColorPresetId(params.presetId, customPresets);
  const builtIn = FILM_STYLE_PRESETS.find((p) => p.id === presetId);
  const custom = customPresets.find((p) => p.id === presetId);
  const raw = builtIn?.adjustments ?? custom?.params;
  if (!raw) return img;
  const { imageData } = await applyColorAdjustmentsAsync(img, normalizeColorAdjustments(raw), { signal });
  return imageData;
}

function applyWatermarkStep(
  img: ImageData,
  params: Record<string, string | number | boolean>
): ImageData {
  const text = String(params.text || '').trim();
  if (!text || typeof document === 'undefined') return img;
  try {
    const canvas = imageDataToCanvas(img);
    const ctx = canvas.getContext('2d');
    if (!ctx) return img;
    const mode = String(params.mode || 'corner');
    const fontSize = Math.round(clampPipelineNumber(params.fontSize, 12, 64, 28));
    const opacity = clampPipelineNumber(params.opacity, 0.05, 1, 0.6);
    const color = String(params.color || '#ffffff');
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.fillStyle = color;
    ctx.font = `700 ${fontSize}px Inter, "PingFang SC", "Microsoft YaHei", sans-serif`;
    if (mode === 'tiled') {
      const angle = (clampPipelineNumber(params.angle, -90, 90, -24) * Math.PI) / 180;
      const baseSpacing = Math.max(110, fontSize * 5);
      const measuredW = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : text.length * fontSize;
      const stepX = Math.max(baseSpacing, Math.ceil(measuredW + 40));
      const stepY = baseSpacing;
      const diag = Math.hypot(canvas.width, canvas.height);
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(angle);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let y = -diag; y <= diag; y += stepY) {
        for (let x = -diag; x <= diag; x += stepX) ctx.fillText(text, x, y);
      }
    } else {
      const pos = String(params.position || 'bottom-right');
      const margin = Math.max(16, Math.round(fontSize * 0.8));
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 4;
      ctx.textAlign = pos.includes('left') ? 'left' : pos.includes('center') ? 'center' : 'right';
      ctx.textBaseline = pos.includes('top') ? 'top' : 'bottom';
      const x = pos.includes('left') ? margin : pos.includes('center') ? canvas.width / 2 : canvas.width - margin;
      const y = pos.includes('top') ? margin : canvas.height - margin;
      ctx.fillText(text, x, y);
    }
    ctx.restore();
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return img;
  }
}

function buildFinalEncodeOptions(
  sourceFormat: string,
  step: PipelineStep | undefined
): EncodeImageOptions {
  const requested = String(step?.params.format || 'keep').toLowerCase();
  const quality = Math.max(10, Math.min(100, Number(step?.params.quality ?? 82)));
  const srcFmt = sourceFormat.toLowerCase();
  const resolved =
    requested === 'keep'
      ? srcFmt === 'jpg' || srcFmt === 'jpeg'
        ? 'jpg'
        : srcFmt === 'webp'
          ? 'webp'
          : srcFmt === 'avif'
            ? 'avif'
            : 'png'
      : requested;

  if (resolved === 'jpg' || resolved === 'jpeg') {
    return { format: 'jpg', quality, progressive: true, chromaSubsample: true, trellisMultipass: true };
  }
  if (resolved === 'webp') {
    return { format: 'webp', quality, webpMethod: 4, alphaQuality: Math.min(100, quality + 10) };
  }
  if (resolved === 'avif') {
    return { format: 'avif', quality, avifSpeed: 6 };
  }
  if (resolved === 'png-lossy') {
    return { format: 'png', quality, pngLossy: true, pngColors: 256, pngDither: 0.75, oxipngLevel: 2 };
  }
  return { format: 'png', pngLossy: false, oxipngLevel: 2 };
}

async function applyPixelStep(
  current: ImageData,
  step: PipelineStep,
  colorPresets: readonly ColorPreset[],
  signal?: AbortSignal
): Promise<ImageData> {
  const kind = inferPipelineStepType(step);
  if (kind === 'auto-trim') {
    const mode = step.params.mode === 'transparent' ? 'transparent' : step.params.mode === 'auto' ? 'auto' : 'white';
    return (
      await autoTrimImageDataAsync(
        current,
        { mode, tolerance: Number(step.params.tolerance ?? 14), padding: Number(step.params.padding ?? 0) },
        signal
      )
    ).imageData;
  }
  if (kind === 'resize') return applyResizeStep(current, step.params, signal);
  if (kind === 'pad') return applyPadStep(current, step.params, signal);
  if (kind === 'color-preset') return applyColorPresetStep(current, step.params, colorPresets, signal);
  if (kind === 'watermark') return applyWatermarkStep(current, step.params);
  return current;
}

export async function executePipelineForAsset(
  asset: ImageAsset,
  steps: readonly PipelineStep[],
  opts: { renamePattern: string; index: number; colorPresets: readonly ColorPreset[]; signal?: AbortSignal }
): Promise<PipelineItemResult> {
  const start = performance.now();
  const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType, 1, opts.signal);
  let current = decoded.imageData;
  let encodeStep: PipelineStep | undefined;

  for (const step of steps) {
    if (!step.enabled) continue;
    if (inferPipelineStepType(step) === 'compress-convert') encodeStep = step;
    else current = await applyPixelStep(current, step, opts.colorPresets, opts.signal);
  }

  const encoded = await encodeImageData(current, buildFinalEncodeOptions(asset.format, encodeStep), opts.signal);
  const outputName = renderBatchFileName(opts.renamePattern, {
    originalName: asset.name,
    index: opts.index,
    width: encoded.width,
    height: encoded.height,
    ext: encoded.format,
  });

  return {
    assetId: asset.id, assetName: asset.name, originalUrl: asset.originalUrl,
    originalFormat: asset.format, originalWidth: asset.width || decoded.width,
    originalHeight: asset.height || decoded.height, originalSize: asset.originalSize,
    outputName, outputFormat: encoded.format, outputMimeType: encoded.mimeType,
    outputWidth: encoded.width, outputHeight: encoded.height,
    outputSize: encoded.bytes.byteLength, outputBytes: encoded.bytes,
    outputBlobUrl: createPipelineBlobUrl(encoded.bytes, encoded.mimeType),
    durationMs: Math.max(1, Math.round(performance.now() - start)),
    status: 'done',
  };
}

function makeNonSuccessItem(
  asset: ImageAsset,
  status: 'cancelled' | 'error',
  error?: string
): PipelineItemResult {
  return {
    assetId: asset.id, assetName: asset.name, originalUrl: asset.originalUrl,
    originalFormat: asset.format, originalWidth: asset.width, originalHeight: asset.height,
    originalSize: asset.originalSize, outputName: asset.name, outputFormat: asset.format,
    outputMimeType: asset.mimeType, outputWidth: asset.width, outputHeight: asset.height,
    outputSize: 0, outputBytes: null, outputBlobUrl: '', durationMs: 0, status, error,
  };
}

export async function runPipelineBatch(
  assets: readonly ImageAsset[],
  steps: readonly PipelineStep[],
  opts: {
    renamePattern: string;
    concurrency: number;
    colorPresets: readonly ColorPreset[];
    signal?: AbortSignal;
    onItemUpdate?: (item: PipelineItemResult) => void;
  }
): Promise<PipelineItemResult[]> {
  const pool = new ConcurrentTaskPool({ concurrency: opts.concurrency });
  const indexed = assets.map((asset, idx) => ({ asset, index: idx + 1 }));
  const settled = await pool.runBatch(indexed, async ({ asset, index }) => {
    if (opts.signal?.aborted) {
      const item = makeNonSuccessItem(asset, 'cancelled');
      opts.onItemUpdate?.(item);
      return item;
    }
    try {
      const res = await executePipelineForAsset(asset, steps, {
        renamePattern: opts.renamePattern,
        index,
        colorPresets: opts.colorPresets,
        signal: opts.signal,
      });
      opts.onItemUpdate?.(res);
      return res;
    } catch (err) {
      if (opts.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        const item = makeNonSuccessItem(asset, 'cancelled');
        opts.onItemUpdate?.(item);
        return item;
      }
      const item = makeNonSuccessItem(asset, 'error', extractErrorMessage(err, '流水线执行失败'));
      opts.onItemUpdate?.(item);
      return item;
    }
  });
  return settled.map((s) => s.result!).filter(Boolean);
}

export function buildPipelineExportFiles(
  results: readonly PipelineItemResult[]
): Array<{ fileName: string; content: Uint8Array }> {
  const raw = results
    .filter((r): r is PipelineItemResult & { outputBytes: Uint8Array } => r.status === 'done' && Boolean(r.outputBytes))
    .map((r) => ({ fileName: r.outputName, content: r.outputBytes }));
  return dedupeExportFileNames(raw);
}

export function buildPipelineZipBytes(results: readonly PipelineItemResult[]): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  for (const item of buildPipelineExportFiles(results)) {
    files[item.fileName] = item.content;
  }
  return zipSync(files, { level: 6 });
}

export async function buildPipelineZipBytesAsync(results: readonly PipelineItemResult[]): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  for (const item of buildPipelineExportFiles(results)) {
    files[item.fileName] = item.content;
  }
  return packZipAsync(files, 6);
}
