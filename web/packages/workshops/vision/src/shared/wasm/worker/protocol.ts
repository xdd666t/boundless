import type { ColorAdjustments } from '../../webgl/colorTypes';
import type { RgbHistogramData } from '../../webgl/histogram';
import type {
  AutoTrimOptions,
  EncodeImageOptions,
  PadCanvasOptions,
  ResizeImageOptions,
  SvgOptimizeOptions,
} from '../codecs/types';
import type { CropMaskShape } from '../codecs/resizeImage';

export type WasmCodecKey =
  | 'mozjpeg_enc'
  | 'webp_enc'
  | 'avif_enc'
  | 'avif_dec'
  | 'jxl_enc'
  | 'jxl_dec'
  | 'qoi_enc'
  | 'qoi_dec'
  | 'squoosh_png'
  | 'squoosh_oxipng'
  | 'libimagequant'
  | 'squoosh_resize';

export interface RawImageBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface WorkerGifFrameInput {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  delayMs: number;
}

export interface WorkerTaskMap {
  'encode-image': {
    req: { image: RawImageBuffer; options: EncodeImageOptions };
    res: { bytes: Uint8Array; mimeType: string; format: string; width: number; height: number; durationMs: number };
  };
  'decode-image': {
    req: { bytes: Uint8Array; format: string; mimeType: string; svgScale?: number };
    res: { image: RawImageBuffer; hasAlpha: boolean };
  };
  'resize-image': {
    req: { image: RawImageBuffer; options: ResizeImageOptions };
    res: { image: RawImageBuffer };
  };
  'auto-trim': {
    req: { image: RawImageBuffer; options: AutoTrimOptions };
    res: { image: RawImageBuffer; trimmed: boolean; rect: { x: number; y: number; width: number; height: number } };
  };
  'pad-canvas': {
    req: { image: RawImageBuffer; options: PadCanvasOptions };
    res: { image: RawImageBuffer };
  };
  'shape-mask': {
    req: { image: RawImageBuffer; shape: CropMaskShape; radiusPercent: number };
    res: { image: RawImageBuffer };
  };
  'quality-metrics': {
    req: {
      original: RawImageBuffer;
      processedBytes?: Uint8Array;
      processedFormat?: string;
      processedMimeType?: string;
      processed?: RawImageBuffer;
      flattenOpaqueBg?: boolean;
      includeDiffImage?: boolean;
      threshold?: number;
      diffColor?: [number, number, number];
    };
    res: {
      ssim: number;
      psnr: number;
      diffPixels: number;
      diffRatio: number;
      diffImage?: RawImageBuffer;
      heatmapPngBytes?: Uint8Array;
    };
  };
  'target-size-search': {
    req: {
      image: RawImageBuffer;
      baseOptions: EncodeImageOptions;
      targetBytes: number;
      maxIterations: number;
      minQuality: number;
      maxQuality: number;
    };
    res: {
      result: { bytes: Uint8Array; mimeType: string; format: string; width: number; height: number; durationMs: number };
      quality: number;
      iterations: number;
      reached: boolean;
    };
  };
  'optimize-svg': {
    req: { svgSource: string; options: SvgOptimizeOptions };
    res: { svg: string; originalBytes: number; optimizedBytes: number; savedPercent: number };
  };
  'zip-pack': {
    req: { entries: Array<{ name: string; bytes: Uint8Array }>; level?: number };
    res: { bytes: Uint8Array };
  };
  'color-cpu-adjust': {
    req: { image: RawImageBuffer; adjustments: ColorAdjustments; withHistogram?: boolean };
    res: { image: RawImageBuffer; histogram?: RgbHistogramData };
  };
  'color-preset-thumbs': {
    req: { thumb: RawImageBuffer; presets: Array<{ id: string; adjustments: ColorAdjustments }> };
    res: { items: Array<{ id: string; image: RawImageBuffer }> };
  };
  'gif-encode': {
    req: {
      frames: WorkerGifFrameInput[];
      maxColors: number;
      repeat: number;
      speedMultiplier: number;
      reverse: boolean;
      defaultDelayMs: number;
      backgroundColor?: string;
    };
    res: { bytes: Uint8Array; width: number; height: number };
  };
}

export type WorkerOpName = keyof WorkerTaskMap;

export interface WorkerRequestMessage<K extends WorkerOpName = WorkerOpName> {
  id: number;
  op: K;
  payload: WorkerTaskMap[K]['req'];
  wasmModules?: Partial<Record<WasmCodecKey, WebAssembly.Module>>;
}

export interface WorkerResponseMessage {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export function cloneToTransferableClamped(src: Uint8ClampedArray): Uint8ClampedArray {
  const copy = new Uint8ClampedArray(src.byteLength);
  copy.set(src);
  return copy;
}

export function cloneToTransferableBytes(src: Uint8Array): Uint8Array {
  const copy = new Uint8Array(src.byteLength);
  copy.set(src);
  return copy;
}

export function toRawImageBuffer(imageData: ImageData): RawImageBuffer {
  return {
    data: cloneToTransferableClamped(imageData.data),
    width: imageData.width,
    height: imageData.height,
  };
}

export function fromRawImageBuffer(raw: RawImageBuffer): ImageData {
  if (typeof ImageData === 'function') {
    const buf =
      raw.data.byteOffset === 0 && raw.data.byteLength === raw.data.buffer.byteLength
        ? raw.data
        : cloneToTransferableClamped(raw.data);
    return new ImageData(buf as Uint8ClampedArray<ArrayBuffer>, raw.width, raw.height);
  }
  return { data: raw.data, width: raw.width, height: raw.height, colorSpace: 'srgb' } as ImageData;
}
