import { getPlatformBridge } from '../platform';

const wasmCache = new Map<string, Promise<ArrayBuffer>>();

function extractWasmFileName(wasmUrl: string): string {
  const clean = wasmUrl.split('?')[0].split('#')[0];
  const segments = clean.split('/');
  return segments[segments.length - 1] || '';
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function fetchWasmArrayBuffer(wasmUrl: string): Promise<ArrayBuffer> {
  const bridge = getPlatformBridge();
  const isFileProtocol =
    typeof window !== 'undefined' && window.location?.protocol === 'file:';

  if (bridge.isUtools && isFileProtocol) {
    const assetName = extractWasmFileName(wasmUrl);
    if (assetName) {
      const bytes = await bridge.readBundledAsset(assetName);
      if (bytes && bytes.byteLength > 0) {
        return toArrayBuffer(bytes);
      }
    }
  }

  const response = await fetch(wasmUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch WASM binary (${response.status}): ${wasmUrl}`);
  }
  return await response.arrayBuffer();
}

export function loadWasmBinary(wasmUrl: string): Promise<ArrayBuffer> {
  const existing = wasmCache.get(wasmUrl);
  if (existing) return existing;
  const task = fetchWasmArrayBuffer(wasmUrl).catch((err) => {
    wasmCache.delete(wasmUrl);
    throw err;
  });
  wasmCache.set(wasmUrl, task);
  return task;
}

export async function compileWasmModule(wasmUrl: string): Promise<WebAssembly.Module> {
  const buffer = await loadWasmBinary(wasmUrl);
  return WebAssembly.compile(buffer);
}

export function clearWasmBinaryCache(): void {
  wasmCache.clear();
}
