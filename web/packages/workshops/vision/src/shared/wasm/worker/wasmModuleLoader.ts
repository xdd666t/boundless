import { compileWasmModule } from '../loadWasmBinary';
import type { EncodeImageOptions } from '../codecs/types';
import type { WasmCodecKey } from './protocol';

const compiledCache = new Map<WasmCodecKey, Promise<WebAssembly.Module>>();

async function resolveWasmUrl(key: WasmCodecKey): Promise<string> {
  switch (key) {
    case 'mozjpeg_enc':
      return (await import('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?url')).default;
    case 'webp_enc':
      return (await import('@jsquash/webp/codec/enc/webp_enc.wasm?url')).default;
    case 'avif_enc':
      return (await import('@jsquash/avif/codec/enc/avif_enc.wasm?url')).default;
    case 'avif_dec':
      return (await import('@jsquash/avif/codec/dec/avif_dec.wasm?url')).default;
    case 'jxl_enc':
      return (await import('@jsquash/jxl/codec/enc/jxl_enc.wasm?url')).default;
    case 'jxl_dec':
      return (await import('@jsquash/jxl/codec/dec/jxl_dec.wasm?url')).default;
    case 'qoi_enc':
      return (await import('@jsquash/qoi/codec/enc/qoi_enc.wasm?url')).default;
    case 'qoi_dec':
      return (await import('@jsquash/qoi/codec/dec/qoi_dec.wasm?url')).default;
    case 'squoosh_png':
      return (await import('@jsquash/png/codec/pkg/squoosh_png_bg.wasm?url')).default;
    case 'squoosh_oxipng':
      return (await import('@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm?url')).default;
    case 'libimagequant':
      return (await import('libimagequant-wasm/wasm/libimagequant_wasm_bg.wasm?url')).default;
    case 'squoosh_resize':
      return (await import('@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm?url')).default;
  }
}

export function getCompiledWasmModule(key: WasmCodecKey): Promise<WebAssembly.Module> {
  const existing = compiledCache.get(key);
  if (existing) return existing;
  const task = resolveWasmUrl(key)
    .then((url) => compileWasmModule(url))
    .catch((err) => {
      compiledCache.delete(key);
      throw err;
    });
  compiledCache.set(key, task);
  return task;
}

export async function loadWasmModulesForKeys(
  keys: readonly WasmCodecKey[]
): Promise<Partial<Record<WasmCodecKey, WebAssembly.Module>>> {
  if (keys.length === 0) return {};
  const unique = Array.from(new Set(keys));
  const entries = await Promise.all(
    unique.map(async (k) => [k, await getCompiledWasmModule(k)] as const)
  );
  const out: Partial<Record<WasmCodecKey, WebAssembly.Module>> = {};
  for (const [k, mod] of entries) out[k] = mod;
  return out;
}

export function getWasmKeysForEncode(opts: EncodeImageOptions): WasmCodecKey[] {
  switch (opts.format) {
    case 'jpg':
      return ['mozjpeg_enc'];
    case 'png':
      return opts.pngLossy
        ? ['squoosh_oxipng', 'libimagequant', 'squoosh_png']
        : ['squoosh_oxipng', 'squoosh_png'];
    case 'webp':
      return ['webp_enc'];
    case 'avif':
      return ['avif_enc'];
    case 'jxl':
      return ['jxl_enc'];
    case 'qoi':
      return ['qoi_enc'];
    case 'ico':
      return ['squoosh_png', 'squoosh_resize'];
    default:
      return [];
  }
}

export function getWasmKeysForDecode(format: string): WasmCodecKey[] {
  const fmt = format.toLowerCase();
  if (fmt === 'avif') return ['avif_dec'];
  if (fmt === 'jxl') return ['jxl_dec'];
  if (fmt === 'qoi') return ['qoi_dec'];
  return [];
}

export function clearCompiledWasmCache(): void {
  compiledCache.clear();
}
