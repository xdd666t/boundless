import type React from "react";
import { useRef, useState } from "react";
import { isValidToolId, type ToolId } from "../../office/business";
import { reorderDocToolIdList } from "./docSidebarConstants";

export const DOC_NAV_DND_MIME = "application/x-mote-doc-tool-nav";

export interface DocNavDropTarget {
  key: ToolId;
  position: "before" | "after";
}

function isExternalFileDrag(e: React.DragEvent): boolean {
  return Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files"));
}

function readDraggedToolId(
  e: React.DragEvent,
  draggingRef: React.MutableRefObject<ToolId | null>,
  draggingState: ToolId | null,
): ToolId | null {
  const raw = e.dataTransfer?.getData(DOC_NAV_DND_MIME) || draggingRef.current || draggingState;
  return isValidToolId(raw) ? raw : null;
}

function computeDropTarget(
  e: React.DragEvent<HTMLButtonElement>,
  activeDragged: ToolId | null,
  targetKey: ToolId,
  orderedKeys: readonly ToolId[],
): DocNavDropTarget | null {
  if (activeDragged === targetKey) return null;
  const rect = e.currentTarget.getBoundingClientRect();
  const position: "before" | "after" =
    rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? "after" : "before";
  if (activeDragged) {
    const preview = reorderDocToolIdList(orderedKeys, activeDragged, targetKey, position);
    if (!preview.some((k, idx) => k !== orderedKeys[idx])) return null;
  }
  return { key: targetKey, position };
}

export function useDocSidebarNavDnd(
  orderedToolIds: readonly ToolId[],
  visibleToolIds: readonly ToolId[],
  onUpdateOrder: (nextOrder: ToolId[]) => void,
) {
  const draggingRef = useRef<ToolId | null>(null);
  const [draggingToolId, setDraggingToolId] = useState<ToolId | null>(null);
  const [navReorderDropTarget, setNavReorderDropTarget] = useState<DocNavDropTarget | null>(null);

  const isNavItemDrag = (e: React.DragEvent): boolean => {
    if (isExternalFileDrag(e)) return false;
    return (
      Boolean(draggingRef.current || draggingToolId) ||
      Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes(DOC_NAV_DND_MIME))
    );
  };

  const resetNavDrag = () => {
    draggingRef.current = null;
    setDraggingToolId(null);
    setNavReorderDropTarget(null);
  };

  const commitNavReorder = (draggedKey: ToolId, targetKey: ToolId, position: "before" | "after") => {
    if (draggedKey === targetKey) return;
    const nextOrder = reorderDocToolIdList(orderedToolIds, draggedKey, targetKey, position);
    if (nextOrder.some((k, i) => k !== orderedToolIds[i])) onUpdateOrder(nextOrder);
  };

  const handleNavItemDragStart = (e: React.DragEvent<HTMLButtonElement>, key: ToolId) => {
    e.stopPropagation();
    e.dataTransfer?.setData(DOC_NAV_DND_MIME, key);
    e.dataTransfer?.setData("text/plain", key);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    draggingRef.current = key;
    setDraggingToolId(key);
  };

  const handleNavItemDragOver = (e: React.DragEvent<HTMLButtonElement>, targetKey: ToolId) => {
    if (!isNavItemDrag(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    const next = computeDropTarget(
      e,
      draggingRef.current ?? draggingToolId,
      targetKey,
      orderedToolIds,
    );
    setNavReorderDropTarget((prev) =>
      next && prev?.key === next.key && prev.position === next.position ? prev : next,
    );
  };

  const handleNavItemDrop = (e: React.DragEvent<HTMLButtonElement>, targetKey: ToolId) => {
    if (!isNavItemDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const draggedKey = readDraggedToolId(e, draggingRef, draggingToolId);
    const snapshot = navReorderDropTarget;
    resetNavDrag();
    if (!draggedKey || draggedKey === targetKey) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const fallback: "before" | "after" =
      rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? "after" : "before";
    commitNavReorder(draggedKey, targetKey, snapshot?.key === targetKey ? snapshot.position : fallback);
  };

  const handleNavItemKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, key: ToolId) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    const visibleIdx = visibleToolIds.indexOf(key);
    const adjacentKey = visibleToolIds[e.key === "ArrowUp" ? visibleIdx - 1 : visibleIdx + 1];
    if (visibleIdx === -1 || !adjacentKey) return;
    e.preventDefault();
    commitNavReorder(key, adjacentKey, e.key === "ArrowUp" ? "before" : "after");
  };

  const handleNavContainerDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNavItemDrag(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  };

  const handleNavContainerDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setNavReorderDropTarget(null);
    }
  };

  const handleNavContainerDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNavItemDrag(e)) return;
    e.preventDefault();
    const draggedKey = readDraggedToolId(e, draggingRef, draggingToolId);
    const snapshot = navReorderDropTarget;
    resetNavDrag();
    if (draggedKey && snapshot) commitNavReorder(draggedKey, snapshot.key, snapshot.position);
  };

  return {
    draggingToolId,
    navReorderDropTarget,
    handleNavItemDragStart,
    handleNavItemDragOver,
    handleNavItemDrop,
    handleNavItemDragEnd: resetNavDrag,
    handleNavItemKeyDown,
    handleNavContainerDragOver,
    handleNavContainerDragLeave,
    handleNavContainerDrop,
  };
}
