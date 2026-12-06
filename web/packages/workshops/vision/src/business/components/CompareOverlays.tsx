import React from 'react';
import { Columns2 } from 'lucide-react';
import { cn, formatDimensions } from '../../shared/utils';

export interface CompareOverlaysProps {
  showSplit: boolean;
  splitPercent: number;
  dividerTransform: string;
  dividerRef?: React.RefObject<HTMLDivElement | null>;
  sliderRef?: React.RefObject<HTMLDivElement | null>;
  beforeLabel: string;
  afterLabel: string;
  showHeatmap: boolean;
  diffRatio?: number;
  sizeChanged: boolean;
  showSideBySide: boolean;
  holdOriginal: boolean;
  beforeWidth: number;
  beforeHeight: number;
  afterWidth: number;
  afterHeight: number;
  onSplitPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onSplitKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
}

function formatBadgeLabel(label: string, width: number, height: number): string {
  const dims = formatDimensions(width, height);
  return label.includes(dims) ? label : `${label} · ${dims}`;
}

export const CompareOverlays: React.FC<CompareOverlaysProps> = (p) => (
  <>
    {p.sizeChanged && !p.showSideBySide && (
      <span
        data-testid="canvas-dimension-badge"
        className={cn(
          'pointer-events-none absolute left-3 top-3 z-20 rounded-md px-2 py-0.5 font-mono text-2xs font-medium',
          p.holdOriginal ? 'bg-slate-900/85 text-white' : 'bg-accent/92 text-accent-contrast'
        )}
      >
        {p.holdOriginal
          ? formatBadgeLabel(p.beforeLabel, p.beforeWidth, p.beforeHeight)
          : formatBadgeLabel(p.afterLabel, p.afterWidth, p.afterHeight)}
      </span>
    )}

    {p.showHeatmap && (
      <div
        data-testid="canvas-heatmap-legend"
        className="pointer-events-none absolute left-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-lg bg-slate-950/85 px-2.5 py-1 text-2xs font-medium text-white"
      >
        <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
        <span className="h-2 w-2 rounded-full bg-fuchsia-400" aria-hidden="true" />
        <span>红/紫高亮为像素差异区</span>
        {p.diffRatio !== undefined && (
          <span className="font-mono text-rose-200 tabular-nums">
            · 差异 {(p.diffRatio * 100).toFixed(2)}%
          </span>
        )}
      </div>
    )}

    {p.showSplit && (
      <>
        <div
          ref={p.dividerRef}
          style={{ transform: p.dividerTransform }}
          className="pointer-events-none absolute inset-0 z-20"
        >
          <div
            ref={p.sliderRef}
            role="slider"
            tabIndex={0}
            aria-label="拖动或按左右方向键调整对比分割线"
            aria-valuemin={2}
            aria-valuemax={98}
            aria-valuenow={Math.round(p.splitPercent)}
            onPointerDown={p.onSplitPointerDown}
            onKeyDown={p.onSplitKeyDown}
            className="group pointer-events-auto absolute bottom-0 left-0 top-0 -ml-3 flex w-6 touch-none cursor-ew-resize items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="h-full w-[2px] bg-accent shadow-soft" />
            <span className="absolute flex h-7 w-7 items-center justify-center rounded-full border border-canvas/85 bg-accent text-accent-contrast shadow-popover transition-transform group-hover:scale-110">
              <Columns2 className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>
        <span className="pointer-events-none absolute left-3 top-3 z-20 rounded-md bg-slate-900/80 px-2 py-0.5 text-2xs font-medium text-white">
          {p.beforeLabel}
        </span>
        <span className="pointer-events-none absolute right-3 top-3 z-20 rounded-md bg-accent/90 px-2 py-0.5 text-2xs font-medium text-accent-contrast">
          {p.afterLabel}
        </span>
      </>
    )}
  </>
);
