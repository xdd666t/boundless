import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { applyColorAdjustmentsAsync } from '../../../shared/wasm';
import {
  WebGL2ColorEngine,
  type ColorAdjustments,
  type RgbHistogramData,
} from '../../../shared/webgl';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;
const HISTOGRAM_THROTTLE_MS = 120;
const NON_TEXT_INPUT_TYPES = new Set([
  'range',
  'checkbox',
  'button',
  'radio',
  'submit',
  'reset',
  'color',
  'file',
]);

export function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA') return true;
  if (target.tagName !== 'INPUT') return false;
  const inputType = (target as HTMLInputElement).type.toLowerCase();
  return !NON_TEXT_INPUT_TYPES.has(inputType);
}

function hasOpenModalDialog(): boolean {
  return typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

function computeFitZoom(stageW: number, stageH: number, imgW: number, imgH: number): number {
  if (stageW <= 0 || stageH <= 0 || imgW <= 0 || imgH <= 0) return 1;
  const availW = Math.max(80, stageW - 40);
  const availH = Math.max(80, stageH - 88);
  return clampZoom(Math.min(availW / imgW, availH / imgH, 1));
}

function useOriginalHoldState() {
  const [keyHolding, setKeyHolding] = useState(false);
  const [btnHolding, setBtnHolding] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const isTrigger = e.code === 'Space' || e.key === '\\' || e.code === 'Backslash';
      if (!isTrigger || isTextEditingTarget(e.target) || hasOpenModalDialog()) return;
      e.preventDefault();
      if (!e.repeat) setKeyHolding(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === '\\' || e.code === 'Backslash') setKeyHolding(false);
    };
    const onBlur = () => {
      setKeyHolding(false);
      setBtnHolding(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  return { holdingOriginal: keyHolding || btnHolding, setBtnHolding };
}

function useThrottledThumbHistogram(
  thumbImageData: ImageData | null,
  adjustments: ColorAdjustments,
  enabled: boolean
): RgbHistogramData | null {
  const [histogram, setHistogram] = useState<RgbHistogramData | null>(null);
  const lastRunRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const latestAdjRef = useRef(adjustments);
  latestAdjRef.current = adjustments;

  useEffect(() => {
    if (!thumbImageData) {
      setHistogram(null);
      return;
    }
    if (!enabled) return;
    const compute = () => {
      lastRunRef.current = performance.now();
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      void applyColorAdjustmentsAsync(thumbImageData, latestAdjRef.current, {
        withHistogram: true,
        signal: controller.signal,
      })
        .then((res) => {
          if (!controller.signal.aborted && res.histogram) setHistogram(res.histogram);
        })
        .catch(() => { /* aborted */ });
    };
    const elapsed = performance.now() - lastRunRef.current;
    if (elapsed >= HISTOGRAM_THROTTLE_MS) {
      compute();
    } else {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        compute();
      }, HISTOGRAM_THROTTLE_MS - elapsed);
    }
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      abortRef.current?.abort();
    };
  }, [thumbImageData, adjustments, enabled]);

  return histogram;
}

interface StageTransform {
  zoom: number;
  panX: number;
  panY: number;
}

function useStageWheelAndResize(params: {
  stageRef: React.RefObject<HTMLDivElement | null>;
  autoFitRef: React.MutableRefObject<boolean>;
  sizeRef: React.RefObject<{ w: number; h: number }>;
  setTransform: React.Dispatch<React.SetStateAction<StageTransform>>;
}) {
  const { stageRef, autoFitRef, sizeRef, setTransform } = params;

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      if (!autoFitRef.current) return;
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      setTransform({
        zoom: computeFitZoom(rect.width, rect.height, sizeRef.current.w, sizeRef.current.h),
        panX: 0,
        panY: 0,
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [stageRef, autoFitRef, sizeRef, setTransform]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      autoFitRef.current = false;
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left - rect.width / 2;
      const cy = e.clientY - rect.top - rect.height / 2;
      setTransform((prev) => {
        const nextZoom = clampZoom(prev.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
        const ratio = nextZoom / prev.zoom;
        return { zoom: nextZoom, panX: cx - (cx - prev.panX) * ratio, panY: cy - (cy - prev.panY) * ratio };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [stageRef, autoFitRef, setTransform]);
}

function useStagePanHandlers(params: {
  transformRef: React.RefObject<StageTransform>;
  autoFitRef: React.MutableRefObject<boolean>;
  setTransform: React.Dispatch<React.SetStateAction<StageTransform>>;
}) {
  const { transformRef, autoFitRef, setTransform } = params;
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const onStagePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setIsPanning(true);
    const cur = transformRef.current;
    panStartRef.current = { x: e.clientX, y: e.clientY, panX: cur.panX, panY: cur.panY };
  }, [transformRef]);

  const onStagePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const start = panStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) autoFitRef.current = false;
    setTransform((p) => ({ ...p, panX: start.panX + dx, panY: start.panY + dy }));
  }, [autoFitRef, setTransform]);

  const endPan = useCallback(() => {
    panStartRef.current = null;
    setIsPanning(false);
  }, []);

  return { isPanning, onStagePointerDown, onStagePointerMove, endPan };
}

function useStageZoomAndPan(params: {
  stageRef: React.RefObject<HTMLDivElement | null>;
  imgWidth: number;
  imgHeight: number;
  resetKey: string;
}) {
  const { stageRef, imgWidth, imgHeight, resetKey } = params;
  const [transform, setTransform] = useState<StageTransform>({ zoom: 1, panX: 0, panY: 0 });
  const transformRef = useRef(transform);
  transformRef.current = transform;
  const autoFitRef = useRef(true);
  const sizeRef = useRef({ w: imgWidth, h: imgHeight });
  sizeRef.current = { w: imgWidth, h: imgHeight };

  useStageWheelAndResize({ stageRef, autoFitRef, sizeRef, setTransform });
  const pan = useStagePanHandlers({ transformRef, autoFitRef, setTransform });

  const fitToStage = useCallback(() => {
    autoFitRef.current = true;
    const rect = stageRef.current?.getBoundingClientRect();
    const fit = rect ? computeFitZoom(rect.width, rect.height, sizeRef.current.w, sizeRef.current.h) : 1;
    setTransform({ zoom: fit, panX: 0, panY: 0 });
  }, [stageRef]);

  useEffect(() => { fitToStage(); }, [fitToStage, resetKey, imgWidth, imgHeight]);

  const setActualSize = useCallback(() => {
    autoFitRef.current = false;
    setTransform({ zoom: 1, panX: 0, panY: 0 });
  }, []);

  const stepZoom = useCallback((factor: number) => {
    autoFitRef.current = false;
    setTransform((p) => ({ ...p, zoom: clampZoom(Number((p.zoom * factor).toFixed(4))) }));
  }, []);

  return { transform, fitToStage, setActualSize, stepZoom, ...pan };
}

function applyColorSplitDom(
  pct: number,
  width: number,
  refs: {
    canvasRef: React.RefObject<HTMLCanvasElement | null>;
    origImgRef: React.RefObject<HTMLImageElement | null>;
    dividerRef: React.RefObject<HTMLDivElement | null>;
    handleRef: React.RefObject<HTMLDivElement | null>;
  }
) {
  const splitPx = width > 0 ? Math.round((pct / 100) * width) : -1;
  const restPx = width > 0 ? Math.max(0, Math.round(width) - splitPx) : -1;
  if (refs.canvasRef.current) {
    refs.canvasRef.current.style.clipPath =
      splitPx >= 0 ? `inset(0 0 0 ${splitPx}px)` : `inset(0 0 0 ${pct}%)`;
  }
  if (refs.origImgRef.current) {
    refs.origImgRef.current.style.clipPath =
      restPx >= 0 ? `inset(0 ${restPx}px 0 0)` : `inset(0 ${100 - pct}% 0 0)`;
  }
  if (refs.dividerRef.current) {
    refs.dividerRef.current.style.transform =
      splitPx >= 0 ? `translate3d(${splitPx}px, 0, 0)` : `translate3d(${pct}%, 0, 0)`;
  }
  if (refs.handleRef.current) refs.handleRef.current.setAttribute('aria-valuenow', String(Math.round(pct)));
}

function startColorSplitDrag(params: {
  initialX: number;
  box: HTMLDivElement;
  refs: {
    canvasRef: React.RefObject<HTMLCanvasElement | null>;
    origImgRef: React.RefObject<HTMLImageElement | null>;
    dividerRef: React.RefObject<HTMLDivElement | null>;
    handleRef: React.RefObject<HTMLDivElement | null>;
  };
  latestPctRef: React.MutableRefObject<number>;
  draggingRef: React.MutableRefObject<boolean>;
  onDone: (pct: number) => void;
}): () => void {
  const { initialX, box, refs, latestPctRef, draggingRef, onDone } = params;
  const rect = box.getBoundingClientRect();
  const rectLeft = rect.left;
  const rectW = Math.max(1, rect.width);
  let rafId: number | null = null;
  let pendingX = initialX;
  draggingRef.current = true;
  const commitX = (cx: number) => {
    if (!Number.isFinite(cx)) return;
    const next = Math.min(98, Math.max(2, ((cx - rectLeft) / rectW) * 100));
    latestPctRef.current = next;
    applyColorSplitDom(next, rect.width, refs);
  };
  commitX(initialX);
  const onMove = (ev: PointerEvent) => {
    if (!Number.isFinite(ev.clientX)) return;
    pendingX = ev.clientX;
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(() => { rafId = null; commitX(pendingX); });
  };
  const cleanup = () => {
    if (rafId !== null) { window.cancelAnimationFrame(rafId); rafId = null; commitX(pendingX); }
    draggingRef.current = false;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
  };
  const finish = () => { cleanup(); onDone(latestPctRef.current); };
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  return cleanup;
}

function useSplitSliderController(
  mediaBoxRef: React.RefObject<HTMLDivElement | null>,
  canvasRef: React.RefObject<HTMLCanvasElement | null>
) {
  const [splitMode, setSplitMode] = useState(false);
  const [splitPercent, setSplitPercent] = useState(50);
  const origImgRef = useRef<HTMLImageElement | null>(null);
  const dividerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLDivElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const draggingRef = useRef(false);
  const latestPctRef = useRef(splitPercent);
  if (!draggingRef.current) latestPctRef.current = splitPercent;

  useEffect(() => () => cleanupRef.current?.(), []);

  const onSplitPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      e.preventDefault();
      const box = mediaBoxRef.current;
      if (!box) return;
      try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
      cleanupRef.current?.();
      cleanupRef.current = startColorSplitDrag({
        initialX: e.clientX,
        box,
        refs: { canvasRef, origImgRef, dividerRef, handleRef },
        latestPctRef,
        draggingRef,
        onDone: (pct) => { cleanupRef.current = null; setSplitPercent(pct); },
      });
    },
    [mediaBoxRef, canvasRef]
  );

  const onSplitKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 2;
    setSplitPercent((prev) => Math.min(98, Math.max(2, prev + (e.key === 'ArrowRight' ? step : -step))));
  }, []);

  return {
    splitMode,
    setSplitMode,
    splitPercent: draggingRef.current ? latestPctRef.current : splitPercent,
    origImgRef,
    splitDividerRef: dividerRef,
    splitHandleRef: handleRef,
    onSplitPointerDown,
    onSplitKeyDown,
  };
}

export interface UseColorStageControllerParams {
  originalUrl: string;
  previewImageData: ImageData | null;
  thumbImageData: ImageData | null;
  adjustments: ColorAdjustments;
  width: number;
  height: number;
  initialHistCollapsed?: boolean;
  onRememberHistCollapsed?: (collapsed: boolean) => void;
  onEngineModeChange?: (mode: 'webgl2' | 'canvas2d') => void;
}

function useWebGLPreviewCanvas(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  previewImageData: ImageData | null,
  adjustments: ColorAdjustments,
  onEngineModeChange?: (mode: 'webgl2' | 'canvas2d') => void
) {
  const engineRef = useRef<WebGL2ColorEngine | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new WebGL2ColorEngine(canvas);
    engineRef.current = engine;
    onEngineModeChange?.(engine.mode);
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [canvasRef, onEngineModeChange]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !previewImageData) return;
    engine.setSourceImageData(previewImageData);
    engine.render(adjustments);
  }, [previewImageData]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !previewImageData) return;
    const raf = requestAnimationFrame(() => engine.render(adjustments));
    return () => cancelAnimationFrame(raf);
  }, [adjustments, previewImageData]);
}

export function useColorStageController(params: UseColorStageControllerParams) {
  const {
    originalUrl, previewImageData, thumbImageData, adjustments, width, height,
    initialHistCollapsed, onRememberHistCollapsed, onEngineModeChange,
  } = params;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const mediaBoxRef = useRef<HTMLDivElement | null>(null);
  const [histCollapsed, setHistCollapsedRaw] = useState(() => initialHistCollapsed ?? true);
  const histTouchedRef = useRef(false);
  const rememberHistRef = useRef(onRememberHistCollapsed);
  rememberHistRef.current = onRememberHistCollapsed;

  useEffect(() => {
    if (!histTouchedRef.current && typeof initialHistCollapsed === 'boolean') {
      setHistCollapsedRaw(initialHistCollapsed);
    }
  }, [initialHistCollapsed]);

  const toggleHistCollapsed = useCallback(() => {
    histTouchedRef.current = true;
    setHistCollapsedRaw((prev) => {
      const next = !prev;
      rememberHistRef.current?.(next);
      return next;
    });
  }, []);

  useWebGLPreviewCanvas(canvasRef, previewImageData, adjustments, onEngineModeChange);

  const effectiveW = width > 0 ? width : (previewImageData?.width ?? 800);
  const effectiveH = height > 0 ? height : (previewImageData?.height ?? 600);
  const { holdingOriginal, setBtnHolding } = useOriginalHoldState();
  const histogram = useThrottledThumbHistogram(thumbImageData, adjustments, !histCollapsed);
  const zoomPan = useStageZoomAndPan({ stageRef, imgWidth: effectiveW, imgHeight: effectiveH, resetKey: originalUrl });
  const split = useSplitSliderController(mediaBoxRef, canvasRef);

  return {
    canvasRef, stageRef, mediaBoxRef, effectiveW, effectiveH,
    histCollapsed, toggleHistCollapsed, histogram, holdingOriginal, setBtnHolding,
    ...zoomPan, ...split,
  };
}
