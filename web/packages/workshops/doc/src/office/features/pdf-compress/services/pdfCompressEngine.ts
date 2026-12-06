import { createOfficeFileFromBytes, type OfficeFileItem } from '../../../business';
import {
  loadPdfJsEngine,
  loadPdfLibWorkerClient,
  loadPdfRenderWorkerClient,
  loadQpdfEngine,
} from '../../../shared/office-engines';
import { buildOutputFileName, formatFileSize } from '../../../shared/utils';
import {
  COMPRESS_PRESETS,
  TARGET_SIZE_LADDER,
  type BatchCompressOutcome,
  type CompressFailedItem,
  type CompressFileResult,
  type CompressPresetId,
  type CompressProgressState,
  type TargetSizeConfig,
  type TargetSizeLadderStep,
} from '../types';

const MB = 1024 * 1024;

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('已取消压缩任务', 'AbortError');
}

export function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError');
}

export function formatPdfCompressError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (/password|encrypt|decrypt/i.test(raw)) {
    return '文档已加密保护，请先前往「PDF 安全锁」解密后再压缩';
  }
  if (/startxref|trailer|header|\/input\.pdf|this\.program|qpdf|invalid|corrupt|syntax|eof|stream/i.test(raw)) {
    return 'PDF 文件结构受损或非标准格式，无法解析处理';
  }
  return '压缩处理失败，请确认该文件为完整有效的 PDF 文档';
}

export function resolveTargetSizeBytes(config: TargetSizeConfig): {
  bytes: number | null;
  error: string | null;
} {
  if (config.preset === 'none') return { bytes: null, error: null };
  if (config.preset === '2mb') return { bytes: 2 * MB, error: null };
  if (config.preset === '5mb') return { bytes: 5 * MB, error: null };
  if (config.preset === '10mb') return { bytes: 10 * MB, error: null };
  const parsed = Number.parseFloat(config.customMb.trim());
  if (!Number.isFinite(parsed) || parsed < 0.1 || parsed > 200) {
    return { bytes: null, error: '请输入 0.1 ~ 200 MB 之间的有效目标体积' };
  }
  return { bytes: Math.round(parsed * MB), error: null };
}

export function pickSmallerPdfBytes(
  original: Uint8Array,
  candidate: Uint8Array,
  preserveCandidateEvenIfLarger = false
): { bytes: Uint8Array; keptOriginal: boolean } {
  if (!preserveCandidateEvenIfLarger && candidate.byteLength >= original.byteLength) {
    return { bytes: original, keptOriginal: true };
  }
  return { bytes: candidate, keptOriginal: false };
}

export interface TargetLadderSearchResult {
  bytes: Uint8Array;
  keptOriginal: boolean;
  targetMatched: boolean;
  matchedStepLabel: string;
  note: string;
}

export async function searchTargetSizeLadder(params: {
  originalBytes: Uint8Array;
  targetBytes: number;
  steps?: readonly TargetSizeLadderStep[];
  runStep: (step: TargetSizeLadderStep, sourceBytes: Uint8Array, stepIndex: number, totalSteps: number) => Promise<Uint8Array>;
  signal?: AbortSignal;
}): Promise<TargetLadderSearchResult> {
  const targetLabel = formatFileSize(params.targetBytes);
  if (params.originalBytes.byteLength <= params.targetBytes) {
    return {
      bytes: params.originalBytes,
      keptOriginal: true,
      targetMatched: true,
      matchedStepLabel: '原件免损达标',
      note: `原文档体积（${formatFileSize(params.originalBytes.byteLength)}）已满足目标 ≤ ${targetLabel}，已免损直接放行`,
    };
  }
  const ladder = params.steps ?? TARGET_SIZE_LADDER;
  let best = { bytes: params.originalBytes, keptOriginal: true, label: '原件' };
  for (let i = 0; i < ladder.length; i += 1) {
    assertNotAborted(params.signal);
    const step = ladder[i];
    const candidate = await params.runStep(step, params.originalBytes, i, ladder.length);
    if (candidate.byteLength < best.bytes.byteLength) {
      best = { bytes: candidate, keptOriginal: false, label: step.label };
    }
    if (candidate.byteLength <= params.targetBytes) {
      return {
        bytes: candidate, keptOriginal: false, targetMatched: true, matchedStepLabel: step.label,
        note: `目标 ≤ ${targetLabel} 达标（自动匹配 ${step.label}）`,
      };
    }
  }
  return {
    bytes: best.bytes, keptOriginal: best.keptOriginal, targetMatched: false, matchedStepLabel: best.label,
    note: `已压至极限 ${formatFileSize(best.bytes.byteLength)}，未能达到目标 ≤ ${targetLabel}`,
  };
}

async function rebuildRasterizedPdf(params: {
  sourceBytes: Uint8Array;
  dpi: number;
  jpegQuality: number;
  onPageProgress?: (page: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<Uint8Array> {
  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();
  const scale = params.dpi / 72;

  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    const rendered = await pdfRenderWorkerClient.call(
      'renderPagesBatch',
      {
        bytes: params.sourceBytes,
        scale,
        format: 'image/jpeg',
        quality: params.jpegQuality,
        background: '#ffffff',
        cMapConfig,
      },
      {
        signal: params.signal,
        onProgress: (evt: { kind?: string; current?: number; total?: number }) => {
          if (evt.kind === 'progress' && evt.current && evt.total) {
            params.onPageProgress?.(evt.current, evt.total);
          }
        },
      }
    );
    assertNotAborted(params.signal);
    const pages = rendered.pages.map((p) => ({ jpgBytes: p.bytes, widthPt: p.widthPt, heightPt: p.heightPt }));
    return pdfLibWorkerClient.call(
      'assembleRasterizedPdf',
      { pages },
      { signal: params.signal, transfer: pages.map((p) => p.jpgBytes.buffer) }
    );
  }

  const { openPdfJsDocument, renderPdfPageToCanvas } = await loadPdfJsEngine();
  const srcDoc = await openPdfJsDocument(params.sourceBytes);
  const pages: Array<{ jpgBytes: Uint8Array; widthPt: number; heightPt: number }> = [];

  try {
    for (let p = 1; p <= srcDoc.numPages; p += 1) {
      assertNotAborted(params.signal);
      params.onPageProgress?.(p, srcDoc.numPages);
      const page = await srcDoc.getPage(p);
      const baseVp = page.getViewport({ scale: 1 });
      const canvas = await renderPdfPageToCanvas(page, { scale, background: '#ffffff' });
      const jpgBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('页面视觉重采样编码失败'))),
          'image/jpeg',
          params.jpegQuality
        );
      });
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();

      pages.push({
        jpgBytes: new Uint8Array(await jpgBlob.arrayBuffer()),
        widthPt: baseVp.width,
        heightPt: baseVp.height,
      });
    }
    return pdfLibWorkerClient.call(
      'assembleRasterizedPdf',
      { pages },
      { signal: params.signal, transfer: pages.map((p) => p.jpgBytes.buffer) }
    );
  } finally {
    await srcDoc.destroy();
  }
}

async function runLosslessStep(sourceBytes: Uint8Array, signal?: AbortSignal): Promise<Uint8Array> {
  const { compressPdfLossless, repairAndLinearizePdf } = await loadQpdfEngine();
  const step1 = await compressPdfLossless(sourceBytes, signal);
  assertNotAborted(signal);
  const step2 = await repairAndLinearizePdf(step1.bytes, signal);
  return step2.bytes.byteLength < step1.bytes.byteLength ? step2.bytes : step1.bytes;
}

async function runRasterStep(params: {
  sourceBytes: Uint8Array;
  dpi: number;
  jpegQuality: number;
  signal?: AbortSignal;
  onPageProgress?: (page: number, total: number) => void;
}): Promise<Uint8Array> {
  const { compressPdfLossless } = await loadQpdfEngine();
  const rasterized = await rebuildRasterizedPdf(params);
  assertNotAborted(params.signal);
  return (await compressPdfLossless(rasterized, params.signal)).bytes;
}

async function runPresetPipeline(params: {
  file: OfficeFileItem;
  preset: CompressPresetId;
  onStage?: (stage: string, subPercent: number) => void;
  signal?: AbortSignal;
}): Promise<{ bytes: Uint8Array; note?: string }> {
  const { repairAndLinearizePdf } = await loadQpdfEngine();
  const presetInfo = COMPRESS_PRESETS.find((p) => p.id === params.preset) ?? COMPRESS_PRESETS[0];

  if (params.preset === 'repair') {
    params.onStage?.(`正在修复文档结构 ${params.file.name}...`, 50);
    const repaired = await repairAndLinearizePdf(params.file.bytes, params.signal);
    return {
      bytes: repaired.bytes,
      note: repaired.warnings.length > 0 ? `已修复 ${repaired.warnings.length} 处结构告警` : '文档结构已优化修复',
    };
  }
  if (params.preset === 'lossless') {
    params.onStage?.(`正在无损瘦身 ${params.file.name}...`, 55);
    return { bytes: await runLosslessStep(params.file.bytes, params.signal) };
  }
  const bytes = await runRasterStep({
    sourceBytes: params.file.bytes,
    dpi: presetInfo.dpi ?? 150,
    jpegQuality: presetInfo.jpegQuality ?? 0.78,
    signal: params.signal,
    onPageProgress: (page, total) =>
      params.onStage?.(
        `正在压缩页面 ${params.file.name} (${page}/${total} 页)`,
        Math.round((page / Math.max(1, total)) * 85)
      ),
  });
  return { bytes };
}

async function compressToTargetSize(params: {
  file: OfficeFileItem;
  preset: CompressPresetId;
  targetBytes: number;
  onStage?: (stage: string, subPercent: number) => void;
  signal?: AbortSignal;
}): Promise<CompressFileResult> {
  const search = await searchTargetSizeLadder({
    originalBytes: params.file.bytes,
    targetBytes: params.targetBytes,
    signal: params.signal,
    runStep: async (step, sourceBytes, idx, total) => {
      const basePct = Math.round((idx / total) * 100);
      params.onStage?.(`目标体积逼近 ${params.file.name} · 尝试 ${step.label}...`, basePct);
      if (step.mode === 'lossless') return runLosslessStep(sourceBytes, params.signal);
      return runRasterStep({
        sourceBytes,
        dpi: step.dpi ?? 144,
        jpegQuality: step.jpegQuality ?? 0.72,
        signal: params.signal,
      });
    },
  });
  const outputFile = createOfficeFileFromBytes({
    name: buildOutputFileName(params.file.name, 'compressed', 'pdf'),
    bytes: search.bytes,
    sourceToolId: 'pdf-compress',
    sourceLabel: 'PDF 目标体积压缩',
  });
  return {
    sourceId: params.file.id,
    sourceName: params.file.name,
    sourceBytes: params.file.bytes,
    beforeBytes: params.file.size,
    afterBytes: search.bytes.byteLength,
    keptOriginal: search.keptOriginal,
    preset: params.preset,
    outputFile,
    note: search.note,
    targetBytes: params.targetBytes,
    targetMatched: search.targetMatched,
    matchedStepLabel: search.matchedStepLabel,
  };
}

export async function compressSinglePdf(params: {
  file: OfficeFileItem;
  preset: CompressPresetId;
  targetBytes?: number | null;
  onStage?: (stage: string, subPercent: number) => void;
  signal?: AbortSignal;
}): Promise<CompressFileResult> {
  assertNotAborted(params.signal);
  if (params.preset !== 'repair' && params.targetBytes && params.targetBytes > 0) {
    return compressToTargetSize({ ...params, targetBytes: params.targetBytes });
  }

  const raw = await runPresetPipeline(params);
  const picked = pickSmallerPdfBytes(params.file.bytes, raw.bytes, params.preset === 'repair');
  const suffix = params.preset === 'repair' ? 'repaired' : 'compressed';
  const outputFile = createOfficeFileFromBytes({
    name: buildOutputFileName(params.file.name, suffix, 'pdf'),
    bytes: picked.bytes,
    sourceToolId: 'pdf-compress',
    sourceLabel: params.preset === 'repair' ? 'PDF 结构修复' : 'PDF 压缩瘦身',
  });

  return {
    sourceId: params.file.id,
    sourceName: params.file.name,
    sourceBytes: params.file.bytes,
    beforeBytes: params.file.size,
    afterBytes: picked.bytes.byteLength,
    keptOriginal: picked.keptOriginal,
    preset: params.preset,
    outputFile,
    note: picked.keptOriginal ? '原文档已高度压缩，已自动保留较小原版' : raw.note,
  };
}

export async function runBatchCompressWithIsolation(params: {
  files: readonly OfficeFileItem[];
  preset: CompressPresetId;
  targetBytes?: number | null;
  signal?: AbortSignal;
  onProgress?: (state: CompressProgressState) => void;
  compressItem?: typeof compressSinglePdf;
}): Promise<BatchCompressOutcome> {
  const succeeded: CompressFileResult[] = [];
  const failed: CompressFailedItem[] = [];
  const worker = params.compressItem ?? compressSinglePdf;

  for (let i = 0; i < params.files.length; i += 1) {
    assertNotAborted(params.signal);
    const file = params.files[i];
    try {
      const res = await worker({
        file,
        preset: params.preset,
        targetBytes: params.targetBytes,
        signal: params.signal,
        onStage: (stage, subPercent) => {
          const overall = Math.round(((i + subPercent / 100) / params.files.length) * 100);
          params.onProgress?.({ fileIndex: i + 1, totalFiles: params.files.length, stage, percent: overall });
        },
      });
      succeeded.push(res);
    } catch (err) {
      if (isAbortError(err)) throw err;
      failed.push({
        sourceId: file.id,
        sourceName: file.name,
        reason: formatPdfCompressError(err),
      });
    }
  }
  return { succeeded, failed };
}
