import { useCallback } from 'react';
import type { ImageAsset } from '../../../business';
import { extractErrorMessage, formatBytes, formatPercentDelta } from '../../../shared/utils';
import type { BatchProgress } from '../../../shared/wasm';
import type { CompressLabHostPort } from '../contracts';
import {
  computeCompressionMetricsAsync,
  revokeCompressResultUrls,
  runBatchCompression,
  runFormatArena,
  runSingleCompression,
  runTargetSizeCompression,
  type BatchCompressEntry,
} from '../services/compressService';
import type {
  ArenaCandidateResult,
  CompressParams,
  CompressPresetId,
  CompressRunResult,
  EffectiveCompressEngine,
} from '../types';
import {
  applySingleCompressOutcome,
  cloneOutputForStore,
  formatBatchSummaryToast,
  revokeArenaList,
} from './compressLabHelpers';

export interface CompressActionRefs {
  requestSeqRef: React.MutableRefObject<number>;
  activeAssetIdRef: React.MutableRefObject<string | null>;
  batchAbortRef: React.MutableRefObject<AbortController | null>;
  arenaAbortRef: React.MutableRefObject<AbortController | null>;
  liveAbortRef: React.MutableRefObject<AbortController | null>;
  metricsAbortRef: React.MutableRefObject<AbortController | null>;
  previewRef: React.MutableRefObject<CompressRunResult | null>;
}

export interface CompressActionDeps {
  port: CompressLabHostPort;
  params: CompressParams;
  effectiveEngine: EffectiveCompressEngine;
  isProcessing: boolean;
  batchTargets: readonly ImageAsset[];
  refs: CompressActionRefs;
  ensureDecoded: (asset: ImageAsset, signal?: AbortSignal) => Promise<ImageData | null>;
  replacePreviewSafe: (next: CompressRunResult | null) => void;
  patchPreviewSafe: (target: CompressRunResult, patch: Partial<CompressRunResult>) => void;
  replaceArenaSafe: (next: ArenaCandidateResult[]) => void;
  setBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setArenaBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setLivePreviewBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setHeatmapBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setBatchProgress: React.Dispatch<React.SetStateAction<BatchProgress | null>>;
  setParams: React.Dispatch<React.SetStateAction<CompressParams>>;
  setActivePreset: React.Dispatch<React.SetStateAction<CompressPresetId | null>>;
  setArenaRunSeq: React.Dispatch<React.SetStateAction<number>>;
  setActiveArenaEngine: React.Dispatch<React.SetStateAction<ArenaCandidateResult['engine'] | null>>;
}

function isRequestCurrent(refs: CompressActionRefs, seq: number, assetId: string): boolean {
  return seq === refs.requestSeqRef.current && assetId === refs.activeAssetIdRef.current;
}

function isAbortErr(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function scheduleBackgroundMetrics(params: {
  deps: CompressActionDeps;
  asset: ImageAsset;
  seq: number;
  preDecoded: ImageData | null;
  result: CompressRunResult;
}): void {
  const { deps, asset, seq, preDecoded, result } = params;
  if (!preDecoded || result.keptOriginal || result.ssim !== undefined) return;
  deps.refs.metricsAbortRef.current?.abort();
  const controller = new AbortController();
  deps.refs.metricsAbortRef.current = controller;

  void computeCompressionMetricsAsync({
    originalData: preDecoded,
    encodedBytes: result.bytes,
    format: result.format,
    mimeType: result.mimeType,
    includeHeatmap: false,
    signal: controller.signal,
  })
    .then((metrics) => {
      if (controller.signal.aborted || !isRequestCurrent(deps.refs, seq, asset.id)) return;
      if (metrics.ssim !== undefined || metrics.psnr !== undefined || metrics.diffRatio !== undefined) {
        deps.patchPreviewSafe(result, metrics);
      }
    })
    .catch(() => {
      /* ignore aborted or non-critical metric errors */
    })
    .finally(() => {
      if (deps.refs.metricsAbortRef.current === controller) deps.refs.metricsAbortRef.current = null;
    });
}

function applyTargetSizeOutcome(deps: CompressActionDeps, asset: ImageAsset, res: CompressRunResult, kb: number): void {
  deps.replacePreviewSafe(res);
  if (res.resolvedQuality !== undefined) {
    deps.setParams((prev) => ({ ...prev, quality: res.resolvedQuality! }));
    deps.setActivePreset(null);
  }
  if (res.keptOriginal) {
    deps.port.onSetAssetStatus(asset.id, 'idle');
    deps.port.onPushToast('原图已小于重编码体积，已保留原图', 'warning');
    return;
  }
  deps.port.onApplyOutput(asset.id, cloneOutputForStore(res));
  deps.port.onPushToast(
    res.targetReached
      ? `经 ${res.targetIterations} 轮精调锁定画质 Q${res.resolvedQuality}：${formatBytes(res.size)}`
      : `已降至最低画质 Q${res.resolvedQuality}（${formatBytes(res.size)}），略高于 ${kb} KB`,
    res.targetReached ? 'success' : 'warning'
  );
}

function processBatchEntries(params: {
  settled: BatchCompressEntry[];
  port: CompressLabHostPort;
  activeId: string | null;
  seqValid: boolean;
}) {
  const { settled, port, activeId, seqValid } = params;
  let slimmed = 0;
  let kept = 0;
  let failed = 0;
  let savedBytes = 0;
  let activeResult: CompressRunResult | null = null;
  for (const entry of settled) {
    if (entry.cancelled) continue;
    if (entry.result) {
      if (entry.result.keptOriginal) { kept += 1; port.onSetAssetStatus(entry.item.id, 'idle'); }
      else {
        slimmed += 1;
        savedBytes += Math.max(0, entry.item.originalSize - entry.result.size);
        port.onApplyOutput(entry.item.id, cloneOutputForStore(entry.result));
      }
      if (entry.item.id === activeId && seqValid) activeResult = entry.result;
      else revokeCompressResultUrls(entry.result);
    } else if (entry.error) {
      failed += 1;
      port.onSetAssetStatus(entry.item.id, 'error', entry.error.message);
    }
  }
  return { slimmed, kept, failed, savedBytes, activeResult };
}

function useLivePreviewAction(deps: CompressActionDeps) {
  return useCallback(async (asset: ImageAsset, curParams: CompressParams) => {
    deps.refs.liveAbortRef.current?.abort();
    deps.refs.metricsAbortRef.current?.abort();
    const controller = new AbortController();
    deps.refs.liveAbortRef.current = controller;
    const seq = ++deps.refs.requestSeqRef.current;
    deps.setLivePreviewBusy(true);
    try {
      const preDecoded = await deps.ensureDecoded(asset, controller.signal);
      const res = await runSingleCompression(asset, curParams, {
        computeMetrics: false,
        fastPreview: true,
        preDecoded,
        signal: controller.signal,
      });
      if (controller.signal.aborted || !isRequestCurrent(deps.refs, seq, asset.id)) {
        revokeCompressResultUrls(res);
        return;
      }
      deps.replacePreviewSafe(res);
      if (!res.keptOriginal) {
        deps.port.onApplyOutput(asset.id, cloneOutputForStore(res), { recordHistory: false });
        scheduleBackgroundMetrics({ deps, asset, seq, preDecoded, result: res });
      }
    } catch {
      /* non-blocking / aborted */
    } finally {
      if (deps.refs.liveAbortRef.current === controller) deps.refs.liveAbortRef.current = null;
      if (seq === deps.refs.requestSeqRef.current) deps.setLivePreviewBusy(false);
    }
  }, [deps]);
}

function useSingleCompressAction(deps: CompressActionDeps) {
  return useCallback(async () => {
    const asset = deps.port.activeAsset;
    if (!asset || deps.isProcessing) return;
    deps.refs.liveAbortRef.current?.abort();
    deps.refs.metricsAbortRef.current?.abort();
    const seq = ++deps.refs.requestSeqRef.current;
    deps.setBusy(true);
    deps.setActiveArenaEngine(null);
    deps.port.onSetAssetStatus(asset.id, 'processing');
    try {
      const preDecoded = await deps.ensureDecoded(asset);
      const res = await runSingleCompression(asset, deps.params, {
        computeMetrics: false,
        fastPreview: false,
        preDecoded,
      });
      if (!isRequestCurrent(deps.refs, seq, asset.id)) return revokeCompressResultUrls(res);
      deps.replacePreviewSafe(res);
      applySingleCompressOutcome({
        asset, res, onSetAssetStatus: deps.port.onSetAssetStatus, onApplyOutput: deps.port.onApplyOutput,
        onPushToast: deps.port.onPushToast, formatDelta: formatPercentDelta,
      });
      scheduleBackgroundMetrics({ deps, asset, seq, preDecoded, result: res });
    } catch (err) {
      if (!isAbortErr(err) && isRequestCurrent(deps.refs, seq, asset.id)) {
        const msg = extractErrorMessage(err, '压缩失败');
        deps.port.onSetAssetStatus(asset.id, 'error', msg);
        deps.port.onPushToast(msg, 'error');
      }
    } finally { deps.setBusy(false); }
  }, [deps]);
}

function useTargetSizeAction(deps: CompressActionDeps) {
  return useCallback(async (kb: number) => {
    const asset = deps.port.activeAsset;
    if (!asset || deps.isProcessing) return;
    if (kb * 1024 >= asset.originalSize) {
      deps.port.onPushToast(`原图体积（${formatBytes(asset.originalSize)}）已不超过 ${kb} KB，无需降质`, 'info');
      return;
    }
    if (deps.effectiveEngine === 'png-lossless' || deps.effectiveEngine === 'svgo') {
      deps.port.onPushToast('无损/矢量模式不支持画质调节，已自动改用 WebP 逼近目标体积', 'info');
    }
    deps.refs.liveAbortRef.current?.abort();
    const seq = ++deps.refs.requestSeqRef.current;
    deps.setBusy(true);
    deps.setActiveArenaEngine(null);
    deps.port.onSetAssetStatus(asset.id, 'processing');
    try {
      const res = await runTargetSizeCompression(asset, deps.params, kb, await deps.ensureDecoded(asset));
      if (!isRequestCurrent(deps.refs, seq, asset.id)) return revokeCompressResultUrls(res);
      applyTargetSizeOutcome(deps, asset, res, kb);
    } catch (err) {
      if (!isAbortErr(err) && isRequestCurrent(deps.refs, seq, asset.id)) {
        const msg = extractErrorMessage(err, '目标体积搜索失败');
        deps.port.onSetAssetStatus(asset.id, 'error', msg);
        deps.port.onPushToast(msg, 'error');
      }
    } finally { deps.setBusy(false); }
  }, [deps]);
}

function useArenaAction(deps: CompressActionDeps) {
  return useCallback(async () => {
    const asset = deps.port.activeAsset;
    if (!asset || deps.isProcessing) return;
    deps.refs.liveAbortRef.current?.abort();
    deps.refs.arenaAbortRef.current?.abort();
    const controller = new AbortController();
    deps.refs.arenaAbortRef.current = controller;
    const seq = ++deps.refs.requestSeqRef.current;
    deps.setArenaBusy(true);
    deps.setActiveArenaEngine(null);
    try {
      const preDecoded = await deps.ensureDecoded(asset, controller.signal);
      if (controller.signal.aborted) return;
      const results = await runFormatArena(asset, deps.params, preDecoded, controller.signal);
      if (controller.signal.aborted || !isRequestCurrent(deps.refs, seq, asset.id)) {
        return revokeArenaList(results);
      }
      deps.replaceArenaSafe(results);
      deps.setArenaRunSeq((n) => n + 1);
      const winner = results.find((r) => r.isWinner && r.result);
      const failedCount = results.filter((r) => !r.result).length;
      if (winner?.result) {
        const suffix = failedCount > 0 ? `（另有 ${failedCount} 个格式编码跳过）` : '';
        deps.port.onPushToast(`同场竞技完成！冠军 ${winner.label}：${formatBytes(winner.result.size)}${suffix}`, 'success');
      } else {
        deps.port.onPushToast('6 格式竞技均编码失败，请检查源图或调整质量参数', 'error');
      }
    } catch (err) {
      if (!controller.signal.aborted && !isAbortErr(err) && seq === deps.refs.requestSeqRef.current) {
        deps.port.onPushToast(extractErrorMessage(err, '6 格式竞技运行失败'), 'error');
      }
    } finally {
      if (deps.refs.arenaAbortRef.current === controller) deps.refs.arenaAbortRef.current = null;
      deps.setArenaBusy(false);
    }
  }, [deps]);
}

function useBatchCompressAction(deps: CompressActionDeps) {
  return useCallback(async () => {
    if (deps.batchTargets.length === 0 || deps.isProcessing) return;
    deps.refs.liveAbortRef.current?.abort();
    const seq = ++deps.refs.requestSeqRef.current;
    const controller = new AbortController();
    deps.refs.batchAbortRef.current = controller;
    deps.setBusy(true);
    deps.setBatchProgress({ completed: 0, total: deps.batchTargets.length, failed: 0 });
    try {
      const settled = await runBatchCompression(deps.batchTargets, deps.params, {
        onProgress: deps.setBatchProgress, signal: controller.signal,
      });
      const stats = processBatchEntries({
        settled, port: deps.port, activeId: deps.refs.activeAssetIdRef.current, seqValid: seq === deps.refs.requestSeqRef.current,
      });
      if (stats.activeResult) {
        deps.setActiveArenaEngine(null);
        deps.replacePreviewSafe(stats.activeResult);
      }
      const toast = formatBatchSummaryToast({ ...stats, cancelled: controller.signal.aborted });
      deps.port.onPushToast(toast.text, toast.type);
    } finally {
      deps.refs.batchAbortRef.current = null;
      deps.setBusy(false);
      deps.setBatchProgress(null);
    }
  }, [deps]);
}

function useRequestHeatmapAction(deps: CompressActionDeps) {
  return useCallback(async () => {
    const asset = deps.port.activeAsset;
    const target = deps.refs.previewRef.current;
    if (!asset || !target || target.keptOriginal || target.heatmapUrl) return;
    deps.setHeatmapBusy(true);
    try {
      const preDecoded = await deps.ensureDecoded(asset);
      if (!preDecoded || deps.refs.previewRef.current !== target) return;
      const metrics = await computeCompressionMetricsAsync({
        originalData: preDecoded,
        encodedBytes: target.bytes,
        format: target.format,
        mimeType: target.mimeType,
        includeHeatmap: true,
      });
      if (deps.refs.previewRef.current !== target) {
        if (metrics.heatmapUrl?.startsWith('blob:')) URL.revokeObjectURL(metrics.heatmapUrl);
        return;
      }
      deps.patchPreviewSafe(target, metrics);
    } catch {
      /* ignore heatmap failure */
    } finally {
      deps.setHeatmapBusy(false);
    }
  }, [deps]);
}

export function useCompressActions(deps: CompressActionDeps) {
  const runLivePreview = useLivePreviewAction(deps);
  const handleRunCompress = useSingleCompressAction(deps);
  const handleRunTargetSize = useTargetSizeAction(deps);
  const handleRunArena = useArenaAction(deps);
  const handleRunBatch = useBatchCompressAction(deps);
  const handleRequestHeatmap = useRequestHeatmapAction(deps);
  const handleAdoptArena = useCallback((candidate: ArenaCandidateResult) => {
    if (!deps.port.activeAsset || !candidate.result) return;
    deps.setActiveArenaEngine(candidate.engine);
    deps.replacePreviewSafe(candidate.result);
    deps.port.onApplyOutput(deps.port.activeAsset.id, cloneOutputForStore(candidate.result));
    deps.port.onPushToast(`已采纳 ${candidate.label} (${formatBytes(candidate.result.size)})`, 'success');
  }, [deps]);
  const handleCancelBatch = useCallback(() => { deps.refs.batchAbortRef.current?.abort(); }, [deps.refs]);
  return {
    runLivePreview, handleRunCompress, handleRunTargetSize, handleRunArena,
    handleRunBatch, handleAdoptArena, handleCancelBatch, handleRequestHeatmap,
  };
}
