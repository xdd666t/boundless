import React, { useEffect, useRef } from 'react';
import { Award, Loader2, Trophy } from 'lucide-react';
import { cn, formatBytes } from '../../../shared/utils';
import type { ArenaCandidateResult } from '../types';

export interface CompressArenaCardProps {
  results: ArenaCandidateResult[];
  runSeq: number;
  activeEngine: ArenaCandidateResult['engine'] | null;
  busy: boolean;
  disabled: boolean;
  onRunArena: () => void;
  onAdopt: (item: ArenaCandidateResult) => void;
}

export const CompressArenaCard: React.FC<CompressArenaCardProps> = ({
  results,
  runSeq,
  activeEngine,
  busy,
  disabled,
  onRunArena,
  onAdopt,
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (runSeq > 0 && results.length > 0) {
      cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [runSeq, results.length]);

  return (
    <div
      ref={cardRef}
      data-testid="compress-arena-card"
      className="space-y-2 rounded-xl border border-line bg-surface/75 p-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-2xs font-semibold text-ink">
          <Award className="h-3.5 w-3.5 text-accent-ink" />
          <span>6 格式同场竞技</span>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={onRunArena}
          className="upm-btn-secondary px-2 py-0.5 text-2xs"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : '一键对比'}
        </button>
      </div>

      {results.length > 0 && (
        <div className="space-y-1.5 pt-0.5">
          {results.map((item) => {
            if (!item.result) {
              return (
                <div
                  key={item.engine}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-danger/30 bg-danger/5 px-2.5 py-1.5 text-left text-2xs"
                >
                  <span className="font-semibold text-ink">{item.label}</span>
                  <span className="truncate text-3xs text-danger" title={item.error}>
                    {item.error || '不可用'}
                  </span>
                </div>
              );
            }
            const isSelected = activeEngine === item.engine;
            return (
              <button
                key={item.engine}
                type="button"
                onClick={() => onAdopt(item)}
                data-arena-engine={item.engine}
                data-selected={isSelected ? 'true' : 'false'}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition',
                  item.isWinner
                    ? 'border-emerald-500/45 bg-emerald-500/10 hover:bg-emerald-500/15'
                    : 'border-line bg-surface/80 hover:border-accent/50 hover:bg-surface-hover/70',
                  isSelected && 'border-accent ring-1 ring-accent'
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1 text-2xs font-semibold text-ink">
                    {item.isWinner && (
                      <Trophy
                        className={cn(
                          'h-3 w-3 shrink-0',
                          item.savedPercent > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        )}
                      />
                    )}
                    <span>{item.label}</span>
                    {item.isWinner && (
                      <span
                        className={cn(
                          'rounded px-1 py-0.5 text-[9.5px] font-bold',
                          item.savedPercent > 0
                            ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                        )}
                      >
                        {item.savedPercent > 0 ? '最小冠军' : '六者最小'}
                      </span>
                    )}
                  </div>
                  <div
                    className="mt-0.5 font-mono text-[10.5px] text-ink-subtle tabular-nums"
                    title={
                      item.lossless
                        ? '像素级 100% 无损压缩'
                        : item.result.ssim !== undefined
                          ? `结构相似度 SSIM ${item.result.ssim.toFixed(4)}`
                          : undefined
                    }
                  >
                    {item.lossless
                      ? '100% 无损'
                      : item.result.ssim !== undefined
                        ? `保真 ${(item.result.ssim * 100).toFixed(1)}%`
                        : item.format.toUpperCase()}{' '}
                    · {item.result.durationMs}ms
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div className="text-2xs font-semibold text-ink">{formatBytes(item.result.size)}</div>
                  <div
                    className={cn(
                      'text-[10.5px] font-medium',
                      item.savedPercent > 0
                        ? 'text-success'
                        : item.savedPercent < 0
                          ? 'text-warning'
                          : 'text-ink-subtle'
                    )}
                  >
                    {item.savedPercent > 0
                      ? `-${item.savedPercent}%`
                      : item.savedPercent < 0
                        ? `+${Math.abs(item.savedPercent)}%`
                        : '0%'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
