import type React from 'react';
import { useEffect, useRef, useState } from 'react';

export interface HorizontalResizeOptions {
  savedWidth: number;
  defaultWidth: number;
  edge: 'left' | 'right';
  normalizeWidth: (value: unknown) => number;
  onCommitWidth: (width: number) => void;
}

interface ActiveDragContext {
  startX: number;
  startWidth: number;
  savedWidth: number;
  edge: 'left' | 'right';
  normalizeWidth: (value: unknown) => number;
  setWidth: (val: number) => void;
  setIsResizing: (val: boolean) => void;
  onCommitWidth: (width: number) => void;
  resizingRef: React.MutableRefObject<boolean>;
  cleanupRef: React.MutableRefObject<(() => void) | null>;
}

function beginHorizontalDrag(ctx: ActiveDragContext): void {
  let latestWidth = ctx.startWidth;
  ctx.resizingRef.current = true;
  ctx.setIsResizing(true);
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';

  const onPointerMove = (moveEvent: PointerEvent) => {
    const delta =
      ctx.edge === 'left' ? ctx.startX - moveEvent.clientX : moveEvent.clientX - ctx.startX;
    const next = ctx.normalizeWidth(ctx.startWidth + delta);
    latestWidth = next;
    ctx.setWidth(next);
  };

  const teardown = (commit: boolean) => {
    ctx.resizingRef.current = false;
    ctx.cleanupRef.current = null;
    ctx.setIsResizing(false);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerEnd);
    window.removeEventListener('pointercancel', onPointerEnd);
    if (commit && latestWidth !== ctx.savedWidth) ctx.onCommitWidth(latestWidth);
  };

  const onPointerEnd = () => teardown(true);
  ctx.cleanupRef.current = () => teardown(false);

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerEnd);
  window.addEventListener('pointercancel', onPointerEnd);
}

export function useHorizontalResize(options: HorizontalResizeOptions) {
  const { savedWidth, defaultWidth, edge, normalizeWidth, onCommitWidth } = options;
  const [width, setWidth] = useState(() => normalizeWidth(savedWidth));
  const [isResizing, setIsResizing] = useState(false);
  const resizingRef = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!resizingRef.current) setWidth(normalizeWidth(savedWidth));
  }, [savedWidth, normalizeWidth]);

  useEffect(() => () => cleanupRef.current?.(), []);

  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    cleanupRef.current?.();
    beginHorizontalDrag({
      startX: e.clientX,
      startWidth: width,
      savedWidth,
      edge,
      normalizeWidth,
      setWidth,
      setIsResizing,
      onCommitWidth,
      resizingRef,
      cleanupRef,
    });
  };

  const handleResizeReset = () => {
    setWidth(defaultWidth);
    if (savedWidth !== defaultWidth) onCommitWidth(defaultWidth);
  };

  return { width, isResizing, handleResizeStart, handleResizeReset };
}
