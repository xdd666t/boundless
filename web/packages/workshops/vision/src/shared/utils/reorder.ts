export function reorderIdList<T extends string>(
  ids: readonly T[],
  draggedId: T,
  targetId: T,
  position: 'before' | 'after'
): T[] {
  if (draggedId === targetId) return [...ids];
  const fromIndex = ids.indexOf(draggedId);
  const targetIndex = ids.indexOf(targetId);
  if (fromIndex === -1 || targetIndex === -1) return [...ids];

  const remaining = ids.filter((id) => id !== draggedId);
  const nextTargetIndex = remaining.indexOf(targetId);
  if (nextTargetIndex === -1) return [...ids];

  const insertIndex = position === 'before' ? nextTargetIndex : nextTargetIndex + 1;
  remaining.splice(insertIndex, 0, draggedId);
  return remaining;
}
