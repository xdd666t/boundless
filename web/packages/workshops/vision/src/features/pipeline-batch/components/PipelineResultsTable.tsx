import React from 'react';
import { CheckCircle2, Clock, Eye, Loader2, StopCircle, Workflow, XCircle } from 'lucide-react';
import { cn, formatBytes, formatDimensions, formatDurationMs, formatPercentDelta } from '../../../shared/utils';
import type { PipelineItemResult } from '../types';

export interface PipelineResultsTableProps {
  results: PipelineItemResult[];
  running: boolean;
  completedCount: number;
  totalCount: number;
  onCancel: () => void;
  onInspectResult?: (item: PipelineItemResult) => void;
}

export const PipelineResultsTable: React.FC<PipelineResultsTableProps> = ({
  results,
  running,
  completedCount,
  totalCount,
  onCancel,
  onInspectResult,
}) => {
  const doneList = results.filter((r) => r.status === 'done');
  const origTotal = doneList.reduce((acc, r) => acc + r.originalSize, 0);
  const outTotal = doneList.reduce((acc, r) => acc + r.outputSize, 0);
  const totalGrew = outTotal > origTotal;
  const totalShrank = outTotal < origTotal;
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {running && (
        <div className="mb-3 flex items-center gap-3 rounded-xl border border-accent/40 bg-accent-soft/50 px-3.5 py-2.5">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent-ink" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex justify-between text-2xs font-semibold text-ink">
              <span>并发批处理执行中...</span>
              <span className="font-mono tabular-nums">{completedCount} / {totalCount} ({pct}%)</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface">
              <div className="h-full rounded-full bg-accent transition-all duration-200" style={{ width: `${pct}%` }} />
            </div>
          </div>
          <button type="button" onClick={onCancel} className="upm-btn-secondary shrink-0 px-2.5 py-1 text-2xs text-danger">
            <StopCircle className="h-3.5 w-3.5" />
            取消
          </button>
        </div>
      )}

      {doneList.length > 0 && !running && (
        <div
          data-testid="pipeline-summary-banner"
          className={cn(
            'mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs',
            totalGrew
              ? 'border-warning/40 bg-warning/10'
              : 'border-emerald-500/30 bg-emerald-500/10'
          )}
        >
          <span className={cn('font-semibold', totalGrew ? 'text-warning' : 'text-emerald-700 dark:text-emerald-300')}>
            批处理完成：成功 {doneList.length} / {results.length} 张
            <span className="ml-2 text-3xs font-normal text-ink-subtle">点击任意已完成行查看全尺寸对比</span>
          </span>
          <span className="font-mono tabular-nums text-ink">
            总计 {formatBytes(origTotal)} → <strong>{formatBytes(outTotal)}</strong>{' '}
            <span
              className={cn(
                'font-semibold',
                totalShrank ? 'text-success' : totalGrew ? 'text-warning' : 'text-ink-muted'
              )}
            >
              ({formatPercentDelta(origTotal, outTotal)})
            </span>
          </span>
        </div>
      )}

      {results.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-line/90 bg-sidebar/30 p-6 text-center">
          <Workflow className="mb-2 h-7 w-7 text-accent-ink/80" />
          <div className="text-xs font-bold text-ink">批处理流水线就绪</div>
          <p className="mt-1 max-w-[380px] text-2xs leading-relaxed text-ink-subtle">
            在右侧自由编排步骤或套用大师配方，可先点击上方「试跑当前图」预览单张效果，满意后再一键并发批处理全队列。
          </p>
        </div>
      ) : (
        <div
          data-testid="pipeline-results-table-wrap"
          className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden rounded-xl border border-line bg-surface/75"
        >
          <table className="w-full table-fixed border-collapse text-left text-2xs">
            <thead className="sticky top-0 z-10 border-b border-line bg-sidebar/95 text-3xs font-semibold text-ink-muted backdrop-blur-sm">
              <tr>
                <th className="w-[42%] px-2.5 py-2">图片（原名 → 新名）</th>
                <th className="w-[20%] px-2 py-2">分辨率</th>
                <th className="w-[22%] px-2 py-2">体积变化</th>
                <th className="w-[16%] px-2.5 py-2 text-right">状态 / 耗时</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {results.map((r) => {
                const clickable = r.status === 'done' && Boolean(onInspectResult);
                const shrank = r.status === 'done' && r.outputSize < r.originalSize;
                const grew = r.status === 'done' && r.outputSize > r.originalSize;
                return (
                  <React.Fragment key={r.assetId}>
                    <tr
                      onClick={clickable ? () => onInspectResult?.(r) : undefined}
                      onKeyDown={
                        clickable
                          ? (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onInspectResult?.(r);
                              }
                            }
                          : undefined
                      }
                      tabIndex={clickable ? 0 : undefined}
                      aria-label={clickable ? `查看 ${r.assetName} 全尺寸对比` : undefined}
                      className={cn(
                        'transition hover:bg-surface-hover/55',
                        clickable && 'cursor-pointer focus:outline-none focus-visible:bg-accent-soft/60'
                      )}
                    >
                      <td className="max-w-0 px-2.5 py-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="upm-checkerboard-sm relative h-8 w-8 shrink-0 overflow-hidden rounded border border-line/70">
                            {(r.outputBlobUrl || r.originalUrl) && (
                              <img src={r.outputBlobUrl || r.originalUrl} alt={r.assetName} className="h-full w-full object-cover" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-ink" title={r.assetName}>{r.assetName}</div>
                            <div className="truncate font-mono text-3xs text-accent-ink" title={r.outputName}>
                              → {r.outputName}
                            </div>
                          </div>
                          {clickable && <Eye className="h-3.5 w-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />}
                        </div>
                      </td>

                      <td className="max-w-0 px-2 py-2 font-mono text-3xs tabular-nums text-ink-muted">
                        <div className="truncate" title={`${formatDimensions(r.originalWidth, r.originalHeight)} → ${formatDimensions(r.outputWidth, r.outputHeight)}`}>
                          {formatDimensions(r.originalWidth, r.originalHeight)}
                        </div>
                        <div className="truncate text-ink">
                          → {formatDimensions(r.outputWidth, r.outputHeight)}
                        </div>
                      </td>

                      <td className="max-w-0 px-2 py-2 font-mono text-3xs tabular-nums">
                        {r.status === 'done' ? (
                          <div className="min-w-0">
                            <div className="truncate text-ink">
                              {formatBytes(r.originalSize)} → {formatBytes(r.outputSize)}
                            </div>
                            <div className={cn('truncate font-semibold', shrank ? 'text-success' : grew ? 'text-warning' : 'text-ink-subtle')}>
                              {formatPercentDelta(r.originalSize, r.outputSize)}
                            </div>
                          </div>
                        ) : (
                          <span className="truncate text-ink-subtle">{formatBytes(r.originalSize)}</span>
                        )}
                      </td>

                      <td className="max-w-0 px-2.5 py-2 text-right">
                        <div className="flex flex-col items-end gap-0.5">
                          {r.status === 'done' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-1.5 py-0.5 text-3xs font-semibold text-success">
                              <CheckCircle2 className="h-3 w-3 shrink-0" /> 完成
                            </span>
                          )}
                          {r.status === 'running' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-1.5 py-0.5 text-3xs font-semibold text-accent-ink">
                              <Loader2 className="h-3 w-3 shrink-0 animate-spin" /> 处理中
                            </span>
                          )}
                          {r.status === 'error' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-danger/15 px-1.5 py-0.5 text-3xs font-semibold text-danger">
                              <XCircle className="h-3 w-3 shrink-0" /> 失败
                            </span>
                          )}
                          {(r.status === 'pending' || r.status === 'cancelled') && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-1.5 py-0.5 text-3xs text-ink-subtle">
                              <Clock className="h-3 w-3 shrink-0" /> {r.status === 'cancelled' ? '已取消' : '排队中'}
                            </span>
                          )}
                          <span className="font-mono text-3xs tabular-nums text-ink-subtle">
                            {r.durationMs > 0 ? formatDurationMs(r.durationMs) : '—'}
                          </span>
                        </div>
                      </td>
                    </tr>
                    {r.status === 'error' && (
                      <tr className="bg-danger/5">
                        <td colSpan={4} className="px-3 py-1.5 text-3xs text-danger">
                          失败原因：{r.error || '流水线处理异常'}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
