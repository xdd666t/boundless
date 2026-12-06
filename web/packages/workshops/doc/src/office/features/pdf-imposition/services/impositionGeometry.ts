import type { ImpositionLayout } from '../types';

export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;

export interface SheetSpec {
  sheetWidth: number;
  sheetHeight: number;
  cols: number;
  rows: number;
  perSheet: number;
}

export interface GridSlotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CutLineSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SlotPlacementTransform {
  rotateDeg: 0 | 90;
  scale: number;
  drawX: number;
  drawY: number;
}

export function getImpositionSheetSpec(layout: ImpositionLayout): SheetSpec {
  if (layout === '4up-landscape') {
    return { sheetWidth: A4_HEIGHT_PT, sheetHeight: A4_WIDTH_PT, cols: 2, rows: 2, perSheet: 4 };
  }
  if (layout === '2up-landscape') {
    return { sheetWidth: A4_HEIGHT_PT, sheetHeight: A4_WIDTH_PT, cols: 2, rows: 1, perSheet: 2 };
  }
  return { sheetWidth: A4_WIDTH_PT, sheetHeight: A4_HEIGHT_PT, cols: 1, rows: 2, perSheet: 2 };
}

export function computeGridSlotsAndCutLines(
  spec: SheetSpec,
  marginPt: number,
  gapPt: number
): { slots: GridSlotRect[]; cutLines: CutLineSegment[] } {
  const usableW = Math.max(40, spec.sheetWidth - marginPt * 2 - gapPt * (spec.cols - 1));
  const usableH = Math.max(40, spec.sheetHeight - marginPt * 2 - gapPt * (spec.rows - 1));
  const cellW = usableW / spec.cols;
  const cellH = usableH / spec.rows;

  const slots: GridSlotRect[] = [];
  for (let r = 0; r < spec.rows; r += 1) {
    for (let c = 0; c < spec.cols; c += 1) {
      const x = marginPt + c * (cellW + gapPt);
      const y = spec.sheetHeight - marginPt - (r + 1) * cellH - r * gapPt;
      slots.push({ x, y, width: cellW, height: cellH });
    }
  }

  const cutLines: CutLineSegment[] = [];
  for (let c = 1; c < spec.cols; c += 1) {
    const lineX = marginPt + c * cellW + (c - 0.5) * gapPt;
    cutLines.push({ x1: lineX, y1: marginPt / 2, x2: lineX, y2: spec.sheetHeight - marginPt / 2 });
  }
  for (let r = 1; r < spec.rows; r += 1) {
    const lineY = spec.sheetHeight - marginPt - r * cellH - (r - 0.5) * gapPt;
    cutLines.push({ x1: marginPt / 2, y1: lineY, x2: spec.sheetWidth - marginPt / 2, y2: lineY });
  }
  return { slots, cutLines };
}

export function computeSlotTransform(
  srcW: number,
  srcH: number,
  slot: GridSlotRect,
  autoRotate: boolean
): SlotPlacementTransform {
  const normalScale = Math.min(slot.width / Math.max(1, srcW), slot.height / Math.max(1, srcH));
  const rotatedScale = Math.min(slot.width / Math.max(1, srcH), slot.height / Math.max(1, srcW));
  const shouldRotate = autoRotate && rotatedScale > normalScale * 1.08;

  if (shouldRotate) {
    const visualW = srcH * rotatedScale;
    const visualH = srcW * rotatedScale;
    const left = slot.x + (slot.width - visualW) / 2;
    const bottom = slot.y + (slot.height - visualH) / 2;
    return { rotateDeg: 90, scale: rotatedScale, drawX: left + visualW, drawY: bottom };
  }

  const visualW = srcW * normalScale;
  const visualH = srcH * normalScale;
  return {
    rotateDeg: 0,
    scale: normalScale,
    drawX: slot.x + (slot.width - visualW) / 2,
    drawY: slot.y + (slot.height - visualH) / 2,
  };
}
