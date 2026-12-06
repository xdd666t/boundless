import { useCallback, useEffect, useRef, useState } from 'react';
import { type OfficeFileItem } from '../../../business';
import { reorderArray, useDeferredUnmount } from '../../../shared/hooks';
import { loadPdfLibWorkerClient } from '../../../shared/office-engines';
import { renderSourceThumbnails } from '../services/pdfPagesEngine';
import {
  applyRangeToggleSelection,
  formatPdfPagesError,
  interleaveTwoSourceCards,
  reorderCardsBySourceOrder,
  sortSourcesNaturally,
} from '../services/pdfPagesTransforms';
import type { LoadedPdfSource, PageCardItem } from '../types';

const MAX_UNDO_STEPS = 20;

interface CanvasSnapshot {
  sources: LoadedPdfSource[];
  cards: PageCardItem[];
}

type CommitEditFn = (updater: (cur: CanvasSnapshot) => CanvasSnapshot) => void;
type ToastFn = (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;

let uidSeq = 0;
export const nextPageUid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(uidSeq += 1)}`;

function buildCardsForSource(
  source: LoadedPdfSource,
  thumbCache?: Map<string, string>
): PageCardItem[] {
  return Array.from({ length: source.pageCount }, (_, idx) => ({
    uid: nextPageUid('pg'),
    kind: 'source',
    sourceId: source.sourceId,
    sourcePageIndex: idx,
    rotation: 0,
    selected: false,
    thumbUrl: thumbCache?.get(`${source.sourceId}:${idx}`) ?? null,
  }));
}

function createBlankCard(): PageCardItem {
  return {
    uid: nextPageUid('blank'),
    kind: 'blank',
    sourceId: null,
    sourcePageIndex: -1,
    rotation: 0,
    selected: false,
    thumbUrl: null,
  };
}

function hydrateCardThumbs(
  cards: readonly PageCardItem[],
  thumbCache: Map<string, string>
): PageCardItem[] {
  return cards.map((card) => {
    if (card.kind !== 'source' || !card.sourceId) return card;
    const latest = thumbCache.get(`${card.sourceId}:${card.sourcePageIndex}`) ?? card.thumbUrl;
    return latest === card.thumbUrl ? card : { ...card, thumbUrl: latest };
  });
}

function revokeThumbsForSource(sourceId: string, thumbCache: Map<string, string>): void {
  const prefix = `${sourceId}:`;
  for (const [key, url] of Array.from(thumbCache.entries())) {
    if (key.startsWith(prefix)) {
      URL.revokeObjectURL(url);
      thumbCache.delete(key);
    }
  }
}

function isSourceFullyCached(source: LoadedPdfSource, thumbCache: Map<string, string>): boolean {
  for (let i = 0; i < source.pageCount; i += 1) {
    if (!thumbCache.has(`${source.sourceId}:${i}`)) return false;
  }
  return source.pageCount > 0;
}

async function parseNewPdfSources(params: {
  files: OfficeFileItem[];
  knownFileIds: Set<string>;
  colorSeqRef: React.MutableRefObject<number>;
  onSourceAdded: (source: LoadedPdfSource, cards: PageCardItem[]) => void;
  onError: (msg: string) => void;
}): Promise<void> {
  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
  for (const file of params.files) {
    if (params.knownFileIds.has(file.id)) continue;
    params.knownFileIds.add(file.id);
    try {
      const pageCount = await pdfLibWorkerClient.call('getPdfPageCount', { bytes: file.bytes });
      const source: LoadedPdfSource = {
        sourceId: nextPageUid('src'),
        file,
        pageCount,
        colorIndex: params.colorSeqRef.current++,
      };
      params.onSourceAdded(source, buildCardsForSource(source));
    } catch (err) {
      params.knownFileIds.delete(file.id);
      params.onError(formatPdfPagesError(file.name, err));
    }
  }
}

function useAutoResumeSourceThumbnails(
  sources: readonly LoadedPdfSource[],
  thumbCacheRef: React.MutableRefObject<Map<string, string>>,
  setCards: React.Dispatch<React.SetStateAction<PageCardItem[]>>
): void {
  useEffect(() => {
    const pending = sources.filter((src) => !isSourceFullyCached(src, thumbCacheRef.current));
    if (pending.length === 0) return;
    const controller = new AbortController();
    const pendingUpdates = new Map<string, string>();
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const flushBatch = () => {
      if (flushTimer !== null) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (pendingUpdates.size === 0 || controller.signal.aborted) return;
      const snapshot = new Map(pendingUpdates);
      pendingUpdates.clear();
      setCards((list) =>
        list.map((c) => {
          if (!c.sourceId) return c;
          const nextUrl = snapshot.get(`${c.sourceId}:${c.sourcePageIndex}`);
          return nextUrl && nextUrl !== c.thumbUrl ? { ...c, thumbUrl: nextUrl } : c;
        })
      );
    };

    for (const source of pending) {
      void renderSourceThumbnails({
        source,
        signal: controller.signal,
        onThumb: (pageIdx, url) => {
          const key = `${source.sourceId}:${pageIdx}`;
          const prev = thumbCacheRef.current.get(key);
          if (prev && prev !== url) URL.revokeObjectURL(prev);
          thumbCacheRef.current.set(key, url);
          pendingUpdates.set(key, url);
          if (pendingUpdates.size >= 4) flushBatch();
          else if (flushTimer === null) flushTimer = setTimeout(flushBatch, 80);
        },
      })
        .catch(() => {
          // Ignore aborted or background thumbnail render errors
        })
        .finally(flushBatch);
    }
    return () => {
      controller.abort();
      if (flushTimer !== null) clearTimeout(flushTimer);
    };
  }, [sources, thumbCacheRef, setCards]);
}

function buildSourceOrderActions(commitEdit: CommitEditFn, onToast: ToastFn) {
  return {
    reorderSources: (from: number, to: number) =>
      commitEdit((cur) => {
        const nextSources = reorderArray(cur.sources, from, to);
        return { sources: nextSources, cards: reorderCardsBySourceOrder(cur.cards, nextSources) };
      }),
    sortSourcesByName: () => {
      commitEdit((cur) => {
        const nextSources = sortSourcesNaturally(cur.sources);
        return { sources: nextSources, cards: reorderCardsBySourceOrder(cur.cards, nextSources) };
      });
      onToast('已按文件名自然顺序重排源文档与页面', 'info');
    },
    interleaveSources: (reverseSecond: boolean) => {
      commitEdit((cur) => {
        if (cur.sources.length !== 2) return cur;
        return {
          ...cur,
          cards: interleaveTwoSourceCards(cur.cards, cur.sources[0].sourceId, cur.sources[1].sourceId, reverseSecond),
        };
      });
      onToast(
        reverseSecond ? '已完成双面扫描倒序交叉穿插（可 Ctrl+Z 撤销）' : '已完成双面扫描正序交叉穿插（可 Ctrl+Z 撤销）',
        'success'
      );
    },
  };
}

function buildPageEditActions(
  commitEdit: CommitEditFn,
  onToast: ToastFn,
  thumbCacheRef: React.MutableRefObject<Map<string, string>>
) {
  const rotate = (r: 0 | 90 | 180 | 270, d: 90 | 270) => ((r + d) % 360) as 0 | 90 | 180 | 270;
  return {
    reorderCards: (from: number, to: number) =>
      commitEdit((cur) => ({ ...cur, cards: reorderArray(cur.cards, from, to) })),
    rotateCard: (uid: string, delta: 90 | 270) =>
      commitEdit((cur) => ({ ...cur, cards: cur.cards.map((c) => (c.uid === uid ? { ...c, rotation: rotate(c.rotation, delta) } : c)) })),
    rotateSelected: (delta: 90 | 270) =>
      commitEdit((cur) => ({ ...cur, cards: cur.cards.map((c) => (c.selected ? { ...c, rotation: rotate(c.rotation, delta) } : c)) })),
    duplicateCard: (uid: string) =>
      commitEdit((cur) => {
        const idx = cur.cards.findIndex((c) => c.uid === uid);
        if (idx === -1) return cur;
        const next = [...cur.cards];
        next.splice(idx + 1, 0, { ...cur.cards[idx], uid: nextPageUid('pg'), selected: false });
        return { ...cur, cards: next };
      }),
    insertBlankAfter: (uid: string) =>
      commitEdit((cur) => {
        const idx = cur.cards.findIndex((c) => c.uid === uid);
        if (idx === -1) return cur;
        const next = [...cur.cards];
        next.splice(idx + 1, 0, createBlankCard());
        return { ...cur, cards: next };
      }),
    insertStandaloneBlank: () => commitEdit((cur) => ({ ...cur, cards: [...cur.cards, createBlankCard()] })),
    deleteCard: (uid: string) => commitEdit((cur) => ({ ...cur, cards: cur.cards.filter((c) => c.uid !== uid) })),
    deleteSelected: () => commitEdit((cur) => ({ ...cur, cards: cur.cards.filter((c) => !c.selected) })),
    resetOriginal: () => {
      commitEdit((cur) => ({ ...cur, cards: cur.sources.flatMap((src) => buildCardsForSource(src, thumbCacheRef.current)) }));
      onToast('已恢复全部原始页面顺序与方向', 'info');
    },
  };
}

function buildSelectionActions(
  setCards: React.Dispatch<React.SetStateAction<PageCardItem[]>>,
  lastSelectedUidRef: React.MutableRefObject<string | null>
) {
  return {
    toggleSelect: (uid: string, shiftKey = false) => {
      setCards((prev) =>
        shiftKey
          ? applyRangeToggleSelection(prev, lastSelectedUidRef.current, uid)
          : prev.map((c) => (c.uid === uid ? { ...c, selected: !c.selected } : c))
      );
      lastSelectedUidRef.current = uid;
    },
    selectAll: () => setCards((prev) => prev.map((c) => ({ ...c, selected: true }))),
    clearSelection: () => setCards((prev) => prev.map((c) => ({ ...c, selected: false }))),
    invertSelection: () => setCards((prev) => prev.map((c) => ({ ...c, selected: !c.selected }))),
    selectOddPages: () => setCards((prev) => prev.map((c, idx) => ({ ...c, selected: idx % 2 === 0 }))),
    selectEvenPages: () => setCards((prev) => prev.map((c, idx) => ({ ...c, selected: idx % 2 === 1 }))),
  };
}

function buildHistoryActions(deps: {
  sourcesRef: React.MutableRefObject<LoadedPdfSource[]>;
  cardsRef: React.MutableRefObject<PageCardItem[]>;
  historyStackRef: React.MutableRefObject<CanvasSnapshot[]>;
  thumbCacheRef: React.MutableRefObject<Map<string, string>>;
  setSources: React.Dispatch<React.SetStateAction<LoadedPdfSource[]>>;
  setCards: React.Dispatch<React.SetStateAction<PageCardItem[]>>;
  setHistoryStack: React.Dispatch<React.SetStateAction<CanvasSnapshot[]>>;
  onToast: ToastFn;
  onMutate?: () => void;
}) {
  const commitEdit: CommitEditFn = (updater) => {
    const current: CanvasSnapshot = { sources: deps.sourcesRef.current, cards: deps.cardsRef.current };
    const next = updater(current);
    if (next === current || (next.sources === current.sources && next.cards === current.cards)) return;
    const nextStack = [...deps.historyStackRef.current.slice(-(MAX_UNDO_STEPS - 1)), current];
    deps.historyStackRef.current = nextStack;
    deps.sourcesRef.current = next.sources;
    deps.cardsRef.current = next.cards;
    deps.setHistoryStack(nextStack);
    deps.setSources(next.sources);
    deps.setCards(next.cards);
    deps.onMutate?.();
  };

  const undo = () => {
    const stack = deps.historyStackRef.current;
    if (stack.length === 0) return;
    const target = stack[stack.length - 1];
    const nextStack = stack.slice(0, -1);
    const hydrated = hydrateCardThumbs(target.cards, deps.thumbCacheRef.current);
    deps.historyStackRef.current = nextStack;
    deps.sourcesRef.current = target.sources;
    deps.cardsRef.current = hydrated;
    deps.setHistoryStack(nextStack);
    deps.setSources(target.sources);
    deps.setCards(hydrated);
    deps.onMutate?.();
    deps.onToast('已撤销上一步画布改动', 'info');
  };

  return { commitEdit, undo };
}

function buildSourceIoActions(deps: {
  knownFileIdsRef: React.MutableRefObject<Set<string>>;
  historyStackRef: React.MutableRefObject<CanvasSnapshot[]>;
  thumbCacheRef: React.MutableRefObject<Map<string, string>>;
  colorSeqRef: React.MutableRefObject<number>;
  setSources: React.Dispatch<React.SetStateAction<LoadedPdfSource[]>>;
  setCards: React.Dispatch<React.SetStateAction<PageCardItem[]>>;
  setHistoryStack: React.Dispatch<React.SetStateAction<CanvasSnapshot[]>>;
  onToast: ToastFn;
  onMutate?: () => void;
}) {
  const addPdfFiles = async (files: OfficeFileItem[]) => {
    const pdfs = files.filter((f) => f.extension === 'pdf');
    if (pdfs.length === 0) return;
    await parseNewPdfSources({
      files: pdfs,
      knownFileIds: deps.knownFileIdsRef.current,
      colorSeqRef: deps.colorSeqRef,
      onSourceAdded: (source, newCards) => {
        deps.setSources((prev) => (prev.some((s) => s.file.id === source.file.id) ? prev : [...prev, source]));
        deps.setCards((prev) => [...prev, ...newCards]);
        deps.onMutate?.();
      },
      onError: (msg) => deps.onToast(msg, 'error'),
    });
  };
  const removeSource = (sourceId: string) => {
    revokeThumbsForSource(sourceId, deps.thumbCacheRef.current);
    deps.setSources((prev) => {
      const target = prev.find((s) => s.sourceId === sourceId);
      if (target) deps.knownFileIdsRef.current.delete(target.file.id);
      return prev.filter((s) => s.sourceId !== sourceId);
    });
    deps.setCards((prev) => prev.filter((c) => c.sourceId !== sourceId));
    const filteredStack = deps.historyStackRef.current.filter(
      (snap) => !snap.sources.some((s) => s.sourceId === sourceId)
    );
    deps.historyStackRef.current = filteredStack;
    deps.setHistoryStack(filteredStack);
    deps.onMutate?.();
  };
  return { addPdfFiles, removeSource };
}

export function usePdfPagesCanvas(onToast: ToastFn, onMutate?: () => void) {
  const [sources, setSources] = useState<LoadedPdfSource[]>([]);
  const [cards, setCards] = useState<PageCardItem[]>([]);
  const [historyStack, setHistoryStack] = useState<CanvasSnapshot[]>([]);
  const sourcesRef = useRef(sources);
  const cardsRef = useRef(cards);
  const historyStackRef = useRef(historyStack);
  const thumbCacheRef = useRef<Map<string, string>>(new Map());
  const knownFileIdsRef = useRef<Set<string>>(new Set());
  const lastSelectedUidRef = useRef<string | null>(null);
  const colorSeqRef = useRef(0);

  sourcesRef.current = sources;
  cardsRef.current = cards;
  historyStackRef.current = historyStack;

  useDeferredUnmount(() => {
    thumbCacheRef.current.forEach((url) => URL.revokeObjectURL(url));
    thumbCacheRef.current.clear();
  });

  useAutoResumeSourceThumbnails(sources, thumbCacheRef, setCards);

  const { commitEdit, undo } = buildHistoryActions({
    sourcesRef, cardsRef, historyStackRef, thumbCacheRef, setSources, setCards, setHistoryStack, onToast, onMutate,
  });
  const io = buildSourceIoActions({
    knownFileIdsRef, historyStackRef, thumbCacheRef, colorSeqRef, setSources, setCards, setHistoryStack, onToast, onMutate,
  });
  const addPdfFiles = useCallback(io.addPdfFiles, [onMutate, onToast]);
  const removeSource = useCallback(io.removeSource, [onMutate]);

  return {
    sources, cards, canUndo: historyStack.length > 0, undoCount: historyStack.length,
    undo, addPdfFiles, removeSource,
    ...buildSelectionActions(setCards, lastSelectedUidRef),
    ...buildSourceOrderActions(commitEdit, onToast),
    ...buildPageEditActions(commitEdit, onToast, thumbCacheRef),
  };
}
