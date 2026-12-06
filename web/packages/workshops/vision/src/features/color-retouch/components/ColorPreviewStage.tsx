import React from 'react';
import { Columns2, Eye, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { ColorAdjustments } from '../../../shared/webgl';
import { useColorStageController } from '../hooks/useColorStageController';
import { HistogramOverlay } from './HistogramOverlay';

export interface ColorPreviewStageProps {
  originalUrl: string;
  previewImageData: ImageData | null;
  thumbImageData: ImageData | null;
  adjustments: ColorAdjustments;
  width: number;
  height: number;
  initialHistCollapsed?: boolean;
  onRememberHistCollapsed?: (collapsed: boolean) => void;
  onEngineModeChange?: (mode: 'webgl2' | 'canvas2d') => void;
}

export const ColorPreviewStage: React.FC<ColorPreviewStageProps> = ({
  originalUrl,
  previewImageData,
  thumbImageData,
  adjustments,
  width,
  height,
  initialHistCollapsed,
  onRememberHistCollapsed,
  onEngineModeChange,
}) => {
  const c = useColorStageController({
    originalUrl,
    previewImageData,
    thumbImageData,
    adjustments,
    width,
    height,
    initialHistCollapsed,
    onRememberHistCollapsed,
    onEngineModeChange,
  });

  const displayW = Math.max(1, Math.round(c.effectiveW * c.transform.zoom));
  const displayH = Math.max(1, Math.round(c.effectiveH * c.transform.zoom));
  const splitPx = Math.round((c.splitPercent / 100) * displayW);
  const restPx = Math.max(0, displayW - splitPx);
  const zoomPct = Math.round(c.transform.zoom * 100);

  return (
    <div
      ref={c.stageRef}
      onPointerDown={c.onStagePointerDown}
      onPointerMove={c.onStagePointerMove}
      onPointerUp={c.endPan}
      onPointerCancel={c.endPan}
      onDoubleClick={c.fitToStage}
      className={cn(
        'upm-checkerboard relative flex min-h-0 flex-1 select-none items-center justify-center overflow-hidden p-5',
        c.isPanning ? 'cursor-grabbing' : 'cursor-grab'
      )}
    >
      <HistogramOverlay
        histogram={c.histogram}
        collapsed={c.histCollapsed}
        onToggleCollapse={c.toggleHistCollapsed}
      />

      {/* Media container strictly matches canvas pixel bounds so split handle is 0px aligned */}
      <div
        ref={c.mediaBoxRef}
        data-testid="color-media-box"
        style={{
          width: displayW,
          height: displayH,
          transform: `translate(${Math.round(c.transform.panX)}px, ${Math.round(c.transform.panY)}px)`,
        }}
        className="relative shrink-0"
      >
        <canvas
          ref={c.canvasRef}
          style={
            c.splitMode && !c.holdingOriginal
              ? { clipPath: `inset(0 0 0 ${splitPx}px)` }
              : undefined
          }
          className={cn(
            'block h-full w-full rounded-md shadow-soft',
            c.holdingOriginal && 'opacity-0'
          )}
        />

        {(c.holdingOriginal || c.splitMode) && (
          <img
            ref={c.origImgRef}
            src={originalUrl}
            alt="原图对比"
            draggable={false}
            style={
              c.splitMode && !c.holdingOriginal
                ? { clipPath: `inset(0 ${restPx}px 0 0)` }
                : undefined
            }
            className="pointer-events-none absolute inset-0 h-full w-full rounded-md"
          />
        )}

        {c.splitMode && !c.holdingOriginal && (
          <div
            ref={c.splitDividerRef}
            style={{ transform: `translate3d(${splitPx}px, 0, 0)` }}
            className="pointer-events-none absolute inset-0 z-20"
          >
            <div
              ref={c.splitHandleRef}
              role="slider"
              data-testid="color-split-handle"
              aria-label="调色卷帘对比滑块"
              aria-valuemin={2}
              aria-valuemax={98}
              aria-valuenow={Math.round(c.splitPercent)}
              tabIndex={0}
              onPointerDown={c.onSplitPointerDown}
              onKeyDown={c.onSplitKeyDown}
              className="pointer-events-auto absolute inset-y-0 left-0 -ml-3 flex w-6 touch-none cursor-ew-resize items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <div className="h-full w-[2px] bg-white shadow-[0_0_6px_rgba(0,0,0,0.65)]" />
              <div className="absolute flex h-7 w-7 items-center justify-center rounded-full border border-white/85 bg-accent text-accent-contrast shadow-popover">
                <Columns2 className="h-3.5 w-3.5" />
              </div>
            </div>
          </div>
        )}
      </div>

      {c.holdingOriginal && (
        <div
          data-testid="color-original-badge"
          className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-full bg-slate-900/85 px-3 py-1 text-2xs font-semibold text-white shadow-soft"
        >
          原图预览（松开恢复调色）
        </div>
      )}

      {/* Floating bottom toolbar: Hold Original + Split + Zoom Controls */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 flex-nowrap items-center gap-1 whitespace-nowrap rounded-full border border-line/90 bg-surface/[0.96] px-2 py-1 shadow-popover"
      >
        <button
          type="button"
          onPointerDown={() => c.setBtnHolding(true)}
          onPointerUp={() => c.setBtnHolding(false)}
          onPointerLeave={() => c.setBtnHolding(false)}
          onPointerCancel={() => c.setBtnHolding(false)}
          className={cn(
            'flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-2xs font-medium transition',
            c.holdingOriginal
              ? 'bg-accent text-accent-contrast'
              : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
          )}
          title="按住按钮或按住 Space / \ 键瞬切原图"
        >
          <Eye className="h-3.5 w-3.5" />
          看原图
        </button>
        <button
          type="button"
          onClick={() => c.setSplitMode((v) => !v)}
          className={cn(
            'flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-2xs font-medium transition',
            c.splitMode
              ? 'bg-accent-soft font-semibold text-accent-ink'
              : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
          )}
        >
          <Columns2 className="h-3.5 w-3.5" />
          卷帘
        </button>

        <div className="h-3.5 w-[1px] shrink-0 bg-line" />

        <button
          type="button"
          onClick={() => c.stepZoom(1 / 1.25)}
          aria-label="缩小画布"
          title="缩小"
          className="upm-icon-btn h-6 w-6 rounded-full"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <span className="min-w-[38px] text-center font-mono text-2xs font-medium tabular-nums text-ink-muted">
          {zoomPct}%
        </span>
        <button
          type="button"
          onClick={() => c.stepZoom(1.25)}
          aria-label="放大画布"
          title="放大"
          className="upm-icon-btn h-6 w-6 rounded-full"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={c.setActualSize}
          title="1:1 原始像素"
          className="rounded-full px-2 py-0.5 font-mono text-2xs font-medium text-ink-muted transition hover:bg-surface-hover hover:text-ink"
        >
          1:1
        </button>
        <button
          type="button"
          onClick={c.fitToStage}
          title="自适应画布"
          aria-label="自适应画布"
          className="upm-icon-btn h-6 w-6 rounded-full"
        >
          <Maximize2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
};
