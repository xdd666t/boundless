import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { reorderIdList } from './reorder';

export interface DragDropTarget<T extends string = string> {
  id: T;
  position: 'before' | 'after';
}

export interface DragReorderMeta<T extends string = string> {
  draggedId: T;
  targetId: T;
  position: 'before' | 'after';
}

export interface UseDragReorderOptions<T extends string = string> {
  ids: readonly T[];
  onReorder: (nextIds: T[], meta: DragReorderMeta<T>) => void;
  mimeType?: string;
  disabled?: boolean;
}

const DEFAULT_REORDER_MIME = 'application/x-upm-drag-reorder';

interface ReorderInternalDeps<T extends string> {
  ids: readonly T[];
  mimeType: string;
  disabled: boolean;
  draggingRef: React.MutableRefObject<T | null>;
  draggingId: T | null;
  dropTarget: DragDropTarget<T> | null;
  setDraggingId: (v: T | null) => void;
  setDropTarget: React.Dispatch<React.SetStateAction<DragDropTarget<T> | null>>;
  resetDrag: () => void;
  commitReorder: (draggedId: T, targetId: T, position: 'before' | 'after') => void;
}

function computePointerPosition(e: React.DragEvent<HTMLElement>): 'before' | 'after' {
  const rect = e.currentTarget.getBoundingClientRect();
  return rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'after' : 'before';
}

function isOwnedReorderDrag<T extends string>(
  e: React.DragEvent,
  d: ReorderInternalDeps<T>
): boolean {
  return (
    Boolean(d.draggingRef.current || d.draggingId) ||
    Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes(d.mimeType))
  );
}

function resolveNextDropTarget<T extends string>(
  e: React.DragEvent<HTMLElement>,
  id: T,
  d: ReorderInternalDeps<T>
): DragDropTarget<T> | null {
  const activeDragged = d.draggingRef.current ?? d.draggingId;
  if (activeDragged === id) return null;
  const position = computePointerPosition(e);
  if (activeDragged) {
    const preview = reorderIdList(d.ids, activeDragged, id, position);
    if (!preview.some((item, idx) => item !== d.ids[idx])) return null;
  }
  return { id, position };
}

function readDraggedItemId<T extends string>(
  e: React.DragEvent,
  d: ReorderInternalDeps<T>
): T | null {
  const raw = e.dataTransfer?.getData(d.mimeType) || d.draggingRef.current || d.draggingId;
  return raw && d.ids.includes(raw as T) ? (raw as T) : null;
}

function handleKeyboardReorder<T extends string>(
  e: React.KeyboardEvent<HTMLElement>,
  id: T,
  d: ReorderInternalDeps<T>
): void {
  if (d.disabled || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  const idx = d.ids.indexOf(id);
  const targetIdx = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
  if (idx === -1 || targetIdx < 0 || targetIdx >= d.ids.length) return;
  e.preventDefault();
  d.commitReorder(id, d.ids[targetIdx], e.key === 'ArrowUp' ? 'before' : 'after');
}

function buildItemDragHandlers<T extends string>(id: T, d: ReorderInternalDeps<T>) {
  return {
    draggable: !d.disabled,
    onDragStart: (e: React.DragEvent<HTMLElement>) => {
      if (d.disabled) return;
      e.stopPropagation();
      e.dataTransfer?.setData(d.mimeType, id);
      e.dataTransfer?.setData('text/plain', id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      d.draggingRef.current = id;
      d.setDraggingId(id);
    },
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      if (d.disabled || !isOwnedReorderDrag(e, d)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const next = resolveNextDropTarget(e, id, d);
      d.setDropTarget((prev) =>
        next && prev?.id === next.id && prev.position === next.position ? prev : next
      );
    },
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      if (d.disabled || !isOwnedReorderDrag(e, d)) return;
      e.preventDefault();
      e.stopPropagation();
      const dragged = readDraggedItemId(e, d);
      const snapshot = d.dropTarget;
      d.resetDrag();
      if (!dragged || dragged === id) return;
      const pos = snapshot?.id === id ? snapshot.position : computePointerPosition(e);
      d.commitReorder(dragged, id, pos);
    },
    onDragEnd: () => d.resetDrag(),
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => handleKeyboardReorder(e, id, d),
  };
}

export function useDragReorder<T extends string = string>({
  ids,
  onReorder,
  mimeType = DEFAULT_REORDER_MIME,
  disabled = false,
}: UseDragReorderOptions<T>) {
  const draggingRef = useRef<T | null>(null);
  const [draggingId, setDraggingId] = useState<T | null>(null);
  const [dropTarget, setDropTarget] = useState<DragDropTarget<T> | null>(null);

  const resetDrag = useCallback(() => {
    draggingRef.current = null;
    setDraggingId(null);
    setDropTarget(null);
  }, []);

  const commitReorder = useCallback(
    (draggedId: T, targetId: T, position: 'before' | 'after') => {
      if (disabled || draggedId === targetId) return;
      const nextIds = reorderIdList(ids, draggedId, targetId, position);
      if (nextIds.some((item, idx) => item !== ids[idx])) {
        onReorder(nextIds, { draggedId, targetId, position });
      }
    },
    [disabled, ids, onReorder]
  );

  const deps: ReorderInternalDeps<T> = {
    ids, mimeType, disabled, draggingRef, draggingId, dropTarget,
    setDraggingId, setDropTarget, resetDrag, commitReorder,
  };

  return {
    draggingId,
    dropTarget,
    getDragHandlers: (id: T) => buildItemDragHandlers(id, deps),
    getDropIndicator: (id: T): 'before' | 'after' | null =>
      dropTarget?.id === id ? dropTarget.position : null,
    containerHandlers: {
      onDragLeave: (e: React.DragEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null);
      },
    },
  };
}
