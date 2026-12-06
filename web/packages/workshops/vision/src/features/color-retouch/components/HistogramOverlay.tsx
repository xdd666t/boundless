import React from 'react';
import { BarChart3, ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { RgbHistogramData } from '../../../shared/webgl';

export interface HistogramOverlayProps {
  histogram: RgbHistogramData | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

const CLIPPING_THRESHOLD = 0.015;

function buildHistogramPath(bins: Uint32Array, maxCount: number): string {
  const denom = Math.max(1, maxCount);
  const pts: string[] = ['M 0 64'];
  for (let i = 0; i < 256; i += 2) {
    const avg = (bins[i] + bins[i + 1]) * 0.5;
    const h = Math.min(64, (avg / denom) * 62);
    pts.push(`L ${i} ${(64 - h).toFixed(1)}`);
  }
  pts.push('L 255 64 Z');
  return pts.join(' ');
}

function computeClippingSentinels(histogram: RgbHistogramData | null) {
  if (!histogram || histogram.pixelCount <= 0) {
    return { shadowRatio: 0, highlightRatio: 0, shadowClipped: false, highlightClipped: false };
  }
  const shadowRatio = histogram.luma[0] / histogram.pixelCount;
  const highlightRatio = histogram.luma[255] / histogram.pixelCount;
  return {
    shadowRatio,
    highlightRatio,
    shadowClipped: shadowRatio > CLIPPING_THRESHOLD,
    highlightClipped: highlightRatio > CLIPPING_THRESHOLD,
  };
}

export const HistogramOverlay: React.FC<HistogramOverlayProps> = ({
  histogram,
  collapsed,
  onToggleCollapse,
}) => {
  const { shadowRatio, highlightRatio, shadowClipped, highlightClipped } =
    computeClippingSentinels(histogram);

  const shadowTitle = shadowClipped
    ? `暗部偏黑：${(shadowRatio * 100).toFixed(1)}% 像素处于纯黑临界`
    : '暗部正常';
  const highlightTitle = highlightClipped
    ? `高光过曝：${(highlightRatio * 100).toFixed(1)}% 像素处于纯白临界`
    : '高光正常';

  const sentinels = (
    <span className="flex items-center gap-1">
      <span
        title={shadowTitle}
        aria-label={shadowTitle}
        data-testid="histogram-shadow-sentinel"
        data-clipped={shadowClipped ? 'true' : 'false'}
        className={cn(
          'h-2 w-2 rounded-full transition',
          shadowClipped ? 'bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.85)]' : 'bg-ink-subtle/30'
        )}
      />
      <span
        title={highlightTitle}
        aria-label={highlightTitle}
        data-testid="histogram-highlight-sentinel"
        data-clipped={highlightClipped ? 'true' : 'false'}
        className={cn(
          'h-2 w-2 rounded-full transition',
          highlightClipped ? 'bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.85)]' : 'bg-ink-subtle/30'
        )}
      />
    </span>
  );

  if (collapsed) {
    return (
      <div className="pointer-events-auto absolute right-3 top-3 z-20">
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={false}
          data-testid="histogram-toggle"
          title="展开 RGB 实时直方图（蓝点：暗部偏黑 · 红点：高光过曝）"
          className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line/85 bg-surface/[0.96] px-2.5 py-1 text-2xs font-medium text-ink shadow-soft transition-colors hover:border-accent/60 hover:bg-surface"
        >
          <BarChart3 className="h-3.5 w-3.5 text-accent-ink" />
          <span>直方图</span>
          {sentinels}
          <ChevronDown className="h-3 w-3 text-ink-subtle" />
        </button>
      </div>
    );
  }

  return (
    <div className="pointer-events-auto absolute right-3 top-3 z-20 w-[208px] overflow-hidden rounded-xl border border-line/85 bg-surface/[0.96] shadow-popover">
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={true}
        data-testid="histogram-toggle"
        className="flex w-full items-center justify-between px-2.5 py-1.5 text-2xs font-semibold text-ink transition hover:bg-surface-hover/70"
      >
        <span className="flex items-center gap-1.5">
          <BarChart3 className="h-3.5 w-3.5 text-accent-ink" />
          直方图
          {sentinels}
        </span>
        <ChevronUp className="h-3.5 w-3.5 text-ink-subtle" />
      </button>

      {histogram && (
        <div className="border-t border-line/70 px-2 pb-2 pt-1.5">
          <svg
            viewBox="0 0 256 64"
            preserveAspectRatio="none"
            className="h-[64px] w-full rounded-md bg-slate-900/90"
            role="img"
            aria-label="RGB 亮度直方图"
          >
            <path d={buildHistogramPath(histogram.luma, histogram.displayMaxCount)} fill="rgba(226,232,240,0.28)" />
            <path d={buildHistogramPath(histogram.r, histogram.displayMaxCount)} fill="rgba(248,113,113,0.42)" />
            <path d={buildHistogramPath(histogram.g, histogram.displayMaxCount)} fill="rgba(74,222,128,0.40)" />
            <path d={buildHistogramPath(histogram.b, histogram.displayMaxCount)} fill="rgba(96,165,250,0.42)" />
          </svg>
          <div className="mt-1 flex justify-between font-mono text-3xs text-ink-subtle">
            <span className={shadowClipped ? 'font-semibold text-sky-400' : undefined}>
              {shadowClipped ? '暗部偏黑' : '暗部 0'}
            </span>
            <span>中间调</span>
            <span className={highlightClipped ? 'font-semibold text-rose-400' : undefined}>
              {highlightClipped ? '高光过曝' : '高光 255'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
