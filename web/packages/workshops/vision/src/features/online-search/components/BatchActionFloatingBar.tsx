import React from 'react';
import { LayoutGrid, Loader2, Plus, ScanSearch, Workflow, X } from 'lucide-react';
import type { BatchDownloadProgress } from '../types';

export interface BatchActionFloatingBarProps {
  selectedCount: number;
  progress: BatchDownloadProgress | null;
  onSearchSimilarSelected?: () => void;
  onBatchEnqueue: () => void;
  onBatchCollage: () => void;
  onBatchPipeline: () => void;
  onClearSelection: () => void;
  onCancelBatch: () => void;
}

export const BatchActionFloatingBar: React.FC<BatchActionFloatingBarProps> = ({
  selectedCount,
  progress,
  onSearchSimilarSelected,
  onBatchEnqueue,
  onBatchCollage,
  onBatchPipeline,
  onClearSelection,
  onCancelBatch,
}) => {
  if (selectedCount === 0 && !progress) return null;

  return (
    <div
      data-testid="online-batch-floating-bar"
      className="nm-animate-modal pointer-events-auto absolute bottom-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-line-strong bg-surface/95 px-3 py-1.5 shadow-modal backdrop-blur-md"
    >
      {progress ? (
        <>
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent-ink" />
          <span className="whitespace-nowrap font-mono text-xs font-medium text-ink tabular-nums">
            {progress.label}
          </span>
          <button
            type="button"
            onClick={onCancelBatch}
            className="ml-1 rounded-full border border-line px-2.5 py-0.5 text-2xs font-medium text-ink-muted transition hover:border-danger/50 hover:text-danger"
          >
            取消
          </button>
        </>
      ) : (
        <>
          <span className="whitespace-nowrap px-1.5 text-xs font-semibold text-accent-ink tabular-nums">
            已选 {selectedCount} 张
          </span>
          <span className="h-3.5 w-px bg-line" aria-hidden="true" />
          {selectedCount === 1 && onSearchSimilarSelected ? (
            <button
              type="button"
              data-testid="batch-search-similar-btn"
              onClick={onSearchSimilarSelected}
              title="以当前选中的图片搜索高清原图与相似图"
              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-accent/40 bg-accent-soft/80 px-2.5 text-2xs font-semibold text-accent-ink transition hover:border-accent hover:bg-accent-soft"
            >
              <ScanSearch className="h-3.5 w-3.5" />
              搜相似
            </button>
          ) : null}
          <button
            type="button"
            onClick={onBatchEnqueue}
            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-surface-muted px-2.5 text-2xs font-medium text-ink transition hover:bg-surface-hover"
          >
            <Plus className="h-3.5 w-3.5 text-accent-ink" />
            批量入队
          </button>
          <button
            type="button"
            disabled={selectedCount < 2}
            onClick={onBatchCollage}
            title={selectedCount < 2 ? '至少选择 2 张图片可一键拼图' : '下载入队并直达拼图工坊'}
            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-surface-muted px-2.5 text-2xs font-medium text-ink transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-accent-ink" />
            一键拼图
          </button>
          <button
            type="button"
            onClick={onBatchPipeline}
            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-accent px-3 text-2xs font-semibold text-accent-contrast transition hover:bg-accent-hover"
          >
            <Workflow className="h-3.5 w-3.5" />
            送入流水线
          </button>
          <button
            type="button"
            onClick={onClearSelection}
            aria-label="清空已选"
            title="清空已选"
            className="inline-flex h-7 items-center gap-0.5 whitespace-nowrap rounded-full px-2 text-2xs text-ink-muted transition hover:bg-surface-hover hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
            清空
          </button>
        </>
      )}
    </div>
  );
};
