import { defaultOptions as DEFAULT_JPEG_OPTS } from '@jsquash/jpeg/meta';
import { defaultOptions as DEFAULT_WEBP_OPTS } from '@jsquash/webp/meta';
import { defaultOptions as DEFAULT_AVIF_OPTS } from '@jsquash/avif/meta';
import { defaultOptions as DEFAULT_JXL_OPTS } from '@jsquash/jxl/meta';
import UTIF from 'utif2';
import { buildMultiFrameIco, encodeBmpRgba } from '../codecs/binaryContainers';
import type { EncodeImageOptions, ResizeAlgorithm, ResizeImageOptions } from '../codecs/types';
import type { RawImageBuffer, WorkerTaskMap } from './protocol';
import { workerWasm } from './workerWasmRegistry';

const FORMAT_TO_MIME: Record<EncodeImageOptions['format'], string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  jxl: 'image/jxl',
  qoi: 'image/qoi',
  tiff: 'image/tiff',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
};

const RESIZE_METHOD_INDEX: Record<ResizeAlgorithm, number> = {
  triangle: 0,
  catrom: 1,
  mitchell: 2,
  lanczos3: 3,
};

function detectAlpha(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true;
  }
  return false;
}

export function flattenAlphaRaw(source: RawImageBuffer, hexColor = '#ffffff'): RawImageBuffer {
  const clean = /^#?([0-9a-f]{6})$/i.exec(hexColor.trim());
  const num = clean ? Number.parseInt(clean[1], 16) : 0xffffff;
  const bgR = (num >> 16) & 0xff;
  const bgG = (num >> 8) & 0xff;
  const bgB = num & 0xff;
  const src = source.data;
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] / 255;
    const inv = 1 - a;
    out[i] = Math.round(src[i] * a + bgR * inv);
    out[i + 1] = Math.round(src[i + 1] * a + bgG * inv);
    out[i + 2] = Math.round(src[i + 2] * a + bgB * inv);
    out[i + 3] = 255;
  }
  return { data: out, width: source.width, height: source.height };
}

export async function workerResizeRaw(
  source: RawImageBuffer,
  options: ResizeImageOptions
): Promise<RawImageBuffer> {
  const targetW = Math.max(1, Math.round(options.width));
  const targetH = Math.max(1, Math.round(options.height));
  if (targetW === source.width && targetH === source.height) return source;
  const wasmMod = await workerWasm.resize();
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
  return { data: new Uint8ClampedArray(result), width: targetW, height: targetH };
}

async function encodePngWorker(image: RawImageBuffer, opts: EncodeImageOptions): Promise<Uint8Array> {
  const level = Math.max(1, Math.min(6, Math.round(opts.oxipngLevel ?? 2)));
  const oxipng = await workerWasm.oxipng();

  if (opts.pngLossy) {
    try {
      const liq = await workerWasm.libImageQuant();
      const quantizer = new liq.ImageQuantizer();
      try {
        const colors = Math.max(2, Math.min(256, Math.round(opts.pngColors ?? 256)));
        const targetQ = Math.max(10, Math.min(100, Math.round(opts.quality ?? 82)));
        const speed = Math.max(1, Math.min(10, Math.round(opts.pngQuantSpeed ?? 4)));
        quantizer.setMaxColors(colors);
        quantizer.setQuality(0, targetQ);
        quantizer.setSpeed(speed);
        const quantResult = quantizer.quantizeImage(image.data, image.width, image.height);
        try {
          quantResult.setDithering(Math.max(0, Math.min(1, opts.pngDither ?? 0.85)));
          const palette = quantResult.getPalette();
          const indices = quantResult.getPaletteIndices(image.data, image.width, image.height);
          const indexedPng = liq.encode_palette_to_png(indices, palette, image.width, image.height);
          return new Uint8Array(oxipng.optimise(indexedPng, level, false, true));
        } finally {
          quantResult.free();
        }
      } finally {
        quantizer.free();
      }
    } catch {
      // Fall back to lossless OxiPNG if quantization fails
    }
  }

  const pngMod = await workerWasm.png();
  const rawView = new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength);
  const rawPng = pngMod.encode(rawView, image.width, image.height, 8);
  return new Uint8Array(oxipng.optimise(rawPng, level, false, true));
}

async function encodeIcoWorker(image: RawImageBuffer, opts: EncodeImageOptions): Promise<Uint8Array> {
  const sizes = (opts.icoSizes && opts.icoSizes.length > 0 ? opts.icoSizes : [16, 32, 48, 64, 128, 256])
    .filter((s) => s >= 16 && s <= 256);
  const pngMod = await workerWasm.png();
  const frames = [];
  for (const size of sizes) {
    const resized = await workerResizeRaw(image, { width: size, height: size, method: 'lanczos3' });
    const view = new Uint8Array(resized.data.buffer, resized.data.byteOffset, resized.data.byteLength);
    frames.push({ width: size, height: size, pngBytes: new Uint8Array(pngMod.encode(view, size, size, 8)) });
  }
  return buildMultiFrameIco(frames);
}

async function dispatchEncode(image: RawImageBuffer, opts: EncodeImageOptions): Promise<Uint8Array> {
  switch (opts.format) {
    case 'jpg': {
      const flat = flattenAlphaRaw(image, opts.backgroundColor ?? '#ffffff');
      const mod = await workerWasm.mozjpegEnc();
      const quality = Math.max(1, Math.min(100, Math.round(opts.quality ?? 80)));
      return new Uint8Array(
        mod.encode(flat.data, flat.width, flat.height, {
          ...DEFAULT_JPEG_OPTS,
          quality,
          progressive: opts.progressive ?? true,
          chroma_subsample: opts.chromaSubsample === false ? 1 : 2,
          trellis_multipass: opts.trellisMultipass ?? true,
          optimize_coding: true,
        })
      );
    }
    case 'png':
      return encodePngWorker(image, opts);
    case 'webp': {
      const mod = await workerWasm.webpEnc();
      const res = mod.encode(image.data, image.width, image.height, {
        ...DEFAULT_WEBP_OPTS,
        quality: Math.max(1, Math.min(100, Math.round(opts.quality ?? 82))),
        lossless: opts.lossless ? 1 : 0,
        method: Math.max(0, Math.min(6, Math.round(opts.webpMethod ?? 4))),
        alpha_quality: Math.max(0, Math.min(100, Math.round(opts.alphaQuality ?? 90))),
      });
      if (!res) throw new Error('WebP WASM 编码失败');
      return new Uint8Array(res);
    }
    case 'avif': {
      const mod = await workerWasm.avifEnc();
      const lossless = Boolean(opts.lossless);
      const quality = lossless ? 100 : Math.max(1, Math.min(100, Math.round(opts.quality ?? 65)));
      const view = new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength);
      const res = mod.encode(view, image.width, image.height, {
        ...DEFAULT_AVIF_OPTS,
        quality,
        qualityAlpha: lossless ? -1 : Math.max(1, Math.min(100, Math.round(opts.alphaQuality ?? quality))),
        speed: Math.max(0, Math.min(10, Math.round(opts.avifSpeed ?? 6))),
        subsample: lossless ? 3 : 1,
      });
      if (!res) throw new Error('AVIF WASM 编码失败');
      return new Uint8Array(res);
    }
    case 'jxl': {
      const mod = await workerWasm.jxlEnc();
      const lossless = Boolean(opts.lossless);
      const res = mod.encode(image.data, image.width, image.height, {
        ...DEFAULT_JXL_OPTS,
        quality: lossless ? 100 : Math.max(1, Math.min(100, Math.round(opts.quality ?? 78))),
        effort: Math.max(1, Math.min(9, Math.round(opts.jxlEffort ?? 5))),
        lossless,
      });
      if (!res) throw new Error('JXL WASM 编码失败');
      return new Uint8Array(res);
    }
    case 'qoi':
      return new Uint8Array((await workerWasm.qoiEnc()).encode(image.data, image.width, image.height));
    case 'tiff':
      return new Uint8Array(UTIF.encodeImage(image.data, image.width, image.height));
    case 'bmp': {
      const flat = opts.backgroundColor ? flattenAlphaRaw(image, opts.backgroundColor) : image;
      return encodeBmpRgba(flat.data, flat.width, flat.height);
    }
    case 'ico':
      return encodeIcoWorker(image, opts);
  }
}

export async function handleEncodeImage(
  req: WorkerTaskMap['encode-image']['req']
): Promise<{ result: WorkerTaskMap['encode-image']['res']; transfer: Transferable[] }> {
  const start = performance.now();
  const bytes = await dispatchEncode(req.image, req.options);
  return {
    result: {
      bytes,
      mimeType: FORMAT_TO_MIME[req.options.format],
      format: req.options.format,
      width: req.image.width,
      height: req.image.height,
      durationMs: Math.max(1, Math.round(performance.now() - start)),
    },
    transfer: [bytes.buffer],
  };
}

export async function handleTargetSizeSearch(
  req: WorkerTaskMap['target-size-search']['req']
): Promise<{ result: WorkerTaskMap['target-size-search']['res']; transfer: Transferable[] }> {
  const targetBytes = Math.max(1024, Math.round(req.targetBytes));
  const maxIter = Math.max(1, Math.min(8, req.maxIterations));
  let low = Math.max(1, Math.round(req.minQuality));
  let high = Math.min(100, Math.round(req.maxQuality));
  let bestUnder: { quality: number; result: WorkerTaskMap['encode-image']['res'] } | null = null;
  let smallestOver: { quality: number; result: WorkerTaskMap['encode-image']['res'] } | null = null;
  let iterations = 0;

  const encodeAt = async (q: number) => {
    const start = performance.now();
    const bytes = await dispatchEncode(req.image, { ...req.baseOptions, quality: q });
    return {
      bytes,
      mimeType: FORMAT_TO_MIME[req.baseOptions.format],
      format: req.baseOptions.format,
      width: req.image.width,
      height: req.image.height,
      durationMs: Math.max(1, Math.round(performance.now() - start)),
    };
  };

  while (low <= high && iterations < maxIter) {
    const mid = Math.floor((low + high) / 2);
    iterations += 1;
    const encoded = await encodeAt(mid);
    if (encoded.bytes.byteLength <= targetBytes) {
      bestUnder = { quality: mid, result: encoded };
      low = mid + 1;
    } else {
      if (!smallestOver || encoded.bytes.byteLength < smallestOver.result.bytes.byteLength) {
        smallestOver = { quality: mid, result: encoded };
      }
      high = mid - 1;
    }
  }

  const chosen = bestUnder
    ? { ...bestUnder, iterations, reached: true }
    : smallestOver
      ? { ...smallestOver, iterations, reached: false }
      : (() => null)();

  const finalRes = chosen ?? {
    result: await encodeAt(low),
    quality: low,
    iterations: iterations + 1,
    reached: false,
  };
  if (!chosen) finalRes.reached = finalRes.result.bytes.byteLength <= targetBytes;

  return { result: finalRes, transfer: [finalRes.result.bytes.buffer] };
}

async function decodeBitmapInWorker(bytes: Uint8Array, mimeType: string): Promise<RawImageBuffer> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    throw new Error('OffscreenCanvas unavailable in worker');
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType || 'image/png' });
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('OffscreenCanvas 2D context unavailable');
    ctx.drawImage(bitmap, 0, 0);
    const imgData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return { data: imgData.data, width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

export async function decodeRawInWorker(
  bytes: Uint8Array,
  format: string,
  mimeType: string
): Promise<{ image: RawImageBuffer; hasAlpha: boolean }> {
  const fmt = format.toLowerCase();
  if (fmt === 'heic' || fmt === 'heif') {
    const libheif = await workerWasm.libheif();
    const images = new libheif.HeifDecoder().decode(bytes);
    if (!images?.length) throw new Error('HEIC/HEIF 文件中未包含有效图像');
    const primary = images[0];
    try {
      const width = primary.get_width();
      const height = primary.get_height();
      const rgba = new Uint8ClampedArray(width * height * 4);
      await new Promise<void>((resolve, reject) => {
        primary.display({ data: rgba, width, height }, (d) => (d ? resolve() : reject(new Error('HEIC 解码失败'))));
      });
      return { image: { data: rgba, width, height }, hasAlpha: detectAlpha(rgba) };
    } finally {
      primary.free?.();
    }
  }
  if (fmt === 'tif' || fmt === 'tiff') {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const ifds = UTIF.decode(copy.buffer);
    if (!ifds?.length) throw new Error('TIFF 文件解码失败');
    UTIF.decodeImage(copy.buffer, ifds[0]);
    const rgba = new Uint8ClampedArray(UTIF.toRGBA8(ifds[0]));
    return { image: { data: rgba, width: ifds[0].width, height: ifds[0].height }, hasAlpha: detectAlpha(rgba) };
  }
  if (fmt === 'jxl' || fmt === 'qoi') {
    const mod = fmt === 'jxl' ? await workerWasm.jxlDec() : await workerWasm.qoiDec();
    const decoded = mod.decode(bytes);
    if (!decoded || decoded.width <= 0) throw new Error(`${fmt.toUpperCase()} 解码失败`);
    const data = new Uint8ClampedArray(decoded.data);
    return { image: { data, width: decoded.width, height: decoded.height }, hasAlpha: detectAlpha(data) };
  }
  if (fmt === 'avif') {
    try {
      const img = await decodeBitmapInWorker(bytes, 'image/avif');
      return { image: img, hasAlpha: detectAlpha(img.data) };
    } catch {
      const decoded = (await workerWasm.avifDec()).decode(bytes);
      if (!decoded || decoded.width <= 0) throw new Error('AVIF 解码失败');
      const data = new Uint8ClampedArray(decoded.data);
      return { image: { data, width: decoded.width, height: decoded.height }, hasAlpha: detectAlpha(data) };
    }
  }
  const img = await decodeBitmapInWorker(bytes, mimeType || `image/${fmt === 'jpg' ? 'jpeg' : fmt}`);
  return { image: img, hasAlpha: detectAlpha(img.data) };
}

export async function handleDecodeImage(
  req: WorkerTaskMap['decode-image']['req']
): Promise<{ result: WorkerTaskMap['decode-image']['res']; transfer: Transferable[] }> {
  const decoded = await decodeRawInWorker(req.bytes, req.format, req.mimeType);
  return { result: decoded, transfer: [decoded.image.data.buffer] };
}

export async function handleResizeImage(
  req: WorkerTaskMap['resize-image']['req']
): Promise<{ result: WorkerTaskMap['resize-image']['res']; transfer: Transferable[] }> {
  const image = await workerResizeRaw(req.image, req.options);
  return { result: { image }, transfer: [image.data.buffer] };
}
