import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

export const MIN_STAGE_ZOOM = 0.1;
export const MAX_STAGE_ZOOM = 16;

export type LoupeMode = 'off' | '8x' | '16x';

export interface LoupeCursorState {
  stageX: number;
  stageY: number;
  imageX: number;
  imageY: number;
  visible: boolean;
}

export interface StageTransform {
  zoom: number;
  panX: number;
  panY: number;
}

function clampZoom(z: number): number {
  return Math.max(MIN_STAGE_ZOOM, Math.min(MAX_STAGE_ZOOM, z));
}

function computeFitZoom(stageW: number, stageH: number, imgW: number, imgH: number): number {
  if (stageW <= 0 || stageH <= 0 || imgW <= 0 || imgH <= 0) return 1;
  return clampZoom(Math.min(Math.max(40, stageW - 48) / imgW, Math.max(40, stageH - 48) / imgH, 1));
}

function useSpaceKeyState(): boolean {
  const [spacePressed, setSpacePressed] = useState(false);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    const onBlur = () => setSpacePressed(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
  return spacePressed;
}

function computeLoupeCursor(
  e: React.PointerEvent<HTMLDivElement>,
  el: HTMLDivElement,
  cur: StageTransform,
  naturalSize: { width: number; height: number }
): LoupeCursorState {
  const rect = el.getBoundingClientRect();
  const stageX = e.clientX - rect.left;
  const stageY = e.clientY - rect.top;
  const imageX = (stageX - rect.width / 2 - cur.panX) / cur.zoom + naturalSize.width / 2;
  const imageY = (stageY - rect.height / 2 - cur.panY) / cur.zoom + naturalSize.height / 2;
  const visible =
    imageX >= 0 && imageX < naturalSize.width && imageY >= 0 && imageY < naturalSize.height;
  return { stageX, stageY, imageX, imageY, visible };
}

function zoomAtPointer(
  prev: StageTransform,
  e: WheelEvent,
  el: HTMLDivElement
): StageTransform {
  const rect = el.getBoundingClientRect();
  const cursorX = e.clientX - rect.left - rect.width / 2;
  const cursorY = e.clientY - rect.top - rect.height / 2;
  const nextZoom = clampZoom(prev.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
  const ratio = nextZoom / prev.zoom;
  return {
    zoom: nextZoom,
    panX: cursorX - (cursorX - prev.panX) * ratio,
    panY: cursorY - (cursorY - prev.panY) * ratio,
  };
}

interface StagePointerDragOptions {
  stageRef: React.RefObject<HTMLDivElement | null>;
  naturalSize: { width: number; height: number };
  transformRef: React.RefObject<StageTransform>;
  autoFitRef: React.MutableRefObject<boolean>;
  setTransform: React.Dispatch<React.SetStateAction<StageTransform>>;
  setLoupe: React.Dispatch<React.SetStateAction<LoupeCursorState>>;
}

function useStagePointerDrag(opts: StagePointerDragOptions) {
  const { stageRef, naturalSize, transformRef, autoFitRef, setTransform, setLoupe } = opts;
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const moveRafRef = useRef<number | null>(null);
  const latestMoveRef = useRef<{ clientX: number; clientY: number; loupeOn: boolean } | null>(null);

  useEffect(() => () => {
    if (moveRafRef.current !== null) window.cancelAnimationFrame(moveRafRef.current);
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setIsPanning(true);
    const cur = transformRef.current;
    panStartRef.current = { x: e.clientX, y: e.clientY, panX: cur.panX, panY: cur.panY };
  }, [transformRef]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>, loupeOn: boolean) => {
    if (!panStartRef.current && !loupeOn) return;
    latestMoveRef.current = { clientX: e.clientX, clientY: e.clientY, loupeOn };
    if (moveRafRef.current !== null) return;
    moveRafRef.current = window.requestAnimationFrame(() => {
      moveRafRef.current = null;
      const latest = latestMoveRef.current;
      if (!latest) return;
      if (panStartRef.current) {
        const start = panStartRef.current;
        const dx = latest.clientX - start.x;
        const dy = latest.clientY - start.y;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) autoFitRef.current = false;
        setTransform((p) => ({ ...p, panX: start.panX + dx, panY: start.panY + dy }));
      }
      if (latest.loupeOn && stageRef.current && naturalSize.width > 0 && naturalSize.height > 0) {
        setLoupe(computeLoupeCursor({ clientX: latest.clientX, clientY: latest.clientY } as React.PointerEvent<HTMLDivElement>, stageRef.current, transformRef.current, naturalSize));
      }
    });
  }, [stageRef, naturalSize, transformRef, autoFitRef, setTransform, setLoupe]);

  const handlePointerUp = useCallback(() => { panStartRef.current = null; setIsPanning(false); }, []);
  return { isPanning, handlePointerDown, handlePointerMove, handlePointerUp };
}

function useStageResizeObserver(
  stageRef: React.RefObject<HTMLDivElement | null>,
  naturalSizeRef: React.RefObject<{ width: number; height: number }>,
  autoFitRef: React.RefObject<boolean>,
  setTransform: React.Dispatch<React.SetStateAction<StageTransform>>
): { stageWidth: number; stageHeight: number } {
  const [stageSize, setStageSize] = useState({ stageWidth: 0, stageHeight: 0 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const syncRect = (w: number, h: number) => {
      const roundedW = Math.round(w);
      const roundedH = Math.round(h);
      setStageSize((prev) =>
        prev.stageWidth === roundedW && prev.stageHeight === roundedH
          ? prev
          : { stageWidth: roundedW, stageHeight: roundedH }
      );
      if (autoFitRef.current && w > 0 && h > 0) {
        const nat = naturalSizeRef.current;
        const fitZoom = computeFitZoom(w, h, nat.width, nat.height);
        setTransform({ zoom: fitZoom, panX: 0, panY: 0 });
      }
    };
    const initial = el.getBoundingClientRect();
    syncRect(initial.width, initial.height);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect ?? el.getBoundingClientRect();
      syncRect(rect.width, rect.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [stageRef, naturalSizeRef, autoFitRef, setTransform]);

  return stageSize;
}

function useStageWheelZoom(
  stageRef: React.RefObject<HTMLDivElement | null>,
  autoFitRef: React.MutableRefObject<boolean>,
  setTransform: React.Dispatch<React.SetStateAction<StageTransform>>
): void {
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      autoFitRef.current = false;
      setTransform((p) => zoomAtPointer(p, e, el));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [stageRef, autoFitRef, setTransform]);
}

export function useCanvasStageControls(
  stageRef: React.RefObject<HTMLDivElement | null>,
  naturalSize: { width: number; height: number },
  imageKey?: string
) {
  const [transform, setTransform] = useState<StageTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [loupe, setLoupe] = useState<LoupeCursorState>({ stageX: 0, stageY: 0, imageX: 0, imageY: 0, visible: false });
  const spacePressed = useSpaceKeyState();
  const transformRef = useRef(transform);
  transformRef.current = transform;
  const naturalSizeRef = useRef(naturalSize);
  naturalSizeRef.current = naturalSize;
  const autoFitRef = useRef(true);

  const { stageWidth, stageHeight } = useStageResizeObserver(stageRef, naturalSizeRef, autoFitRef, setTransform);
  useStageWheelZoom(stageRef, autoFitRef, setTransform);

  const fitToStage = useCallback(() => {
    autoFitRef.current = true;
    const rect = stageRef.current?.getBoundingClientRect();
    const fitZoom = rect ? computeFitZoom(rect.width, rect.height, naturalSize.width, naturalSize.height) : 1;
    setTransform({ zoom: fitZoom, panX: 0, panY: 0 });
  }, [stageRef, naturalSize.width, naturalSize.height]);

  useEffect(() => { fitToStage(); }, [fitToStage, imageKey]);

  const setActualSize = useCallback(() => { autoFitRef.current = false; setTransform({ zoom: 1, panX: 0, panY: 0 }); }, []);
  const stepZoom = useCallback((f: number) => {
    autoFitRef.current = false;
    setTransform((p) => ({ ...p, zoom: clampZoom(Number((p.zoom * f).toFixed(4))) }));
  }, []);
  const hideLoupe = useCallback(() => setLoupe((p) => (p.visible ? { ...p, visible: false } : p)), []);
  const drag = useStagePointerDrag({ stageRef, naturalSize, transformRef, autoFitRef, setTransform, setLoupe });

  return { transform, stageWidth, stageHeight, spacePressed, loupe, fitToStage, setActualSize, stepZoom, hideLoupe, ...drag };
}
