import { useEffect, useRef, useState } from 'react';
import type { ImageAsset, PipelineStep, ProcessedOutput } from '../../../business';
import { extractErrorMessage, formatBytes } from '../../../shared/utils';
import type { PipelineBatchHostPort } from '../contracts';
import {
  createPipelineBlobUrl,
  executePipelineForAsset,
  revokePipelineBlobUrl,
  runPipelineBatch,
} from '../services/pipelineRunnerService';
import type { PipelineItemResult } from '../types';

function seedRunningResults(targets: readonly ImageAsset[]): PipelineItemResult[] {
  return targets.map((a) => ({
    assetId: a.id, assetName: a.name, originalUrl: a.originalUrl, originalFormat: a.format,
    originalWidth: a.width, originalHeight: a.height, originalSize: a.originalSize,
    outputName: a.name, outputFormat: a.format, outputMimeType: a.mimeType,
    outputWidth: a.width, outputHeight: a.height, outputSize: 0, outputBytes: null,
    outputBlobUrl: '', durationMs: 0, status: 'running',
  }));
}

function toQueueOutput(r: PipelineItemResult): ProcessedOutput {
  return {
    bytes: r.outputBytes!,
    blobUrl: createPipelineBlobUrl(r.outputBytes!, r.outputMimeType),
    mimeType: r.outputMimeType,
    format: r.outputFormat,
    width: r.outputWidth,
    height: r.outputHeight,
    size: r.outputSize,
    durationMs: r.durationMs,
    toolId: 'pipeline',
    summary: `流水线 · ${r.outputFormat.toUpperCase()} (${formatBytes(r.outputSize)})`,
    createdAt: Date.now(),
  };
}

function usePipelineLifecycleRefs() {
  const abortRef = useRef<AbortController | null>(null);
  const batchUrlsRef = useRef<Set<string>>(new Set());
  const dryRunUrlRef = useRef<string>('');
  const mountedRef = useRef(true);

  const clearBatchUrls = () => {
    for (const url of batchUrlsRef.current) revokePipelineBlobUrl(url);
    batchUrlsRef.current.clear();
  };

  const clearDryRunUrl = () => {
    if (dryRunUrlRef.current) {
      revokePipelineBlobUrl(dryRunUrlRef.current);
      dryRunUrlRef.current = '';
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      clearBatchUrls();
      clearDryRunUrl();
    };
  }, []);

  return { abortRef, batchUrlsRef, dryRunUrlRef, mountedRef, clearBatchUrls, clearDryRunUrl };
}

interface ExecutionContext {
  port: PipelineBatchHostPort;
  targets: readonly ImageAsset[];
  steps: readonly PipelineStep[];
  renamePattern: string;
  enabledCount: number;
  refs: ReturnType<typeof usePipelineLifecycleRefs>;
}

function useDryRunController(ctx: ExecutionContext, batchRunning: boolean) {
  const [dryRunResult, setDryRunResult] = useState<PipelineItemResult | null>(null);
  const [dryRunning, setDryRunning] = useState(false);
  const dryRunSeqRef = useRef(0);

  const runDryRun = async (sample: ImageAsset | null, sampleIndex: number) => {
    if (!sample || ctx.enabledCount === 0 || batchRunning || dryRunning) return;
    const seq = ++dryRunSeqRef.current;
    setDryRunning(true);
    try {
      const res = await executePipelineForAsset(sample, ctx.steps, {
        renamePattern: ctx.renamePattern,
        index: sampleIndex + 1,
        colorPresets: ctx.port.colorPresets,
      });
      if (!ctx.refs.mountedRef.current || seq !== dryRunSeqRef.current) {
        revokePipelineBlobUrl(res.outputBlobUrl);
        return;
      }
      ctx.refs.clearDryRunUrl();
      if (res.outputBlobUrl) ctx.refs.dryRunUrlRef.current = res.outputBlobUrl;
      setDryRunResult(res);
    } catch (err) {
      if (ctx.refs.mountedRef.current && seq === dryRunSeqRef.current) {
        ctx.port.onPushToast(extractErrorMessage(err, '单图试跑失败'), 'error');
      }
    } finally {
      if (ctx.refs.mountedRef.current && seq === dryRunSeqRef.current) setDryRunning(false);
    }
  };

  const dismissDryRun = () => {
    dryRunSeqRef.current += 1;
    ctx.refs.clearDryRunUrl();
    setDryRunResult(null);
  };

  return { dryRunResult, dryRunning, runDryRun, dismissDryRun };
}

function useBatchRunController(ctx: ExecutionContext) {
  const [results, setResults] = useState<PipelineItemResult[]>([]);
  const [running, setRunning] = useState(false);
  const [completedCount, setCompletedCount] = useState(0);
  const [syncedQueue, setSyncedQueue] = useState(false);

  const runBatch = async () => {
    if (ctx.targets.length === 0 || ctx.enabledCount === 0 || running) return;
    const ctrl = new AbortController();
    ctx.refs.abortRef.current = ctrl;
    ctx.refs.clearBatchUrls();
    setRunning(true);
    setSyncedQueue(false);
    setCompletedCount(0);
    setResults(seedRunningResults(ctx.targets));
    try {
      const finalList = await runPipelineBatch(ctx.targets, ctx.steps, {
        renamePattern: ctx.renamePattern,
        concurrency: ctx.port.workerConcurrency,
        colorPresets: ctx.port.colorPresets,
        signal: ctrl.signal,
        onItemUpdate: (item) => {
          if (!ctx.refs.mountedRef.current) { revokePipelineBlobUrl(item.outputBlobUrl); return; }
          if (item.outputBlobUrl) ctx.refs.batchUrlsRef.current.add(item.outputBlobUrl);
          setCompletedCount((c) => c + 1);
          setResults((prev) => prev.map((x) => (x.assetId === item.assetId ? item : x)));
        },
      });
      if (!ctx.refs.mountedRef.current) return;
      const done = finalList.filter((r) => r.status === 'done' && r.outputBytes);
      for (const r of done) ctx.port.onApplyOutput(r.assetId, toQueueOutput(r));
      if (done.length > 0) setSyncedQueue(true);
      const msg = ctrl.signal.aborted
        ? `流水线已取消，已完成 ${done.length}/${ctx.targets.length} 张`
        : `流水线批处理完成：成功 ${done.length}/${ctx.targets.length} 张`;
      ctx.port.onPushToast(msg, done.length > 0 ? 'success' : 'warning');
    } catch (err) {
      if (ctx.refs.mountedRef.current) ctx.port.onPushToast(extractErrorMessage(err, '流水线批处理失败'), 'error');
    } finally {
      if (ctx.refs.mountedRef.current) setRunning(false);
      ctx.refs.abortRef.current = null;
    }
  };

  return { results, running, completedCount, syncedQueue, runBatch };
}

export function usePipelineExecution(params: {
  port: PipelineBatchHostPort;
  targets: readonly ImageAsset[];
  steps: readonly PipelineStep[];
  renamePattern: string;
}) {
  const refs = usePipelineLifecycleRefs();
  const enabledCount = params.steps.filter((s) => s.enabled).length;
  const ctx: ExecutionContext = { ...params, enabledCount, refs };
  const batch = useBatchRunController(ctx);
  const dry = useDryRunController(ctx, batch.running);
  const cancelBatch = () => refs.abortRef.current?.abort();

  return { ...batch, ...dry, cancelBatch };
}
