import { zipSync } from 'fflate';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import pixelmatch from 'pixelmatch';
import { ssim } from 'ssim.js';
import { applyColorAdjustmentsCpu } from '../../webgl/cpuColorPipeline';
import { computeRgbHistogram } from '../../webgl/histogram';
import {
  applyShapeMaskToImageData,
  autoTrimImageData,
  padImageData,
} from '../codecs/resizeImage';
import { optimizeSvgCode } from '../codecs/svgOptimize';
import {
  fromRawImageBuffer,
  type RawImageBuffer,
  type WorkerTaskMap,
} from './protocol';
import { decodeRawInWorker, flattenAlphaRaw } from './workerEncodeOps';

function computePsnr(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 100;
  let mseSum = 0;
  let count = 0;
  for (let i = 0; i < len; i += 4) {
    const dr = a[i] - b[i];
    const dg = a[i + 1] - b[i + 1];
    const db = a[i + 2] - b[i + 2];
    mseSum += dr * dr + dg * dg + db * db;
    count += 3;
  }
  const mse = mseSum / Math.max(1, count);
  if (mse <= 1e-9) return 100;
  return Number((10 * Math.log10((255 * 255) / mse)).toFixed(2));
}

function downsampleRaw(img: RawImageBuffer, maxSide = 512): RawImageBuffer {
  if (img.width <= maxSide && img.height <= maxSide) return img;
  const scale = maxSide / Math.max(img.width, img.height);
  const w = Math.max(8, Math.round(img.width * scale));
  const h = Math.max(8, Math.round(img.height * scale));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const sy = Math.min(img.height - 1, Math.floor(y / scale));
    for (let x = 0; x < w; x += 1) {
      const sx = Math.min(img.width - 1, Math.floor(x / scale));
      const si = (sy * img.width + sx) * 4;
      const di = (y * w + x) * 4;
      out[di] = img.data[si];
      out[di + 1] = img.data[si + 1];
      out[di + 2] = img.data[si + 2];
      out[di + 3] = img.data[si + 3];
    }
  }
  return { data: out, width: w, height: h };
}

async function encodeDiffToPngBytes(raw: RawImageBuffer): Promise<Uint8Array | undefined> {
  if (typeof OffscreenCanvas === 'undefined') return undefined;
  const canvas = new OffscreenCanvas(raw.width, raw.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.putImageData(fromRawImageBuffer(raw), 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function handleQualityMetrics(
  req: WorkerTaskMap['quality-metrics']['req']
): Promise<{ result: WorkerTaskMap['quality-metrics']['res']; transfer: Transferable[] }> {
  const procRaw =
    req.processed ??
    (req.processedBytes
      ? (await decodeRawInWorker(req.processedBytes, req.processedFormat ?? 'png', req.processedMimeType ?? 'image/png')).image
      : null);
  if (!procRaw) throw new Error('Missing processed image for metrics');
  const origRaw = req.flattenOpaqueBg ? flattenAlphaRaw(req.original, '#ffffff') : req.original;
  const width = Math.min(origRaw.width, procRaw.width);
  const height = Math.min(origRaw.height, procRaw.height);
  const sameDims = origRaw.width === procRaw.width && origRaw.height === procRaw.height;
  const diffBuffer = req.includeDiffImage ? new Uint8ClampedArray(width * height * 4) : null;

  const diffPixels = sameDims
    ? pixelmatch(origRaw.data, procRaw.data, diffBuffer, width, height, {
        threshold: req.threshold ?? 0.08,
        includeAA: false,
        alpha: 0.25,
        diffColor: req.diffColor ?? [244, 63, 94],
      })
    : width * height;

  const ssimOrig = downsampleRaw(origRaw);
  const ssimProc = downsampleRaw(procRaw);
  let mssim = 1;
  if (ssimOrig.width === ssimProc.width && ssimOrig.height === ssimProc.height && ssimOrig.width >= 8 && ssimOrig.height >= 8) {
    const res = ssim(
      { data: ssimOrig.data, width: ssimOrig.width, height: ssimOrig.height },
      { data: ssimProc.data, width: ssimProc.width, height: ssimProc.height }
    );
    mssim = Math.max(0, Math.min(1, Number(res.mssim.toFixed(4))));
  }

  const psnr = sameDims ? computePsnr(origRaw.data, procRaw.data) : 0;
  const diffRatio = Number((diffPixels / Math.max(1, width * height)).toFixed(4));
  const transfer: Transferable[] = [];
  let heatmapPngBytes: Uint8Array | undefined;
  let diffImage: RawImageBuffer | undefined;

  if (diffBuffer) {
    const rawDiff: RawImageBuffer = { data: diffBuffer, width, height };
    heatmapPngBytes = await encodeDiffToPngBytes(rawDiff);
    if (heatmapPngBytes) transfer.push(heatmapPngBytes.buffer);
    else {
      diffImage = rawDiff;
      transfer.push(diffBuffer.buffer);
    }
  }

  return {
    result: { ssim: mssim, psnr, diffPixels, diffRatio, diffImage, heatmapPngBytes },
    transfer,
  };
}

export function handleAutoTrim(
  req: WorkerTaskMap['auto-trim']['req']
): { result: WorkerTaskMap['auto-trim']['res']; transfer: Transferable[] } {
  const out = autoTrimImageData(fromRawImageBuffer(req.image), req.options);
  const raw: RawImageBuffer = { data: out.imageData.data, width: out.imageData.width, height: out.imageData.height };
  return { result: { image: raw, trimmed: out.trimmed, rect: out.rect }, transfer: [raw.data.buffer] };
}

export function handlePadCanvas(
  req: WorkerTaskMap['pad-canvas']['req']
): { result: WorkerTaskMap['pad-canvas']['res']; transfer: Transferable[] } {
  const out = padImageData(fromRawImageBuffer(req.image), req.options);
  const raw: RawImageBuffer = { data: out.data, width: out.width, height: out.height };
  return { result: { image: raw }, transfer: [raw.data.buffer] };
}

export function handleShapeMask(
  req: WorkerTaskMap['shape-mask']['req']
): { result: WorkerTaskMap['shape-mask']['res']; transfer: Transferable[] } {
  const out = applyShapeMaskToImageData(fromRawImageBuffer(req.image), req.shape, req.radiusPercent);
  const raw: RawImageBuffer = { data: out.data, width: out.width, height: out.height };
  return { result: { image: raw }, transfer: [raw.data.buffer] };
}

export function handleOptimizeSvg(
  req: WorkerTaskMap['optimize-svg']['req']
): { result: WorkerTaskMap['optimize-svg']['res']; transfer: Transferable[] } {
  return { result: optimizeSvgCode(req.svgSource, req.options), transfer: [] };
}

export function handleZipPack(
  req: WorkerTaskMap['zip-pack']['req']
): { result: WorkerTaskMap['zip-pack']['res']; transfer: Transferable[] } {
  const files: Record<string, Uint8Array> = {};
  for (const entry of req.entries) files[entry.name] = entry.bytes;
  const bytes = zipSync(files, { level: (req.level ?? 6) as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 });
  return { result: { bytes }, transfer: [bytes.buffer] };
}

export function handleColorCpuAdjust(
  req: WorkerTaskMap['color-cpu-adjust']['req']
): { result: WorkerTaskMap['color-cpu-adjust']['res']; transfer: Transferable[] } {
  const out = applyColorAdjustmentsCpu(fromRawImageBuffer(req.image), req.adjustments);
  const histogram = req.withHistogram ? computeRgbHistogram(out) : undefined;
  const raw: RawImageBuffer = { data: out.data, width: out.width, height: out.height };
  const transfer: Transferable[] = [raw.data.buffer];
  if (histogram) {
    transfer.push(histogram.r.buffer, histogram.g.buffer, histogram.b.buffer, histogram.luma.buffer);
  }
  return { result: { image: raw, histogram }, transfer };
}

export function handleColorPresetThumbs(
  req: WorkerTaskMap['color-preset-thumbs']['req']
): { result: WorkerTaskMap['color-preset-thumbs']['res']; transfer: Transferable[] } {
  const src = fromRawImageBuffer(req.thumb);
  const transfer: Transferable[] = [];
  const items = req.presets.map((p) => {
    const out = applyColorAdjustmentsCpu(src, p.adjustments);
    const raw: RawImageBuffer = { data: out.data, width: out.width, height: out.height };
    transfer.push(raw.data.buffer);
    return { id: p.id, image: raw };
  });
  return { result: { items }, transfer };
}

function encodeGifFrameWorker(
  frame: RawImageBuffer,
  maxColors: number,
  backgroundColor?: string
) {
  if (backgroundColor && backgroundColor !== 'transparent') {
    const flat = flattenAlphaRaw(frame, backgroundColor).data;
    const palette = quantize(flat, maxColors, { format: 'rgb565' });
    return { indexed: applyPalette(flat, palette, 'rgb565'), palette, transparent: false, transparentIndex: 0 };
  }
  let hasAlpha = false;
  for (let i = 3; i < frame.data.length; i += 4) {
    if (frame.data[i] < 128) { hasAlpha = true; break; }
  }
  if (!hasAlpha) {
    const palette = quantize(frame.data, maxColors, { format: 'rgb565' });
    return { indexed: applyPalette(frame.data, palette, 'rgb565'), palette, transparent: false, transparentIndex: 0 };
  }
  const cleaned = new Uint8ClampedArray(frame.data.length);
  for (let i = 0; i < frame.data.length; i += 4) {
    if (frame.data[i + 3] >= 128) {
      cleaned[i] = frame.data[i];
      cleaned[i + 1] = frame.data[i + 1];
      cleaned[i + 2] = frame.data[i + 2];
      cleaned[i + 3] = 255;
    }
  }
  const palette = quantize(cleaned, maxColors, { format: 'rgba4444', oneBitAlpha: true });
  let tIdx = palette.findIndex((e) => e.length >= 4 && e[3] === 0);
  if (tIdx < 0) {
    if (palette.length < 256) { tIdx = palette.length; palette.push([0, 0, 0, 0]); }
    else { tIdx = palette.length - 1; palette[tIdx] = [0, 0, 0, 0]; }
  }
  const indexed = applyPalette(cleaned, palette, 'rgba4444');
  for (let p = 0; p < indexed.length; p += 1) {
    if (cleaned[p * 4 + 3] === 0) indexed[p] = tIdx;
  }
  return { indexed, palette, transparent: true, transparentIndex: tIdx };
}

export function handleGifEncode(
  req: WorkerTaskMap['gif-encode']['req']
): { result: WorkerTaskMap['gif-encode']['res']; transfer: Transferable[] } {
  if (req.frames.length === 0) throw new Error('至少需要 1 帧图像才能编码 GIF');
  const ordered = req.reverse ? [...req.frames].reverse() : req.frames;
  const speed = Math.max(0.25, Math.min(4, req.speedMultiplier));
  const maxColors = Math.max(8, Math.min(256, req.maxColors));
  const encoder = GIFEncoder();
  for (let i = 0; i < ordered.length; i += 1) {
    const f = ordered[i];
    const enc = encodeGifFrameWorker(f, maxColors, req.backgroundColor);
    const delay = Math.max(20, Math.round((f.delayMs || req.defaultDelayMs) / speed));
    encoder.writeFrame(enc.indexed, f.width, f.height, {
      palette: enc.palette,
      delay,
      repeat: i === 0 ? req.repeat : undefined,
      dispose: 2,
      transparent: enc.transparent,
      transparentIndex: enc.transparentIndex,
    });
  }
  encoder.finish();
  const bytes = new Uint8Array(encoder.bytes());
  return {
    result: { bytes, width: ordered[0].width, height: ordered[0].height },
    transfer: [bytes.buffer],
  };
}
