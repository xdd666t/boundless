declare module '*.wasm?url' {
  const src: string;
  export default src;
}

declare module '@jsquash/jpeg/codec/enc/mozjpeg_enc.js' {
  const factory: (opts?: Record<string, unknown>) => Promise<{
    encode: (data: Uint8ClampedArray, w: number, h: number, opts: Record<string, unknown>) => Uint8Array;
  }>;
  export default factory;
}

declare module '@jsquash/jpeg/codec/dec/mozjpeg_dec.js' {
  const factory: (opts?: Record<string, unknown>) => Promise<{
    decode: (data: Uint8Array, preserveOrientation?: boolean) => ImageData;
  }>;
  export default factory;
}

declare module '@jsquash/webp/codec/enc/webp_enc.js' {
  const factory: (opts?: Record<string, unknown>) => Promise<{
    encode: (data: Uint8ClampedArray, w: number, h: number, opts: Record<string, unknown>) => Uint8Array | null;
  }>;
  export default factory;
}

declare module '@jsquash/avif/codec/enc/avif_enc.js' {
  const factory: (opts?: Record<string, unknown>) => Promise<{
    encode: (data: Uint8Array, w: number, h: number, opts: Record<string, unknown>) => Uint8Array | null;
  }>;
  export default factory;
}

declare module '@jsquash/avif/codec/dec/avif_dec.js' {
  const factory: (opts?: Record<string, unknown>) => Promise<{
    decode: (data: Uint8Array) => ImageData | null;
  }>;
  export default factory;
}

declare module '@jsquash/jxl/codec/enc/jxl_enc.js' {
  const factory: (opts?: Record<string, unknown>) => Promise<{
    encode: (data: Uint8ClampedArray, w: number, h: number, opts: Record<string, unknown>) => Uint8Array | null;
  }>;
  export default factory;
}

declare module '@jsquash/jxl/codec/dec/jxl_dec.js' {
  const factory: (opts?: Record<string, unknown>) => Promise<{
    decode: (data: Uint8Array) => ImageData | null;
  }>;
  export default factory;
}

declare module '@jsquash/qoi/codec/enc/qoi_enc.js' {
  const factory: (opts?: Record<string, unknown>) => Promise<{
    encode: (data: Uint8ClampedArray, w: number, h: number) => Uint8Array;
  }>;
  export default factory;
}

declare module '@jsquash/qoi/codec/dec/qoi_dec.js' {
  const factory: (opts?: Record<string, unknown>) => Promise<{
    decode: (data: Uint8Array) => ImageData;
  }>;
  export default factory;
}

declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  interface HeifImage {
    get_width(): number;
    get_height(): number;
    display(
      imageData: { data: Uint8ClampedArray; width: number; height: number },
      cb: (displayData: { data: Uint8ClampedArray; width: number; height: number } | null) => void
    ): void;
    free(): void;
  }
  interface HeifModule {
    HeifDecoder: new () => { decode(data: Uint8Array): HeifImage[] };
  }
  const loader: () => Promise<HeifModule> | HeifModule;
  export default loader;
}

declare module 'utif2' {
  interface TiffIfd {
    width: number;
    height: number;
    [key: string]: unknown;
  }
  const UTIF: {
    decode(buffer: ArrayBuffer | Uint8Array): TiffIfd[];
    decodeImage(buffer: ArrayBuffer | Uint8Array, ifd: TiffIfd): void;
    toRGBA8(ifd: TiffIfd): Uint8Array;
    encodeImage(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): ArrayBuffer;
  };
  export default UTIF;
}

declare module 'gifenc' {
  export interface GifFrameOptions {
    palette?: number[][];
    delay?: number;
    transparent?: boolean;
    transparentIndex?: number;
    dispose?: number;
    repeat?: number;
  }
  export interface GifEncoderInstance {
    writeFrame(index: Uint8Array, width: number, height: number, opts?: GifFrameOptions): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
  }
  export function GIFEncoder(): GifEncoderInstance;
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    options?: { format?: 'rgb565' | 'rgb444' | 'rgba4444'; oneBitAlpha?: boolean | number; clearAlpha?: boolean; clearAlphaThreshold?: number; clearAlphaColor?: number }
  ): number[][];
  export function applyPalette(
    rgba: Uint8Array | Uint8ClampedArray,
    palette: number[][],
    format?: 'rgb565' | 'rgb444' | 'rgba4444'
  ): Uint8Array;
}
