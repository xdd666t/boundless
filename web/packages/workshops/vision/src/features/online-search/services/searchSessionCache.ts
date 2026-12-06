import type {
  OnlineSearchAspectFilter,
  OnlineSearchProviderId,
  OnlineSearchSceneFilter,
} from '../../../shared/platform';
import type { OnlineImageItem, SearchSourceMode, SourceHealthItem } from '../types';

export interface OnlineSearchSessionSnapshot {
  query: string;
  results: OnlineImageItem[];
  sceneFilter: OnlineSearchSceneFilter;
  aspectFilter: OnlineSearchAspectFilter;
  providerMode: SearchSourceMode;
  page: number;
  hasMore: boolean;
  sourceHealth: Partial<Record<OnlineSearchProviderId, SourceHealthItem>>;
  brokenIds: string[];
  scrollTop: number;
  suggestions: string[];
  enqueuedMap: Record<string, string>;
}

let cachedSession: OnlineSearchSessionSnapshot | null = null;

export function getSearchSessionSnapshot(): OnlineSearchSessionSnapshot | null {
  return cachedSession;
}

export function saveSearchSessionSnapshot(
  patch: Partial<OnlineSearchSessionSnapshot>
): OnlineSearchSessionSnapshot {
  const base: OnlineSearchSessionSnapshot = cachedSession ?? {
    query: '',
    results: [],
    sceneFilter: 'all',
    aspectFilter: 'all',
    providerMode: 'aggregate',
    page: 1,
    hasMore: false,
    sourceHealth: {},
    brokenIds: [],
    scrollTop: 0,
    suggestions: [],
    enqueuedMap: {},
  };
  cachedSession = { ...base, ...patch };
  return cachedSession;
}

export function updateSearchSessionScrollTop(scrollTop: number): void {
  if (!cachedSession) {
    saveSearchSessionSnapshot({ scrollTop: Math.max(0, scrollTop) });
    return;
  }
  cachedSession = { ...cachedSession, scrollTop: Math.max(0, scrollTop) };
}

export function clearSearchSessionSnapshot(): void {
  cachedSession = null;
}

export function computeRangeSelection(params: {
  visibleIds: readonly string[];
  prevSelected: ReadonlySet<string>;
  index: number;
  anchor: number | null;
  shiftKey: boolean;
}): Set<string> {
  const { visibleIds, prevSelected, index, anchor, shiftKey } = params;
  const targetId = visibleIds[index];
  if (!targetId) return new Set(prevSelected);

  const next = new Set(prevSelected);
  if (shiftKey && anchor !== null && anchor >= 0 && anchor < visibleIds.length) {
    const start = Math.min(anchor, index);
    const end = Math.max(anchor, index);
    for (let i = start; i <= end; i += 1) {
      const id = visibleIds[i];
      if (id) next.add(id);
    }
    return next;
  }

  if (next.has(targetId)) next.delete(targetId);
  else next.add(targetId);
  return next;
}
