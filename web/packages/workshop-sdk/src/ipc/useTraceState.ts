import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { getTraceDefaultValue, type OperationTraceKey } from "../persistence";
import { useAppEnvironment } from "./AppEnvironmentProvider";

const noopSubscribe = () => () => {};

export function useTraceState<T extends string>(
  key: OperationTraceKey,
  normalize: (raw: string) => T,
): [T, (next: T | ((prev: T) => T)) => void] {
  const { traceManager } = useAppEnvironment();
  const hasSubscribe = typeof traceManager.subscribe === "function";

  const normalizeRef = useRef(normalize);
  normalizeRef.current = normalize;

  const [fallbackTick, setFallbackTick] = useState(0);
  void fallbackTick;

  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      hasSubscribe ? traceManager.subscribe(onStoreChange) : noopSubscribe(),
    [hasSubscribe, traceManager],
  );

  const getSnapshot = useCallback(() => {
    const raw = traceManager.get(key);
    return normalizeRef.current(raw || getTraceDefaultValue(key));
  }, [traceManager, key]);

  const value = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const setValue = useCallback(
    (next: T | ((prev: T) => T)) => {
      const current = getSnapshot();
      const resolved = typeof next === "function" ? next(current) : next;
      traceManager.set(key, resolved);
      if (!hasSubscribe) {
        setFallbackTick((n) => n + 1);
      }
    },
    [getSnapshot, hasSubscribe, key, traceManager],
  );

  return [value, setValue];
}

export function useTraceString(key: OperationTraceKey): [string, (next: string | ((prev: string) => string)) => void] {
  return useTraceState(key, identityString);
}

export function useTraceBool(key: OperationTraceKey): [boolean, (next: boolean | ((prev: boolean) => boolean)) => void] {
  const [raw, setRaw] = useTraceState(key, normalizeBoolString);
  const setBool = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setRaw((prevRaw) => {
        const cur = prevRaw === "true";
        const resolved = typeof next === "function" ? next(cur) : next;
        return resolved ? "true" : "false";
      });
    },
    [setRaw],
  );
  return [raw === "true", setBool];
}

export function useTraceNumber(
  key: OperationTraceKey,
  min?: number,
  max?: number,
): [number, (next: number | ((prev: number) => number)) => void] {
  const fallbackNum = Number(getTraceDefaultValue(key)) || 0;
  const [raw, setRaw] = useTraceState(key, (v) => {
    const parsed = Number(v);
    if (!Number.isFinite(parsed)) return String(fallbackNum);
    let clamped = parsed;
    if (min !== undefined && clamped < min) clamped = min;
    if (max !== undefined && clamped > max) clamped = max;
    return String(clamped);
  });

  const num = Number(raw);
  const setNum = useCallback(
    (next: number | ((prev: number) => number)) => {
      setRaw((prevRaw) => {
        const cur = Number(prevRaw);
        const curSafe = Number.isFinite(cur) ? cur : fallbackNum;
        let resolved = typeof next === "function" ? next(curSafe) : next;
        if (!Number.isFinite(resolved)) resolved = fallbackNum;
        if (min !== undefined && resolved < min) resolved = min;
        if (max !== undefined && resolved > max) resolved = max;
        return String(resolved);
      });
    },
    [fallbackNum, max, min, setRaw],
  );

  return [Number.isFinite(num) ? num : fallbackNum, setNum];
}

function identityString(v: string): string {
  return v;
}

function normalizeBoolString(v: string): "true" | "false" {
  return v === "true" ? "true" : "false";
}
