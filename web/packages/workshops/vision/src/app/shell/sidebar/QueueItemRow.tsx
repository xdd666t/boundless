import React from 'react';
import { Check, X } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { cn, formatBytes, formatDimensions, formatPercentDelta } from '../../../shared/utils';

export interface QueueItemRowProps {
  asset: ImageAsset;
  isActive: boolean;
  isSelected: boolean;
  hasAnySelection: boolean;
  isDragging: boolean;
  dropPosition: 'before' | 'after' | null;
  onSelect: () => void;
  onToggleSelect: () => void;
  onRemove: () => void;
  onMoveStep: (delta: -1 | 1) => void;
  onOpenContextMenu: (x: number, y: number) => void;
  onDragStart: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
  onDrop: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
}

export const QueueItemRow: React.FC<QueueItemRowProps> = React.memo((p) => {
  const { asset } = p;
  const output = asset.output;
  const isSaved = Boolean(output && output.size < asset.originalSize);
  const isGrew = Boolean(output && output.size > asset.originalSize);
  const dimText =
    output && output.width > 0 && output.height > 0
      ? formatDimensions(output.width, output.height)
      : asset.width > 0
        ? formatDimensions(asset.width, asset.height)
        : asset.format.toUpperCase();

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey && e.key === 'ArrowUp') {
      e.preventDefault();
      p.onMoveStep(-1);
      return;
    }
    if (e.altKey && e.key === 'ArrowDown') {
      e.preventDefault();
      p.onMoveStep(1);
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
      e.preventDefault();
      p.onSelect();
    }
  };

  const compactDimText = dimText.replace(/\s*×\s*/, '×');

  const sizeTooltip = output
    ? `原图 ${formatBytes(asset.originalSize)} → 输出 ${formatBytes(output.size)}${
        output.width > 0 && (output.width !== asset.width || output.height !== asset.height)
          ? ` · 尺寸 ${formatDimensions(asset.width, asset.height)} → ${formatDimensions(output.width, output.height)}`
          : ''
      }`
    : `原图 ${dimText} · ${formatBytes(asset.originalSize)}${
        asset.pristineOriginal ? ' · 已覆盖源图（右键可恢复最初原图）' : ''
      }`;

  return (
    <div
      draggable
      tabIndex={0}
      data-queue-item={asset.id}
      onClick={p.onSelect}
      onKeyDown={handleKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        p.onOpenContextMenu(e.clientX, e.clientY);
      }}
      onDragStart={p.onDragStart}
      onDragOver={p.onDragOver}
      onDrop={p.onDrop}
      onDragEnd={p.onDragEnd}
      className={cn(
        'group relative flex cursor-pointer items-center gap-2 rounded-[8px] px-1.5 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/75',
        p.isActive ? 'bg-accent-soft text-accent-ink' : 'text-ink hover:bg-surface-hover/85',
        p.isDragging && 'opacity-45'
      )}
    >
      {p.dropPosition === 'before' && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-2 -top-[1px] z-20 h-[2px] rounded-full bg-accent" />
      )}
      {p.dropPosition === 'after' && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-2 -bottom-[1px] z-20 h-[2px] rounded-full bg-accent" />
      )}

      <div className="relative h-8 w-8 shrink-0">
        <div className="upm-checkerboard-sm h-full w-full overflow-hidden rounded-md border border-line/80">
          {asset.originalUrl ? (
            <img
              src={output?.thumbUrl || asset.thumbUrl || output?.blobUrl || asset.originalUrl}
              alt={asset.name}
              decoding="async"
              loading="lazy"
              draggable={false}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[9.5px] font-semibold uppercase text-ink-subtle">
              {asset.format.slice(0, 3)}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            p.onToggleSelect();
          }}
          aria-label={p.isSelected ? `取消勾选 ${asset.name}` : `勾选 ${asset.name}`}
          aria-pressed={p.isSelected}
          className={cn(
            'absolute -left-1 -top-1 z-10 flex h-4 w-4 items-center justify-center rounded border shadow-sm transition-opacity',
            p.isSelected
              ? 'opacity-100 border-accent bg-accent text-accent-contrast'
              : p.hasAnySelection
                ? 'opacity-100 border-line-strong bg-surface/95 text-transparent hover:border-accent'
                : 'opacity-0 border-line-strong bg-surface/95 text-transparent group-hover:opacity-100 group-focus-within:opacity-100 hover:border-accent'
          )}
        >
          <Check className="h-2.5 w-2.5" strokeWidth={2.8} />
        </button>
      </div>

      <div className="min-w-0 flex-1">
        <div
          className={cn(
            'truncate text-[12px] leading-snug',
            p.isActive ? 'font-semibold text-accent-ink' : 'font-medium text-ink'
          )}
          title={asset.name}
        >
          {asset.name}
        </div>
        <div
          className={cn(
            'mt-0.5 flex items-center justify-between gap-1 text-[10px] tabular-nums',
            p.isActive ? 'text-ink/85' : 'text-ink-subtle'
          )}
          title={sizeTooltip}
        >
          <span className="min-w-0 truncate">
            {output
              ? `原 ${formatBytes(asset.originalSize)} → ${formatBytes(output.size)}`
              : `${compactDimText} · ${formatBytes(asset.originalSize)}`}
          </span>
          {output && (
            <span
              data-testid={`queue-delta-${asset.id}`}
              className={cn(
                'shrink-0 rounded px-1 py-[0.5px] font-mono text-[9.5px] font-semibold tabular-nums',
                isSaved
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : isGrew
                    ? 'bg-warning/15 text-warning'
                    : 'bg-surface-muted text-ink-muted'
              )}
            >
              {formatPercentDelta(asset.originalSize, output.size)}
            </span>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          p.onRemove();
        }}
        aria-label={`移出队列 ${asset.name}`}
        title="从队列移出"
        className={cn(
          'upm-icon-btn absolute inset-y-0 right-1 z-10 my-auto h-6 w-6 rounded-full border border-line/75 opacity-0 shadow-soft transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:text-danger',
          p.isActive ? 'bg-accent-soft' : 'bg-surface'
        )}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
});
