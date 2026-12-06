import React, { useRef, useState } from 'react';
import {
  Columns2,
  Eye,
  Flame,
  Grid2x2,
  Maximize2,
  MoreHorizontal,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { cn } from '../../shared/utils';
import type { LoupeMode } from './useCanvasStageControls';

export interface CanvasFloatingToolbarProps {
  zoom: number;
  compact: boolean;
  ultraCompact?: boolean;
  loupeMode: LoupeMode;
  checkerboard: boolean;
  hasAfter: boolean;
  hasHeatmap: boolean;
  heatmapBusy?: boolean;
  sizeChanged?: boolean;
  splitEnabled: boolean;
  sideBySideEnabled?: boolean;
  heatmapEnabled: boolean;
  holdOriginal: boolean;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFit: () => void;
  onActualSize: () => void;
  onCycleLoupe: () => void;
  onToggleChecker: () => void;
  onToggleSplit: () => void;
  onToggleHeatmap: () => void;
  onHoldOriginal: (down: boolean) => void;
}

const OverflowToolsMenu: React.FC<{
  open: boolean;
  anchor: HTMLButtonElement | null;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  p: CanvasFloatingToolbarProps;
  onClose: () => void;
}> = ({ open, anchor, anchorRef, p, onClose }) => (
  <MoteAnchoredSurface
    open={open}
    anchor={anchor}
    ignoreOutsideRefs={[anchorRef]}
    onClose={onClose}
    side="top"
    align="end"
    sideOffset={6}
    role="menu"
    ariaLabel="更多画布工具"
    className="nm-animate-menu min-w-[140px] rounded-xl border border-line bg-surface p-1 shadow-popover"
  >
    <button
      type="button"
      role="menuitem"
      onClick={() => { p.onCycleLoupe(); onClose(); }}
      className={cn(
        'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-2xs transition',
        p.loupeMode !== 'off' ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
      )}
    >
      <span className="inline-flex items-center gap-1.5"><Search className="h-3.5 w-3.5" />像素放大镜</span>
      <span className="font-mono text-3xs">{p.loupeMode === 'off' ? '关' : p.loupeMode}</span>
    </button>
    <button
      type="button"
      role="menuitem"
      onClick={() => { p.onToggleChecker(); onClose(); }}
      className={cn(
        'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-2xs transition',
        p.checkerboard ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
      )}
    >
      <span className="inline-flex items-center gap-1.5"><Grid2x2 className="h-3.5 w-3.5" />棋盘格底纹</span>
      <span className="font-mono text-3xs">{p.checkerboard ? '开' : '关'}</span>
    </button>
    {p.hasAfter && p.hasHeatmap && !p.sizeChanged && (
      <button
        type="button"
        role="menuitem"
        onClick={() => { p.onToggleHeatmap(); onClose(); }}
        className={cn(
          'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-2xs transition',
          p.heatmapEnabled ? 'bg-danger/15 font-semibold text-danger' : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
        )}
      >
        <span className="inline-flex items-center gap-1.5"><Flame className="h-3.5 w-3.5" />差异热力图</span>
        <span className="font-mono text-3xs">{p.heatmapEnabled ? '开' : '关'}</span>
      </button>
    )}
  </MoteAnchoredSurface>
);

export const CanvasFloatingToolbar: React.FC<CanvasFloatingToolbarProps> = React.memo((p) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const foldSecondary = Boolean(p.ultraCompact);
  const compareLabel = p.sizeChanged ? '并排' : '分屏';
  const compareActive = p.sizeChanged
    ? Boolean(p.sideBySideEnabled)
    : p.splitEnabled && !p.heatmapEnabled;
  const secondaryActive = p.loupeMode !== 'off' || p.heatmapEnabled;

  return (
    <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 max-w-[96%] -translate-x-1/2">
      <div
        data-testid="canvas-floating-toolbar"
        data-compact={p.compact ? 'true' : 'false'}
        data-ultra-compact={foldSecondary ? 'true' : 'false'}
        className="pointer-events-auto flex flex-nowrap items-center gap-0.5 rounded-xl border border-line/90 bg-surface/95 px-1.5 py-1 shadow-popover"
      >
        <button type="button" onClick={p.onZoomOut} className="upm-icon-btn h-6 w-6 shrink-0" title="缩小" aria-label="缩小">
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <span className="min-w-[36px] shrink-0 whitespace-nowrap text-center font-mono text-2xs font-semibold tabular-nums text-ink">
          {Math.round(p.zoom * 100)}%
        </span>
        <button type="button" onClick={p.onZoomIn} className="upm-icon-btn h-6 w-6 shrink-0" title="放大" aria-label="放大">
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <div className="mx-0.5 h-3.5 w-px shrink-0 bg-line" />
        <button
          type="button"
          onClick={p.onFit}
          className="shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-2xs font-medium text-ink-muted transition hover:bg-surface-hover hover:text-ink"
          title="自适应窗口（双击画布）"
          aria-label="自适应窗口"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={p.onActualSize}
          className="shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-2xs font-medium text-ink-muted transition hover:bg-surface-hover hover:text-ink"
          title="实际像素 1:1"
          aria-label="实际像素 1:1"
        >
          1:1
        </button>

        {!foldSecondary && (
          <>
            <button
              type="button"
              onClick={p.onCycleLoupe}
              className={cn(
                'inline-flex shrink-0 whitespace-nowrap items-center gap-0.5 rounded-md px-1.5 py-0.5 text-2xs font-medium transition',
                p.loupeMode !== 'off'
                  ? 'bg-accent-soft text-accent-ink'
                  : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
              )}
              title="切换 8× / 16× 像素放大镜"
              aria-label="放大镜"
            >
              <Search className="h-3 w-3 shrink-0" />
              {!p.compact && <span>{p.loupeMode === 'off' ? '放大镜' : p.loupeMode}</span>}
            </button>
            <button
              type="button"
              onClick={p.onToggleChecker}
              className={cn('upm-icon-btn h-6 w-6 shrink-0', p.checkerboard && 'bg-accent-soft text-accent-ink')}
              title="切换透明棋盘格底纹"
              aria-label="切换透明棋盘格底纹"
            >
              <Grid2x2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}

        {p.hasAfter && (
          <>
            <div className="mx-0.5 h-3.5 w-px shrink-0 bg-line" />
            <button
              type="button"
              onClick={p.onToggleSplit}
              className={cn(
                'inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs font-medium transition',
                compareActive
                  ? 'bg-accent-soft text-accent-ink'
                  : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
              )}
              title={p.sizeChanged ? '并排对照原图与新尺寸结果' : '卷帘分屏对比'}
              aria-label={compareLabel}
            >
              <Columns2 className="h-3 w-3 shrink-0" />
              {!p.compact && <span>{compareLabel}</span>}
            </button>
            {!foldSecondary && p.hasHeatmap && !p.sizeChanged && (
              <button
                type="button"
                onClick={p.onToggleHeatmap}
                className={cn(
                  'inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs font-medium transition',
                  p.heatmapEnabled
                    ? 'bg-danger/15 text-danger'
                    : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
                )}
                title="查看像素差异热力图"
                aria-label="热力图"
              >
                <Flame className={cn('h-3 w-3 shrink-0', p.heatmapBusy && 'animate-pulse')} />
                {!p.compact && <span>{p.heatmapBusy ? '生成中…' : '热力图'}</span>}
              </button>
            )}
            <button
              type="button"
              onPointerDown={() => p.onHoldOriginal(true)}
              onPointerUp={() => p.onHoldOriginal(false)}
              onPointerLeave={() => p.onHoldOriginal(false)}
              onPointerCancel={() => p.onHoldOriginal(false)}
              className={cn(
                'inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs font-medium transition',
                p.holdOriginal
                  ? 'bg-accent text-accent-contrast'
                  : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
              )}
              title="按住查看原图 (\)"
              aria-label="原图"
            >
              <Eye className="h-3 w-3 shrink-0" />
              {!p.compact && <span>原图</span>}
            </button>
          </>
        )}

        {foldSecondary && (
          <button
            ref={moreBtnRef}
            type="button"
            aria-label="更多画布工具"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((v) => !v)}
            className={cn(
              'upm-icon-btn relative h-6 w-6 shrink-0',
              (moreOpen || secondaryActive) && 'bg-accent-soft text-accent-ink'
            )}
            title="更多画布工具（放大镜/棋盘格/热力图）"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
            {secondaryActive && (
              <span aria-hidden="true" className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-accent" />
            )}
          </button>
        )}
      </div>

      {foldSecondary && (
        <OverflowToolsMenu
          open={moreOpen}
          anchor={moreBtnRef.current}
          anchorRef={moreBtnRef}
          p={p}
          onClose={() => setMoreOpen(false)}
        />
      )}
    </div>
  );
});
