import { useCallback, useEffect, useRef, useState } from 'react';

export const OVERLAY_THROTTLE_MS = 200;

/**
 * Leading-edge throttle: invokes immediately on the first call,
 * then silently drops subsequent calls within `delayMs` (never debounce).
 */
export function useThrottledCallback<Args extends unknown[]>(
  callback: (...args: Args) => void,
  delayMs = OVERLAY_THROTTLE_MS
): (...args: Args) => void {
  const callbackRef = useRef(callback);
  const lastInvokeRef = useRef(-Infinity);
  callbackRef.current = callback;

  return useCallback(
    (...args: Args) => {
      const now = Date.now();
      if (now - lastInvokeRef.current < delayMs) return;
      lastInvokeRef.current = now;
      callbackRef.current(...args);
    },
    [delayMs]
  );
}

/**
 * Keeps a short click-absorbing cooldown window after dismissing an overlay
 * so double-clicks on a backdrop never pass through to underlying controls.
 */
export function useOverlayCloseShield(open: boolean, cooldownMs = OVERLAY_THROTTLE_MS) {
  const [active, setActive] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (open) {
      clearTimer();
      setActive(false);
    }
  }, [open, clearTimer]);

  useEffect(() => clearTimer, [clearTimer]);

  const activate = useCallback(() => {
    clearTimer();
    setActive(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setActive(false);
    }, cooldownMs);
  }, [clearTimer, cooldownMs]);

  return { active: !open && active, activate };
}
