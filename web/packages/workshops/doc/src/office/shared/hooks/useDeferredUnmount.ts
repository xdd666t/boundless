import { useEffect, useRef } from 'react';

/**
 * Runs cleanup only on real component unmount (not React 19 <StrictMode> simulated remount).
 */
export function useDeferredUnmount(cleanup: () => void): void {
  const cleanupRef = useRef(cleanup);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  cleanupRef.current = cleanup;

  useEffect(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        cleanupRef.current();
      }, 0);
    };
  }, []);
}
