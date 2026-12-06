import type { ImageAsset, ProcessedOutput } from '../../../business';
import { extractErrorMessage } from '../../../shared/utils';
import {
  buildMultiFrameIco,
  createImageDataCompat,
  decodeImageToImageData,
  encodeImageData,
  imageDataToPreviewPngBlob,
  optimizeSvgCodeAsync,
  packZipAsync,
  resizeImageData,
  sharedTaskPool,
  type BatchProgress,
  type IcoFrameInput,
} from '../../../shared/wasm';
import {
  DEFAULT_ICON_KIT_OPTIONS,
  NON_BROWSER_PREVIEW_FORMATS,
  type BatchConvertOptions,
  type IconKitBuildOptions,
} from '../types';

export interface BatchConvertEntry {
  item: ImageAsset;
  result?: ProcessedOutput;
  error?: Error;
  cancelled?: boolean;
}

export interface BatchConvertRunOptions {
  onProgress?: (progress: BatchProgress) => void;
  signal?: AbortSignal;
}

function toObjectUrl(bytes: Uint8Array, mimeType: string): string {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return URL.createObjectURL(new Blob([copy.buffer], { type: mimeType }));
}

async function createSafePreviewUrl(
  imageData: ImageData,
  encodedBytes: Uint8Array,
  format: string,
  mimeType: string
): Promise<string> {
  if (!NON_BROWSER_PREVIEW_FORMATS.has(format.toLowerCase())) {
    return toObjectUrl(encodedBytes, mimeType);
  }
  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const previewBlob = await imageDataToPreviewPngBlob(imageData);
      return URL.createObjectURL(previewBlob);
    } catch {
      // Fallback for non-canvas environments such as jsdom
    }
  }
  return toObjectUrl(encodedBytes, mimeType);
}

async function convertSvgWithSvgo(asset: ImageAsset, signal?: AbortSignal): Promise<ProcessedOutput> {
  if (asset.format !== 'svg') {
    throw new Error('仅 SVG 矢量图支持代码精简优化，光栅图请选择其他目标格式');
  }
  const start = performance.now();
  const rawSvg = new TextDecoder('utf-8').decode(asset.originalBytes);
  const opt = await optimizeSvgCodeAsync(rawSvg, { multipass: true, keepViewBox: true }, signal);
  const bytes = new TextEncoder().encode(opt.svg);
  return {
    bytes,
    blobUrl: toObjectUrl(bytes, 'image/svg+xml'),
    mimeType: 'image/svg+xml',
    format: 'svg',
    width: asset.width,
    height: asset.height,
    size: bytes.byteLength,
    durationMs: Math.max(1, Math.round(performance.now() - start)),
    toolId: 'format',
    summary: `SVG 精简 (-${opt.savedPercent}%)`,
    createdAt: Date.now(),
  };
}

export async function convertSingleAsset(
  asset: ImageAsset,
  opts: BatchConvertOptions,
  signal?: AbortSignal
): Promise<ProcessedOutput> {
  if (opts.targetFormat === 'svg') return convertSvgWithSvgo(asset, signal);
  const decoded = await decodeImageToImageData(
    asset.originalBytes,
    asset.format,
    asset.mimeType,
    opts.svgScale,
    signal
  );
  const encoded = await encodeImageData(
    decoded.imageData,
    {
      format: opts.targetFormat,
      quality: opts.quality,
      lossless: opts.lossless,
      backgroundColor: opts.backgroundColor,
      pngLossy: false,
      oxipngLevel: 2,
    },
    signal
  );
  const blobUrl = await createSafePreviewUrl(
    decoded.imageData,
    encoded.bytes,
    encoded.format,
    encoded.mimeType
  );
  return {
    bytes: encoded.bytes,
    blobUrl,
    mimeType: encoded.mimeType,
    format: encoded.format,
    width: encoded.width,
    height: encoded.height,
    size: encoded.bytes.byteLength,
    durationMs: encoded.durationMs,
    toolId: 'format',
    summary: `转 ${encoded.format.toUpperCase()}`,
    createdAt: Date.now(),
  };
}

export async function convertBatchAssets(
  assets: readonly ImageAsset[],
  opts: BatchConvertOptions,
  progressOrOpts?: ((progress: BatchProgress) => void) | BatchConvertRunOptions
): Promise<BatchConvertEntry[]> {
  const onProgress = typeof progressOrOpts === 'function' ? progressOrOpts : progressOrOpts?.onProgress;
  const signal = typeof progressOrOpts === 'function' ? undefined : progressOrOpts?.signal;
  const total = assets.length;
  let completed = 0;
  let failed = 0;

  return Promise.all(
    assets.map((asset) =>
      sharedTaskPool.run<BatchConvertEntry>(async () => {
        if (signal?.aborted) return { item: asset, cancelled: true };
        try {
          const result = await convertSingleAsset(asset, opts, signal);
          if (signal?.aborted) {
            if (result.blobUrl?.startsWith('blob:')) URL.revokeObjectURL(result.blobUrl);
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
            error: err instanceof Error ? err : new Error(extractErrorMessage(err, '转换失败')),
          };
        }
      })
    )
  );
}

export function buildIconHtmlSnippet(sizes: readonly number[]): string {
  const lines = ['<link rel="icon" href="/favicon.ico" sizes="any" />'];
  for (const s of sizes) {
    if (s === 180) {
      lines.push('<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon-180x180.png" />');
    } else if (s <= 512) {
      lines.push(`<link rel="icon" type="image/png" sizes="${s}x${s}" href="/icon-${s}x${s}.png" />`);
    }
  }
  lines.push('<link rel="manifest" href="/site.webmanifest" />');
  return lines.join('\n');
}

export function buildIconManifestJson(appName: string, sizes: readonly number[]): string {
  const manifest = {
    name: appName || 'My App',
    short_name: appName || 'App',
    icons: sizes
      .filter((s) => s >= 48)
      .map((s) => ({
        src: `/icon-${s}x${s}.png`,
        sizes: `${s}x${s}`,
        type: 'image/png',
      })),
    display: 'standalone',
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function parseIconBgRgba(bg: string): [number, number, number, number] {
  if (!bg || bg === 'transparent') return [0, 0, 0, 0];
  const m = /^#?([0-9a-f]{6})$/i.exec(bg.trim());
  if (!m) return [255, 255, 255, 255];
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff, 255];
}

function cropCenterSquare(source: ImageData): ImageData {
  const edge = Math.min(source.width, source.height);
  if (edge === source.width && edge === source.height) return source;
  const startX = Math.floor((source.width - edge) / 2);
  const startY = Math.floor((source.height - edge) / 2);
  const out = new Uint8ClampedArray(edge * edge * 4);
  for (let y = 0; y < edge; y += 1) {
    const srcOffset = ((startY + y) * source.width + startX) * 4;
    out.set(source.data.subarray(srcOffset, srcOffset + edge * 4), y * edge * 4);
  }
  return createImageDataCompat(out, edge, edge);
}

function compositeCenteredOnSquare(
  drawn: ImageData,
  size: number,
  bg: readonly [number, number, number, number]
): ImageData {
  const out = new Uint8ClampedArray(size * size * 4);
  if (bg[3] > 0) {
    for (let i = 0; i < out.length; i += 4) {
      out[i] = bg[0];
      out[i + 1] = bg[1];
      out[i + 2] = bg[2];
      out[i + 3] = bg[3];
    }
  }
  const offsetX = Math.floor((size - drawn.width) / 2);
  const offsetY = Math.floor((size - drawn.height) / 2);
  for (let y = 0; y < drawn.height; y += 1) {
    for (let x = 0; x < drawn.width; x += 1) {
      const sIdx = (y * drawn.width + x) * 4;
      const dIdx = ((offsetY + y) * size + (offsetX + x)) * 4;
      const sa = drawn.data[sIdx + 3] / 255;
      const da = out[dIdx + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA <= 0) continue;
      out[dIdx] = Math.round((drawn.data[sIdx] * sa + out[dIdx] * da * (1 - sa)) / outA);
      out[dIdx + 1] = Math.round((drawn.data[sIdx + 1] * sa + out[dIdx + 1] * da * (1 - sa)) / outA);
      out[dIdx + 2] = Math.round((drawn.data[sIdx + 2] * sa + out[dIdx + 2] * da * (1 - sa)) / outA);
      out[dIdx + 3] = Math.round(outA * 255);
    }
  }
  return createImageDataCompat(out, size, size);
}

export async function composeSquareIconImageData(
  source: ImageData,
  size: number,
  options?: IconKitBuildOptions
): Promise<ImageData> {
  const fitMode = options?.fitMode ?? DEFAULT_ICON_KIT_OPTIONS.fitMode;
  const bg = parseIconBgRgba(options?.backgroundColor ?? DEFAULT_ICON_KIT_OPTIONS.backgroundColor);
  const padPct = Math.max(0, Math.min(20, Math.round(options?.paddingPercent ?? DEFAULT_ICON_KIT_OPTIONS.paddingPercent)));
  const padPx = Math.round((size * padPct) / 100);
  const innerSize = Math.max(1, size - padPx * 2);

  let targetW = innerSize;
  let targetH = innerSize;
  let resizeInput = source;

  if (fitMode === 'cover') {
    resizeInput = cropCenterSquare(source);
  } else {
    const scale = Math.min(innerSize / Math.max(1, source.width), innerSize / Math.max(1, source.height));
    targetW = Math.max(1, Math.round(source.width * scale));
    targetH = Math.max(1, Math.round(source.height * scale));
  }

  const resized = await resizeImageData(resizeInput, {
    width: targetW,
    height: targetH,
    method: 'lanczos3',
  });
  return compositeCenteredOnSquare(resized, size, bg);
}

export async function buildIconKitPackage(
  asset: ImageAsset,
  sizes: readonly number[],
  appName = 'App',
  options?: IconKitBuildOptions
): Promise<{ zipBytes: Uint8Array; icoBytes: Uint8Array; htmlSnippet: string; fileCount: number }> {
  const uniqueSizes = Array.from(new Set(sizes)).sort((a, b) => a - b);
  if (uniqueSizes.length === 0) throw new Error('请至少勾选一个图标尺寸');

  const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType, 2);
  const files: Record<string, Uint8Array> = {};
  const icoFrames: IcoFrameInput[] = [];

  for (const size of uniqueSizes) {
    const iconFrame = await composeSquareIconImageData(decoded.imageData, size, options);
    const encoded = await encodeImageData(iconFrame, { format: 'png', pngLossy: false, oxipngLevel: 2 });
    const fileName = size === 180 ? 'apple-touch-icon-180x180.png' : `icon-${size}x${size}.png`;
    files[fileName] = encoded.bytes;
    if (size <= 256) icoFrames.push({ width: size, height: size, pngBytes: encoded.bytes });
  }

  const icoBytes =
    icoFrames.length > 0
      ? buildMultiFrameIco(icoFrames)
      : buildMultiFrameIco([{ width: 64, height: 64, pngBytes: Object.values(files)[0] }]);
  files['favicon.ico'] = icoBytes;

  const htmlSnippet = buildIconHtmlSnippet(uniqueSizes);
  const encoder = new TextEncoder();
  files['site.webmanifest'] = encoder.encode(buildIconManifestJson(appName, uniqueSizes));
  files['head-links.html'] = encoder.encode(`${htmlSnippet}\n`);

  const zipBytes = await packZipAsync(files, 6);
  return { zipBytes, icoBytes, htmlSnippet, fileCount: Object.keys(files).length };
}
