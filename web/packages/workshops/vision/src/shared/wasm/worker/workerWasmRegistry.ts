import mozjpegEncFactory from '@jsquash/jpeg/codec/enc/mozjpeg_enc.js';
import webpEncFactory from '@jsquash/webp/codec/enc/webp_enc.js';
import avifEncFactory from '@jsquash/avif/codec/enc/avif_enc.js';
import avifDecFactory from '@jsquash/avif/codec/dec/avif_dec.js';
import jxlEncFactory from '@jsquash/jxl/codec/enc/jxl_enc.js';
import jxlDecFactory from '@jsquash/jxl/codec/dec/jxl_dec.js';
import qoiEncFactory from '@jsquash/qoi/codec/enc/qoi_enc.js';
import qoiDecFactory from '@jsquash/qoi/codec/dec/qoi_dec.js';
import * as pngWasmMod from '@jsquash/png/codec/pkg/squoosh_png.js';
import * as oxipngWasmMod from '@jsquash/oxipng/codec/pkg/squoosh_oxipng.js';
import * as libImageQuantMod from 'libimagequant-wasm/wasm/libimagequant_wasm.js';
import * as resizeWasmMod from '@jsquash/resize/lib/resize/pkg/squoosh_resize.js';
import libheifLoader from 'libheif-js/libheif-wasm/libheif-bundle.mjs';
import type { WasmCodecKey } from './protocol';

const moduleStore = new Map<WasmCodecKey, WebAssembly.Module>();
const instanceCache = new Map<string, Promise<unknown>>();

export function registerWorkerWasmModules(
  modules?: Partial<Record<WasmCodecKey, WebAssembly.Module>>
): void {
  if (!modules) return;
  for (const [k, mod] of Object.entries(modules)) {
    if (mod) moduleStore.set(k as WasmCodecKey, mod);
  }
}

function requireModule(key: WasmCodecKey): WebAssembly.Module {
  const mod = moduleStore.get(key);
  if (!mod) throw new Error(`Worker missing compiled WASM module: ${key}`);
  return mod;
}

function cachedInstance<T>(key: string, init: () => Promise<T>): Promise<T> {
  const existing = instanceCache.get(key);
  if (existing) return existing as Promise<T>;
  const promise = init().catch((err) => {
    instanceCache.delete(key);
    throw err;
  });
  instanceCache.set(key, promise);
  return promise;
}

function initEmscripten<T>(
  factory: (opts?: Record<string, unknown>) => Promise<T>,
  key: WasmCodecKey
): Promise<T> {
  const compiled = requireModule(key);
  return factory({
    noInitialRun: true,
    // Avoid Emscripten's `new URL("xxx.wasm", self.location.href)` fallback, which throws
    // `Failed to construct 'URL': Invalid URL` inside inline blob:/data: workers.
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

export const workerWasm = {
  mozjpegEnc: () => cachedInstance('mozjpeg_enc', () => initEmscripten(mozjpegEncFactory, 'mozjpeg_enc')),
  webpEnc: () => cachedInstance('webp_enc', () => initEmscripten(webpEncFactory, 'webp_enc')),
  avifEnc: () => cachedInstance('avif_enc', () => initEmscripten(avifEncFactory, 'avif_enc')),
  avifDec: () => cachedInstance('avif_dec', () => initEmscripten(avifDecFactory, 'avif_dec')),
  jxlEnc: () => cachedInstance('jxl_enc', () => initEmscripten(jxlEncFactory, 'jxl_enc')),
  jxlDec: () => cachedInstance('jxl_dec', () => initEmscripten(jxlDecFactory, 'jxl_dec')),
  qoiEnc: () => cachedInstance('qoi_enc', () => initEmscripten(qoiEncFactory, 'qoi_enc')),
  qoiDec: () => cachedInstance('qoi_dec', () => initEmscripten(qoiDecFactory, 'qoi_dec')),
  png: () =>
    cachedInstance('squoosh_png', async () => {
      await pngWasmMod.default(requireModule('squoosh_png'));
      return pngWasmMod;
    }),
  oxipng: () =>
    cachedInstance('squoosh_oxipng', async () => {
      await oxipngWasmMod.default(requireModule('squoosh_oxipng'));
      return oxipngWasmMod;
    }),
  libImageQuant: () =>
    cachedInstance('libimagequant', async () => {
      await libImageQuantMod.default({ module_or_path: requireModule('libimagequant') });
      return libImageQuantMod;
    }),
  resize: () =>
    cachedInstance('squoosh_resize', async () => {
      await resizeWasmMod.default(requireModule('squoosh_resize'));
      return resizeWasmMod;
    }),
  libheif: (): Promise<import('../codecs/wasmInit').LibHeifModule> =>
    cachedInstance('libheif', async () => {
      return (typeof libheifLoader === 'function'
        ? await libheifLoader()
        : libheifLoader) as unknown as import('../codecs/wasmInit').LibHeifModule;
    }),
};
