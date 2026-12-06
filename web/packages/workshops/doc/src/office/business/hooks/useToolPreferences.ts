import { useCallback, useMemo, useRef, useState } from 'react';
import {
  useWorkflowRuntime,
  type ToolPrefUpdateOptions,
} from '../context/WorkflowContext';
import type { ToolId } from '../entities/types';

export type ToolPrefPatch<T> = Partial<T> | ((prev: T) => Partial<T>);

/**
 * Persists lightweight per-tool workflow preferences through WorkflowRuntimeContext
 * (`om:tool-prefs:v1`), while gracefully falling back to local React state in isolated unit tests.
 */
export function useToolPreferences<T extends Record<string, unknown>>(
  toolId: ToolId,
  defaults: T,
  sanitize: (raw: Record<string, unknown>, defaults: T) => T
): readonly [T, (patch: ToolPrefPatch<T>, options?: ToolPrefUpdateOptions) => void] {
  const runtime = useWorkflowRuntime();
  const hasRuntimeStore = typeof runtime.updateToolPrefs === 'function';
  const defaultsRef = useRef(defaults);
  const sanitizeRef = useRef(sanitize);
  defaultsRef.current = defaults;
  sanitizeRef.current = sanitize;

  const storedForTool = runtime.toolPrefs?.[toolId];
  const [localState, setLocalState] = useState<T>(() =>
    sanitizeRef.current(storedForTool ?? {}, defaultsRef.current)
  );

  const hydratedFromStore = useMemo(
    () => (hasRuntimeStore ? sanitizeRef.current(storedForTool ?? {}, defaultsRef.current) : localState),
    [hasRuntimeStore, storedForTool, localState]
  );

  const currentRef = useRef(hydratedFromStore);
  currentRef.current = hydratedFromStore;

  const updatePrefs = useCallback(
    (patchOrFn: ToolPrefPatch<T>, options?: ToolPrefUpdateOptions) => {
      const prev = currentRef.current;
      const patch = typeof patchOrFn === 'function' ? patchOrFn(prev) : patchOrFn;
      const merged = sanitizeRef.current({ ...prev, ...patch }, defaultsRef.current);
      currentRef.current = merged;

      if (!runtime.updateToolPrefs) {
        setLocalState(merged);
        return;
      }

      const cleanPatch: Record<string, unknown> = {};
      for (const key of Object.keys(patch)) {
        cleanPatch[key] = merged[key as keyof T];
      }
      runtime.updateToolPrefs(toolId, cleanPatch, options);
    },
    [runtime.updateToolPrefs, toolId]
  );

  return [hydratedFromStore, updatePrefs] as const;
}
