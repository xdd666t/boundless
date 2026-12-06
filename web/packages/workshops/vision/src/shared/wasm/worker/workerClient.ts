import type { ColorAdjustments } from '../../webgl/colorTypes';
import { applyColorAdjustmentsCpu } from '../../webgl/cpuColorPipeline';
import { computeRgbHistogram, type RgbHistogramData } from '../../webgl/histogram';
import type {
  AutoTrimOptions,
  EncodedImageResult,
  EncodeImageOptions,
  PadCanvasOptions,
  QualityMetricsResult,
  SvgOptimizeOptions,
  SvgOptimizeResult,
  TargetSizeSearchResult,
} from '../codecs/types';
import { computeImageQualityMetrics } from '../codecs/qualityMetrics';
import {
  applyShapeMaskToImageData,
  autoTrimImageData,
  padImageData,
  type CropMaskShape,
} from '../codecs/resizeImage';
import { optimizeSvgCode } from '../codecs/svgOptimize';
import { searchQualityForTargetSize } from '../codecs/targetSizeSearch';
import {
  decodeImageToImageData,
  flattenAlphaWithBackground,
  imageDataToPreviewPngBlob,
} from '../codecs/decodeImage';
import { encodeImageData } from '../codecs/encodeImage';
import {
  cloneToTransferableBytes,
  fromRawImageBuffer,
  toRawImageBuffer,
  type WorkerGifFrameInput,
} from './protocol';
import {
  createAbortError,
  isWebWorkerSupported,
  sharedComputePool,
} from './computeWorkerPool';
import { getWasmKeysForDecode, getWasmKeysForEncode } from './wasmModuleLoader';

export interface AsyncQualityMetricsOptions {
  original: ImageData;
  processedBytes?: Uint8Array;
  processedFormat?: string;
  processedMimeType?: string;
  processed?: ImageData;
  flattenOpaqueBg?: boolean;
  includeDiffImage?: boolean;
  threshold?: number;
  diffColor?: [number, number, number];
  signal?: AbortSignal;
}

export interface AsyncQualityMetricsOutput {
  ssim: number;
  psnr: number;
  diffPixels: number;
  diffRatio: number;
  diffImageData?: ImageData;
  heatmapPngBytes?: Uint8Array;
}

export async function computeImageQualityMetricsAsync(
  opts: AsyncQualityMetricsOptions
): Promise<AsyncQualityMetricsOutput> {
  if (opts.signal?.aborted) throw createAbortError();
  if (isWebWorkerSupported()) {
    const origRaw = toRawImageBuffer(opts.original);
    const transfer: Transferable[] = [origRaw.data.buffer];
    const wasmKeys = opts.processedFormat ? getWasmKeysForDecode(opts.processedFormat) : [];
    const processedRaw = opts.processed ? toRawImageBuffer(opts.processed) : undefined;
    if (processedRaw) transfer.push(processedRaw.data.buffer);
    const processedBytes = opts.processedBytes
      ? cloneToTransferableBytes(opts.processedBytes)
      : undefined;
    if (processedBytes) transfer.push(processedBytes.buffer);

    const res = await sharedComputePool.run(
      'quality-metrics',
      {
        original: origRaw,
        processed: processedRaw,
        processedBytes,
        processedFormat: opts.processedFormat,
        processedMimeType: opts.processedMimeType,
        flattenOpaqueBg: opts.flattenOpaqueBg,
        includeDiffImage: opts.includeDiffImage,
        threshold: opts.threshold,
        diffColor: opts.diffColor,
      },
      { wasmKeys, transfer, signal: opts.signal }
    );
    return {
      ssim: res.ssim,
      psnr: res.psnr,
      diffPixels: res.diffPixels,
      diffRatio: res.diffRatio,
      diffImageData: res.diffImage ? fromRawImageBuffer(res.diffImage) : undefined,
      heatmapPngBytes: res.heatmapPngBytes,
    };
  }

  const procData =
    opts.processed ??
    (opts.processedBytes
      ? (await decodeImageToImageData(opts.processedBytes, opts.processedFormat ?? 'png', opts.processedMimeType ?? 'image/png')).imageData
      : null);
  if (!procData) throw new Error('Missing processed image');
  const refData = opts.flattenOpaqueBg
    ? flattenAlphaWithBackground(opts.original, '#ffffff')
    : opts.original;
  const metrics: QualityMetricsResult = computeImageQualityMetrics(refData, procData);
  let heatmapPngBytes: Uint8Array | undefined;
  if (opts.includeDiffImage && typeof document !== 'undefined') {
    try {
      const blob = await imageDataToPreviewPngBlob(metrics.diffImageData);
      heatmapPngBytes = new Uint8Array(await blob.arrayBuffer());
    } catch {
      // jsdom fallback
    }
  }
  return {
    ssim: metrics.ssim,
    psnr: metrics.psnr,
    diffPixels: metrics.diffPixels,
    diffRatio: metrics.diffRatio,
    diffImageData: opts.includeDiffImage ? metrics.diffImageData : undefined,
    heatmapPngBytes,
  };
}

export async function runTargetSizeSearchInWorker(params: {
  imageData: ImageData;
  baseOptions: EncodeImageOptions;
  targetBytes: number;
  maxIterations?: number;
  minQuality?: number;
  maxQuality?: number;
  signal?: AbortSignal;
}): Promise<TargetSizeSearchResult> {
  if (params.signal?.aborted) throw createAbortError();
  if (isWebWorkerSupported()) {
    const raw = toRawImageBuffer(params.imageData);
    return sharedComputePool.run(
      'target-size-search',
      {
        image: raw,
        baseOptions: params.baseOptions,
        targetBytes: params.targetBytes,
        maxIterations: params.maxIterations ?? 7,
        minQuality: params.minQuality ?? 10,
        maxQuality: params.maxQuality ?? 96,
      },
      {
        wasmKeys: getWasmKeysForEncode(params.baseOptions),
        transfer: [raw.data.buffer],
        signal: params.signal,
      }
    );
  }
  return searchQualityForTargetSize({
    targetBytes: params.targetBytes,
    maxIterations: params.maxIterations ?? 7,
    minQuality: params.minQuality ?? 10,
    maxQuality: params.maxQuality ?? 96,
    encodeAtQuality: (q): Promise<EncodedImageResult> =>
      encodeImageData(params.imageData, { ...params.baseOptions, quality: q }),
  });
}

export async function optimizeSvgCodeAsync(
  svgSource: string,
  options: SvgOptimizeOptions = {},
  signal?: AbortSignal
): Promise<SvgOptimizeResult> {
  if (signal?.aborted) throw createAbortError();
  if (isWebWorkerSupported()) {
    return sharedComputePool.run('optimize-svg', { svgSource, options }, { signal });
  }
  return optimizeSvgCode(svgSource, options);
}

export async function autoTrimImageDataAsync(
  source: ImageData,
  options: AutoTrimOptions = {},
  signal?: AbortSignal
): Promise<{ imageData: ImageData; trimmed: boolean; rect: { x: number; y: number; width: number; height: number } }> {
  if (signal?.aborted) throw createAbortError();
  if (isWebWorkerSupported()) {
    const raw = toRawImageBuffer(source);
    const res = await sharedComputePool.run(
      'auto-trim',
      { image: raw, options },
      { transfer: [raw.data.buffer], signal }
    );
    return { imageData: fromRawImageBuffer(res.image), trimmed: res.trimmed, rect: res.rect };
  }
  return autoTrimImageData(source, options);
}

export async function padImageDataAsync(
  source: ImageData,
  options: PadCanvasOptions,
  signal?: AbortSignal
): Promise<ImageData> {
  if (signal?.aborted) throw createAbortError();
  if (isWebWorkerSupported()) {
    const raw = toRawImageBuffer(source);
    const res = await sharedComputePool.run(
      'pad-canvas',
      { image: raw, options },
      { transfer: [raw.data.buffer], signal }
    );
    return fromRawImageBuffer(res.image);
  }
  return padImageData(source, options);
}

export async function applyShapeMaskAsync(
  source: ImageData,
  shape: CropMaskShape,
  radiusPercent = 12,
  signal?: AbortSignal
): Promise<ImageData> {
  if (shape === 'none') return source;
  if (signal?.aborted) throw createAbortError();
  if (isWebWorkerSupported()) {
    const raw = toRawImageBuffer(source);
    const res = await sharedComputePool.run(
      'shape-mask',
      { image: raw, shape, radiusPercent },
      { transfer: [raw.data.buffer], signal }
    );
    return fromRawImageBuffer(res.image);
  }
  return applyShapeMaskToImageData(source, shape, radiusPercent);
}

export async function packZipAsync(
  files: Record<string, Uint8Array>,
  level = 6,
  signal?: AbortSignal
): Promise<Uint8Array> {
  if (signal?.aborted) throw createAbortError();
  if (isWebWorkerSupported()) {
    const entries: Array<{ name: string; bytes: Uint8Array }> = [];
    const transfer: Transferable[] = [];
    for (const [name, bytes] of Object.entries(files)) {
      const cloned = cloneToTransferableBytes(bytes);
      entries.push({ name, bytes: cloned });
      transfer.push(cloned.buffer);
    }
    const res = await sharedComputePool.run('zip-pack', { entries, level }, { transfer, signal });
    return res.bytes;
  }
  const { zipSync } = await import('fflate');
  return zipSync(files, { level: level as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 });
}

export async function applyColorAdjustmentsAsync(
  source: ImageData,
  adjustments: ColorAdjustments,
  options?: { withHistogram?: boolean; signal?: AbortSignal }
): Promise<{ imageData: ImageData; histogram?: RgbHistogramData }> {
  if (options?.signal?.aborted) throw createAbortError();
  if (isWebWorkerSupported()) {
    const raw = toRawImageBuffer(source);
    const res = await sharedComputePool.run(
      'color-cpu-adjust',
      { image: raw, adjustments, withHistogram: options?.withHistogram },
      { transfer: [raw.data.buffer], signal: options?.signal }
    );
    return { imageData: fromRawImageBuffer(res.image), histogram: res.histogram };
  }
  const imageData = applyColorAdjustmentsCpu(source, adjustments);
  const histogram = options?.withHistogram ? computeRgbHistogram(imageData) : undefined;
  return { imageData, histogram };
}

export async function generateColorPresetThumbsAsync(
  thumb: ImageData,
  presets: ReadonlyArray<{ id: string; adjustments: ColorAdjustments }>,
  signal?: AbortSignal
): Promise<Array<{ id: string; imageData: ImageData }>> {
  if (signal?.aborted) throw createAbortError();
  if (isWebWorkerSupported()) {
    const raw = toRawImageBuffer(thumb);
    const res = await sharedComputePool.run(
      'color-preset-thumbs',
      { thumb: raw, presets: [...presets] },
      { transfer: [raw.data.buffer], signal }
    );
    return res.items.map((item) => ({ id: item.id, imageData: fromRawImageBuffer(item.image) }));
  }
  return presets.map((p) => ({
    id: p.id,
    imageData: applyColorAdjustmentsCpu(thumb, p.adjustments),
  }));
}

export async function encodeGifFramesAsync(
  frames: ReadonlyArray<{ imageData: ImageData; delayMs: number }>,
  opts: {
    maxColors: number;
    repeat: number;
    speedMultiplier: number;
    reverse: boolean;
    defaultDelayMs: number;
    backgroundColor?: string;
    signal?: AbortSignal;
  }
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  if (opts.signal?.aborted) throw createAbortError();
  const payloadFrames: WorkerGifFrameInput[] = [];
  const transfer: Transferable[] = [];
  for (const f of frames) {
    const raw = toRawImageBuffer(f.imageData);
    payloadFrames.push({ ...raw, delayMs: f.delayMs });
    transfer.push(raw.data.buffer);
  }
  return sharedComputePool.run(
    'gif-encode',
    {
      frames: payloadFrames,
      maxColors: opts.maxColors,
      repeat: opts.repeat,
      speedMultiplier: opts.speedMultiplier,
      reverse: opts.reverse,
      defaultDelayMs: opts.defaultDelayMs,
      backgroundColor: opts.backgroundColor,
    },
    { transfer, signal: opts.signal }
  );
}
