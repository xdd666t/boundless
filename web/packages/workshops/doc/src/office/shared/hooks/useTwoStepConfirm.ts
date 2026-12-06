import { useCallback, useEffect, useRef, useState } from 'react';

export function useTwoStepConfirm(resetKey?: unknown, timeoutMs = 3000) {
  const [confirming, setConfirming] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = useCallback(() => {
    if (!timerRef.current) return;
    clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  const reset = useCallback(() => {
    clear();
    setConfirming(false);
  }, [clear]);

  useEffect(() => {
    reset();
  }, [resetKey, reset]);

  useEffect(() => () => clear(), [clear]);

  const trigger = useCallback(
    (onConfirm: () => void | Promise<void>) => {
      if (!confirming) {
        setConfirming(true);
        clear();
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setConfirming(false);
        }, timeoutMs);
        return;
      }
      reset();
      void onConfirm();
    },
    [confirming, clear, reset, timeoutMs]
  );

  return { confirming, trigger, reset };
}
