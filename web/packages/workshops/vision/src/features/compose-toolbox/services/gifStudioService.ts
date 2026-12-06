import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import { decompressFrames, parseGIF } from 'gifuct-js';
import type { ImageAsset } from '../../../business';
import {
  createImageDataCompat,
  decodeImageToImageData,
  encodeGifFramesAsync,
  encodeImageData,
  imageDataToPreviewPngBlob,
  isWebWorkerSupported,
  packZipAsync,
  resizeImageData,
} from '../../../shared/wasm';
import type {
  DecodedGifFrame,
  GifComposeOptions,
  GifEncodeOptions,
  GifFitMode,
  GifFrameKeepStride,
} from '../types';

function toBlobUrl(bytes: Uint8Array, mimeType: string): string {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return URL.createObjectURL(new Blob([copy.buffer], { type: mimeType }));
}

function compositePatchIntoBuffer(
  canvasBuf: Uint8ClampedArray,
  fullW: number,
  patch: Uint8ClampedArray,
  dims: { left: number; top: number; width: number; height: number }
): void {
  for (let py = 0; py < dims.height; py += 1) {
    const dy = dims.top + py;
    for (let px = 0; px < dims.width; px += 1) {
      const dx = dims.left + px;
      const si = (py * dims.width + px) * 4;
      if (patch[si + 3] === 0) continue;
      const di = (dy * fullW + dx) * 4;
      canvasBuf[di] = patch[si];
      canvasBuf[di + 1] = patch[si + 1];
      canvasBuf[di + 2] = patch[si + 2];
      canvasBuf[di + 3] = patch[si + 3];
    }
  }
}

function clearRectInBuffer(
  canvasBuf: Uint8ClampedArray,
  fullW: number,
  dims: { left: number; top: number; width: number; height: number }
): void {
  for (let py = 0; py < dims.height; py += 1) {
    const dy = dims.top + py;
    for (let px = 0; px < dims.width; px += 1) {
      const di = (dy * fullW + (dims.left + px)) * 4;
      canvasBuf[di] = 0;
      canvasBuf[di + 1] = 0;
      canvasBuf[di + 2] = 0;
      canvasBuf[di + 3] = 0;
    }
  }
}

export async function decodeGifFrames(
  bytes: Uint8Array,
  generatePreviewUrls = true
): Promise<DecodedGifFrame[]> {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const parsed = parseGIF(buf as ArrayBuffer);
  const rawFrames = decompressFrames(parsed, true);
  if (!rawFrames || rawFrames.length === 0) throw new Error('未能解析出任何 GIF 动画帧');

  const width = parsed.lsd.width;
  const height = parsed.lsd.height;
  const composite = new Uint8ClampedArray(width * height * 4);
  const out: DecodedGifFrame[] = [];

  for (let i = 0; i < rawFrames.length; i += 1) {
    const f = rawFrames[i];
    const prevSnapshot = f.disposalType === 3 ? new Uint8ClampedArray(composite) : null;
    compositePatchIntoBuffer(composite, width, f.patch, f.dims);
    const frameCopy = new Uint8ClampedArray(composite);
    const imageData = createImageDataCompat(frameCopy, width, height);
    let previewUrl = '';
    if (generatePreviewUrls && typeof document !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const blob = await imageDataToPreviewPngBlob(imageData);
        previewUrl = URL.createObjectURL(blob);
      } catch {
        previewUrl = '';
      }
    }
    out.push({
      index: i,
      delayMs: Math.max(20, f.delay || 100),
      width,
      height,
      imageData,
      previewUrl,
    });
    if (f.disposalType === 2) clearRectInBuffer(composite, width, f.dims);
    else if (prevSnapshot) composite.set(prevSnapshot);
  }
  return out;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = Number.parseInt(full, 16);
  if (Number.isNaN(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function compositeRgbaOntoColor(imageData: ImageData, hexColor: string): Uint8ClampedArray {
  const [br, bg, bb] = parseHexRgb(hexColor);
  const src = imageData.data;
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] / 255;
    out[i] = Math.round(src[i] * a + br * (1 - a));
    out[i + 1] = Math.round(src[i + 1] * a + bg * (1 - a));
    out[i + 2] = Math.round(src[i + 2] * a + bb * (1 - a));
    out[i + 3] = 255;
  }
  return out;
}

function prepareTransparentFramePixels(src: Uint8ClampedArray): {
  pixels: Uint8ClampedArray;
  hasTransparent: boolean;
} {
  let hasTransparent = false;
  for (let i = 3; i < src.length; i += 4) {
    if (src[i] < 128) {
      hasTransparent = true;
      break;
    }
  }
  if (!hasTransparent) return { pixels: src, hasTransparent: false };
  const cleaned = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    if (src[i + 3] < 128) {
      cleaned[i] = 0;
      cleaned[i + 1] = 0;
      cleaned[i + 2] = 0;
      cleaned[i + 3] = 0;
    } else {
      cleaned[i] = src[i];
      cleaned[i + 1] = src[i + 1];
      cleaned[i + 2] = src[i + 2];
      cleaned[i + 3] = 255;
    }
  }
  return { pixels: cleaned, hasTransparent: true };
}

function encodeSingleGifFrame(
  imageData: ImageData,
  maxColors: number,
  backgroundColor?: string
): {
  indexed: Uint8Array;
  palette: number[][];
  transparent: boolean;
  transparentIndex: number;
} {
  const useSolidBg = Boolean(backgroundColor && backgroundColor !== 'transparent');
  if (useSolidBg) {
    const flat = compositeRgbaOntoColor(imageData, backgroundColor!);
    const palette = quantize(flat, maxColors, { format: 'rgb565' });
    const indexed = applyPalette(flat, palette, 'rgb565');
    return { indexed, palette, transparent: false, transparentIndex: 0 };
  }
  const { pixels, hasTransparent } = prepareTransparentFramePixels(imageData.data);
  if (!hasTransparent) {
    const palette = quantize(pixels, maxColors, { format: 'rgb565' });
    const indexed = applyPalette(pixels, palette, 'rgb565');
    return { indexed, palette, transparent: false, transparentIndex: 0 };
  }
  const palette = quantize(pixels, maxColors, { format: 'rgba4444', oneBitAlpha: true });
  let transparentIndex = palette.findIndex((entry) => entry.length >= 4 && entry[3] === 0);
  if (transparentIndex < 0) {
    if (palette.length < 256) {
      transparentIndex = palette.length;
      palette.push([0, 0, 0, 0]);
    } else {
      transparentIndex = palette.length - 1;
      palette[transparentIndex] = [0, 0, 0, 0];
    }
  }
  const indexed = applyPalette(pixels, palette, 'rgba4444');
  for (let p = 0; p < indexed.length; p += 1) {
    if (pixels[p * 4 + 3] === 0) indexed[p] = transparentIndex;
  }
  return { indexed, palette, transparent: true, transparentIndex };
}

export function subsampleGifFrames<T extends { delayMs: number }>(
  frames: readonly T[],
  stride: GifFrameKeepStride
): T[] {
  if (stride <= 1 || frames.length <= 1) return [...frames];
  const out: T[] = [];
  for (let i = 0; i < frames.length; i += stride) {
    let totalDelay = 0;
    const end = Math.min(frames.length, i + stride);
    for (let j = i; j < end; j += 1) {
      totalDelay += Math.max(20, frames[j].delayMs || 100);
    }
    out.push({ ...frames[i], delayMs: totalDelay });
  }
  return out;
}

export function encodeRgbaFramesToGif(
  frames: ReadonlyArray<{ imageData: ImageData; delayMs: number }>,
  opts: GifEncodeOptions = {}
): { bytes: Uint8Array; blobUrl: string; width: number; height: number } {
  if (frames.length === 0) throw new Error('至少需要 1 帧图像才能编码 GIF');
  const ordered = opts.reverse ? [...frames].reverse() : [...frames];
  const speed = Math.max(0.25, Math.min(4, opts.speedMultiplier ?? 1));
  const maxColors = Math.max(8, Math.min(256, opts.maxColors ?? 256));
  const repeat = opts.repeat ?? 0;
  const encoder = GIFEncoder();

  for (let i = 0; i < ordered.length; i += 1) {
    const { imageData, delayMs } = ordered[i];
    const encoded = encodeSingleGifFrame(imageData, maxColors, opts.backgroundColor);
    const finalDelay = Math.max(20, Math.round((delayMs || opts.defaultDelayMs || 100) / speed));
    encoder.writeFrame(encoded.indexed, imageData.width, imageData.height, {
      palette: encoded.palette,
      delay: finalDelay,
      repeat: i === 0 ? repeat : undefined,
      dispose: 2,
      transparent: encoded.transparent,
      transparentIndex: encoded.transparentIndex,
    });
  }
  encoder.finish();
  const bytes = new Uint8Array(encoder.bytes());
  return {
    bytes,
    blobUrl: toBlobUrl(bytes, 'image/gif'),
    width: ordered[0].imageData.width,
    height: ordered[0].imageData.height,
  };
}

function buildFittedCanvasBuffer(params: {
  source: ImageData;
  targetW: number;
  targetH: number;
  backgroundColor?: string;
}): ImageData {
  const { source, targetW, targetH, backgroundColor } = params;
  const out = new Uint8ClampedArray(targetW * targetH * 4);
  if (backgroundColor && backgroundColor !== 'transparent') {
    const [r, g, b] = parseHexRgb(backgroundColor);
    for (let i = 0; i < out.length; i += 4) {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = 255;
    }
  }
  const offsetX = Math.floor((targetW - source.width) / 2);
  const offsetY = Math.floor((targetH - source.height) / 2);
  for (let sy = 0; sy < source.height; sy += 1) {
    const dy = offsetY + sy;
    if (dy < 0 || dy >= targetH) continue;
    for (let sx = 0; sx < source.width; sx += 1) {
      const dx = offsetX + sx;
      if (dx < 0 || dx >= targetW) continue;
      const si = (sy * source.width + sx) * 4;
      const di = (dy * targetW + dx) * 4;
      const alpha = source.data[si + 3] / 255;
      if (out[di + 3] === 0) {
        out[di] = source.data[si];
        out[di + 1] = source.data[si + 1];
        out[di + 2] = source.data[si + 2];
        out[di + 3] = source.data[si + 3];
      } else {
        out[di] = Math.round(source.data[si] * alpha + out[di] * (1 - alpha));
        out[di + 1] = Math.round(source.data[si + 1] * alpha + out[di + 1] * (1 - alpha));
        out[di + 2] = Math.round(source.data[si + 2] * alpha + out[di + 2] * (1 - alpha));
        out[di + 3] = 255;
      }
    }
  }
  return createImageDataCompat(out, targetW, targetH);
}

export async function fitImageDataToGifCanvas(params: {
  source: ImageData;
  targetW: number;
  targetH: number;
  fitMode: GifFitMode;
  backgroundColor?: string;
}): Promise<ImageData> {
  const { source, targetW, targetH, fitMode, backgroundColor } = params;
  const scale =
    fitMode === 'cover'
      ? Math.max(targetW / Math.max(1, source.width), targetH / Math.max(1, source.height))
      : Math.min(targetW / Math.max(1, source.width), targetH / Math.max(1, source.height));
  const scaledW = Math.max(1, Math.round(source.width * scale));
  const scaledH = Math.max(1, Math.round(source.height * scale));
  const scaled =
    scaledW === source.width && scaledH === source.height
      ? source
      : await resizeImageData(source, { width: scaledW, height: scaledH, method: 'lanczos3' });
  if (
    scaled.width === targetW &&
    scaled.height === targetH &&
    (!backgroundColor || backgroundColor === 'transparent')
  ) {
    return scaled;
  }
  return buildFittedCanvasBuffer({ source: scaled, targetW, targetH, backgroundColor });
}

export async function composeAssetsToGif(
  assets: readonly ImageAsset[],
  opts: GifComposeOptions
): Promise<{ bytes: Uint8Array; blobUrl: string; width: number; height: number }> {
  if (assets.length < 2) throw new Error('请至少选择 2 张图片合成 GIF');
  const firstDecoded = await decodeImageToImageData(
    assets[0].originalBytes,
    assets[0].format,
    assets[0].mimeType
  );
  const targetW = Math.max(32, Math.min(1200, Math.round(opts.targetWidth)));
  const targetH = Math.max(32, Math.round((targetW * firstDecoded.height) / Math.max(1, firstDecoded.width)));
  const delayMs = Math.max(20, Math.round(1000 / Math.max(1, opts.fps)));
  const fitMode: GifFitMode = opts.fitMode ?? 'contain';
  const backgroundColor = opts.backgroundColor ?? 'transparent';
  const frames: Array<{ imageData: ImageData; delayMs: number }> = [];

  for (let i = 0; i < assets.length; i += 1) {
    const decoded =
      i === 0
        ? firstDecoded
        : await decodeImageToImageData(assets[i].originalBytes, assets[i].format, assets[i].mimeType);
    const fitted = await fitImageDataToGifCanvas({
      source: decoded.imageData,
      targetW,
      targetH,
      fitMode,
      backgroundColor,
    });
    frames.push({ imageData: fitted, delayMs });
  }
  if (isWebWorkerSupported()) {
    const res = await encodeGifFramesAsync(frames, {
      maxColors: opts.maxColors ?? 256,
      repeat: opts.repeat ?? 0,
      speedMultiplier: 1,
      reverse: false,
      defaultDelayMs: delayMs,
      backgroundColor,
    });
    return {
      bytes: res.bytes,
      blobUrl: toBlobUrl(res.bytes, 'image/gif'),
      width: res.width,
      height: res.height,
    };
  }
  return encodeRgbaFramesToGif(frames, {
    maxColors: opts.maxColors,
    repeat: opts.repeat,
    backgroundColor,
  });
}

export async function packGifFramesToZip(
  frames: readonly DecodedGifFrame[],
  baseName: string
): Promise<{ zipBytes: Uint8Array; fileName: string }> {
  const files: Record<string, Uint8Array> = {};
  const cleanBase = baseName.replace(/\.[^.]+$/, '') || 'gif';
  for (const frame of frames) {
    const encoded = await encodeImageData(frame.imageData, { format: 'png', pngLossy: false, oxipngLevel: 2 });
    files[`${cleanBase}_frame_${String(frame.index + 1).padStart(3, '0')}.png`] = encoded.bytes;
  }
  return { zipBytes: await packZipAsync(files, 6), fileName: `${cleanBase}_frames.zip` };
}
