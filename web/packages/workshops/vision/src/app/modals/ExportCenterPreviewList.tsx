import React from 'react';
import type { ImageAsset } from '../../business';
import { cn, formatBytes, formatPercentDelta } from '../../shared/utils';

export interface ExportPreviewItem {
  asset: ImageAsset;
  fileName: string;
  processed: boolean;
  size: number;
  previewUrl: string;
}

export interface ExportCenterPreviewListProps {
  items: readonly ExportPreviewItem[];
}

export const ExportCenterPreviewList: React.FC<ExportCenterPreviewListProps> = ({ items }) => {
  if (items.length === 0) return null;

  return (
    <div
      data-testid="export-center-preview-list"
      className="rounded-xl border border-line bg-sidebar/45"
    >
      <div className="flex items-center justify-between border-b border-line/70 px-3 py-1.5 text-3xs font-semibold text-ink-muted">
        <span>待导出清单预览（自动防重名覆盖）</span>
        <span className="font-mono tabular-nums">{items.length} 项</span>
      </div>
      <div className="nm-scroll-stable max-h-[148px] divide-y divide-line/60 overflow-y-auto px-2 py-1">
        {items.map((item) => {
          const delta = item.processed
            ? formatPercentDelta(item.asset.originalSize, item.size)
            : '';
          const grew = item.processed && item.size > item.asset.originalSize;
          const shrank = item.processed && item.size < item.asset.originalSize;
          return (
            <div key={item.asset.id} className="flex items-center gap-2 py-1.5 text-2xs">
              <div className="upm-checkerboard-sm h-7 w-7 shrink-0 overflow-hidden rounded border border-line/70">
                {item.previewUrl && (
                  <img
                    src={item.previewUrl}
                    alt={item.asset.name}
                    className="h-full w-full object-cover"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-ink" title={`${item.asset.name} → ${item.fileName}`}>
                  <span className="text-ink-subtle">{item.asset.name}</span>
                  <span className="mx-1 text-ink-subtle">→</span>
                  <span className="font-mono font-medium text-accent-ink">{item.fileName}</span>
                </div>
              </div>
              <span
                className={cn(
                  'shrink-0 rounded-full px-1.5 py-0.5 font-mono text-3xs font-semibold tabular-nums',
                  !item.processed
                    ? 'bg-surface-muted text-ink-muted'
                    : shrank
                      ? 'bg-success/15 text-success'
                      : grew
                        ? 'bg-warning/15 text-warning'
                        : 'bg-surface-muted text-ink-muted'
                )}
              >
                {item.processed ? `已处理 ${delta}` : '原图'}
              </span>
              <span className="w-16 shrink-0 text-right font-mono text-3xs tabular-nums text-ink-muted">
                {formatBytes(item.size)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
