import type { DecodedImageData } from './types';
import {
  isWebWorkerSupported,
  sharedComputePool,
} from '../worker/computeWorkerPool';
import {
  cloneToTransferableBytes,
  fromRawImageBuffer,
} from '../worker/protocol';
import { getWasmKeysForDecode } from '../worker/wasmModuleLoader';
import {
  getAvifDecoder,
  getJxlDecoder,
  getLibHeifWasm,
  getQoiDecoder,
} from './wasmInit';

function toBlobPart(bytes: Uint8Array): BlobPart {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function createImageDataCompat(
  data: Uint8ClampedArray,
  width: number,
  height: number
): ImageData {
  if (typeof ImageData === 'function') {
    const copy = new Uint8ClampedArray(data.byteLength);
    copy.set(data);
    return new ImageData(copy, width, height);
  }
  return { data, width, height, colorSpace: 'srgb' } as ImageData;
}

function detectAlpha(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true;
  }
  return false;
}

export function imageDataToCanvas(imageData: ImageData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

export function flattenAlphaWithBackground(
  source: ImageData,
  hexColor = '#ffffff'
): ImageData {
  const clean = /^#?([0-9a-f]{6})$/i.exec(hexColor.trim());
  const num = clean ? Number.parseInt(clean[1], 16) : 0xffffff;
  const bgR = (num >> 16) & 0xff;
  const bgG = (num >> 8) & 0xff;
  const bgB = num & 0xff;

  const out = new Uint8ClampedArray(source.data.length);
  const src = source.data;
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] / 255;
    const inv = 1 - a;
    out[i] = Math.round(src[i] * a + bgR * inv);
    out[i + 1] = Math.round(src[i + 1] * a + bgG * inv);
    out[i + 2] = Math.round(src[i + 2] * a + bgB * inv);
    out[i + 3] = 255;
  }
  return createImageDataCompat(out, source.width, source.height);
}

async function decodeWithCanvasBitmap(
  bytes: Uint8Array,
  mimeType: string,
  svgScale = 1
): Promise<DecodedImageData> {
  const blob = new Blob([toBlobPart(bytes)], { type: mimeType || 'image/png' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法解码图片数据'));
      el.src = url;
    });
    const baseW = Math.max(1, img.naturalWidth || img.width);
    const baseH = Math.max(1, img.naturalHeight || img.height);
    const scale = mimeType === 'image/svg+xml' ? Math.max(1, Math.min(4, svgScale)) : 1;
    const w = Math.round(baseW * scale);
    const h = Math.round(baseH * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    return { imageData, width: w, height: h, hasAlpha: detectAlpha(imageData.data) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeHeifBytes(bytes: Uint8Array): Promise<DecodedImageData> {
  const libheif = await getLibHeifWasm();
  const decoder = new libheif.HeifDecoder();
  const images = decoder.decode(bytes);
  if (!images || images.length === 0) throw new Error('HEIC/HEIF 文件中未包含有效图像');
  const primary = images[0];
  try {
    const width = primary.get_width();
    const height = primary.get_height();
    const rgba = new Uint8ClampedArray(width * height * 4);
    await new Promise<void>((resolve, reject) => {
      primary.display({ data: rgba, width, height }, (displayData) => {
        if (!displayData) reject(new Error('HEIC/HEIF 解码渲染失败'));
        else resolve();
      });
    });
    const imageData = createImageDataCompat(rgba, width, height);
    return { imageData, width, height, hasAlpha: detectAlpha(imageData.data) };
  } finally {
    primary.free?.();
  }
}

async function decodeTiffBytes(bytes: Uint8Array): Promise<DecodedImageData> {
  const { default: UTIF } = await import('utif2');
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const buffer = copy.buffer;
  const ifds = UTIF.decode(buffer);
  if (!ifds || ifds.length === 0) throw new Error('TIFF 文件解码失败');
  UTIF.decodeImage(buffer, ifds[0]);
  const rgba = new Uint8ClampedArray(UTIF.toRGBA8(ifds[0]));
  const width = ifds[0].width;
  const height = ifds[0].height;
  const imageData = createImageDataCompat(rgba, width, height);
  return { imageData, width, height, hasAlpha: detectAlpha(imageData.data) };
}

async function decodeWasmFormat(bytes: Uint8Array, format: 'avif' | 'jxl' | 'qoi'): Promise<DecodedImageData> {
  const mod =
    format === 'avif'
      ? await getAvifDecoder()
      : format === 'jxl'
        ? await getJxlDecoder()
        : await getQoiDecoder();
  const decoded = mod.decode(bytes);
  if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
    throw new Error(`${format.toUpperCase()} WASM 解码失败`);
  }
  const imageData = createImageDataCompat(decoded.data, decoded.width, decoded.height);
  return { imageData, width: imageData.width, height: imageData.height, hasAlpha: detectAlpha(imageData.data) };
}

export async function decodeImageToImageData(
  bytes: Uint8Array,
  format: string,
  mimeType = '',
  svgScale = 1,
  signal?: AbortSignal
): Promise<DecodedImageData> {
  const fmt = format.toLowerCase();
  if (fmt !== 'svg' && isWebWorkerSupported()) {
    try {
      const cloned = cloneToTransferableBytes(bytes);
      const res = await sharedComputePool.run(
        'decode-image',
        { bytes: cloned, format: fmt, mimeType, svgScale },
        { wasmKeys: getWasmKeysForDecode(fmt), transfer: [cloned.buffer], signal }
      );
      return {
        imageData: fromRawImageBuffer(res.image),
        width: res.image.width,
        height: res.image.height,
        hasAlpha: res.hasAlpha,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      // Fall back to main-thread decoder if OffscreenCanvas is unavailable
    }
  }
  if (fmt === 'heic' || fmt === 'heif') return decodeHeifBytes(bytes);
  if (fmt === 'tif' || fmt === 'tiff') return decodeTiffBytes(bytes);
  if (fmt === 'jxl') return decodeWasmFormat(bytes, 'jxl');
  if (fmt === 'qoi') return decodeWasmFormat(bytes, 'qoi');
  if (fmt === 'avif') {
    try {
      return await decodeWithCanvasBitmap(bytes, 'image/avif');
    } catch {
      return decodeWasmFormat(bytes, 'avif');
    }
  }
  return decodeWithCanvasBitmap(bytes, mimeType || (fmt === 'svg' ? 'image/svg+xml' : `image/${fmt}`), svgScale);
}

export async function imageDataToPreviewPngBlob(imageData: ImageData): Promise<Blob> {
  const canvas = imageDataToCanvas(imageData);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('无法生成预览图 Blob'));
    }, 'image/png');
  });
}
