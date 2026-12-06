import type { OnlineImageItem } from '../types';

export interface JustifiedRowItem {
  item: OnlineImageItem;
  index: number;
  width: number;
  height: number;
}

export interface JustifiedRow {
  rowIndex: number;
  height: number;
  items: JustifiedRowItem[];
}

export interface JustifiedLayoutResult {
  rows: JustifiedRow[];
  indexToCell: Map<number, { row: number; col: number }>;
}

const DEFAULT_TARGET_ROW_HEIGHT = 164;
const GAP_PX = 8;

function clampAspect(item: OnlineImageItem): number {
  const ratio = item.aspectRatio > 0 ? item.aspectRatio : 4 / 3;
  return Math.max(0.55, Math.min(2.6, ratio));
}

function finalizeRow(
  pending: Array<{ item: OnlineImageItem; index: number; ratio: number }>,
  rowHeight: number,
  rowIndex: number,
  indexToCell: Map<number, { row: number; col: number }>
): JustifiedRow {
  const items: JustifiedRowItem[] = pending.map((entry, col) => {
    indexToCell.set(entry.index, { row: rowIndex, col });
    return {
      item: entry.item,
      index: entry.index,
      width: Math.max(76, Math.round(rowHeight * entry.ratio)),
      height: Math.round(rowHeight),
    };
  });
  return { rowIndex, height: Math.round(rowHeight), items };
}

export function buildJustifiedRows(
  items: readonly OnlineImageItem[],
  containerWidth: number,
  targetRowHeight = DEFAULT_TARGET_ROW_HEIGHT
): JustifiedLayoutResult {
  const rows: JustifiedRow[] = [];
  const indexToCell = new Map<number, { row: number; col: number }>();
  const safeWidth = Math.max(320, containerWidth);
  const maxPerRow = safeWidth < 540 ? 3 : safeWidth < 760 ? 4 : 5;

  let pending: Array<{ item: OnlineImageItem; index: number; ratio: number }> = [];
  let ratioSum = 0;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const ratio = clampAspect(item);
    pending.push({ item, index: i, ratio });
    ratioSum += ratio;

    const availableWidth = safeWidth - GAP_PX * Math.max(0, pending.length - 1);
    const projectedHeight = availableWidth / ratioSum;
    const hitLimit = pending.length >= maxPerRow;
    const hitTarget = pending.length >= 2 && projectedHeight <= targetRowHeight * 1.12;

    if (hitLimit || hitTarget) {
      const clampedH = Math.max(118, Math.min(220, projectedHeight));
      rows.push(finalizeRow(pending, clampedH, rows.length, indexToCell));
      pending = [];
      ratioSum = 0;
    }
  }

  if (pending.length > 0) {
    const availableWidth = safeWidth - GAP_PX * Math.max(0, pending.length - 1);
    const naturalHeight = Math.min(targetRowHeight, availableWidth / Math.max(ratioSum, 1.5));
    rows.push(finalizeRow(pending, Math.max(120, naturalHeight), rows.length, indexToCell));
  }

  return { rows, indexToCell };
}
