import { useEffect, useRef } from 'react';
import type { AnnotateToolKind, InlineEditTarget, MarkupMode } from '../types';

const TOOL_HOTKEY_MAP: Record<string, AnnotateToolKind> = {
  v: 'select',
  r: 'rect',
  o: 'ellipse',
  a: 'arrow',
  h: 'highlight',
  n: 'badge',
  t: 'text',
};

const ARROW_DELTAS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export interface UseMarkupHotkeysParams {
  mode: MarkupMode;
  selectedId: string | null;
  inlineEdit: InlineEditTarget | null;
  annotateTool: AnnotateToolKind;
  onUndo: () => void;
  onRedo: () => void;
  onDeleteSelected: () => void;
  onClearSelection: () => void;
  onChangeTool: (t: AnnotateToolKind) => void;
  onNudgeSelected: (dx: number, dy: number) => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
}

function hasOpenModal(): boolean {
  return typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

function dispatchMarkupHotkey(e: KeyboardEvent, p: UseMarkupHotkeysParams): void {
  const lower = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && lower === 'z' && !e.shiftKey) {
    e.preventDefault();
    return p.onUndo();
  }
  if ((e.ctrlKey || e.metaKey) && (lower === 'y' || (e.shiftKey && lower === 'z'))) {
    e.preventDefault();
    return p.onRedo();
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && p.selectedId) {
    e.preventDefault();
    return p.onDeleteSelected();
  }
  if (e.key === 'Escape') {
    if (p.selectedId) { e.preventDefault(); p.onClearSelection(); }
    else if (p.mode === 'annotate' && p.annotateTool !== 'select') { e.preventDefault(); p.onChangeTool('select'); }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const delta = p.selectedId ? ARROW_DELTAS[e.key] : undefined;
  if (delta) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    return p.onNudgeSelected(delta[0] * step, delta[1] * step);
  }
  if (p.mode === 'annotate' && TOOL_HOTKEY_MAP[lower]) {
    e.preventDefault();
    p.onChangeTool(TOOL_HOTKEY_MAP[lower]);
  }
}

export function useMarkupHotkeys(params: UseMarkupHotkeysParams): void {
  const ref = useRef(params);
  ref.current = params;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const p = ref.current;
      if (p.inlineEdit || isEditableElement(e.target) || hasOpenModal()) return;
      dispatchMarkupHotkey(e, p);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
