import { buildMultiFrameIco, encodeBmpRgba } from './binaryContainers';
import { flattenAlphaWithBackground } from './decodeImage';
import { resizeImageData } from './resizeImage';
import type { EncodedImageResult, EncodeImageOptions } from './types';
import {
  isWebWorkerSupported,
  sharedComputePool,
} from '../worker/computeWorkerPool';
import { toRawImageBuffer } from '../worker/protocol';
import { getWasmKeysForEncode } from '../worker/wasmModuleLoader';
import {
  getAvifEncoder,
  getJxlEncoder,
  getLibImageQuantWasm,
  getMozJpegEncoder,
  getOxipngWasm,
  getPngWasm,
  getQoiEncoder,
  getWebpEncoder,
} from './wasmInit';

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

async function encodeMozJpeg(imageData: ImageData, opts: EncodeImageOptions): Promise<Uint8Array> {
  const flat = flattenAlphaWithBackground(imageData, opts.backgroundColor ?? '#ffffff');
  const [mod, { defaultOptions: DEFAULT_JPEG_OPTS }] = await Promise.all([
    getMozJpegEncoder(),
    import('@jsquash/jpeg/meta'),
  ]);
  const quality = Math.max(1, Math.min(100, Math.round(opts.quality ?? 80)));
  const chroma = opts.chromaSubsample === false ? 1 : 2;
  const result = mod.encode(flat.data, flat.width, flat.height, {
    ...DEFAULT_JPEG_OPTS,
    quality,
    progressive: opts.progressive ?? true,
    chroma_subsample: chroma,
    trellis_multipass: opts.trellisMultipass ?? true,
    optimize_coding: true,
  });
  return new Uint8Array(result);
}

async function encodePngWithWasm(imageData: ImageData, opts: EncodeImageOptions): Promise<Uint8Array> {
  const level = Math.max(1, Math.min(6, Math.round(opts.oxipngLevel ?? 2)));
  const oxipng = await getOxipngWasm();

  if (opts.pngLossy) {
    try {
      const liq = await getLibImageQuantWasm();
      const quantizer = new liq.ImageQuantizer();
      try {
        const colors = Math.max(2, Math.min(256, Math.round(opts.pngColors ?? 256)));
        const targetQ = Math.max(10, Math.min(100, Math.round(opts.quality ?? 82)));
        const speed = Math.max(1, Math.min(10, Math.round(opts.pngQuantSpeed ?? 4)));
        quantizer.setMaxColors(colors);
        quantizer.setQuality(0, targetQ);
        quantizer.setSpeed(speed);
        const quantResult = quantizer.quantizeImage(imageData.data, imageData.width, imageData.height);
        try {
          quantResult.setDithering(Math.max(0, Math.min(1, opts.pngDither ?? 0.85)));
          const palette = quantResult.getPalette();
          const indices = quantResult.getPaletteIndices(imageData.data, imageData.width, imageData.height);
          const indexedPng = liq.encode_palette_to_png(indices, palette, imageData.width, imageData.height);
          return new Uint8Array(oxipng.optimise(indexedPng, level, false, true));
        } finally {
          quantResult.free();
        }
      } finally {
        quantizer.free();
      }
    } catch {
      // Fall back gracefully to lossless OxiPNG if quantization refuses this image
    }
  }

  const pngMod = await getPngWasm();
  const rawPng = pngMod.encode(new Uint8Array(imageData.data.buffer), imageData.width, imageData.height, 8);
  return new Uint8Array(oxipng.optimise(rawPng, level, false, true));
}

async function encodeWebpWasm(imageData: ImageData, opts: EncodeImageOptions): Promise<Uint8Array> {
  const [mod, { defaultOptions: DEFAULT_WEBP_OPTS }] = await Promise.all([
    getWebpEncoder(),
    import('@jsquash/webp/meta'),
  ]);
  const lossless = Boolean(opts.lossless) ? 1 : 0;
  const result = mod.encode(imageData.data, imageData.width, imageData.height, {
    ...DEFAULT_WEBP_OPTS,
    quality: Math.max(1, Math.min(100, Math.round(opts.quality ?? 82))),
    lossless,
    method: Math.max(0, Math.min(6, Math.round(opts.webpMethod ?? 4))),
    alpha_quality: Math.max(0, Math.min(100, Math.round(opts.alphaQuality ?? 90))),
  });
  if (!result) throw new Error('WebP WASM 编码失败');
  return new Uint8Array(result);
}

async function encodeAvifWasm(imageData: ImageData, opts: EncodeImageOptions): Promise<Uint8Array> {
  const [mod, { defaultOptions: DEFAULT_AVIF_OPTS }] = await Promise.all([
    getAvifEncoder(),
    import('@jsquash/avif/meta'),
  ]);
  const lossless = Boolean(opts.lossless);
  const quality = lossless ? 100 : Math.max(1, Math.min(100, Math.round(opts.quality ?? 65)));
  const result = mod.encode(new Uint8Array(imageData.data.buffer), imageData.width, imageData.height, {
    ...DEFAULT_AVIF_OPTS,
    quality,
    qualityAlpha: lossless ? -1 : Math.max(1, Math.min(100, Math.round(opts.alphaQuality ?? quality))),
    speed: Math.max(0, Math.min(10, Math.round(opts.avifSpeed ?? 6))),
    subsample: lossless ? 3 : 1,
  });
  if (!result) throw new Error('AVIF WASM 编码失败');
  return new Uint8Array(result);
}

async function encodeJxlWasm(imageData: ImageData, opts: EncodeImageOptions): Promise<Uint8Array> {
  const [mod, { defaultOptions: DEFAULT_JXL_OPTS }] = await Promise.all([
    getJxlEncoder(),
    import('@jsquash/jxl/meta'),
  ]);
  const lossless = Boolean(opts.lossless);
  const result = mod.encode(imageData.data, imageData.width, imageData.height, {
    ...DEFAULT_JXL_OPTS,
    quality: lossless ? 100 : Math.max(1, Math.min(100, Math.round(opts.quality ?? 78))),
    effort: Math.max(1, Math.min(9, Math.round(opts.jxlEffort ?? 5))),
    lossless,
  });
  if (!result) throw new Error('JXL WASM 编码失败');
  return new Uint8Array(result);
}

async function encodeMultiIcoWasm(imageData: ImageData, opts: EncodeImageOptions): Promise<Uint8Array> {
  const sizes = (opts.icoSizes && opts.icoSizes.length > 0 ? opts.icoSizes : [16, 32, 48, 64, 128, 256])
    .filter((s) => s >= 16 && s <= 256);
  const pngMod = await getPngWasm();
  const frames = [];
  for (const size of sizes) {
    const resized =
      imageData.width === size && imageData.height === size
        ? imageData
        : await resizeImageData(imageData, { width: size, height: size, method: 'lanczos3' });
    const pngBytes = new Uint8Array(
      pngMod.encode(new Uint8Array(resized.data.buffer), resized.width, resized.height, 8)
    );
    frames.push({ width: size, height: size, pngBytes });
  }
  return buildMultiFrameIco(frames);
}

async function dispatchFormatEncoder(
  imageData: ImageData,
  opts: EncodeImageOptions
): Promise<Uint8Array> {
  switch (opts.format) {
    case 'jpg':
      return encodeMozJpeg(imageData, opts);
    case 'png':
      return encodePngWithWasm(imageData, opts);
    case 'webp':
      return encodeWebpWasm(imageData, opts);
    case 'avif':
      return encodeAvifWasm(imageData, opts);
    case 'jxl':
      return encodeJxlWasm(imageData, opts);
    case 'qoi': {
      const mod = await getQoiEncoder();
      return new Uint8Array(mod.encode(imageData.data, imageData.width, imageData.height));
    }
    case 'tiff': {
      const { default: UTIF } = await import('utif2');
      return new Uint8Array(UTIF.encodeImage(imageData.data, imageData.width, imageData.height));
    }
    case 'bmp': {
      const flat = opts.backgroundColor
        ? flattenAlphaWithBackground(imageData, opts.backgroundColor)
        : imageData;
      return encodeBmpRgba(flat.data, flat.width, flat.height);
    }
    case 'ico':
      return encodeMultiIcoWasm(imageData, opts);
  }
}

export async function encodeImageData(
  imageData: ImageData,
  opts: EncodeImageOptions,
  signal?: AbortSignal
): Promise<EncodedImageResult> {
  if (isWebWorkerSupported()) {
    const raw = toRawImageBuffer(imageData);
    return sharedComputePool.run(
      'encode-image',
      { image: raw, options: opts },
      {
        wasmKeys: getWasmKeysForEncode(opts),
        transfer: [raw.data.buffer],
        signal,
      }
    );
  }
  const start = performance.now();
  const bytes = await dispatchFormatEncoder(imageData, opts);
  return {
    bytes,
    mimeType: FORMAT_TO_MIME[opts.format],
    format: opts.format,
    width: imageData.width,
    height: imageData.height,
    durationMs: Math.max(1, Math.round(performance.now() - start)),
  };
}
