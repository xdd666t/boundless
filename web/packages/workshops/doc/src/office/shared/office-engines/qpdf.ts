import qpdfWasmUrl from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url';
import { resolvePlatformBridge } from '../platform';
import { extractAssetFileName, toArrayBufferCopy } from '../utils/fileFormat';
import { qpdfWorkerClient } from './workers/qpdfClient';

export interface QpdfRunResult {
  bytes: Uint8Array;
  exitCode: number;
  warnings: string[];
}

export interface QpdfEncryptOptions {
  userPassword: string;
  ownerPassword: string;
  allowPrint?: boolean;
  allowModify?: boolean;
  allowExtract?: boolean;
}

export interface PdfEncryptionStatus {
  isEncrypted: boolean;
  needsOpenPassword: boolean;
  isCorrupted?: boolean;
  summary: string;
}

let cachedWasmBlobUrl: string | null = null;
let cachedWasmBytes: Uint8Array | null = null;
let wasmBlobUrlPromise: Promise<string> | null = null;

function isNodeRuntimeWithoutRenderer(): boolean {
  const proc =
    typeof process !== 'undefined'
      ? (process as unknown as { versions?: { node?: string }; type?: string })
      : null;
  return Boolean(proc?.versions?.node && proc.type !== 'renderer');
}

function toAbsoluteUrl(rawUrl: string): string {
  if (typeof window === 'undefined' || !window.location?.href) return rawUrl;
  try {
    return new URL(rawUrl, window.location.href).href;
  } catch {
    return rawUrl;
  }
}

export async function resolveQpdfWasmUrl(): Promise<string> {
  if (cachedWasmBlobUrl) return cachedWasmBlobUrl;
  if (wasmBlobUrlPromise) return wasmBlobUrlPromise;

  wasmBlobUrlPromise = (async () => {
    const bridge = resolvePlatformBridge();
    const fileName = extractAssetFileName(qpdfWasmUrl);
    if (bridge.readBundledAsset && fileName) {
      const bytes = await bridge.readBundledAsset(fileName);
      if (bytes && bytes.byteLength > 0) {
        cachedWasmBytes = bytes;
        const blob = new Blob([toArrayBufferCopy(bytes)], { type: 'application/wasm' });
        cachedWasmBlobUrl = URL.createObjectURL(blob);
        return cachedWasmBlobUrl;
      }
    }
    return qpdfWasmUrl;
  })();

  try {
    return await wasmBlobUrlPromise;
  } catch (err) {
    wasmBlobUrlPromise = null;
    throw err;
  }
}

async function resolveWorkerWasmPayload(): Promise<{ wasmBytes?: Uint8Array; wasmUrl?: string }> {
  if (isNodeRuntimeWithoutRenderer()) return {};
  const url = await resolveQpdfWasmUrl();
  if (cachedWasmBytes) return { wasmBytes: cachedWasmBytes };
  return { wasmUrl: toAbsoluteUrl(url) };
}

export function resetQpdfWasmUrlCacheForTest(): void {
  if (cachedWasmBlobUrl && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(cachedWasmBlobUrl);
  }
  cachedWasmBlobUrl = null;
  cachedWasmBytes = null;
  wasmBlobUrlPromise = null;
}

export async function runQpdfCommand(
  inputPdf: Uint8Array,
  argsBuilder: (inputPath: string, outputPath: string) => string[],
  signal?: AbortSignal
): Promise<QpdfRunResult> {
  const wasmPayload = await resolveWorkerWasmPayload();
  const args = argsBuilder('/input.pdf', '/output.pdf');
  return qpdfWorkerClient.call(
    'runCommand',
    { inputPdf, args, ...wasmPayload },
    { signal, hardAbort: true }
  );
}

export async function compressPdfLossless(
  inputPdf: Uint8Array,
  signal?: AbortSignal
): Promise<QpdfRunResult> {
  return runQpdfCommand(
    inputPdf,
    (inPath, outPath) => [
      inPath,
      '--compress-streams=y',
      '--recompress-flate',
      '--compression-level=9',
      '--object-streams=generate',
      '--decode-level=generalized',
      '--optimize-images',
      outPath,
    ],
    signal
  );
}

export async function repairAndLinearizePdf(
  inputPdf: Uint8Array,
  signal?: AbortSignal
): Promise<QpdfRunResult> {
  return runQpdfCommand(inputPdf, (inPath, outPath) => [inPath, '--linearize', outPath], signal);
}

export async function decryptPdfWithQpdf(
  inputPdf: Uint8Array,
  password: string,
  signal?: AbortSignal
): Promise<QpdfRunResult> {
  return runQpdfCommand(
    inputPdf,
    (inPath, outPath) => [`--password=${password}`, '--decrypt', inPath, outPath],
    signal
  );
}

export async function encryptPdfWithQpdf(
  inputPdf: Uint8Array,
  options: QpdfEncryptOptions,
  signal?: AbortSignal
): Promise<QpdfRunResult> {
  return runQpdfCommand(
    inputPdf,
    (inPath, outPath) => [
      inPath,
      '--encrypt',
      options.userPassword,
      options.ownerPassword,
      '256',
      `--print=${options.allowPrint === false ? 'none' : 'full'}`,
      `--modify=${options.allowModify === false ? 'none' : 'all'}`,
      `--extract=${options.allowExtract === false ? 'n' : 'y'}`,
      '--',
      outPath,
    ],
    signal
  );
}

export async function inspectPdfEncryptionWithQpdf(
  inputPdf: Uint8Array,
  signal?: AbortSignal
): Promise<PdfEncryptionStatus> {
  const wasmPayload = await resolveWorkerWasmPayload();
  return qpdfWorkerClient.call(
    'inspectEncryption',
    { inputPdf, ...wasmPayload },
    { signal, hardAbort: true }
  );
}

export { qpdfWasmUrl };
