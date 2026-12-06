import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type React from 'react';

export interface SplitDomRefs {
  beforeClipRef: React.RefObject<HTMLDivElement | null>;
  afterClipRef: React.RefObject<HTMLDivElement | null>;
  dividerRef: React.RefObject<HTMLDivElement | null>;
  sliderRef: React.RefObject<HTMLDivElement | null>;
}

export function clampSplitPercent(pct: number): number {
  if (!Number.isFinite(pct)) return 50;
  return Math.max(2, Math.min(98, pct));
}

export function computeSplitTransforms(pct: number, stageWidth: number) {
  if (stageWidth > 0) {
    const splitPx = Math.round((pct / 100) * stageWidth);
    const restPx = Math.max(0, Math.round(stageWidth) - splitPx);
    return {
      beforeClip: `inset(0 ${restPx}px 0 0)`,
      afterClip: `inset(0 0 0 ${splitPx}px)`,
      divider: `translate3d(${splitPx}px, 0, 0)`,
    };
  }
  return {
    beforeClip: `inset(0 ${100 - pct}% 0 0)`,
    afterClip: `inset(0 0 0 ${pct}%)`,
    divider: `translate3d(${pct}%, 0, 0)`,
  };
}

function applySplitDomStyles(pct: number, stageWidth: number, refs: SplitDomRefs): void {
  const t = computeSplitTransforms(pct, stageWidth);
  if (refs.beforeClipRef.current) refs.beforeClipRef.current.style.clipPath = t.beforeClip;
  if (refs.afterClipRef.current) refs.afterClipRef.current.style.clipPath = t.afterClip;
  if (refs.dividerRef.current) refs.dividerRef.current.style.transform = t.divider;
  if (refs.sliderRef.current) refs.sliderRef.current.setAttribute('aria-valuenow', String(Math.round(pct)));
}

function useSplitDomRefs(): SplitDomRefs {
  const beforeClipRef = useRef<HTMLDivElement | null>(null);
  const afterClipRef = useRef<HTMLDivElement | null>(null);
  const dividerRef = useRef<HTMLDivElement | null>(null);
  const sliderRef = useRef<HTMLDivElement | null>(null);
  return { beforeClipRef, afterClipRef, dividerRef, sliderRef };
}

function startSplitDragSession(params: {
  initialClientX: number;
  stageEl: HTMLDivElement;
  liveWidth: number;
  refsContainer: React.RefObject<SplitDomRefs>;
  latestPctRef: React.MutableRefObject<number>;
  draggingRef: React.MutableRefObject<boolean>;
  onFinish: (pct: number) => void;
}): () => void {
  const { initialClientX, stageEl, liveWidth, refsContainer, latestPctRef, draggingRef, onFinish } = params;
  const rect = stageEl.getBoundingClientRect();
  const rectW = Math.max(1, rect.width);
  const w = rect.width > 0 ? rect.width : liveWidth;
  let rafId: number | null = null;
  let pendingX = initialClientX;
  draggingRef.current = true;

  const commitX = (cx: number) => {
    if (!Number.isFinite(cx)) return;
    const nextPct = clampSplitPercent(((cx - rect.left) / rectW) * 100);
    latestPctRef.current = nextPct;
    applySplitDomStyles(nextPct, w, refsContainer.current);
  };
  commitX(initialClientX);

  const onMove = (ev: PointerEvent) => {
    if (!Number.isFinite(ev.clientX)) return;
    pendingX = ev.clientX;
    if (rafId === null) rafId = window.requestAnimationFrame(() => { rafId = null; commitX(pendingX); });
  };
  const cleanup = () => {
    if (rafId !== null) { window.cancelAnimationFrame(rafId); rafId = null; commitX(pendingX); }
    draggingRef.current = false;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onEnd);
    window.removeEventListener('pointercancel', onEnd);
  };
  const onEnd = () => { cleanup(); onFinish(latestPctRef.current); };

  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onEnd);
  window.addEventListener('pointercancel', onEnd);
  return cleanup;
}

export function useSplitSlider(
  stageRef: React.RefObject<HTMLDivElement | null>,
  stageWidth: number,
  showSplit: boolean
) {
  const [splitPercent, setSplitPercent] = useState(50);
  const refs = useSplitDomRefs();
  const refsContainer = useRef(refs);
  refsContainer.current = refs;
  const stageWidthRef = useRef(stageWidth);
  stageWidthRef.current = stageWidth;
  const draggingRef = useRef(false);
  const latestPctRef = useRef(splitPercent);
  if (!draggingRef.current) latestPctRef.current = splitPercent;
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => dragCleanupRef.current?.(), []);
  useLayoutEffect(() => {
    if (showSplit && !draggingRef.current) {
      applySplitDomStyles(splitPercent, stageWidth, refsContainer.current);
    }
  }, [splitPercent, stageWidth, showSplit]);

  const handleSplitDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const stageEl = stageRef.current;
    if (!stageEl) return;
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    dragCleanupRef.current?.();
    dragCleanupRef.current = startSplitDragSession({
      initialClientX: e.clientX,
      stageEl,
      liveWidth: stageWidthRef.current,
      refsContainer,
      latestPctRef,
      draggingRef,
      onFinish: (pct) => { dragCleanupRef.current = null; setSplitPercent(pct); },
    });
  }, [stageRef]);

  const handleSplitKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 2;
    setSplitPercent((prev) => clampSplitPercent(prev + (e.key === 'ArrowLeft' ? -step : step)));
  }, []);

  return {
    splitPercent: draggingRef.current ? latestPctRef.current : splitPercent,
    refs,
    handleSplitDrag,
    handleSplitKeyDown,
  };
}
