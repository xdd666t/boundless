import { useCallback, useEffect, useRef, useState } from 'react';
import type { ImageAsset } from '../../../business';
import { extractErrorMessage, formatBytes } from '../../../shared/utils';
import type { BatchProgress } from '../../../shared/wasm';
import type { FormatFactoryHostPort } from '../contracts';
import {
  convertBatchAssets,
  convertSingleAsset,
  type BatchConvertEntry,
} from '../services/formatConvertService';
import type { BatchConvertOptions } from '../types';

function buildBatchToast(params: {
  targetFormat: string;
  ok: number;
  failed: number;
  total: number;
  cancelled: boolean;
}): { text: string; type: 'info' | 'success' | 'warning' | 'error' } {
  const fmt = params.targetFormat.toUpperCase();
  if (params.cancelled) {
    const suffix = params.failed > 0 ? `，失败 ${params.failed} 张` : '';
    return { text: `已取消批量转 ${fmt}（已完成 ${params.ok} 张${suffix}）`, type: 'info' };
  }
  if (params.failed === 0 && params.ok > 0) {
    return { text: `批量转 ${fmt} 完成：全部 ${params.ok} 张成功`, type: 'success' };
  }
  if (params.ok > 0 && params.failed > 0) {
    return { text: `批量转 ${fmt} 完成：成功 ${params.ok} 张，失败 ${params.failed} 张`, type: 'warning' };
  }
  return { text: `批量转 ${fmt} 失败（${params.failed || params.total} 张出错）`, type: 'error' };
}

function applyBatchResults(
  settled: readonly BatchConvertEntry[],
  port: FormatFactoryHostPort
): { ok: number; failed: number } {
  let ok = 0;
  let failed = 0;
  for (const entry of settled) {
    if (entry.cancelled) continue;
    if (entry.result) {
      ok += 1;
      port.onApplyOutput(entry.item.id, entry.result);
    } else if (entry.error) {
      failed += 1;
      port.onSetAssetStatus?.(entry.item.id, 'error', entry.error.message);
    }
  }
  return { ok, failed };
}

interface RunnerRefs {
  requestSeqRef: React.MutableRefObject<number>;
  activeAssetIdRef: React.MutableRefObject<string | null>;
  batchAbortRef: React.MutableRefObject<AbortController | null>;
}

function useSingleConvertHandler(
  port: FormatFactoryHostPort,
  options: BatchConvertOptions,
  busy: boolean,
  deps: { refs: RunnerRefs; setBusy: (v: boolean) => void }
) {
  return useCallback(async () => {
    const asset = port.activeAsset;
    if (!asset || busy) return;
    const seq = ++deps.refs.requestSeqRef.current;
    deps.setBusy(true);
    port.onSetAssetStatus?.(asset.id, 'processing');
    try {
      const output = await convertSingleAsset(asset, options);
      if (seq !== deps.refs.requestSeqRef.current || deps.refs.activeAssetIdRef.current !== asset.id) {
        if (output.blobUrl?.startsWith('blob:')) URL.revokeObjectURL(output.blobUrl);
        return;
      }
      port.onApplyOutput(asset.id, output);
      port.onPushToast(`已转换为 ${output.format.toUpperCase()} (${formatBytes(output.size)})`, 'success');
    } catch (err) {
      if (seq === deps.refs.requestSeqRef.current && deps.refs.activeAssetIdRef.current === asset.id) {
        const msg = extractErrorMessage(err, '格式转换失败');
        port.onSetAssetStatus?.(asset.id, 'error', msg);
        port.onPushToast(msg, 'error');
      }
    } finally {
      deps.setBusy(false);
    }
  }, [port, options, busy, deps]);
}

function useBatchConvertHandler(
  port: FormatFactoryHostPort,
  options: BatchConvertOptions,
  batchTargets: readonly ImageAsset[],
  deps: {
    busy: boolean;
    refs: RunnerRefs;
    setBusy: (v: boolean) => void;
    setBatchProgress: (p: BatchProgress | null) => void;
  }
) {
  return useCallback(async () => {
    if (batchTargets.length === 0 || deps.busy) return;
    deps.refs.requestSeqRef.current += 1;
    const controller = new AbortController();
    deps.refs.batchAbortRef.current = controller;
    deps.setBusy(true);
    deps.setBatchProgress({ completed: 0, total: batchTargets.length, failed: 0 });
    try {
      const settled = await convertBatchAssets(batchTargets, options, {
        onProgress: deps.setBatchProgress,
        signal: controller.signal,
      });
      const { ok, failed } = applyBatchResults(settled, port);
      const toast = buildBatchToast({
        targetFormat: options.targetFormat,
        ok, failed, total: batchTargets.length, cancelled: controller.signal.aborted,
      });
      port.onPushToast(toast.text, toast.type);
    } finally {
      deps.refs.batchAbortRef.current = null;
      deps.setBusy(false);
      deps.setBatchProgress(null);
    }
  }, [batchTargets, deps, options, port]);
}

export function useFormatFactoryRunner(
  port: FormatFactoryHostPort,
  options: BatchConvertOptions,
  batchTargets: readonly ImageAsset[]
) {
  const [busy, setBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const requestSeqRef = useRef(0);
  const activeAssetIdRef = useRef<string | null>(port.activeAsset?.id ?? null);
  const batchAbortRef = useRef<AbortController | null>(null);
  activeAssetIdRef.current = port.activeAsset?.id ?? null;

  useEffect(() => () => {
    requestSeqRef.current += 1;
    batchAbortRef.current?.abort();
  }, []);

  const refs: RunnerRefs = { requestSeqRef, activeAssetIdRef, batchAbortRef };
  const handleConvertSingle = useSingleConvertHandler(port, options, busy, { refs, setBusy });
  const handleConvertBatch = useBatchConvertHandler(port, options, batchTargets, {
    busy, refs, setBusy, setBatchProgress,
  });
  const handleCancelBatch = useCallback(() => { batchAbortRef.current?.abort(); }, []);

  return { busy, batchProgress, handleConvertSingle, handleConvertBatch, handleCancelBatch };
}
