import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  OnlineSearchAspectFilter,
  OnlineSearchProviderId,
  OnlineSearchSceneFilter,
} from '../../../shared/platform';
import type { OnlineSearchHostPort } from '../contracts';
import { createSearchAggregator, normalizeUrlDedupKey } from '../services/searchAggregator';
import { cleanSearchSuggestions } from '../services/searchResultSanitizer';
import { clearSearchHistory, loadSearchHistory, pushSearchHistory } from '../services/searchHistoryStorage';
import { getSearchSessionSnapshot, saveSearchSessionSnapshot } from '../services/searchSessionCache';
import type { OnlineImageItem, SearchSourceMode, SourceHealthItem } from '../types';

type Aggregator = ReturnType<typeof createSearchAggregator>;
type HealthMap = Partial<Record<OnlineSearchProviderId, SourceHealthItem>>;
const MAX_SUGGESTIONS = 6;

function buildSearchSignature(q: string, s: OnlineSearchSceneFilter, a: OnlineSearchAspectFilter, m: SearchSourceMode, t: number): string {
  return `${q}|${s}|${a}|${m}|${t}`;
}

function mergeDedupedImages(prev: readonly OnlineImageItem[], incoming: readonly OnlineImageItem[]) {
  const seen = new Set(prev.map((m) => normalizeUrlDedupKey(m.origUrl || m.thumbUrl)));
  const additions = incoming.filter((m) => {
    const key = normalizeUrlDedupKey(m.origUrl || m.thumbUrl);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { merged: [...prev, ...additions], addedCount: additions.length };
}

function useDebouncedQuery(raw: string, composing: boolean, delayMs = 260) {
  const [debounced, setDebounced] = useState(raw.trim());
  const [forced, setForced] = useState<string | null>(null);
  const [commitSeq, setCommitSeq] = useState(0);

  useEffect(() => {
    const trimmed = raw.trim();
    if (forced !== null && forced !== trimmed) setForced(null);
    if (composing) return;
    if (!trimmed) { setDebounced(''); return; }
    if (trimmed === debounced) return;
    const timer = window.setTimeout(() => { setDebounced(trimmed); }, delayMs);
    return () => window.clearTimeout(timer);
  }, [raw, composing, delayMs, forced, debounced]);

  const trimmed = raw.trim();
  const activeQuery = forced !== null && forced === trimmed ? forced : debounced;
  const commitNow = useCallback((val: string) => {
    const clean = val.trim();
    setDebounced(clean);
    setForced(clean);
    setCommitSeq((c) => c + 1);
  }, []);
  return { trimmedQuery: trimmed, activeQuery, commitSeq, commitNow };
}

function useAggregators(bridge: OnlineSearchHostPort['bridge']) {
  const mainRef = useRef<Aggregator | null>(null);
  const moreRef = useRef<Aggregator | null>(null);
  const bridgeRef = useRef(bridge);
  const genRef = useRef(0);

  if (bridgeRef.current !== bridge || !mainRef.current || !moreRef.current) {
    mainRef.current?.cancel();
    moreRef.current?.cancel();
    bridgeRef.current = bridge;
    mainRef.current = createSearchAggregator(bridge);
    moreRef.current = createSearchAggregator(bridge);
  }
  useEffect(() => () => { genRef.current += 1; mainRef.current?.cancel(); moreRef.current?.cancel(); }, []);
  return useMemo(() => ({ mainRef, moreRef, genRef }), []);
}

interface PrimarySearchSetters {
  setResults: React.Dispatch<React.SetStateAction<OnlineImageItem[]>>;
  setBrokenIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  setHealthMap: React.Dispatch<React.SetStateAction<HealthMap>>;
  setSuggestions: React.Dispatch<React.SetStateAction<string[]>>;
  setHistory: React.Dispatch<React.SetStateAction<string[]>>;
  setLoading: React.Dispatch<React.SetStateAction<boolean>>;
  setLoadingMore: React.Dispatch<React.SetStateAction<boolean>>;
  setHasMore: React.Dispatch<React.SetStateAction<boolean>>;
}

interface PrimarySearchParams {
  bridge: OnlineSearchHostPort['bridge'];
  activeQuery: string;
  sceneFilter: OnlineSearchSceneFilter;
  aspectFilter: OnlineSearchAspectFilter;
  sourceMode: SearchSourceMode;
  searchTick: number;
  aggs: ReturnType<typeof useAggregators>;
  pageRef: React.MutableRefObject<number>;
  historyRef: React.MutableRefObject<string[]>;
  restoredSigRef: React.MutableRefObject<string | null>;
  setters: PrimarySearchSetters;
}

function resetEmptyPrimaryState(setters: PrimarySearchSetters): void {
  setters.setResults([]);
  setters.setHealthMap({});
  setters.setSuggestions([]);
  setters.setLoading(false);
  setters.setHasMore(false);
}

function launchPrimarySearch(p: PrimarySearchParams, gen: number): void {
  const { bridge, activeQuery, sceneFilter, aspectFilter, sourceMode, aggs, historyRef, setters } = p;
  void pushSearchHistory(bridge, historyRef.current, activeQuery).then((next) => {
    if (gen === aggs.genRef.current) setters.setHistory(next);
  });
  void bridge.fetchSearchSuggestions({ query: activeQuery })
    .then((list) => {
      if (gen === aggs.genRef.current) {
        setters.setSuggestions(cleanSearchSuggestions(list, MAX_SUGGESTIONS));
      }
    })
    .catch(() => {});
  setters.setLoading(true);
  setters.setResults([]);
  setters.setBrokenIds(new Set());
  setters.setHealthMap({});
  void aggs.mainRef.current?.run({
    query: activeQuery, page: 1, sceneFilter, aspectFilter, sourceMode,
    onHealth: (item) => { if (gen === aggs.genRef.current) setters.setHealthMap((prev) => ({ ...prev, [item.provider]: item })); },
    onBatch: (items, meta) => {
      if (gen !== aggs.genRef.current) return;
      setters.setResults(items);
      setters.setHasMore(meta.hasMore);
      if (meta.done) setters.setLoading(false);
    },
  });
}

function usePrimarySearchEffect(p: PrimarySearchParams) {
  useEffect(() => {
    const sig = buildSearchSignature(p.activeQuery, p.sceneFilter, p.aspectFilter, p.sourceMode, p.searchTick);
    if (p.restoredSigRef.current && p.restoredSigRef.current === sig) {
      return;
    }
    p.restoredSigRef.current = null;
    p.aggs.genRef.current += 1;
    p.aggs.mainRef.current?.cancel();
    p.aggs.moreRef.current?.cancel();
    p.pageRef.current = 1;
    p.setters.setLoadingMore(false);
    if (!p.activeQuery) return resetEmptyPrimaryState(p.setters);
    launchPrimarySearch(p, p.aggs.genRef.current);
  }, [p.activeQuery, p.sceneFilter, p.aspectFilter, p.sourceMode, p.searchTick, p.aggs, p.bridge, p.pageRef, p.historyRef, p.restoredSigRef, p.setters]);
}

function useLoadMoreCallback(p: {
  activeQuery: string; loading: boolean; loadingMore: boolean; hasMore: boolean;
  sceneFilter: OnlineSearchSceneFilter; aspectFilter: OnlineSearchAspectFilter; sourceMode: SearchSourceMode;
  aggs: ReturnType<typeof useAggregators>; pageRef: React.MutableRefObject<number>;
  resultsRef: React.MutableRefObject<OnlineImageItem[]>;
  setLoadingMore: React.Dispatch<React.SetStateAction<boolean>>;
  setResults: React.Dispatch<React.SetStateAction<OnlineImageItem[]>>;
  setHasMore: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  return useCallback(() => {
    if (!p.activeQuery || p.loading || p.loadingMore || !p.hasMore) return;
    p.setLoadingMore(true);
    const gen = p.aggs.genRef.current;
    p.pageRef.current += 1;
    void p.aggs.moreRef.current?.run({
      query: p.activeQuery, page: p.pageRef.current, sceneFilter: p.sceneFilter, aspectFilter: p.aspectFilter, sourceMode: p.sourceMode,
      onBatch: (incoming, meta) => {
        if (!meta.done || gen !== p.aggs.genRef.current) return;
        const { merged, addedCount } = mergeDedupedImages(p.resultsRef.current, incoming);
        if (addedCount > 0) p.setResults(merged);
        p.setHasMore(meta.hasMore && addedCount > 0);
      },
    }).finally(() => { if (gen === p.aggs.genRef.current) p.setLoadingMore(false); });
  }, [p.activeQuery, p.loading, p.loadingMore, p.hasMore, p.aggs, p.sceneFilter, p.aspectFilter, p.sourceMode, p.pageRef, p.resultsRef, p.setLoadingMore, p.setResults, p.setHasMore]);
}

function useSyncHostSearchBootstrap(
  port: OnlineSearchHostPort,
  setHistory: React.Dispatch<React.SetStateAction<string[]>>,
  setInputValue: React.Dispatch<React.SetStateAction<string>>,
  commitNow: (v: string) => void
) {
  useEffect(() => {
    let alive = true;
    void loadSearchHistory(port.bridge).then((list) => { if (alive) setHistory(list); });
    return () => { alive = false; };
  }, [port.bridge, setHistory]);

  useEffect(() => {
    if (port.pendingSearchQuery === null) return;
    const consumed = port.onConsumePendingSearchQuery();
    if (consumed) { setInputValue(consumed); commitNow(consumed); }
  }, [port.pendingSearchQuery, port.onConsumePendingSearchQuery, setInputValue, commitNow]);
}

function useSearchFilterState(
  cached: ReturnType<typeof getSearchSessionSnapshot>,
  initialSourceMode?: SearchSourceMode,
  onRememberSourceMode?: (mode: SearchSourceMode) => void
) {
  const [inputValue, setInputValue] = useState(() => cached?.query ?? '');
  const [isComposing, setIsComposing] = useState(false);
  const [sceneFilter, setSceneFilter] = useState<OnlineSearchSceneFilter>(() => cached?.sceneFilter ?? 'all');
  const [aspectFilter, setAspectFilter] = useState<OnlineSearchAspectFilter>(() => cached?.aspectFilter ?? 'all');
  const [sourceMode, setSourceModeRaw] = useState<SearchSourceMode>(
    () => cached?.providerMode ?? initialSourceMode ?? 'aggregate'
  );
  const sourceTouchedRef = useRef(Boolean(cached?.providerMode));
  const rememberSourceRef = useRef(onRememberSourceMode);
  rememberSourceRef.current = onRememberSourceMode;

  useEffect(() => {
    if (!sourceTouchedRef.current && initialSourceMode) {
      setSourceModeRaw(initialSourceMode);
    }
  }, [initialSourceMode]);

  const setSourceMode = useCallback((next: SearchSourceMode) => {
    sourceTouchedRef.current = true;
    setSourceModeRaw(next);
    rememberSourceRef.current?.(next);
  }, []);

  const [searchTick, setSearchTick] = useState(0);
  const debounced = useDebouncedQuery(inputValue, isComposing, 260);
  return {
    inputValue, setInputValue, isComposing, setIsComposing,
    sceneFilter, setSceneFilter, aspectFilter, setAspectFilter,
    sourceMode, setSourceMode, searchTick, retrySearch: () => setSearchTick((t) => t + 1), ...debounced,
  };
}

function useSearchResultState(cached: ReturnType<typeof getSearchSessionSnapshot>) {
  const [results, setResults] = useState<OnlineImageItem[]>(() => cached?.results ?? []);
  const [brokenIds, setBrokenIds] = useState<Set<string>>(() => new Set(cached?.brokenIds ?? []));
  const [healthMap, setHealthMap] = useState<HealthMap>(() => cached?.sourceHealth ?? {});
  const [suggestions, setSuggestions] = useState<string[]>(() => cached?.suggestions?.slice(0, MAX_SUGGESTIONS) ?? []);
  const [history, setHistory] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(() => cached?.hasMore ?? false);
  const setters = useMemo(() => ({
    setResults, setBrokenIds, setHealthMap, setSuggestions, setHistory, setLoading, setLoadingMore, setHasMore,
  }), []);
  return { results, brokenIds, healthMap, suggestions, history, loading, loadingMore, hasMore, setters };
}

export function useOnlineSearchController(port: OnlineSearchHostPort) {
  const cached = useRef(getSearchSessionSnapshot()).current;
  const aggs = useAggregators(port.bridge);
  const f = useSearchFilterState(cached, port.initialSourceMode, port.onRememberSourceMode);
  const r = useSearchResultState(cached);
  const pageRef = useRef(cached?.page ?? 1);
  const resultsRef = useRef(r.results);
  resultsRef.current = r.results;
  const historyRef = useRef(r.history);
  historyRef.current = r.history;
  const canSkipInitial = Boolean(cached?.query && (cached.results.length > 0 || Object.keys(cached.sourceHealth).length > 0));
  const restoredSigRef = useRef<string | null>(
    canSkipInitial && cached ? buildSearchSignature(cached.query, cached.sceneFilter, cached.aspectFilter, cached.providerMode, 0) : null
  );

  useSyncHostSearchBootstrap(port, r.setters.setHistory, f.setInputValue, f.commitNow);
  usePrimarySearchEffect({ bridge: port.bridge, activeQuery: f.activeQuery, sceneFilter: f.sceneFilter, aspectFilter: f.aspectFilter, sourceMode: f.sourceMode, searchTick: f.searchTick, aggs, pageRef, historyRef, restoredSigRef, setters: r.setters });

  useEffect(() => {
    saveSearchSessionSnapshot({
      query: f.activeQuery, results: r.results, sceneFilter: f.sceneFilter, aspectFilter: f.aspectFilter,
      providerMode: f.sourceMode, page: pageRef.current, hasMore: r.hasMore,
      sourceHealth: r.healthMap, brokenIds: Array.from(r.brokenIds), suggestions: r.suggestions,
    });
  }, [f.activeQuery, r.results, f.sceneFilter, f.aspectFilter, f.sourceMode, r.hasMore, r.healthMap, r.brokenIds, r.suggestions]);

  const handleLoadMore = useLoadMoreCallback({
    activeQuery: f.activeQuery, loading: r.loading, loadingMore: r.loadingMore, hasMore: r.hasMore,
    sceneFilter: f.sceneFilter, aspectFilter: f.aspectFilter, sourceMode: f.sourceMode, aggs, pageRef, resultsRef,
    setLoadingMore: r.setters.setLoadingMore, setResults: r.setters.setResults, setHasMore: r.setters.setHasMore,
  });
  const handleMarkBroken = useCallback((id: string) => r.setters.setBrokenIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id))), [r.setters]);
  const handleClearHistory = useCallback(() => { r.setters.setHistory([]); void clearSearchHistory(port.bridge); }, [port.bridge, r.setters]);
  const handleApplyPrompt = useCallback((prompt: { query: string; scene?: OnlineSearchSceneFilter; aspect?: OnlineSearchAspectFilter; resetUnspecifiedAspect?: boolean }) => {
    if (prompt.scene !== undefined) f.setSceneFilter(prompt.scene);
    if (prompt.aspect !== undefined) f.setAspectFilter(prompt.aspect);
    else if (prompt.resetUnspecifiedAspect) f.setAspectFilter('all');
    f.setInputValue(prompt.query);
    f.commitNow(prompt.query);
  }, [f]);

  return {
    ...f, initialScrollTop: cached?.scrollTop ?? 0,
    visibleItems: useMemo(() => r.results.filter((item) => !r.brokenIds.has(item.id)), [r.results, r.brokenIds]),
    healthList: useMemo(() => Object.values(r.healthMap).filter((h): h is SourceHealthItem => Boolean(h)), [r.healthMap]),
    suggestions: r.suggestions, history: r.history, loading: r.loading, loadingMore: r.loadingMore, hasMore: r.hasMore,
    handleLoadMore, handleMarkBroken, handleClearHistory, handleApplyPrompt,
  };
}
