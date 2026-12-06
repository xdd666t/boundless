import createQpdfModule from '@neslinesli93/qpdf-wasm';
import type { WorkerHandlerContext } from '../../workers';

interface QpdfEmscriptenFs {
  writeFile(path: string, data: Uint8Array): void;
  readFile(path: string): Uint8Array;
  unlink(path: string): void;
}

interface QpdfModuleInstance {
  FS: QpdfEmscriptenFs;
  callMain(args: string[]): number;
}

export interface QpdfRunRequest {
  inputPdf: Uint8Array;
  args: string[];
  wasmBytes?: Uint8Array;
  wasmUrl?: string;
}

export interface QpdfRunResponse {
  bytes: Uint8Array;
  exitCode: number;
  warnings: string[];
}

export interface QpdfInspectRequest {
  inputPdf: Uint8Array;
  wasmBytes?: Uint8Array;
  wasmUrl?: string;
}

export interface QpdfInspectResponse {
  isEncrypted: boolean;
  needsOpenPassword: boolean;
  isCorrupted?: boolean;
  summary: string;
}

let cachedWorkerWasmUrl: string | null = null;

function isNodeRuntimeWithoutRenderer(): boolean {
  const proc =
    typeof process !== 'undefined'
      ? (process as unknown as { versions?: { node?: string }; type?: string })
      : null;
  return Boolean(proc?.versions?.node && proc.type !== 'renderer');
}

function resolveWorkerWasmUrl(wasmBytes?: Uint8Array, wasmUrl?: string): string | null {
  if (cachedWorkerWasmUrl) return cachedWorkerWasmUrl;
  if (wasmBytes && wasmBytes.byteLength > 0 && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const copy = new ArrayBuffer(wasmBytes.byteLength);
    new Uint8Array(copy).set(wasmBytes);
    cachedWorkerWasmUrl = URL.createObjectURL(new Blob([copy], { type: 'application/wasm' }));
    return cachedWorkerWasmUrl;
  }
  if (wasmUrl) {
    cachedWorkerWasmUrl = wasmUrl;
    return cachedWorkerWasmUrl;
  }
  return null;
}

function runWithSilencedConsole<T>(
  stderrSink: string[],
  stdoutSink: string[] | undefined,
  fn: () => T
): T {
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;
  console.log = (...items: unknown[]) => {
    const line = items.map(String).join(' ');
    if (line && stdoutSink) stdoutSink.push(line);
  };
  console.warn = (...items: unknown[]) => {
    const line = items.map(String).join(' ');
    if (line) stderrSink.push(line);
  };
  console.error = (...items: unknown[]) => {
    const line = items.map(String).join(' ');
    if (line) stderrSink.push(line);
  };
  try {
    return fn();
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
  }
}

async function instantiateQpdf(
  stderrSink: string[],
  wasmBytes?: Uint8Array,
  wasmUrl?: string
): Promise<QpdfModuleInstance> {
  const options: Record<string, unknown> = {
    noInitialRun: true,
    print: () => {},
    printErr: (line: string) => {
      if (line && typeof line === 'string') stderrSink.push(line);
    },
  };
  if (!isNodeRuntimeWithoutRenderer()) {
    const resolved = resolveWorkerWasmUrl(wasmBytes, wasmUrl);
    if (resolved) {
      options.locateFile = (file: string) => (file.endsWith('.wasm') ? resolved : file);
    }
  }
  return runWithSilencedConsole(stderrSink, undefined, () =>
    (createQpdfModule as unknown as (opts: Record<string, unknown>) => Promise<QpdfModuleInstance>)(options)
  );
}

function hasBasicPdfStructure(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 16) return false;
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.byteLength, 1024)));
  if (!head.includes('%PDF-')) return false;
  const tailStart = Math.max(0, bytes.byteLength - 65536);
  const tail = new TextDecoder('latin1').decode(bytes.subarray(tailStart));
  return tail.includes('%%EOF') || tail.includes('startxref');
}

function hasPdfEncryptDictionary(bytes: Uint8Array): boolean {
  const sampleSize = Math.min(bytes.byteLength, 262144);
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, sampleSize));
  if (/\/Encrypt\b/.test(head)) return true;
  if (bytes.byteLength > sampleSize) {
    const tail = new TextDecoder('latin1').decode(bytes.subarray(bytes.byteLength - sampleSize));
    if (/\/Encrypt\b/.test(tail)) return true;
  }
  return false;
}

async function runCommand(req: QpdfRunRequest, ctx: WorkerHandlerContext): Promise<QpdfRunResponse> {
  if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');
  const warnings: string[] = [];
  const qpdf = await instantiateQpdf(warnings, req.wasmBytes, req.wasmUrl);
  if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');

  const inputPath = '/input.pdf';
  const outputPath = '/output.pdf';
  try {
    qpdf.FS.writeFile(inputPath, req.inputPdf);
    const exitCode = runWithSilencedConsole(warnings, undefined, () => qpdf.callMain(req.args));
    if (exitCode !== 0 && exitCode !== 3) {
      throw new Error(warnings.join('\n') || `qpdf exited with code ${exitCode}`);
    }
    const rawOut = qpdf.FS.readFile(outputPath);
    const copy = new Uint8Array(rawOut.byteLength);
    copy.set(rawOut);
    return { bytes: copy, exitCode, warnings };
  } finally {
    try { qpdf.FS.unlink(inputPath); } catch { /* ignore */ }
    try { qpdf.FS.unlink(outputPath); } catch { /* ignore */ }
  }
}

async function inspectEncryption(req: QpdfInspectRequest, ctx: WorkerHandlerContext): Promise<QpdfInspectResponse> {
  if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');
  if (!hasBasicPdfStructure(req.inputPdf)) {
    return { isEncrypted: false, needsOpenPassword: false, isCorrupted: true, summary: '文件已损坏' };
  }
  if (!hasPdfEncryptDictionary(req.inputPdf)) {
    return { isEncrypted: false, needsOpenPassword: false, isCorrupted: false, summary: '未加密' };
  }
  const stderr: string[] = [];
  const qpdf = await instantiateQpdf(stderr, req.wasmBytes, req.wasmUrl);
  const inputPath = '/inspect.pdf';
  let code = 2;
  try {
    qpdf.FS.writeFile(inputPath, req.inputPdf);
    code = runWithSilencedConsole(stderr, undefined, () => qpdf.callMain(['--is-encrypted', inputPath]));
  } finally {
    try { qpdf.FS.unlink(inputPath); } catch { /* ignore */ }
  }
  const errText = stderr.join('\n');
  if (code === 0 || code === 3) {
    return {
      isEncrypted: true,
      needsOpenPassword: false,
      isCorrupted: false,
      summary: '仅权限锁定（可空密码一键解锁）',
    };
  }
  if (/not a pdf|damaged|invalid pdf|startxref|unable to find|trailer/i.test(errText) && !/password/i.test(errText)) {
    return { isEncrypted: false, needsOpenPassword: false, isCorrupted: true, summary: '文件已损坏' };
  }
  return { isEncrypted: true, needsOpenPassword: true, isCorrupted: false, summary: '已设打开密码保护' };
}

export const QPDF_WORKER_HANDLERS = {
  runCommand,
  inspectEncryption,
};

export type QpdfWorkerHandlers = typeof QPDF_WORKER_HANDLERS;
