import { useCallback, useEffect, useSyncExternalStore } from 'react';

const STORAGE_KEY = 'om:dismissed-indicators';
const MAX_STORED_ENTRIES = 100;

const listeners = new Set<() => void>();
const memoryFallback = new Map<string, string>();
let cachedRaw: string | null | undefined = undefined;
let cachedMap: Record<string, string> = {};

function emitChange(): void {
  for (const listener of listeners) listener();
}

function readMap(): Record<string, string> {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw === cachedRaw) return cachedMap;
      cachedRaw = raw;
      if (!raw) {
        cachedMap = {};
        return cachedMap;
      }
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const clean: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof v === 'string') clean[k] = v;
        }
        cachedMap = clean;
        return cachedMap;
      }
      cachedMap = {};
      return cachedMap;
    } catch {
      // Fallback to memory storage
    }
  }
  const out: Record<string, string> = {};
  for (const [k, v] of memoryFallback.entries()) out[k] = v;
  return out;
}

function writeMap(next: Record<string, string>): void {
  const entries = Object.entries(next);
  const trimmed =
    entries.length > MAX_STORED_ENTRIES
      ? Object.fromEntries(entries.slice(entries.length - MAX_STORED_ENTRIES))
      : next;

  memoryFallback.clear();
  for (const [k, v] of Object.entries(trimmed)) memoryFallback.set(k, v);

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const serialized = Object.keys(trimmed).length > 0 ? JSON.stringify(trimmed) : null;
      if (serialized === null) window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY, serialized);
      cachedRaw = serialized;
      cachedMap = trimmed;
    } catch {
      // Keep memoryFallback authoritative
    }
  }
  emitChange();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissIndicator(indicatorKey: string, signature: string | null): void {
  if (!signature) return;
  const current = readMap();
  if (current[indicatorKey] === signature) return;
  writeMap({ ...current, [indicatorKey]: signature });
}

export function clearDismissedIndicator(indicatorKey: string): void {
  const current = readMap();
  if (!(indicatorKey in current)) return;
  const next = { ...current };
  delete next[indicatorKey];
  writeMap(next);
}

export function clearAllDismissedIndicators(): void {
  cachedRaw = undefined;
  cachedMap = {};
  memoryFallback.clear();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }
  emitChange();
}

export function useDismissibleIndicator(
  indicatorKey: string,
  signature: string | null
): {
  visible: boolean;
  dismiss: () => void;
  reset: () => void;
} {
  const dismissedSignature = useSyncExternalStore(
    subscribe,
    () => readMap()[indicatorKey] ?? null,
    () => null
  );

  useEffect(() => {
    if (signature === null && dismissedSignature !== null) {
      clearDismissedIndicator(indicatorKey);
    }
  }, [indicatorKey, signature, dismissedSignature]);

  const dismiss = useCallback(() => {
    dismissIndicator(indicatorKey, signature);
  }, [indicatorKey, signature]);

  const reset = useCallback(() => {
    clearDismissedIndicator(indicatorKey);
  }, [indicatorKey]);

  return {
    visible: Boolean(signature && dismissedSignature !== signature),
    dismiss,
    reset,
  };
}
