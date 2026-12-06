import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Eye,
  FlaskConical,
  Loader2,
  Play,
  X,
} from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { cn, formatBytes, formatDimensions, formatPercentDelta } from '../../../shared/utils';
import type { PipelineItemResult } from '../types';

export interface PipelineDryRunCardProps {
  sampleAsset: ImageAsset | null;
  sampleIndex: number;
  totalSamples: number;
  dryRunResult: PipelineItemResult | null;
  dryRunning: boolean;
  batchRunning: boolean;
  canRun: boolean;
  targetCount: number;
  collapsed?: boolean;
  onExpand?: () => void;
  onSelectSampleDelta: (delta: -1 | 1) => void;
  onRunDryRun: () => void;
  onRunBatch: () => void;
  onDismissResult?: () => void;
}

function useSpaceHoldOriginal(enabled: boolean): boolean {
  const [holding, setHolding] = useState(false);

  useEffect(() => {
    if (!enabled) { setHolding(false); return; }
    const isEditable = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    const onDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditable(e.target) || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      setHolding(true);
    };
    const onUp = (e: KeyboardEvent) => { if (e.code === 'Space') setHolding(false); };
    const onBlur = () => setHolding(false);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [enabled]);

  return holding;
}

const DryRunCompareViewport: React.FC<{
  result: PipelineItemResult;
  holdOriginal: boolean;
  splitMode: boolean;
  splitPct: number;
  onChangeSplit: (pct: number) => void;
}> = ({ result, holdOriginal, splitMode, splitPct, onChangeSplit }) => {
  const sameAspect =
    result.originalWidth > 0 &&
    result.originalHeight > 0 &&
    Math.abs(result.originalWidth / result.originalHeight - result.outputWidth / Math.max(1, result.outputHeight)) < 0.03;
  const useSplit = splitMode && !holdOriginal && sameAspect;

  return (
    <div className="upm-checkerboard relative flex h-[230px] w-full items-center justify-center overflow-hidden rounded-xl border border-line/80 select-none">
      {useSplit ? (
        <div className="relative flex h-full w-full items-center justify-center p-3">
          <div className="relative flex h-full w-full items-center justify-center">
            <img
              src={result.outputBlobUrl || result.originalUrl}
              alt="试跑结果"
              draggable={false}
              className="max-h-full max-w-full rounded object-contain shadow-soft"
            />
            <div
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
              style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
            >
              <img
                src={result.originalUrl}
                alt="原图"
                draggable={false}
                className="max-h-full max-w-full rounded object-contain"
              />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 w-[2px] bg-white shadow"
              style={{ left: `${splitPct}%` }}
            />
          </div>
          <input
            type="range"
            aria-label="试跑卷帘对比滑杆"
            min={5}
            max={95}
            value={splitPct}
            onChange={(e) => onChangeSplit(Number(e.target.value))}
            className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
          />
          <span className="pointer-events-none absolute left-2.5 top-2 rounded bg-slate-950/70 px-1.5 py-0.5 text-3xs font-semibold text-white">原图</span>
          <span className="pointer-events-none absolute right-2.5 top-2 rounded bg-accent/90 px-1.5 py-0.5 text-3xs font-semibold text-accent-contrast">试跑结果</span>
        </div>
      ) : (
        <div className="relative flex h-full w-full items-center justify-center p-3">
          <img
            src={holdOriginal ? result.originalUrl : result.outputBlobUrl || result.originalUrl}
            alt={holdOriginal ? '原图' : '试跑结果'}
            draggable={false}
            className="max-h-full max-w-full rounded object-contain shadow-soft"
          />
          <span className={cn('pointer-events-none absolute left-2.5 top-2 rounded px-1.5 py-0.5 text-3xs font-semibold', holdOriginal ? 'bg-slate-950/75 text-white' : 'bg-accent/90 text-accent-contrast')}>
            {holdOriginal ? '正在查看：原图' : '试跑结果（按住 Space 瞬看原图）'}
          </span>
        </div>
      )}
    </div>
  );
};

const CollapsedDryRunStrip: React.FC<{
  sampleAsset: ImageAsset;
  result: PipelineItemResult | null;
  onExpand: () => void;
}> = ({ sampleAsset, result, onExpand }) => (
  <section
    data-testid="pipeline-dry-run-collapsed"
    className="flex h-9 shrink-0 items-center justify-between gap-2 rounded-xl border border-line bg-surface/80 px-3 text-2xs shadow-soft"
  >
    <div className="flex min-w-0 items-center gap-2">
      <FlaskConical className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
      <span className="shrink-0 font-semibold text-ink">单图试跑对比</span>
      <span className="truncate font-mono text-3xs text-ink-subtle tabular-nums">
        {result
          ? `${result.outputName} · ${formatDimensions(result.outputWidth, result.outputHeight)} · ${formatBytes(result.originalSize)} → ${formatBytes(result.outputSize)}`
          : `${sampleAsset.name} · ${formatDimensions(sampleAsset.width, sampleAsset.height)}`}
      </span>
    </div>
    <button
      type="button"
      onClick={onExpand}
      className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-line bg-canvas px-2 text-3xs font-medium text-ink-muted transition hover:border-accent/50 hover:text-ink"
    >
      <ChevronDown className="h-3 w-3" />
      展开试跑对比
    </button>
  </section>
);

export const PipelineDryRunCard: React.FC<PipelineDryRunCardProps> = (p) => {
  const [pointerHold, setPointerHold] = useState(false);
  const [splitMode, setSplitMode] = useState(true);
  const [splitPct, setSplitPct] = useState(50);
  const spaceHold = useSpaceHoldOriginal(Boolean(p.dryRunResult) && !p.collapsed);
  const holdOriginal = pointerHold || spaceHold;

  if (!p.sampleAsset) return null;

  if (p.collapsed && p.onExpand) {
    return (
      <CollapsedDryRunStrip
        sampleAsset={p.sampleAsset}
        result={p.dryRunResult}
        onExpand={p.onExpand}
      />
    );
  }

  const res = p.dryRunResult;
  const grew = Boolean(res && res.outputSize > res.originalSize);
  const shrank = Boolean(res && res.outputSize < res.originalSize);

  return (
    <section
      data-testid="pipeline-dry-run-card"
      className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface/80 p-3.5 shadow-soft"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <FlaskConical className="h-4 w-4 shrink-0 text-accent-ink" />
          <span className="shrink-0 whitespace-nowrap text-xs font-bold text-ink">单图试跑预览</span>
          {p.totalSamples > 1 && (
            <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-line bg-canvas px-1 py-0.5">
              <button
                type="button"
                aria-label="上一张样本图"
                onClick={() => p.onSelectSampleDelta(-1)}
                className="flex h-5 w-5 items-center justify-center rounded text-ink-muted hover:bg-surface-hover hover:text-ink"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-1 font-mono text-3xs tabular-nums text-ink-muted">
                {p.sampleIndex + 1}/{p.totalSamples}
              </span>
              <button
                type="button"
                aria-label="下一张样本图"
                onClick={() => p.onSelectSampleDelta(1)}
                className="flex h-5 w-5 items-center justify-center rounded text-ink-muted hover:bg-surface-hover hover:text-ink"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <span className="min-w-0 truncate text-2xs text-ink-subtle" title={p.sampleAsset.name}>
            {p.sampleAsset.name}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {res && (
            <>
              <button
                type="button"
                onPointerDown={() => setPointerHold(true)}
                onPointerUp={() => setPointerHold(false)}
                onPointerLeave={() => setPointerHold(false)}
                onBlur={() => setPointerHold(false)}
                className={cn(
                  'upm-btn-secondary whitespace-nowrap px-2 py-1 text-3xs',
                  holdOriginal && 'border-accent bg-accent-soft text-accent-ink'
                )}
              >
                <Eye className="h-3 w-3" />
                按住看原图
              </button>
              <button
                type="button"
                onClick={() => setSplitMode((v) => !v)}
                className={cn(
                  'upm-btn-secondary whitespace-nowrap px-2 py-1 text-3xs',
                  splitMode && 'border-accent bg-accent-soft text-accent-ink'
                )}
              >
                <Columns2 className="h-3 w-3" />
                {splitMode ? '卷帘对比' : '仅看结果'}
              </button>
            </>
          )}
          <button
            type="button"
            disabled={!p.canRun || p.dryRunning || p.batchRunning}
            onClick={p.onRunDryRun}
            className="upm-btn-secondary whitespace-nowrap px-2.5 py-1 text-2xs"
          >
            {p.dryRunning ? <Loader2 className="h-3 w-3 animate-spin" /> : <FlaskConical className="h-3 w-3" />}
            {p.dryRunning ? '试跑中...' : res ? '重新试跑' : '试跑当前图'}
          </button>
          {res && p.onDismissResult && (
            <button
              type="button"
              onClick={p.onDismissResult}
              aria-label="收起试跑预览"
              className="upm-icon-btn h-6 w-6"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {res ? (
        <>
          <DryRunCompareViewport
            result={res}
            holdOriginal={holdOriginal}
            splitMode={splitMode}
            splitPct={splitPct}
            onChangeSplit={setSplitPct}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/80 bg-sidebar/55 px-3 py-2 text-2xs">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 font-mono text-3xs tabular-nums">
              <span className="truncate text-accent-ink" title={res.outputName}>
                产出：{res.outputName}
              </span>
              <span className="text-ink-muted">
                {formatDimensions(res.originalWidth, res.originalHeight)} → {formatDimensions(res.outputWidth, res.outputHeight)}
              </span>
              <span>
                <span className="text-ink">{formatBytes(res.originalSize)} → {formatBytes(res.outputSize)}</span>{' '}
                <span className={cn('font-semibold', shrank ? 'text-success' : grew ? 'text-warning' : 'text-ink-subtle')}>
                  ({formatPercentDelta(res.originalSize, res.outputSize)})
                </span>
              </span>
            </div>
            <button
              type="button"
              disabled={!p.canRun || p.batchRunning}
              onClick={p.onRunBatch}
              className="upm-btn-primary shrink-0 px-2.5 py-1 text-2xs"
            >
              <Play className="h-3 w-3" />
              满意，并发跑全队列 ({p.targetCount} 张)
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-line/90 bg-sidebar/35 px-3.5 py-2.5 text-2xs text-ink-subtle">
          <span>
            先对单张样本图快速试跑（不会改动原队列），确认尺寸、画质与命名满意后再并发批处理全队列。
          </span>
          <span className="font-mono text-3xs tabular-nums text-ink-muted">
            原图 {formatDimensions(p.sampleAsset.width, p.sampleAsset.height)} · {formatBytes(p.sampleAsset.originalSize)}
          </span>
        </div>
      )}
    </section>
  );
};
