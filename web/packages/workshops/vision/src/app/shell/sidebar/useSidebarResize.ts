import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  normalizeSidebarWidth,
} from '../../../shared/appearance';

export function getViewportMaxSidebarWidth(): number {
  if (typeof window === 'undefined' || window.innerWidth <= 0) return MAX_SIDEBAR_WIDTH;
  return Math.min(
    MAX_SIDEBAR_WIDTH,
    Math.max(MIN_SIDEBAR_WIDTH, Math.floor(window.innerWidth * 0.34))
  );
}

function clampSidebarWidthForViewport(rawWidth: number): number {
  const maxW = getViewportMaxSidebarWidth();
  return Math.min(maxW, Math.max(MIN_SIDEBAR_WIDTH, normalizeSidebarWidth(rawWidth)));
}

interface ResizeSession {
  startX: number;
  startWidth: number;
  savedWidth: number;
  resizingRef: React.MutableRefObject<boolean>;
  setIsResizing: (val: boolean) => void;
  setSidebarWidth: (val: number) => void;
  onCommitWidth: (width: number) => void;
}

function beginPointerResize(session: ResizeSession): void {
  let latestWidth = session.startWidth;
  session.resizingRef.current = true;
  session.setIsResizing(true);
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';

  const onPointerMove = (moveEvent: PointerEvent) => {
    const next = clampSidebarWidthForViewport(
      session.startWidth + (moveEvent.clientX - session.startX)
    );
    latestWidth = next;
    session.setSidebarWidth(next);
  };

  const finishResize = () => {
    session.resizingRef.current = false;
    session.setIsResizing(false);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', finishResize);
    window.removeEventListener('pointercancel', finishResize);
    if (latestWidth !== session.savedWidth) session.onCommitWidth(latestWidth);
  };

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', finishResize);
  window.addEventListener('pointercancel', finishResize);
}

export function useSidebarResize(
  savedWidth: number,
  onCommitWidth: (width: number) => void
) {
  const [sidebarWidth, setSidebarWidth] = useState(() => clampSidebarWidthForViewport(savedWidth));
  const [isResizing, setIsResizing] = useState(false);
  const resizingRef = useRef(false);

  useEffect(() => {
    if (!resizingRef.current) {
      setSidebarWidth(clampSidebarWidthForViewport(savedWidth));
    }
  }, [savedWidth]);

  useEffect(() => {
    const onWindowResize = () => {
      if (!resizingRef.current) {
        setSidebarWidth((prev) => clampSidebarWidthForViewport(prev));
      }
    };
    window.addEventListener('resize', onWindowResize);
    return () => window.removeEventListener('resize', onWindowResize);
  }, []);

  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    beginPointerResize({
      startX: e.clientX,
      startWidth: sidebarWidth,
      savedWidth,
      resizingRef,
      setIsResizing,
      setSidebarWidth,
      onCommitWidth,
    });
  };

  const handleResizeReset = () => {
    const target = clampSidebarWidthForViewport(DEFAULT_SIDEBAR_WIDTH);
    setSidebarWidth(target);
    if (savedWidth !== target) onCommitWidth(target);
  };

  return { sidebarWidth, isResizing, handleResizeStart, handleResizeReset };
}
