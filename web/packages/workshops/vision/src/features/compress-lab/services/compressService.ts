import type { ImageAsset } from '../../../business';
import { extractErrorMessage } from '../../../shared/utils';
import {
  computeImageQualityMetricsAsync,
  createAbortError,
  decodeImageToImageData,
  encodeImageData,
  imageDataToPreviewPngBlob,
  optimizeSvgCodeAsync,
  runTargetSizeSearchInWorker,
  sharedTaskPool,
  type BatchProgress,
} from '../../../shared/wasm';
import type {
  ArenaCandidateResult,
  CompressParams,
  CompressRunResult,
} from '../types';
import {
  buildEncodeOptions,
  isSameImageFormat,
  resolveEffectiveEngine,
} from './compressFormatHelpers';

export { buildEncodeOptions, resolveEffectiveEngine } from './compressFormatHelpers';

export interface SingleCompressOptions {
  computeMetrics?: boolean;
  includeHeatmap?: boolean;
  fastPreview?: boolean;
  preDecoded?: ImageData | null;
  signal?: AbortSignal;
}

export interface BatchCompressOptions {
  onProgress?: (progress: BatchProgress) => void;
  signal?: AbortSignal;
}

export interface BatchCompressEntry {
  item: ImageAsset;
  result?: CompressRunResult;
  error?: Error;
  cancelled?: boolean;
}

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

function buildKeptOriginalResult(
  asset: ImageAsset,
  engineLabel: string,
  rawEncodedSize: number,
  durationMs: number
): CompressRunResult {
  return {
    bytes: asset.originalBytes,
    blobUrl: createCompressObjectUrl(asset.originalBytes, asset.mimeType),
    mimeType: asset.mimeType,
    format: asset.format,
    width: asset.width,
    height: asset.height,
    size: asset.originalSize,
    durationMs,
    engineLabel,
    ssim: 1,
    psnr: 100,
    diffRatio: 0,
    keptOriginal: true,
    rawEncodedSize,
  };
}

export async function computeCompressionMetricsAsync(params: {
  originalData: ImageData;
  encodedBytes: Uint8Array;
  format: string;
  mimeType: string;
  includeHeatmap?: boolean;
  signal?: AbortSignal;
}): Promise<{ ssim?: number; psnr?: number; diffRatio?: number; heatmapUrl?: string }> {
  const { originalData, encodedBytes, format, mimeType, includeHeatmap = false, signal } = params;
  try {
    const opaqueFormats = format === 'jpg' || format === 'jpeg' || format === 'bmp';
    const metrics = await computeImageQualityMetricsAsync({
      original: originalData,
      processedBytes: encodedBytes,
      processedFormat: format,
      processedMimeType: mimeType,
      flattenOpaqueBg: opaqueFormats,
      includeDiffImage: includeHeatmap,
      signal,
    });
    if (signal?.aborted) return {};
    let heatmapUrl: string | undefined;
    if (includeHeatmap && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      if (metrics.heatmapPngBytes) {
        heatmapUrl = createCompressObjectUrl(metrics.heatmapPngBytes, 'image/png');
      } else if (metrics.diffImageData && typeof document !== 'undefined') {
        const heatBlob = await imageDataToPreviewPngBlob(metrics.diffImageData);
        heatmapUrl = URL.createObjectURL(heatBlob);
      }
    }
    return {
      ssim: metrics.ssim,
      psnr: metrics.psnr,
      diffRatio: metrics.diffRatio,
      heatmapUrl,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return {};
  }
}

async function runSvgOptimization(asset: ImageAsset, signal?: AbortSignal): Promise<CompressRunResult> {
  const start = performance.now();
  const source = new TextDecoder('utf-8').decode(asset.originalBytes);
  const opt = await optimizeSvgCodeAsync(source, { multipass: true, keepViewBox: true }, signal);
  const bytes = new TextEncoder().encode(opt.svg);
  const durationMs = Math.max(1, Math.round(performance.now() - start));
  if (bytes.byteLength >= asset.originalSize) {
    return buildKeptOriginalResult(asset, 'SVG 精简', bytes.byteLength, durationMs);
  }
  return {
    bytes,
    blobUrl: createCompressObjectUrl(bytes, 'image/svg+xml'),
    mimeType: 'image/svg+xml',
    format: 'svg',
    width: asset.width,
    height: asset.height,
    size: bytes.byteLength,
    durationMs,
    engineLabel: 'SVG 精简',
    ssim: 1,
    psnr: 100,
    diffRatio: 0,
  };
}

export async function runSingleCompression(
  asset: ImageAsset,
  params: CompressParams,
  options: boolean | SingleCompressOptions = true
): Promise<CompressRunResult> {
  const computeMetrics = typeof options === 'boolean' ? options : (options.computeMetrics ?? true);
  const includeHeatmap = typeof options === 'boolean' ? options : (options.includeHeatmap ?? false);
  const fastPreview = typeof options === 'boolean' ? false : Boolean(options.fastPreview);
  const preDecoded = typeof options === 'boolean' ? null : (options.preDecoded ?? null);
  const signal = typeof options === 'boolean' ? undefined : options.signal;

  if (signal?.aborted) throw createAbortError();
  const engine = resolveEffectiveEngine(asset, params.engine);
  if (engine === 'svgo' && asset.format.toLowerCase() === 'svg') {
    return runSvgOptimization(asset, signal);
  }
  const effectiveEngine = engine === 'svgo' ? 'png-lossy' : engine;
  const imageData =
    preDecoded ??
    (await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType, 1, signal)).imageData;
  if (signal?.aborted) throw createAbortError();
  const { encodeOpts, label } = buildEncodeOptions(effectiveEngine, params, undefined, fastPreview);
  const encoded = signal
    ? await encodeImageData(imageData, encodeOpts, signal)
    : await encodeImageData(imageData, encodeOpts);
  if (signal?.aborted) throw createAbortError();

  if (isSameImageFormat(asset.format, encoded.format) && encoded.bytes.byteLength >= asset.originalSize) {
    return buildKeptOriginalResult(asset, label, encoded.bytes.byteLength, encoded.durationMs);
  }

  const metrics = computeMetrics
    ? await computeCompressionMetricsAsync({
        originalData: imageData,
        encodedBytes: encoded.bytes,
        format: encoded.format,
        mimeType: encoded.mimeType,
        includeHeatmap,
        signal,
      })
    : {};

  return {
    bytes: encoded.bytes,
    blobUrl: createCompressObjectUrl(encoded.bytes, encoded.mimeType),
    mimeType: encoded.mimeType,
    format: encoded.format,
    width: encoded.width,
    height: encoded.height,
    size: encoded.bytes.byteLength,
    durationMs: encoded.durationMs,
    engineLabel: label,
    ...metrics,
  };
}

async function finalizeTargetSearchResult(params: {
  asset: ImageAsset;
  imageData: ImageData;
  search: Awaited<ReturnType<typeof runTargetSizeSearchInWorker>>;
  label: string;
  targetKb: number;
  durationMs: number;
  signal?: AbortSignal;
}): Promise<CompressRunResult> {
  const { asset, imageData, search, label, targetKb, durationMs, signal } = params;
  const engineLabel = `${label} (Q${search.quality})`;
  if (
    isSameImageFormat(asset.format, search.result.format) &&
    search.result.bytes.byteLength >= asset.originalSize
  ) {
    return {
      ...buildKeptOriginalResult(asset, engineLabel, search.result.bytes.byteLength, durationMs),
      targetReached: asset.originalSize <= targetKb * 1024,
      targetIterations: search.iterations,
      resolvedQuality: search.quality,
    };
  }
  const metrics = await computeCompressionMetricsAsync({
    originalData: imageData,
    encodedBytes: search.result.bytes,
    format: search.result.format,
    mimeType: search.result.mimeType,
    includeHeatmap: false,
    signal,
  });
  return {
    bytes: search.result.bytes,
    blobUrl: createCompressObjectUrl(search.result.bytes, search.result.mimeType),
    mimeType: search.result.mimeType,
    format: search.result.format,
    width: search.result.width,
    height: search.result.height,
    size: search.result.bytes.byteLength,
    durationMs,
    engineLabel,
    targetReached: search.reached,
    targetIterations: search.iterations,
    resolvedQuality: search.quality,
    ...metrics,
  };
}

export async function runTargetSizeCompression(
  asset: ImageAsset,
  params: CompressParams,
  targetKb: number,
  preDecoded?: ImageData | null,
  signal?: AbortSignal
): Promise<CompressRunResult> {
  if (signal?.aborted) throw createAbortError();
  const engine = resolveEffectiveEngine(asset, params.engine);
  const effectiveEngine = engine === 'svgo' || engine === 'png-lossless' ? 'webp' : engine;
  const imageData =
    preDecoded ??
    (await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType, 1, signal)).imageData;
  if (signal?.aborted) throw createAbortError();
  const start = performance.now();
  const { encodeOpts } = buildEncodeOptions(effectiveEngine, params);
  const search = await runTargetSizeSearchInWorker({
    imageData,
    baseOptions: encodeOpts,
    targetBytes: Math.max(2, targetKb) * 1024,
    maxIterations: 7,
    minQuality: 10,
    maxQuality: 96,
    signal,
  });
  const { label } = buildEncodeOptions(effectiveEngine, params, search.quality);
  return finalizeTargetSearchResult({
    asset,
    imageData,
    search,
    label,
    targetKb,
    durationMs: Math.max(1, Math.round(performance.now() - start)),
    signal,
  });
}

interface ArenaCandidateSpec {
  engine: ArenaCandidateResult['engine'];
  label: string;
  lossless: boolean;
}

function resolveArenaFallbackFormat(engine: ArenaCandidateResult['engine']): string {
  if (engine === 'mozjpeg') return 'jpg';
  if (engine === 'png-lossy' || engine === 'png-lossless') return 'png';
  if (engine === 'webp' || engine === 'webp-lossless') return 'webp';
  return 'avif';
}

async function evaluateArenaCandidate(
  imageData: ImageData,
  originalSize: number,
  item: ArenaCandidateSpec,
  params: CompressParams,
  signal?: AbortSignal
): Promise<ArenaCandidateResult> {
  if (signal?.aborted) throw createAbortError();
  const { encodeOpts } = buildEncodeOptions(item.engine, params);
  const encoded = await encodeImageData(imageData, encodeOpts, signal);
  if (signal?.aborted) throw createAbortError();
  const metrics = item.lossless
    ? { ssim: 1, psnr: 100, diffRatio: 0 }
    : await computeCompressionMetricsAsync({
        originalData: imageData,
        encodedBytes: encoded.bytes,
        format: encoded.format,
        mimeType: encoded.mimeType,
        includeHeatmap: false,
        signal,
      });
  if (signal?.aborted) {
    if ('heatmapUrl' in metrics && metrics.heatmapUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(metrics.heatmapUrl);
    }
    throw createAbortError();
  }
  const result: CompressRunResult = {
    bytes: encoded.bytes,
    blobUrl: createCompressObjectUrl(encoded.bytes, encoded.mimeType),
    mimeType: encoded.mimeType,
    format: encoded.format,
    width: encoded.width,
    height: encoded.height,
    size: encoded.bytes.byteLength,
    durationMs: encoded.durationMs,
    engineLabel: item.label,
    ...metrics,
  };
  const savedPercent =
    originalSize > 0 ? Number((((originalSize - result.size) / originalSize) * 100).toFixed(1)) : 0;
  return {
    engine: item.engine,
    label: item.label,
    format: encoded.format,
    lossless: item.lossless,
    result,
    savedPercent,
    isWinner: false,
  };
}

function finalizeArenaResults(
  candidates: ReadonlyArray<ArenaCandidateSpec>,
  settled: PromiseSettledResult<ArenaCandidateResult>[]
): ArenaCandidateResult[] {
  const results: ArenaCandidateResult[] = settled.map((entry, idx) => {
    if (entry.status === 'fulfilled') return entry.value;
    const item = candidates[idx];
    return {
      engine: item.engine,
      label: item.label,
      format: resolveArenaFallbackFormat(item.engine),
      lossless: item.lossless,
      result: null,
      savedPercent: 0,
      isWinner: false,
      error: extractErrorMessage(entry.reason, '编码失败'),
    };
  });
  let minIdx = -1;
  for (let i = 0; i < results.length; i += 1) {
    const cur = results[i].result;
    if (!cur) continue;
    if (minIdx === -1 || cur.size < (results[minIdx].result?.size ?? Infinity)) minIdx = i;
  }
  if (minIdx >= 0) results[minIdx].isWinner = true;
  return results;
}

export async function runFormatArena(
  asset: ImageAsset,
  params: CompressParams,
  preDecoded?: ImageData | null,
  signal?: AbortSignal
): Promise<ArenaCandidateResult[]> {
  if (signal?.aborted) return [];
  const imageData =
    preDecoded ??
    (await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType, 1, signal)).imageData;
  if (signal?.aborted) return [];
  const candidates: ArenaCandidateSpec[] = [
    { engine: 'mozjpeg', label: 'JPG', lossless: false },
    { engine: 'png-lossy', label: 'PNG 有损', lossless: false },
    { engine: 'png-lossless', label: 'PNG 无损', lossless: true },
    { engine: 'webp', label: 'WebP', lossless: false },
    { engine: 'webp-lossless', label: 'WebP 无损', lossless: true },
    { engine: 'avif', label: 'AVIF', lossless: false },
  ];
  const settled = await Promise.allSettled(
    candidates.map((item) =>
      sharedTaskPool.run(() =>
        evaluateArenaCandidate(imageData, asset.originalSize, item, params, signal)
      )
    )
  );
  if (signal?.aborted) {
    for (const entry of settled) {
      if (entry.status === 'fulfilled') revokeCompressResultUrls(entry.value.result);
    }
    return [];
  }
  return finalizeArenaResults(candidates, settled);
}

export async function runBatchCompression(
  assets: readonly ImageAsset[],
  params: CompressParams,
  options?: ((progress: BatchProgress) => void) | BatchCompressOptions
): Promise<BatchCompressEntry[]> {
  const onProgress = typeof options === 'function' ? options : options?.onProgress;
  const signal = typeof options === 'function' ? undefined : options?.signal;
  const total = assets.length;
  let completed = 0;
  let failed = 0;

  return Promise.all(
    assets.map((asset) =>
      sharedTaskPool.run<BatchCompressEntry>(async () => {
        if (signal?.aborted) return { item: asset, cancelled: true };
        try {
          const result = await runSingleCompression(asset, params, { computeMetrics: false, signal });
          if (signal?.aborted) {
            revokeCompressResultUrls(result);
            return { item: asset, cancelled: true };
          }
          completed += 1;
          onProgress?.({ completed, total, failed });
          return { item: asset, result };
        } catch (err) {
          if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
            return { item: asset, cancelled: true };
          }
          completed += 1;
          failed += 1;
          onProgress?.({ completed, total, failed });
          return {
            item: asset,
            error: err instanceof Error ? err : new Error(extractErrorMessage(err, '压缩失败')),
          };
        }
      })
    )
  );
}
