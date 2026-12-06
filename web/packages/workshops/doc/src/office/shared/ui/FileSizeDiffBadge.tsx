import React from 'react';
import { ArrowRight } from 'lucide-react';
import { cn } from '../utils/cn';

export interface FileSizeDiffBadgeProps {
  beforeBytes: number;
  afterBytes: number;
  className?: string;
}

function formatCompactBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB'];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export const FileSizeDiffBadge: React.FC<FileSizeDiffBadgeProps> = ({
  beforeBytes,
  afterBytes,
  className,
}) => {
  const delta = afterBytes - beforeBytes;
  const pct = beforeBytes > 0 ? Math.round((delta / beforeBytes) * 100) : 0;
  const isSmaller = delta < 0;
  const isLarger = delta > 0;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-2xs font-medium tabular-nums',
        isSmaller
          ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          : isLarger
            ? 'border-amber-400/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
            : 'border-line bg-surface-muted text-ink-muted',
        className
      )}
    >
      <span>{formatCompactBytes(beforeBytes)}</span>
      <ArrowRight className="h-2.5 w-2.5 opacity-70" />
      <span>{formatCompactBytes(afterBytes)}</span>
      {beforeBytes > 0 && (
        <span className="font-semibold">
          ({isLarger ? `+${pct}%` : `${pct}%`})
        </span>
      )}
    </span>
  );
};
