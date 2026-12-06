import type React from 'react';
import { useCallback, useState } from 'react';

export type DragReorderAxis = 'vertical' | 'horizontal';

export interface DragDropTarget {
  index: number;
  position: 'before' | 'after';
}

export interface UseListDragReorderOptions {
  itemCount: number;
  axis?: DragReorderAxis;
  disabled?: boolean;
  mimeType?: string;
  onReorder: (fromIndex: number, toIndex: number) => void;
}

const DEFAULT_MIME = 'application/x-om-list-reorder';

export function computeReorderedIndex(
  fromIndex: number,
  targetIndex: number,
  position: 'before' | 'after'
): number {
  let dest = position === 'after' ? targetIndex + 1 : targetIndex;
  if (fromIndex < dest) dest -= 1;
  return dest;
}

export function reorderArray<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

function isExternalFileDrag(e: React.DragEvent): boolean {
  const types = e.dataTransfer?.types;
  return Boolean(types && Array.from(types).includes('Files'));
}

function resolveDropPosition(
  e: React.DragEvent<HTMLElement>,
  axis: DragReorderAxis
): 'before' | 'after' {
  const rect = e.currentTarget.getBoundingClientRect();
  if (axis === 'horizontal') {
    return rect.width > 0 && e.clientX >= rect.left + rect.width / 2 ? 'after' : 'before';
  }
  return rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'after' : 'before';
}

export function getDropIndicatorClass(
  axis: DragReorderAxis,
  position: 'before' | 'after' | null
): string {
  if (!position) return '';
  if (axis === 'horizontal') {
    return position === 'before'
      ? 'before:pointer-events-none before:absolute before:-left-1.5 before:inset-y-1 before:z-20 before:w-[3px] before:rounded-full before:bg-accent'
      : 'after:pointer-events-none after:absolute after:-right-1.5 after:inset-y-1 after:z-20 after:w-[3px] after:rounded-full after:bg-accent';
  }
  return position === 'before'
    ? 'before:pointer-events-none before:absolute before:inset-x-1 before:-top-[1px] before:z-20 before:h-[2px] before:rounded-full before:bg-accent'
    : 'after:pointer-events-none after:absolute after:inset-x-1 after:-bottom-[1px] after:z-20 after:h-[2px] after:rounded-full after:bg-accent';
}

function resolveKeyboardDelta(
  e: React.KeyboardEvent,
  axis: DragReorderAxis
): -1 | 1 | 0 {
  if (!e.altKey || isEditableEventTarget(e.target)) return 0;
  if (axis === 'horizontal') {
    if (e.key === 'ArrowLeft') return -1;
    if (e.key === 'ArrowRight') return 1;
    return 0;
  }
  if (e.key === 'ArrowUp') return -1;
  if (e.key === 'ArrowDown') return 1;
  return 0;
}

interface ItemDragContext {
  index: number;
  itemCount: number;
  axis: DragReorderAxis;
  disabled: boolean;
  mimeType: string;
  draggingIndex: number | null;
  dropTarget: DragDropTarget | null;
  setDraggingIndex: (idx: number | null) => void;
  setDropTarget: React.Dispatch<React.SetStateAction<DragDropTarget | null>>;
  reset: () => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
}

function buildItemDragOverHandler(ctx: ItemDragContext) {
  return (e: React.DragEvent<HTMLElement>) => {
    if (ctx.disabled || isExternalFileDrag(e)) return;
    const hasMime = Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes(ctx.mimeType));
    if (ctx.draggingIndex === null && !hasMime) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    if (ctx.draggingIndex === ctx.index) {
      ctx.setDropTarget((prev) => (prev ? null : prev));
      return;
    }
    const position = resolveDropPosition(e, ctx.axis);
    ctx.setDropTarget((prev) =>
      prev?.index === ctx.index && prev.position === position ? prev : { index: ctx.index, position }
    );
  };
}

function buildItemDropHandler(ctx: ItemDragContext) {
  return (e: React.DragEvent<HTMLElement>) => {
    if (ctx.disabled || isExternalFileDrag(e)) return;
    const raw = e.dataTransfer?.getData(ctx.mimeType);
    const parsedFrom = raw ? Number.parseInt(raw, 10) : ctx.draggingIndex;
    const snapshot = ctx.dropTarget;
    ctx.reset();
    if (parsedFrom === null || Number.isNaN(parsedFrom) || parsedFrom === ctx.index) return;
    e.preventDefault();
    e.stopPropagation();
    const pos = snapshot?.index === ctx.index ? snapshot.position : resolveDropPosition(e, ctx.axis);
    const dest = computeReorderedIndex(parsedFrom, ctx.index, pos);
    if (dest !== parsedFrom && dest >= 0 && dest < ctx.itemCount) {
      ctx.onReorder(parsedFrom, dest);
    }
  };
}

function buildItemDragProps(ctx: ItemDragContext) {
  return {
    draggable: !ctx.disabled && ctx.itemCount > 1,
    onDragStart: (e: React.DragEvent<HTMLElement>) => {
      if (ctx.disabled || ctx.itemCount <= 1 || isEditableEventTarget(e.target)) {
        e.preventDefault();
        return;
      }
      e.stopPropagation();
      e.dataTransfer?.setData(ctx.mimeType, String(ctx.index));
      e.dataTransfer?.setData('text/plain', String(ctx.index));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      ctx.setDraggingIndex(ctx.index);
    },
    onDragOver: buildItemDragOverHandler(ctx),
    onDragLeave: (e: React.DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        ctx.setDropTarget((prev) => (prev?.index === ctx.index ? null : prev));
      }
    },
    onDrop: buildItemDropHandler(ctx),
    onDragEnd: ctx.reset,
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (ctx.disabled || ctx.itemCount <= 1) return;
      const delta = resolveKeyboardDelta(e, ctx.axis);
      const nextIdx = ctx.index + delta;
      if (delta === 0 || nextIdx < 0 || nextIdx >= ctx.itemCount) return;
      e.preventDefault();
      ctx.onReorder(ctx.index, nextIdx);
    },
  };
}

export function useListDragReorder({
  itemCount,
  axis = 'vertical',
  disabled = false,
  mimeType = DEFAULT_MIME,
  onReorder,
}: UseListDragReorderOptions) {
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<DragDropTarget | null>(null);

  const reset = useCallback(() => {
    setDraggingIndex(null);
    setDropTarget(null);
  }, []);

  const getItemProps = useCallback(
    (index: number) =>
      buildItemDragProps({
        index,
        itemCount,
        axis,
        disabled,
        mimeType,
        draggingIndex,
        dropTarget,
        setDraggingIndex,
        setDropTarget,
        reset,
        onReorder,
      }),
    [axis, disabled, draggingIndex, dropTarget, itemCount, mimeType, onReorder, reset]
  );

  const getDropPosition = useCallback(
    (index: number): 'before' | 'after' | null =>
      dropTarget?.index === index ? dropTarget.position : null,
    [dropTarget]
  );

  return { draggingIndex, dropTarget, getItemProps, getDropPosition, reset };
}
