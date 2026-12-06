import { useCallback, useEffect, useRef, useState } from "react";
import { useHorizontalResize } from "../../office/shared/hooks";
import {
  DEFAULT_DOC_SIDEBAR_WIDTH,
  DOC_NARROW_VIEWPORT_PX,
  MAX_DOC_SIDEBAR_WIDTH,
  MIN_DOC_SIDEBAR_WIDTH,
  normalizeDocSidebarWidth,
} from "./docSidebarConstants";

export const DOC_EDGE_PEEK_DELAY_MS = 180;
export const DOC_EDGE_PEEK_CLOSE_DELAY_MS = 200;

export function isDocViewportNarrow(): boolean {
  return typeof window !== "undefined" && window.innerWidth > 0 && window.innerWidth < DOC_NARROW_VIEWPORT_PX;
}

export function useDocNarrowViewport(): boolean {
  const [narrow, setNarrow] = useState(isDocViewportNarrow);

  useEffect(() => {
    const onResize = () => setNarrow(isDocViewportNarrow());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return narrow;
}

export function getViewportMaxDocSidebarWidth(): number {
  if (typeof window === "undefined" || window.innerWidth <= 0) return MAX_DOC_SIDEBAR_WIDTH;
  return Math.min(
    MAX_DOC_SIDEBAR_WIDTH,
    Math.max(MIN_DOC_SIDEBAR_WIDTH, Math.floor(window.innerWidth * 0.34)),
  );
}

export function clampDocSidebarWidthForViewport(rawWidth: unknown): number {
  const maxW = getViewportMaxDocSidebarWidth();
  return Math.min(maxW, Math.max(MIN_DOC_SIDEBAR_WIDTH, normalizeDocSidebarWidth(rawWidth)));
}

export function useDocSidebarWidthResize(savedWidth: number, onCommitWidth: (width: number) => void) {
  const [viewportTick, setViewportTick] = useState(0);

  useEffect(() => {
    const onResize = () => setViewportTick((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const normalizeForViewport = useCallback(
    (value: unknown) => {
      void viewportTick;
      return clampDocSidebarWidthForViewport(value);
    },
    [viewportTick],
  );

  return useHorizontalResize({
    savedWidth,
    defaultWidth: DEFAULT_DOC_SIDEBAR_WIDTH,
    edge: "right",
    normalizeWidth: normalizeForViewport,
    onCommitWidth,
  });
}

function useEdgePeekDragDismiss(peekOpen: boolean, onClose: () => void): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!peekOpen) return;
    const onDragFinish = () => closeRef.current();
    window.addEventListener("dragend", onDragFinish);
    window.addEventListener("drop", onDragFinish);
    return () => {
      window.removeEventListener("dragend", onDragFinish);
      window.removeEventListener("drop", onDragFinish);
    };
  }, [peekOpen]);
}

export function useDocEdgePeek(enabled: boolean) {
  const [peekOpen, setPeekOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    if (!enabled) {
      clearTimer();
      setPeekOpen(false);
    }
    return clearTimer;
  }, [enabled]);

  useEdgePeekDragDismiss(peekOpen, () => {
    clearTimer();
    setPeekOpen(false);
  });

  return {
    peekOpen,
    scheduleOpen: () => {
      clearTimer();
      timerRef.current = setTimeout(() => setPeekOpen(true), DOC_EDGE_PEEK_DELAY_MS);
    },
    openImmediately: () => {
      clearTimer();
      setPeekOpen(true);
    },
    scheduleClose: () => {
      clearTimer();
      timerRef.current = setTimeout(() => setPeekOpen(false), DOC_EDGE_PEEK_CLOSE_DELAY_MS);
    },
    cancelClose: clearTimer,
    closePeek: () => {
      clearTimer();
      setPeekOpen(false);
    },
  };
}

function isElementDisplayed(el: HTMLElement): boolean {
  let cur: HTMLElement | null = el;
  while (cur) {
    if (cur.hidden || cur.style.display === "none") return false;
    cur = cur.parentElement;
  }
  return true;
}

export function hasVisibleDocFloatingOverlay(includeDialog = true): boolean {
  if (typeof document === "undefined") return false;
  const selector = includeDialog
    ? '[data-radix-popper-content-wrapper], [role="dialog"], [data-modal-surface="true"]'
    : "[data-radix-popper-content-wrapper]";
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).some(isElementDisplayed);
}

export function useDocEscapeCloseDrawer(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (hasVisibleDocFloatingOverlay(true)) return;
      e.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);
}
