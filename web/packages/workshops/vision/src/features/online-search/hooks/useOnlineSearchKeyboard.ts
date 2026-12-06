import { useEffect, useRef } from 'react';
import { DEFAULT_TOOL_NAV_ORDER, type ToolId } from '../../../business';
import type { JustifiedLayoutResult } from '../services/justifiedLayout';
import type { OnlineImageItem } from '../types';

export interface OnlineSearchKeyboardParams {
  visibleItems: readonly OnlineImageItem[];
  layout: JustifiedLayoutResult;
  focusedIndex: number;
  orderedToolIds?: readonly ToolId[];
  inputRef: React.RefObject<HTMLInputElement | null>;
  setFocusedIndex: React.Dispatch<React.SetStateAction<number>>;
  onOpenLightbox: (index: number) => void;
  onEnqueueItem: (item: OnlineImageItem) => void;
  onCopyItem: (item: OnlineImageItem) => void;
  onSearchSimilarItem?: (item: OnlineImageItem) => void;
  onSendItemToTool: (item: OnlineImageItem, toolId: ToolId) => void;
  onSwitchToolOnly: (toolId: ToolId) => void;
}

function isBlockingOverlayOpen(): boolean {
  return Boolean(
    document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]')
  );
}

function isEditableElement(el: Element | null): boolean {
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement ||
    Boolean(el instanceof HTMLElement && el.isContentEditable)
  );
}

function moveVertical(
  p: OnlineSearchKeyboardParams,
  deltaRow: -1 | 1
): number {
  const { rows, indexToCell } = p.layout;
  if (rows.length === 0) return -1;
  if (p.focusedIndex < 0) return deltaRow > 0 ? 0 : -1;
  const cell = indexToCell.get(p.focusedIndex);
  if (!cell) return 0;
  const targetRowIdx = cell.row + deltaRow;
  if (targetRowIdx < 0) return -1;
  if (targetRowIdx >= rows.length) return p.focusedIndex;
  const targetRow = rows[targetRowIdx];
  const clampedCol = Math.min(cell.col, targetRow.items.length - 1);
  return targetRow.items[clampedCol]?.index ?? p.focusedIndex;
}

function handleArrowKey(e: KeyboardEvent, p: OnlineSearchKeyboardParams): boolean {
  if (p.visibleItems.length === 0) return false;
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    p.setFocusedIndex((i) => Math.min(p.visibleItems.length - 1, Math.max(0, i + 1)));
    return true;
  }
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    p.setFocusedIndex((i) => Math.max(0, i < 0 ? 0 : i - 1));
    return true;
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    p.setFocusedIndex(moveVertical(p, 1));
    return true;
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    const nextIdx = moveVertical(p, -1);
    p.setFocusedIndex(nextIdx);
    if (nextIdx === -1) p.inputRef.current?.focus();
    return true;
  }
  return false;
}

function handleActionKey(e: KeyboardEvent, p: OnlineSearchKeyboardParams): boolean {
  if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key >= '1' && e.key <= '8') {
    const order =
      p.orderedToolIds && p.orderedToolIds.length > 0 ? p.orderedToolIds : DEFAULT_TOOL_NAV_ORDER;
    const toolId = order[Number(e.key) - 1];
    if (!toolId) return false;
    e.preventDefault();
    const focused = p.focusedIndex >= 0 ? p.visibleItems[p.focusedIndex] : null;
    if (focused) p.onSendItemToTool(focused, toolId);
    else p.onSwitchToolOnly(toolId);
    return true;
  }

  const focused = p.focusedIndex >= 0 ? p.visibleItems[p.focusedIndex] : null;
  if (!focused) return false;
  if (e.key === ' ') {
    e.preventDefault();
    p.onOpenLightbox(p.focusedIndex);
    return true;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    if (e.shiftKey) p.onCopyItem(focused);
    else p.onEnqueueItem(focused);
    return true;
  }
  if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 's' && p.onSearchSimilarItem) {
    e.preventDefault();
    p.onSearchSimilarItem(focused);
    return true;
  }
  return false;
}

export function useOnlineSearchKeyboard(params: OnlineSearchKeyboardParams): void {
  const ref = useRef(params);
  ref.current = params;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const p = ref.current;
      if (e.isComposing || e.keyCode === 229 || isBlockingOverlayOpen()) return;
      if (isEditableElement(document.activeElement)) return;
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        p.setFocusedIndex(-1);
        const input = p.inputRef.current;
        if (input) {
          input.focus();
          if (input.value) input.select();
        }
        return;
      }
      if (handleArrowKey(e, p)) return;
      handleActionKey(e, p);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
