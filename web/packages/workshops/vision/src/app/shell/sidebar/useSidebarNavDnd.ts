import type React from 'react';
import { useRef, useState } from 'react';
import { TOOL_IDS, type ToolId } from '../../../business';
import { reorderIdList } from '../../../shared/utils';

export const NAV_DND_MIME = 'application/x-upm-tool-nav';

const TOOL_ID_SET = new Set<string>(TOOL_IDS);
const isToolId = (value: unknown): value is ToolId =>
  typeof value === 'string' && TOOL_ID_SET.has(value);

export interface NavDropTarget {
  key: ToolId;
  position: 'before' | 'after';
}

interface NavDndStateDeps {
  orderedToolIds: ToolId[];
  draggingRef: React.MutableRefObject<ToolId | null>;
  draggingToolId: ToolId | null;
  navReorderDropTarget: NavDropTarget | null;
  setDraggingToolId: (v: ToolId | null) => void;
  setNavReorderDropTarget: React.Dispatch<React.SetStateAction<NavDropTarget | null>>;
  isNavItemDrag: (e: React.DragEvent) => boolean;
  resetNavDrag: () => void;
  commitNavReorder: (d: ToolId, t: ToolId, p: 'before' | 'after') => void;
  onUpdateOrder: (nextOrder: ToolId[]) => void;
}

function readDraggedKey(
  e: React.DragEvent,
  draggingRef: React.MutableRefObject<ToolId | null>,
  draggingState: ToolId | null
): ToolId | null {
  const raw = e.dataTransfer?.getData(NAV_DND_MIME) || draggingRef.current || draggingState;
  return isToolId(raw) ? raw : null;
}

function computeNavDropTarget(
  e: React.DragEvent<HTMLButtonElement>,
  activeDragged: ToolId | null,
  targetKey: ToolId,
  orderedKeys: ToolId[]
): NavDropTarget | null {
  if (activeDragged === targetKey) return null;
  const rect = e.currentTarget.getBoundingClientRect();
  const position: 'before' | 'after' =
    rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'after' : 'before';
  if (activeDragged) {
    const preview = reorderIdList(orderedKeys, activeDragged, targetKey, position);
    if (!preview.some((k, idx) => k !== orderedKeys[idx])) return null;
  }
  return { key: targetKey, position };
}

function createNavItemHandlers(d: NavDndStateDeps) {
  return {
    handleNavItemDragStart: (e: React.DragEvent<HTMLButtonElement>, key: ToolId) => {
      e.stopPropagation();
      e.dataTransfer?.setData(NAV_DND_MIME, key);
      e.dataTransfer?.setData('text/plain', key);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      d.draggingRef.current = key;
      d.setDraggingToolId(key);
    },
    handleNavItemDragOver: (e: React.DragEvent<HTMLButtonElement>, targetKey: ToolId) => {
      if (!d.isNavItemDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const next = computeNavDropTarget(
        e,
        d.draggingRef.current ?? d.draggingToolId,
        targetKey,
        d.orderedToolIds
      );
      d.setNavReorderDropTarget((prev) =>
        next && prev?.key === next.key && prev.position === next.position ? prev : next
      );
    },
    handleNavItemDrop: (e: React.DragEvent<HTMLButtonElement>, targetKey: ToolId) => {
      if (!d.isNavItemDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const draggedKey = readDraggedKey(e, d.draggingRef, d.draggingToolId);
      const snapshot = d.navReorderDropTarget;
      d.resetNavDrag();
      if (!draggedKey || draggedKey === targetKey) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const fallback = rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'after' : 'before';
      d.commitNavReorder(draggedKey, targetKey, snapshot?.key === targetKey ? snapshot.position : fallback);
    },
    handleNavItemDragEnd: d.resetNavDrag,
    handleNavItemKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>, key: ToolId) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      const idx = d.orderedToolIds.indexOf(key);
      const targetIdx = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
      if (idx === -1 || targetIdx < 0 || targetIdx >= d.orderedToolIds.length) return;
      e.preventDefault();
      const next = [...d.orderedToolIds];
      [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
      d.onUpdateOrder(next);
    },
  };
}

function createNavContainerHandlers(d: NavDndStateDeps) {
  return {
    handleNavContainerDragOver: (e: React.DragEvent<HTMLDivElement>) => {
      if (!d.isNavItemDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    },
    handleNavContainerDragLeave: (e: React.DragEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        d.setNavReorderDropTarget(null);
      }
    },
    handleNavContainerDrop: (e: React.DragEvent<HTMLDivElement>) => {
      if (!d.isNavItemDrag(e)) return;
      e.preventDefault();
      const draggedKey = readDraggedKey(e, d.draggingRef, d.draggingToolId);
      const snapshot = d.navReorderDropTarget;
      d.resetNavDrag();
      if (draggedKey && snapshot) d.commitNavReorder(draggedKey, snapshot.key, snapshot.position);
    },
  };
}

export function useSidebarNavDnd(
  orderedToolIds: ToolId[],
  onUpdateOrder: (nextOrder: ToolId[]) => void
) {
  const draggingRef = useRef<ToolId | null>(null);
  const [draggingToolId, setDraggingToolId] = useState<ToolId | null>(null);
  const [navReorderDropTarget, setNavReorderDropTarget] = useState<NavDropTarget | null>(null);

  const isNavItemDrag = (e: React.DragEvent) =>
    Boolean(draggingRef.current || draggingToolId) ||
    Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes(NAV_DND_MIME));

  const resetNavDrag = () => {
    draggingRef.current = null;
    setDraggingToolId(null);
    setNavReorderDropTarget(null);
  };

  const commitNavReorder = (draggedKey: ToolId, targetKey: ToolId, position: 'before' | 'after') => {
    if (draggedKey === targetKey) return;
    const nextOrder = reorderIdList(orderedToolIds, draggedKey, targetKey, position);
    if (nextOrder.some((k, i) => k !== orderedToolIds[i])) onUpdateOrder(nextOrder);
  };

  const deps: NavDndStateDeps = {
    orderedToolIds,
    draggingRef,
    draggingToolId,
    navReorderDropTarget,
    setDraggingToolId,
    setNavReorderDropTarget,
    isNavItemDrag,
    resetNavDrag,
    commitNavReorder,
    onUpdateOrder,
  };

  return {
    draggingToolId,
    navReorderDropTarget,
    isNavItemDrag,
    ...createNavItemHandlers(deps),
    ...createNavContainerHandlers(deps),
  };
}
