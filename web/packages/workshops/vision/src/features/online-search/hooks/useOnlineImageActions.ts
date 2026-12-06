import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TOOL_META_MAP, type ToolId } from '../../../business';
import type { ImportedImageFile, OnlineImageBinaryResult } from '../../../shared/platform';
import { formatBytes } from '../../../shared/utils';
import type { OnlineSearchHostPort } from '../contracts';
import { getSearchSessionSnapshot, saveSearchSessionSnapshot } from '../services/searchSessionCache';
import type { BatchDownloadProgress, OnlineImageItem } from '../types';

export interface ResolvedOnlineImageMeta {
  width: number;
  height: number;
  size: number;
  format: string;
}

type DownloadOutcome = { assetId: string; degraded: boolean } | null;

function sanitizeFileName(rawTitle: string, fallbackId: string, ext: string): string {
  const base = rawTitle.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '_').trim().slice(0, 42);
  const cleanExt = ext.replace(/^\./, '').toLowerCase() || 'png';
  return `${base || fallbackId}.${cleanExt}`;
}

async function runSequentialBatchDownload(params: {
  items: readonly OnlineImageItem[];
  signal: AbortSignal;
  downloadOne: (item: OnlineImageItem) => Promise<DownloadOutcome>;
  onProgress: (p: BatchDownloadProgress) => void;
}) {
  const addedIds: string[] = [];
  let failed = 0;
  let degradedCount = 0;
  for (let i = 0; i < params.items.length; i += 1) {
    if (params.signal.aborted) break;
    params.onProgress({ completed: i, total: params.items.length, label: `拉取原图 ${i + 1}/${params.items.length}…` });
    try {
      const res = await params.downloadOne(params.items[i]);
      if (params.signal.aborted) break;
      if (res) { addedIds.push(res.assetId); if (res.degraded) degradedCount += 1; }
      else failed += 1;
    } catch { failed += 1; }
  }
  return { addedIds, failed, degradedCount };
}

function finalizeBatchResult(
  port: OnlineSearchHostPort,
  mode: 'enqueue' | 'collage' | 'pipeline',
  outcome: { addedIds: string[]; failed: number; degradedCount: number },
  aborted: boolean
): boolean {
  const { addedIds, failed, degradedCount } = outcome;
  if (aborted) {
    port.onPushToast(addedIds.length > 0 ? `已取消，前 ${addedIds.length} 张已加入队列` : '已取消批量下载', 'info');
    return addedIds.length > 0;
  }
  if (addedIds.length === 0) {
    port.onPushToast('所选图片全部下载失败，请尝试切换图源或单张预览', 'error');
    return false;
  }
  if (mode === 'collage') { port.onSelectAsset?.(addedIds[0]); port.onJumpToTool('toolbox', 'collage'); }
  else if (mode === 'pipeline') { port.onSelectAssetsForBatch(addedIds); port.onSelectAsset?.(addedIds[0]); port.onJumpToTool('pipeline'); }
  const failNote = failed > 0 ? `，跳过 ${failed} 张失败项` : '';
  const degNote = degradedCount > 0 ? `（含 ${degradedCount} 张降级预览）` : '';
  const verb = mode === 'collage' ? '送入拼图工坊' : mode === 'pipeline' ? '送入流水线' : '加入处理队列';
  port.onPushToast(`已将 ${addedIds.length} 张图片${verb}${failNote}${degNote}`, failed > 0 ? 'warning' : 'success');
  return true;
}

function useSingleAssetTransfer(
  port: OnlineSearchHostPort,
  liveEnqueuedMap: Readonly<Record<string, string>>,
  setEnqueuedMap: React.Dispatch<React.SetStateAction<Record<string, string>>>,
  onResolvedOriginal: (itemId: string, bin: OnlineImageBinaryResult) => void
) {
  const fetchBinary = useCallback(
    async (item: OnlineImageItem, preloaded?: OnlineImageBinaryResult | null) => {
      const bin = preloaded && preloaded.bytes.byteLength > 0
        ? preloaded
        : await port.bridge.fetchOnlineImageBinary({ assetToken: item.assetToken });
      onResolvedOriginal(item.id, bin);
      return bin;
    },
    [port.bridge, onResolvedOriginal]
  );

  const fetchStrictOriginalBinary = useCallback(
    async (item: OnlineImageItem, preloaded?: OnlineImageBinaryResult | null) => {
      const canReuse = Boolean(preloaded && !preloaded.degradedToThumb && preloaded.bytes.byteLength > 0);
      const bin = canReuse
        ? preloaded!
        : await port.bridge.fetchOnlineImageBinary({ assetToken: item.assetToken, strictOriginal: true });
      if (bin.degradedToThumb) throw new Error('原图受源站防盗链拦截，无法获取原图（已拒绝降级为缩略图）');
      onResolvedOriginal(item.id, bin);
      return bin;
    },
    [port.bridge, onResolvedOriginal]
  );

  const downloadAndImportOne = useCallback(
    async (item: OnlineImageItem, preloaded?: OnlineImageBinaryResult | null): Promise<DownloadOutcome> => {
      const existingId = liveEnqueuedMap[item.id];
      if (existingId) return { assetId: existingId, degraded: false };
      const bin = await fetchBinary(item, preloaded);
      const file: ImportedImageFile = { fileName: sanitizeFileName(item.title, item.id, bin.ext), mimeType: bin.mimeType, bytes: bin.bytes };
      const asset = (await port.onImportDownloadedFiles([file]))[0];
      if (!asset) return null;
      setEnqueuedMap((prev) => ({ ...prev, [item.id]: asset.id }));
      return { assetId: asset.id, degraded: bin.degradedToThumb };
    },
    [liveEnqueuedMap, fetchBinary, port, setEnqueuedMap]
  );

  return { fetchBinary, fetchStrictOriginalBinary, downloadAndImportOne };
}

async function runGuardedAction(params: {
  id: string;
  busyRef: React.MutableRefObject<Set<string>>;
  markBusy: (id: string, active: boolean) => void;
  onError: (msg: string) => void;
  fallbackErr: string;
  fn: () => Promise<void>;
}): Promise<void> {
  if (params.busyRef.current.has(params.id)) return;
  params.busyRef.current.add(params.id);
  params.markBusy(params.id, true);
  try { await params.fn(); }
  catch (err) { params.onError(err instanceof Error ? err.message : params.fallbackErr); }
  finally { params.busyRef.current.delete(params.id); params.markBusy(params.id, false); }
}

function useStrictCopySaveCallbacks(params: {
  port: OnlineSearchHostPort;
  busyIdsRef: React.MutableRefObject<Set<string>>;
  markBusy: (id: string, active: boolean) => void;
  onError: (msg: string) => void;
  fetchStrictOriginalBinary: (item: OnlineImageItem, pre?: OnlineImageBinaryResult | null) => Promise<OnlineImageBinaryResult>;
}) {
  const { port, busyIdsRef, markBusy, onError, fetchStrictOriginalBinary } = params;
  const copySingle = useCallback((item: OnlineImageItem, pre?: OnlineImageBinaryResult | null) =>
    runGuardedAction({
      id: item.id, busyRef: busyIdsRef, markBusy, onError, fallbackErr: '复制原图失败',
      fn: async () => {
        const bin = await fetchStrictOriginalBinary(item, pre);
        await port.onCopyBytes(bin.bytes, bin.mimeType, { successToast: `已复制原图（${formatBytes(bin.size)}）` });
      },
    }), [busyIdsRef, fetchStrictOriginalBinary, markBusy, onError, port]);

  const saveSingle = useCallback((item: OnlineImageItem, pre?: OnlineImageBinaryResult | null) =>
    runGuardedAction({
      id: item.id, busyRef: busyIdsRef, markBusy, onError, fallbackErr: '另存原图失败',
      fn: async () => {
        const bin = await fetchStrictOriginalBinary(item, pre);
        await port.onSaveBytes(bin.bytes, sanitizeFileName(item.title, item.id, bin.ext), bin.ext, {
          successToast: `已另存原图（${formatBytes(bin.size)}）`,
        });
      },
    }), [busyIdsRef, fetchStrictOriginalBinary, markBusy, onError, port]);

  return { copySingle, saveSingle };
}

function useItemActionCallbacks(params: {
  port: OnlineSearchHostPort;
  busyIdsRef: React.MutableRefObject<Set<string>>;
  markBusy: (id: string, active: boolean) => void;
  fetchStrictOriginalBinary: (item: OnlineImageItem, pre?: OnlineImageBinaryResult | null) => Promise<OnlineImageBinaryResult>;
  downloadAndImportOne: (item: OnlineImageItem, pre?: OnlineImageBinaryResult | null) => Promise<DownloadOutcome>;
}) {
  const { port, busyIdsRef, markBusy, fetchStrictOriginalBinary, downloadAndImportOne } = params;
  const onError = useCallback((m: string) => port.onPushToast(m, 'error'), [port]);

  const enqueueSingle = useCallback((item: OnlineImageItem, pre?: OnlineImageBinaryResult | null) =>
    runGuardedAction({
      id: item.id, busyRef: busyIdsRef, markBusy, onError, fallbackErr: '拉取原图失败',
      fn: async () => {
        const res = await downloadAndImportOne(item, pre);
        if (!res) return port.onPushToast('图片解析失败，无法加入队列', 'warning');
        port.onPushToast(res.degraded ? '原图防盗链，已降级载入预览图并加入队列' : '已下载原图并加入处理队列', res.degraded ? 'warning' : 'success');
      },
    }), [busyIdsRef, downloadAndImportOne, markBusy, onError, port]);

  const sendSingleToTool = useCallback((item: OnlineImageItem, toolId: ToolId, subTab?: string, pre?: OnlineImageBinaryResult | null) =>
    runGuardedAction({
      id: item.id, busyRef: busyIdsRef, markBusy, onError, fallbackErr: '拉取原图失败',
      fn: async () => {
        const res = await downloadAndImportOne(item, pre);
        if (!res) return port.onPushToast('下载图片失败，未能送入工坊', 'error');
        port.onSelectAsset?.(res.assetId);
        port.onJumpToTool(toolId, subTab);
        const label = TOOL_META_MAP[toolId].label;
        port.onPushToast(res.degraded ? `原图受限已降级预览图，并送入「${label}」` : `已送入「${label}」工坊`, res.degraded ? 'warning' : 'success');
      },
    }), [busyIdsRef, downloadAndImportOne, markBusy, onError, port]);

  const copySave = useStrictCopySaveCallbacks({ port, busyIdsRef, markBusy, onError, fetchStrictOriginalBinary });
  return { enqueueSingle, sendSingleToTool, ...copySave };
}

function useLiveEnqueuedMap(port: OnlineSearchHostPort) {
  const [enqueuedMap, setEnqueuedMap] = useState<Record<string, string>>(() => getSearchSessionSnapshot()?.enqueuedMap ?? {});
  const liveAssetIds = useMemo(() => new Set(port.assets.map((a) => a.id)), [port.assets]);
  const liveEnqueuedMap = useMemo(() => {
    const next: Record<string, string> = {};
    for (const [itemId, assetId] of Object.entries(enqueuedMap)) {
      if (liveAssetIds.has(assetId)) next[itemId] = assetId;
    }
    return next;
  }, [enqueuedMap, liveAssetIds]);
  useEffect(() => { saveSearchSessionSnapshot({ enqueuedMap: liveEnqueuedMap }); }, [liveEnqueuedMap]);
  return { liveEnqueuedMap, setEnqueuedMap };
}

function useResolvedOriginalMeta() {
  const [resolvedMetaByItemId, setResolvedMetaByItemId] = useState<
    Record<string, ResolvedOnlineImageMeta>
  >({});

  const recordResolvedMeta = useCallback((itemId: string, bin: OnlineImageBinaryResult) => {
    if (bin.degradedToThumb || bin.size <= 0) return;
    setResolvedMetaByItemId((prev) => {
      const cur = prev[itemId];
      if (cur && cur.size === bin.size && cur.width === bin.width && cur.height === bin.height) {
        return prev;
      }
      return {
        ...prev,
        [itemId]: { width: bin.width, height: bin.height, size: bin.size, format: bin.ext },
      };
    });
  }, []);

  return { resolvedMetaByItemId, recordResolvedMeta };
}

export function useOnlineImageActions(port: OnlineSearchHostPort) {
  const [busyItemIds, setBusyItemIds] = useState<Set<string>>(() => new Set());
  const busyIdsRef = useRef<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<BatchDownloadProgress | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  const { resolvedMetaByItemId, recordResolvedMeta } = useResolvedOriginalMeta();
  const { liveEnqueuedMap, setEnqueuedMap } = useLiveEnqueuedMap(port);

  const markBusy = useCallback((id: string, active: boolean) => {
    setBusyItemIds((prev) => { const next = new Set(prev); if (active) next.add(id); else next.delete(id); return next; });
  }, []);

  const { fetchStrictOriginalBinary, downloadAndImportOne } = useSingleAssetTransfer(
    port, liveEnqueuedMap, setEnqueuedMap, recordResolvedMeta
  );
  const singleActions = useItemActionCallbacks({
    port, busyIdsRef, markBusy, fetchStrictOriginalBinary, downloadAndImportOne,
  });

  const runBatchAction = useCallback(async (items: readonly OnlineImageItem[], mode: 'enqueue' | 'collage' | 'pipeline') => {
    if (items.length === 0 || batchProgress) return false;
    const controller = new AbortController();
    batchAbortRef.current = controller;
    setBatchProgress({ completed: 0, total: items.length, label: `拉取原图 0/${items.length}…` });
    try {
      const outcome = await runSequentialBatchDownload({ items, signal: controller.signal, downloadOne: downloadAndImportOne, onProgress: setBatchProgress });
      return finalizeBatchResult(port, mode, outcome, controller.signal.aborted);
    } finally {
      batchAbortRef.current = null;
      setBatchProgress(null);
    }
  }, [batchProgress, downloadAndImportOne, port]);

  return {
    busyItemIds, enqueuedMap: liveEnqueuedMap, resolvedMetaByItemId, recordResolvedMeta,
    batchProgress, ...singleActions, runBatchAction,
    cancelBatch: useCallback(() => batchAbortRef.current?.abort(), []),
  };
}
