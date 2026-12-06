import { compileWasmModule } from '../loadWasmBinary';

const instanceCache = new Map<string, Promise<unknown>>();

function cached<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const existing = instanceCache.get(key);
  if (existing) return existing as Promise<T>;
  const promise = loader().catch((err) => {
    instanceCache.delete(key);
    throw err;
  });
  instanceCache.set(key, promise);
  return promise;
}

async function initEmscriptenFromUrl<T>(
  factory: (opts?: Record<string, unknown>) => Promise<T>,
  wasmUrl: string
): Promise<T> {
  const compiled = await compileWasmModule(wasmUrl);
  return factory({
    noInitialRun: true,
    locateFile: (path: string) => path,
    instantiateWasm: (
      imports: WebAssembly.Imports,
      callback: (instance: WebAssembly.Instance) => void
    ) => {
      const instance = new WebAssembly.Instance(compiled, imports);
      callback(instance);
      return instance.exports;
    },
  });
}

export function getMozJpegEncoder() {
  return cached('mozjpeg_enc', async () => {
    const [{ default: factory }, { default: wasmUrl }] = await Promise.all([
      import('@jsquash/jpeg/codec/enc/mozjpeg_enc.js'),
      import('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?url'),
    ]);
    return initEmscriptenFromUrl(factory, wasmUrl);
  });
}

export function getWebpEncoder() {
  return cached('webp_enc', async () => {
    const [{ default: factory }, { default: wasmUrl }] = await Promise.all([
      import('@jsquash/webp/codec/enc/webp_enc.js'),
      import('@jsquash/webp/codec/enc/webp_enc.wasm?url'),
    ]);
    return initEmscriptenFromUrl(factory, wasmUrl);
  });
}

export function getAvifEncoder() {
  return cached('avif_enc', async () => {
    const [{ default: factory }, { default: wasmUrl }] = await Promise.all([
      import('@jsquash/avif/codec/enc/avif_enc.js'),
      import('@jsquash/avif/codec/enc/avif_enc.wasm?url'),
    ]);
    return initEmscriptenFromUrl(factory, wasmUrl);
  });
}

export function getAvifDecoder() {
  return cached('avif_dec', async () => {
    const [{ default: factory }, { default: wasmUrl }] = await Promise.all([
      import('@jsquash/avif/codec/dec/avif_dec.js'),
      import('@jsquash/avif/codec/dec/avif_dec.wasm?url'),
    ]);
    return initEmscriptenFromUrl(factory, wasmUrl);
  });
}

export function getJxlEncoder() {
  return cached('jxl_enc', async () => {
    const [{ default: factory }, { default: wasmUrl }] = await Promise.all([
      import('@jsquash/jxl/codec/enc/jxl_enc.js'),
      import('@jsquash/jxl/codec/enc/jxl_enc.wasm?url'),
    ]);
    return initEmscriptenFromUrl(factory, wasmUrl);
  });
}

export function getJxlDecoder() {
  return cached('jxl_dec', async () => {
    const [{ default: factory }, { default: wasmUrl }] = await Promise.all([
      import('@jsquash/jxl/codec/dec/jxl_dec.js'),
      import('@jsquash/jxl/codec/dec/jxl_dec.wasm?url'),
    ]);
    return initEmscriptenFromUrl(factory, wasmUrl);
  });
}

export function getQoiEncoder() {
  return cached('qoi_enc', async () => {
    const [{ default: factory }, { default: wasmUrl }] = await Promise.all([
      import('@jsquash/qoi/codec/enc/qoi_enc.js'),
      import('@jsquash/qoi/codec/enc/qoi_enc.wasm?url'),
    ]);
    return initEmscriptenFromUrl(factory, wasmUrl);
  });
}

export function getQoiDecoder() {
  return cached('qoi_dec', async () => {
    const [{ default: factory }, { default: wasmUrl }] = await Promise.all([
      import('@jsquash/qoi/codec/dec/qoi_dec.js'),
      import('@jsquash/qoi/codec/dec/qoi_dec.wasm?url'),
    ]);
    return initEmscriptenFromUrl(factory, wasmUrl);
  });
}

export function getPngWasm() {
  return cached('squoosh_png', async () => {
    const [mod, { default: wasmUrl }] = await Promise.all([
      import('@jsquash/png/codec/pkg/squoosh_png.js'),
      import('@jsquash/png/codec/pkg/squoosh_png_bg.wasm?url'),
    ]);
    const compiled = await compileWasmModule(wasmUrl);
    await mod.default(compiled);
    return mod;
  });
}

export function getOxipngWasm() {
  return cached('squoosh_oxipng', async () => {
    const [mod, { default: wasmUrl }] = await Promise.all([
      import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js'),
      import('@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm?url'),
    ]);
    const compiled = await compileWasmModule(wasmUrl);
    await mod.default(compiled);
    return mod;
  });
}

export function getLibImageQuantWasm() {
  return cached('libimagequant', async () => {
    const [mod, { default: wasmUrl }] = await Promise.all([
      import('libimagequant-wasm/wasm/libimagequant_wasm.js'),
      import('libimagequant-wasm/wasm/libimagequant_wasm_bg.wasm?url'),
    ]);
    const compiled = await compileWasmModule(wasmUrl);
    await mod.default({ module_or_path: compiled });
    return mod;
  });
}

export function getResizeWasm() {
  return cached('squoosh_resize', async () => {
    const [mod, { default: wasmUrl }] = await Promise.all([
      import('@jsquash/resize/lib/resize/pkg/squoosh_resize.js'),
      import('@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm?url'),
    ]);
    const compiled = await compileWasmModule(wasmUrl);
    await mod.default(compiled);
    return mod;
  });
}

export interface LibHeifDecodedImage {
  get_width(): number;
  get_height(): number;
  display(
    imageData: { data: Uint8ClampedArray; width: number; height: number },
    cb: (displayData: unknown) => void
  ): void;
  free?(): void;
}

export interface LibHeifModule {
  HeifDecoder: new () => { decode(data: Uint8Array): LibHeifDecodedImage[] };
}

export function getLibHeifWasm(): Promise<LibHeifModule> {
  return cached('libheif', async () => {
    const mod = await import('libheif-js/libheif-wasm/libheif-bundle.mjs');
    const loader = mod.default;
    return (typeof loader === 'function' ? await loader() : loader) as unknown as LibHeifModule;
  });
}
