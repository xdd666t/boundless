import React, { useEffect, useRef, useState } from 'react';
import type { LoupeCursorState, LoupeMode } from './useCanvasStageControls';

export const LOUPE_PX = 128;
export const LOUPE_CARD_WIDTH = 130;
export const LOUPE_CARD_HEIGHT = 158;
const LOUPE_OFFSET = 18;
const LOUPE_EDGE_MARGIN = 8;

export interface LoupeSampleResult {
  hex: string;
  isTransparent: boolean;
  alpha: number;
}

export interface CanvasPixelLoupeProps {
  mode: LoupeMode;
  cursor: LoupeCursorState;
  imageEl: HTMLImageElement | null;
  imageSrc?: string | null;
  stageWidth?: number;
  stageHeight?: number;
  sourceLabel?: string;
}

export function rgbToHexStr(r: number, g: number, b: number): string {
  const hex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`.toUpperCase();
}

export function computeLoupePosition(params: {
  stageX: number;
  stageY: number;
  stageWidth: number;
  stageHeight: number;
}): { left: number; top: number } {
  const { stageX, stageY, stageWidth, stageHeight } = params;
  let left = stageX + LOUPE_OFFSET;
  let top = stageY + LOUPE_OFFSET;

  if (stageWidth > 0) {
    if (left + LOUPE_CARD_WIDTH + LOUPE_EDGE_MARGIN > stageWidth) {
      left = stageX - LOUPE_OFFSET - LOUPE_CARD_WIDTH;
    }
    const maxLeft = Math.max(LOUPE_EDGE_MARGIN, stageWidth - LOUPE_CARD_WIDTH - LOUPE_EDGE_MARGIN);
    left = Math.max(LOUPE_EDGE_MARGIN, Math.min(maxLeft, left));
  }

  if (stageHeight > 0) {
    if (top + LOUPE_CARD_HEIGHT + LOUPE_EDGE_MARGIN > stageHeight) {
      top = stageY - LOUPE_OFFSET - LOUPE_CARD_HEIGHT;
    }
    const maxTop = Math.max(LOUPE_EDGE_MARGIN, stageHeight - LOUPE_CARD_HEIGHT - LOUPE_EDGE_MARGIN);
    top = Math.max(LOUPE_EDGE_MARGIN, Math.min(maxTop, top));
  }

  return { left: Math.round(left), top: Math.round(top) };
}

export function sampleLoupeCenterPixel(
  ctx: CanvasRenderingContext2D,
  gridCells: number
): LoupeSampleResult {
  const cellPx = LOUPE_PX / gridCells;
  const centerCell = Math.floor(gridCells / 2) * cellPx;
  const sampleX = Math.max(0, Math.min(LOUPE_PX - 1, Math.floor(centerCell + Math.floor(cellPx / 2))));
  const sampleY = Math.max(0, Math.min(LOUPE_PX - 1, Math.floor(centerCell + Math.floor(cellPx / 2))));
  try {
    const data = ctx.getImageData(sampleX, sampleY, 1, 1).data;
    if (data[3] === 0) {
      return { hex: '#000000', isTransparent: true, alpha: 0 };
    }
    return {
      hex: rgbToHexStr(data[0], data[1], data[2]),
      isTransparent: false,
      alpha: data[3],
    };
  } catch {
    return { hex: '#000000', isTransparent: false, alpha: 255 };
  }
}

function drawLoupeOverlays(ctx: CanvasRenderingContext2D, gridCells: number): void {
  const cellPx = LOUPE_PX / gridCells;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 1;
  for (let i = 1; i < gridCells; i += 1) {
    const p = Math.round(i * cellPx) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, LOUPE_PX);
    ctx.moveTo(0, p);
    ctx.lineTo(LOUPE_PX, p);
    ctx.stroke();
  }
  const centerCell = Math.floor(gridCells / 2) * cellPx;
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(centerCell, centerCell, cellPx, cellPx);
}

export function drawLoupeCanvas(params: {
  canvas: HTMLCanvasElement;
  imageEl: HTMLImageElement;
  imageX: number;
  imageY: number;
  scale: number;
}): LoupeSampleResult {
  const { canvas, imageEl, imageX, imageY, scale } = params;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { hex: '#000000', isTransparent: false, alpha: 255 };
  const gridCells = Math.max(7, Math.floor(LOUPE_PX / scale));
  const halfCells = Math.floor(gridCells / 2);
  const srcX = Math.floor(imageX) - halfCells;
  const srcY = Math.floor(imageY) - halfCells;

  ctx.clearRect(0, 0, LOUPE_PX, LOUPE_PX);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(imageEl, srcX, srcY, gridCells, gridCells, 0, 0, LOUPE_PX, LOUPE_PX);

  // Sample BEFORE drawing grid lines and center cyan highlight box
  const sample = sampleLoupeCenterPixel(ctx, gridCells);
  drawLoupeOverlays(ctx, gridCells);
  return sample;
}

export const CanvasPixelLoupe: React.FC<CanvasPixelLoupeProps> = ({
  mode,
  cursor,
  imageEl,
  imageSrc,
  stageWidth = 0,
  stageHeight = 0,
  sourceLabel,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [sample, setSample] = useState<LoupeSampleResult>({
    hex: '#000000',
    isTransparent: false,
    alpha: 255,
  });

  useEffect(() => {
    if (mode === 'off' || !cursor.visible || !imageEl || !canvasRef.current) return;
    if (!imageEl.complete || imageEl.naturalWidth === 0) return;
    const scale = mode === '16x' ? 16 : 8;
    const next = drawLoupeCanvas({
      canvas: canvasRef.current,
      imageEl,
      imageX: cursor.imageX,
      imageY: cursor.imageY,
      scale,
    });
    setSample(next);
  }, [mode, cursor.visible, cursor.imageX, cursor.imageY, imageEl, imageSrc]);

  if (mode === 'off' || !cursor.visible) return null;

  const pos = computeLoupePosition({
    stageX: cursor.stageX,
    stageY: cursor.stageY,
    stageWidth,
    stageHeight,
  });

  return (
    <div
      data-testid="canvas-pixel-loupe"
      aria-hidden="true"
      className="pointer-events-none absolute z-30 overflow-hidden rounded-xl border border-line bg-surface shadow-modal"
      style={{ left: pos.left, top: pos.top }}
    >
      <div className="relative">
        <canvas
          ref={canvasRef}
          width={LOUPE_PX}
          height={LOUPE_PX}
          className="upm-checkerboard-sm block"
        />
        {sourceLabel && (
          <span
            data-testid="canvas-loupe-source-tag"
            className="absolute left-1.5 top-1.5 rounded bg-slate-950/75 px-1.5 py-0.5 text-[9.5px] font-semibold leading-none text-white backdrop-blur-[1px]"
          >
            {sourceLabel}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line bg-surface/95 px-2 py-1 font-mono text-3xs text-ink">
        <span data-testid="canvas-loupe-color" className="inline-flex items-center gap-1">
          <span
            className={
              sample.isTransparent
                ? 'upm-checkerboard-sm h-2.5 w-2.5 rounded-sm border border-line'
                : 'h-2.5 w-2.5 rounded-sm border border-line'
            }
            style={sample.isTransparent ? undefined : { backgroundColor: sample.hex }}
          />
          {sample.isTransparent ? '透明' : sample.hex}
        </span>
        <span className="text-ink-subtle tabular-nums">
          {Math.floor(cursor.imageX)},{Math.floor(cursor.imageY)}
        </span>
      </div>
    </div>
  );
};
