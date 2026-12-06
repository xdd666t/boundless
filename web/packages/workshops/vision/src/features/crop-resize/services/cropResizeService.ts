import type { ImageAsset } from '../../../business';
import { extractErrorMessage } from '../../../shared/utils';
import {
  applyShapeMaskAsync,
  autoTrimImageDataAsync,
  decodeImageToImageData,
  encodeImageData,
  packZipAsync,
  padImageDataAsync,
  resizeImageData,
  sharedTaskPool,
  type AutoTrimOptions,
  type BatchProgress,
  type CropMaskShape,
  type ResizeAlgorithm,
} from '../../../shared/wasm';
import { MAX_DIMENSION_PX, MAX_SLICE_3X_EDGE_PX, type CropResizeRunResult } from '../types';

export interface BatchResizeEntry {
  item: ImageAsset;
  result?: CropResizeRunResult;
  error?: Error;
  cancelled?: boolean;
}

export function makeCropBlobUrl(bytes: Uint8Array, mimeType: string): string {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return URL.createObjectURL(new Blob([copy.buffer], { type: mimeType }));
}

function getBaseFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

function assertValidTargetSize(width: number, height: number): void {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_DIMENSION_PX ||
    height > MAX_DIMENSION_PX
  ) {
    throw new Error(`目标尺寸须在 1–${MAX_DIMENSION_PX} px 之间`);
  }
}

async function encodePngResult(
  imageData: ImageData,
  summary: string,
  startMs: number,
  signal?: AbortSignal
): Promise<CropResizeRunResult> {
  const encoded = await encodeImageData(
    imageData,
    { format: 'png', pngLossy: false, oxipngLevel: 2 },
    signal
  );
  return {
    bytes: encoded.bytes,
    blobUrl: makeCropBlobUrl(encoded.bytes, 'image/png'),
    mimeType: 'image/png',
    format: 'png',
    width: encoded.width,
    height: encoded.height,
    durationMs: Math.max(1, Math.round(performance.now() - startMs)),
    summary,
  };
}

export async function finalizeCroppedCanvas(
  canvas: HTMLCanvasElement,
  options: {
    maskShape: CropMaskShape;
    maskRadiusPercent: number;
    targetWidth?: number;
    targetHeight?: number;
  }
): Promise<CropResizeRunResult> {
  const start = performance.now();
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('无法读取裁剪画布像素');
  let imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  if (
    options.targetWidth &&
    options.targetHeight &&
    (imageData.width !== options.targetWidth || imageData.height !== options.targetHeight)
  ) {
    assertValidTargetSize(options.targetWidth, options.targetHeight);
    imageData = await resizeImageData(imageData, {
      width: options.targetWidth,
      height: options.targetHeight,
      method: 'lanczos3',
      linearRGB: true,
    });
  }

  if (options.maskShape !== 'none') {
    imageData = await applyShapeMaskAsync(imageData, options.maskShape, options.maskRadiusPercent);
  }

  return encodePngResult(imageData, `精准裁剪 ${imageData.width}×${imageData.height}`, start);
}

export async function runLanczosResize(
  asset: ImageAsset,
  options: {
    width: number;
    height: number;
    method: ResizeAlgorithm;
    linearRGB: boolean;
  },
  signal?: AbortSignal
): Promise<CropResizeRunResult> {
  assertValidTargetSize(options.width, options.height);
  const start = performance.now();
  const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType, 2, signal);
  const resized = await resizeImageData(
    decoded.imageData,
    {
      width: options.width,
      height: options.height,
      method: options.method,
      premultiply: true,
      linearRGB: options.linearRGB,
    },
    signal
  );
  return encodePngResult(
    resized,
    `高质量缩放至 ${resized.width}×${resized.height}`,
    start,
    signal
  );
}

async function resizeOneBatchItem(
  asset: ImageAsset,
  options: { width: number; height: number; lockAspect: boolean; method: ResizeAlgorithm; linearRGB: boolean },
  signal?: AbortSignal
): Promise<BatchResizeEntry> {
  if (signal?.aborted) return { item: asset, cancelled: true };
  try {
    const targetW = Math.max(1, Math.min(MAX_DIMENSION_PX, Math.round(options.width)));
    const targetH = options.lockAspect
      ? Math.max(1, Math.min(MAX_DIMENSION_PX, Math.round((targetW * Math.max(1, asset.height)) / Math.max(1, asset.width))))
      : Math.max(1, Math.min(MAX_DIMENSION_PX, Math.round(options.height)));
    const result = await runLanczosResize(
      asset,
      {
        width: targetW,
        height: targetH,
        method: options.method,
        linearRGB: options.linearRGB,
      },
      signal
    );
    if (signal?.aborted) {
      if (result.blobUrl?.startsWith('blob:')) URL.revokeObjectURL(result.blobUrl);
      return { item: asset, cancelled: true };
    }
    return { item: asset, result };
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return { item: asset, cancelled: true };
    }
    return {
      item: asset,
      error: err instanceof Error ? err : new Error(extractErrorMessage(err, '缩放失败')),
    };
  }
}

export async function runBatchLanczosResize(
  assets: readonly ImageAsset[],
  options: {
    width: number;
    height: number;
    lockAspect: boolean;
    method: ResizeAlgorithm;
    linearRGB: boolean;
  },
  callbacks?: { onProgress?: (progress: BatchProgress) => void; signal?: AbortSignal }
): Promise<BatchResizeEntry[]> {
  assertValidTargetSize(options.width, options.height);
  const total = assets.length;
  let completed = 0;
  let failed = 0;

  return Promise.all(
    assets.map((asset) =>
      sharedTaskPool.run<BatchResizeEntry>(async () => {
        const entry = await resizeOneBatchItem(asset, options, callbacks?.signal);
        if (!entry.cancelled) {
          completed += 1;
          if (entry.error) failed += 1;
          callbacks?.onProgress?.({ completed, total, failed });
        }
        return entry;
      })
    )
  );
}

export async function runAutoTrim(
  asset: ImageAsset,
  options: AutoTrimOptions
): Promise<CropResizeRunResult & { trimmed: boolean }> {
  const start = performance.now();
  const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType, 2);
  const res = await autoTrimImageDataAsync(decoded.imageData, options);
  const encoded = await encodePngResult(
    res.imageData,
    res.trimmed
      ? `智能裁边 ${decoded.width}×${decoded.height} → ${res.imageData.width}×${res.imageData.height}`
      : '未检测到可裁剪边缘',
    start
  );
  return { ...encoded, trimmed: res.trimmed };
}

export function resolvePadDimensions(
  srcW: number,
  srcH: number,
  ratio: '1:1' | '4:3' | '16:9' | 'custom',
  customW: number,
  customH: number
): { width: number; height: number } {
  if (ratio === 'custom') {
    return {
      width: Math.max(srcW, Math.round(customW)),
      height: Math.max(srcH, Math.round(customH)),
    };
  }
  const targetRatio = ratio === '1:1' ? 1 : ratio === '4:3' ? 4 / 3 : 16 / 9;
  const currentRatio = srcW / Math.max(1, srcH);
  if (currentRatio >= targetRatio) {
    return { width: srcW, height: Math.max(srcH, Math.round(srcW / targetRatio)) };
  }
  return { width: Math.max(srcW, Math.round(srcH * targetRatio)), height: srcH };
}

export async function runPadCanvas(
  asset: ImageAsset,
  options: { targetWidth: number; targetHeight: number; backgroundColor: string }
): Promise<CropResizeRunResult> {
  assertValidTargetSize(options.targetWidth, options.targetHeight);
  const start = performance.now();
  const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType, 2);
  const padded = await padImageDataAsync(decoded.imageData, options);
  return encodePngResult(padded, `画布扩边 ${padded.width}×${padded.height}`, start);
}

export async function buildMultiScaleSlicesZip(
  asset: ImageAsset,
  baseWidth: number,
  baseHeight: number,
  method: ResizeAlgorithm,
  linearRGB: boolean
): Promise<{ zipBytes: Uint8Array; fileName: string }> {
  assertValidTargetSize(baseWidth, baseHeight);
  if (Math.max(baseWidth, baseHeight) * 3 > MAX_SLICE_3X_EDGE_PX) {
    throw new Error(`切图 @3x 单边不可超过 ${MAX_SLICE_3X_EDGE_PX} px`);
  }
  const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType, 3);
  const baseName = getBaseFileName(asset.name);
  const files: Record<string, Uint8Array> = {};

  for (const scale of [1, 2, 3] as const) {
    const w = Math.max(1, Math.round(baseWidth * scale));
    const h = Math.max(1, Math.round(baseHeight * scale));
    const resized = await resizeImageData(decoded.imageData, {
      width: w,
      height: h,
      method,
      premultiply: true,
      linearRGB,
    });
    const encoded = await encodeImageData(resized, { format: 'png', pngLossy: false, oxipngLevel: 2 });
    files[`${baseName}@${scale}x.png`] = encoded.bytes;
  }

  return {
    zipBytes: await packZipAsync(files, 6),
    fileName: `${baseName}-slices-1x-2x-3x.zip`,
  };
}
