import type { PlatformBridge } from '../../../shared/platform';

const SEARCH_HISTORY_DOC_ID = 'upm:search-history:v1';
const MAX_HISTORY_ITEMS = 12;

export async function loadSearchHistory(bridge: PlatformBridge): Promise<string[]> {
  try {
    const doc = await bridge.readSyncDocument(SEARCH_HISTORY_DOC_ID);
    const list = Array.isArray(doc?.queries) ? doc.queries : [];
    return list
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim().slice(0, 80))
      .slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

export async function pushSearchHistory(
  bridge: PlatformBridge,
  current: readonly string[],
  rawQuery: string
): Promise<string[]> {
  const clean = rawQuery.trim().slice(0, 80);
  if (!clean) return [...current];
  const next = [
    clean,
    ...current.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
  ].slice(0, MAX_HISTORY_ITEMS);
  try {
    await bridge.putSyncDocument({
      _id: SEARCH_HISTORY_DOC_ID,
      queries: next,
      updatedAt: Date.now(),
    });
  } catch {
    // ignore storage write failures
  }
  return next;
}

export async function clearSearchHistory(bridge: PlatformBridge): Promise<void> {
  try {
    await bridge.putSyncDocument({
      _id: SEARCH_HISTORY_DOC_ID,
      queries: [],
      updatedAt: Date.now(),
    });
  } catch {
    // ignore storage write failures
  }
}
