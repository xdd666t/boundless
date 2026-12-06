import React from 'react';
import { cn } from '../utils/cn';

export interface ProgressBarProps {
  value: number;
  label?: string;
  detail?: string;
  indeterminate?: boolean;
  className?: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  value,
  label,
  detail,
  indeterminate = false,
  className,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));

  return (
    <div className={cn('w-full space-y-1.5', className)}>
      {(label || detail || !indeterminate) && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate font-medium text-ink">{label ?? '正在处理...'}</span>
          <span className="shrink-0 font-mono text-2xs text-ink-muted tabular-nums">
            {detail ?? (indeterminate ? '处理中' : `${clamped}%`)}
          </span>
        </div>
      )}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={indeterminate ? undefined : clamped}
        aria-label={label ?? '处理进度'}
        className="h-2 w-full overflow-hidden rounded-full bg-surface-muted"
      >
        <div
          className={cn(
            'h-full rounded-full bg-accent transition-[width] duration-200',
            indeterminate && 'w-1/3 animate-pulse'
          )}
          style={indeterminate ? undefined : { width: `${clamped}%` }}
        />
      </div>
    </div>
  );
};
