import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ImageAsset } from '../../../business';
import type {
  OnlineImageBinaryResult,
  OnlineSearchAspectFilter,
  OnlineSearchSceneFilter,
  RawReverseImageItem,
} from '../../../shared/platform';
import type { OnlineSearchHostPort } from '../contracts';
import {
  extractCleanReverseKeywords,
  prepareReverseSearchImage,
  rankAndFilterReverseResults,
  type PreparedReverseImage,
  type ReverseImageInputSource,
} from '../services/reverseImageService';
import type { OnlineImageItem } from '../types';

export type ReverseSearchStatus = 'idle' | 'searching' | 'results' | 'error';

interface ReverseState {
  status: ReverseSearchStatus;
  previewUrl: string | null;
  querySize: { width: number; height: number };
  queryLabel: string;
  remoteItems: RawReverseImageItem[];
  guessKeywords: string[];
  errorMsg: string | null;
  webPreviewLimited: boolean;
}

const IDLE_STATE: ReverseState = {
  status: 'idle',
  previewUrl: null,
  querySize: { width: 0, height: 0 },
  queryLabel: '',
  remoteItems: [],
  guessKeywords: [],
  errorMsg: null,
  webPreviewLimited: false,
};

function revokeUrlSafe(url: string | null): void {
  if (!url || !url.startsWith('blob:')) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // ignore revoke failures
  }
}

function useReversePreviewLifecycle() {
  const previewUrlRef = useRef<string | null>(null);
  const seqRef = useRef(0);

  const replacePreview = useCallback((next: string | null) => {
    if (previewUrlRef.current && previewUrlRef.current !== next) {
      revokeUrlSafe(previewUrlRef.current);
    }
    previewUrlRef.current = next;
  }, []);

  useEffect(
    () => () => {
      seqRef.current += 1;
      revokeUrlSafe(previewUrlRef.current);
      previewUrlRef.current = null;
    },
    []
  );

  return useMemo(() => ({ seqRef, replacePreview }), [replacePreview]);
}

function useReverseRunner(
  port: OnlineSearchHostPort,
  lifecycle: ReturnType<typeof useReversePreviewLifecycle>,
  setState: React.Dispatch<React.SetStateAction<ReverseState>>,
  setBrokenIds: React.Dispatch<React.SetStateAction<Set<string>>>
) {
  const lastSourceRef = useRef<ReverseImageInputSource | null>(null);

  const runSearch = useCallback(
    async (source: ReverseImageInputSource) => {
      const seq = ++lifecycle.seqRef.current;
      lastSourceRef.current = source;
      setBrokenIds(new Set());
      setState((prev) => ({
        ...IDLE_STATE,
        previewUrl: prev.previewUrl,
        status: 'searching',
      }));

      let prepared: PreparedReverseImage;
      try {
        prepared = await prepareReverseSearchImage(source, port.bridge);
      } catch (err) {
        if (lifecycle.seqRef.current !== seq) return;
        setState((prev) => ({
          ...prev,
          status: 'error',
          errorMsg: err instanceof Error ? err.message : '读取图片失败',
        }));
        return;
      }

      if (lifecycle.seqRef.current !== seq) {
        revokeUrlSafe(prepared.previewUrl);
        return;
      }
      lifecycle.replacePreview(prepared.previewUrl || null);
      setState((prev) => ({
        ...prev,
        previewUrl: prepared.previewUrl || null,
        querySize: { width: prepared.width, height: prepared.height },
        queryLabel: prepared.label,
      }));

      if (typeof port.bridge.searchOnlineImagesByImage !== 'function') {
        setState((prev) => ({
          ...prev,
          status: 'results',
          webPreviewLimited: true,
        }));
        return;
      }

      try {
        const res = await port.bridge.searchOnlineImagesByImage({
          bytes: prepared.uploadBytes,
          mimeType: prepared.uploadMimeType,
        });
        if (lifecycle.seqRef.current !== seq) return;
        const cleanedKeywords = extractCleanReverseKeywords(
          res.guessKeywords,
          res.items.slice(0, 6).map((item) => item.title)
        );
        setState({
          status: 'results',
          previewUrl: prepared.previewUrl || null,
          querySize: { width: prepared.width, height: prepared.height },
          queryLabel: prepared.label,
          remoteItems: res.items,
          guessKeywords: cleanedKeywords,
          errorMsg: null,
          webPreviewLimited: Boolean(res.webPreviewLimited),
        });
      } catch (err) {
        if (lifecycle.seqRef.current !== seq) return;
        setState({
          status: 'error',
          previewUrl: prepared.previewUrl || null,
          querySize: { width: prepared.width, height: prepared.height },
          queryLabel: prepared.label,
          remoteItems: [],
          guessKeywords: [],
          errorMsg: err instanceof Error ? err.message : '以图搜图暂不可用，请稍后重试',
          webPreviewLimited: false,
        });
      }
    },
    [port.bridge, lifecycle, setState, setBrokenIds]
  );

  return { runSearch, lastSourceRef };
}

function useReverseSeedConsumer(
  port: OnlineSearchHostPort,
  runSearch: (source: ReverseImageInputSource) => Promise<void>
) {
  const consumedTsRef = useRef<number | null>(null);
  useEffect(() => {
    const pending = port.pendingReverseImageSeed;
    if (!pending || consumedTsRef.current === pending.timestamp) return;
    consumedTsRef.current = pending.timestamp;
    const consumed = port.onConsumePendingReverseImageSeed?.() ?? pending;
    if (!consumed) return;
    void runSearch({
      kind: 'bytes',
      bytes: consumed.bytes,
      mimeType: consumed.mimeType,
      name: consumed.name,
      width: consumed.width,
      height: consumed.height,
    });
  }, [port.pendingReverseImageSeed, port.onConsumePendingReverseImageSeed, runSearch]);
}

function useReverseTriggerActions(
  port: OnlineSearchHostPort,
  runSearch: (source: ReverseImageInputSource) => Promise<void>
) {
  const searchFromClipboard = useCallback(async (opts?: { silent?: boolean }) => {
    try {
      const payload = await port.bridge.readClipboardImage?.();
      if (!payload || payload.bytes.byteLength === 0) {
        if (!opts?.silent) {
          port.onPushToast('剪贴板里还没有截图或图片，请先截图或复制图片后再试', 'warning');
        }
        return;
      }
      await runSearch({
        kind: 'bytes',
        bytes: payload.bytes,
        mimeType: payload.mimeType,
        name: '剪贴板图片',
        width: payload.width,
        height: payload.height,
      });
    } catch (err) {
      if (!opts?.silent) {
        port.onPushToast(
          err instanceof Error ? err.message : '读取剪贴板图片失败，可按 Ctrl+V 直接粘贴',
          'error'
        );
      }
    }
  }, [port, runSearch]);

  const searchFromLocalDialog = useCallback(async () => {
    const files = await port.bridge.openImagesDialog({
      title: '选择要查找原图 / 相似图的图片',
      multiple: false,
      filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
    });
    const first = files[0];
    if (!first?.bytes) return;
    await runSearch({
      kind: 'bytes',
      bytes: first.bytes,
      mimeType: first.mimeType,
      name: first.fileName,
    });
  }, [port.bridge, runSearch]);

  return { searchFromClipboard, searchFromLocalDialog };
}

export function useReverseImageSearch(
  port: OnlineSearchHostPort,
  sceneFilter: OnlineSearchSceneFilter,
  aspectFilter: OnlineSearchAspectFilter
) {
  const [state, setState] = useState<ReverseState>(IDLE_STATE);
  const [brokenIds, setBrokenIds] = useState<Set<string>>(() => new Set());
  const lifecycle = useReversePreviewLifecycle();
  const { runSearch, lastSourceRef } = useReverseRunner(port, lifecycle, setState, setBrokenIds);
  const { searchFromClipboard, searchFromLocalDialog } = useReverseTriggerActions(port, runSearch);

  useReverseSeedConsumer(port, runSearch);

  const ranked = useMemo(
    () =>
      rankAndFilterReverseResults({
        remoteItems: state.remoteItems,
        queryWidth: state.querySize.width,
        queryHeight: state.querySize.height,
        sceneFilter,
        aspectFilter,
      }),
    [state.remoteItems, state.querySize.width, state.querySize.height, sceneFilter, aspectFilter]
  );

  const visibleItems = useMemo(
    () => ranked.items.filter((item) => !brokenIds.has(item.id)),
    [ranked.items, brokenIds]
  );

  const exitReverseSearch = useCallback(() => {
    lifecycle.seqRef.current += 1;
    lastSourceRef.current = null;
    lifecycle.replacePreview(null);
    setBrokenIds(new Set());
    setState(IDLE_STATE);
  }, [lifecycle, lastSourceRef]);

  const retryLastSearch = useCallback(() => {
    if (lastSourceRef.current) void runSearch(lastSourceRef.current);
  }, [lastSourceRef, runSearch]);

  const markBroken = useCallback((id: string) => {
    setBrokenIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }, []);

  const searchFromFile = useCallback((file: File) => void runSearch({ kind: 'file', file }), [runSearch]);
  const searchFromOnlineItem = useCallback(
    (item: OnlineImageItem, preloaded?: OnlineImageBinaryResult | null) =>
      void runSearch({ kind: 'onlineItem', item, preloaded }),
    [runSearch]
  );
  const searchFromAsset = useCallback(
    (asset: ImageAsset) => void runSearch({ kind: 'asset', asset }),
    [runSearch]
  );

  return {
    active: state.status !== 'idle',
    status: state.status,
    previewUrl: state.previewUrl,
    querySize: state.querySize,
    queryLabel: state.queryLabel,
    rawCount: state.remoteItems.length,
    visibleItems,
    originalCount: ranked.originalCount,
    similarCount: ranked.similarCount,
    guessKeywords: state.guessKeywords,
    errorMsg: state.errorMsg,
    webPreviewLimited: state.webPreviewLimited,
    runSearch,
    searchFromFile,
    searchFromOnlineItem,
    searchFromAsset,
    searchFromClipboard,
    searchFromLocalDialog,
    retryLastSearch,
    exitReverseSearch,
    markBroken,
  };
}
