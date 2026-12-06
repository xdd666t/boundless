import {
  isWebWorkerSupported,
  sharedComputePool,
} from '../worker/computeWorkerPool';
import { fromRawImageBuffer, toRawImageBuffer } from '../worker/protocol';
import { createImageDataCompat } from './decodeImage';
import type {
  AutoTrimOptions,
  PadCanvasOptions,
  ResizeAlgorithm,
  ResizeImageOptions,
} from './types';
import { getResizeWasm } from './wasmInit';

const RESIZE_METHOD_INDEX: Record<ResizeAlgorithm, number> = {
  triangle: 0,
  catrom: 1,
  mitchell: 2,
  lanczos3: 3,
};

function parseHexRgba(hex: string): [number, number, number, number] {
  if (hex === 'transparent') return [0, 0, 0, 0];
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [255, 255, 255, 255];
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff, 255];
}

export async function resizeImageData(
  source: ImageData,
  options: ResizeImageOptions,
  signal?: AbortSignal
): Promise<ImageData> {
  const targetW = Math.max(1, Math.round(options.width));
  const targetH = Math.max(1, Math.round(options.height));
  if (targetW === source.width && targetH === source.height) return source;

  if (isWebWorkerSupported()) {
    const raw = toRawImageBuffer(source);
    const res = await sharedComputePool.run(
      'resize-image',
      { image: raw, options: { ...options, width: targetW, height: targetH } },
      { wasmKeys: ['squoosh_resize'], transfer: [raw.data.buffer], signal }
    );
    return fromRawImageBuffer(res.image);
  }

  const wasmMod = await getResizeWasm();
  const methodIdx = RESIZE_METHOD_INDEX[options.method ?? 'lanczos3'] ?? 3;
  const result = wasmMod.resize(
    new Uint8Array(source.data.buffer, source.data.byteOffset, source.data.byteLength),
    source.width,
    source.height,
    targetW,
    targetH,
    methodIdx,
    options.premultiply ?? true,
    options.linearRGB ?? true
  );
  return createImageDataCompat(new Uint8ClampedArray(result), targetW, targetH);
}

function isBackgroundPixel(
  data: Uint8ClampedArray,
  idx: number,
  ref: readonly [number, number, number, number],
  tolerance: number,
  mode: NonNullable<AutoTrimOptions['mode']>
): boolean {
  const r = data[idx];
  const g = data[idx + 1];
  const b = data[idx + 2];
  const a = data[idx + 3];

  if (mode === 'transparent') return a <= tolerance;
  if (mode === 'white') {
    return a <= tolerance || (255 - r <= tolerance && 255 - g <= tolerance && 255 - b <= tolerance);
  }
  if (ref[3] <= tolerance) return a <= tolerance;
  return (
    Math.abs(r - ref[0]) <= tolerance &&
    Math.abs(g - ref[1]) <= tolerance &&
    Math.abs(b - ref[2]) <= tolerance &&
    Math.abs(a - ref[3]) <= tolerance
  );
}

function findTrimBounds(source: ImageData, options: AutoTrimOptions) {
  const { width, height, data } = source;
  const tol = Math.max(0, Math.min(64, Math.round(options.tolerance ?? 12)));
  const mode = options.mode ?? 'auto';
  const ref: [number, number, number, number] = [data[0], data[1], data[2], data[3]];
  let top = height;
  let bottom = -1;
  let left = width;
  let right = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      if (!isBackgroundPixel(data, idx, ref, tol, mode)) {
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    }
  }
  if (bottom < top || right < left) {
    return { x: 0, y: 0, width, height, trimmed: false };
  }
  const pad = Math.max(0, Math.round(options.padding ?? 0));
  const x = Math.max(0, left - pad);
  const y = Math.max(0, top - pad);
  const r = Math.min(width - 1, right + pad);
  const b = Math.min(height - 1, bottom + pad);
  return { x, y, width: r - x + 1, height: b - y + 1, trimmed: x > 0 || y > 0 || r < width - 1 || b < height - 1 };
}

export function autoTrimImageData(
  source: ImageData,
  options: AutoTrimOptions = {}
): { imageData: ImageData; trimmed: boolean; rect: { x: number; y: number; width: number; height: number } } {
  const bounds = findTrimBounds(source, options);
  if (!bounds.trimmed) {
    return { imageData: source, trimmed: false, rect: { x: 0, y: 0, width: source.width, height: source.height } };
  }
  const out = new Uint8ClampedArray(bounds.width * bounds.height * 4);
  for (let row = 0; row < bounds.height; row += 1) {
    const srcStart = ((bounds.y + row) * source.width + bounds.x) * 4;
    const dstStart = row * bounds.width * 4;
    out.set(source.data.subarray(srcStart, srcStart + bounds.width * 4), dstStart);
  }
  return {
    imageData: createImageDataCompat(out, bounds.width, bounds.height),
    trimmed: true,
    rect: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
  };
}

export function padImageData(source: ImageData, options: PadCanvasOptions): ImageData {
  const tw = Math.max(source.width, Math.round(options.targetWidth));
  const th = Math.max(source.height, Math.round(options.targetHeight));
  if (tw === source.width && th === source.height) return source;

  const [r, g, b, a] = parseHexRgba(options.backgroundColor ?? 'transparent');
  const out = new Uint8ClampedArray(tw * th * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = a;
  }

  const offsetX = Math.floor((tw - source.width) / 2);
  const offsetY = Math.floor((th - source.height) / 2);
  for (let y = 0; y < source.height; y += 1) {
    const srcStart = y * source.width * 4;
    const dstStart = ((offsetY + y) * tw + offsetX) * 4;
    out.set(source.data.subarray(srcStart, srcStart + source.width * 4), dstStart);
  }
  return createImageDataCompat(out, tw, th);
}

export type CropMaskShape = 'none' | 'rounded' | 'circle' | 'squircle';

export function applyShapeMaskToImageData(
  source: ImageData,
  shape: CropMaskShape,
  radiusPercent = 12
): ImageData {
  if (shape === 'none') return source;
  const { width, height } = source;
  const out = new Uint8ClampedArray(source.data);
  const cx = width / 2;
  const cy = height / 2;
  const rx = width / 2;
  const ry = height / 2;
  const rad = (Math.min(width, height) * Math.max(0, Math.min(50, radiusPercent))) / 100;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let inside = true;
      const dx = Math.abs(x + 0.5 - cx);
      const dy = Math.abs(y + 0.5 - cy);
      if (shape === 'circle') {
        inside = (dx / rx) ** 2 + (dy / ry) ** 2 <= 1;
      } else if (shape === 'squircle') {
        inside = (dx / rx) ** 4 + (dy / ry) ** 4 <= 1;
      } else if (shape === 'rounded' && rad > 0) {
        const qx = dx - (rx - rad);
        const qy = dy - (ry - rad);
        if (qx > 0 && qy > 0) inside = qx * qx + qy * qy <= rad * rad;
      }
      if (!inside) out[(y * width + x) * 4 + 3] = 0;
    }
  }
  return createImageDataCompat(out, width, height);
}
