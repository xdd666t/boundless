import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Download, Eye, X } from 'lucide-react';
import { MoteLightbox, useRetainedValue } from '@boundless/workshop-sdk';
import { cn, formatBytes, formatDimensions, formatPercentDelta } from '../../../shared/utils';
import type { PipelineItemResult } from '../types';

type BackdropMode = 'checker' | 'light' | 'dark';

export interface PipelinePreviewLightboxProps {
  items: readonly PipelineItemResult[];
  activeIndex: number;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
  onCopyResult?: (item: PipelineItemResult) => void;
  onSaveResult: (item: PipelineItemResult) => void;
}

export const PipelinePreviewLightbox: React.FC<PipelinePreviewLightboxProps> = ({
  items,
  activeIndex,
  onClose,
  onChangeIndex,
  onCopyResult,
  onSaveResult,
}) => {
  const open = activeIndex >= 0 && activeIndex < items.length;
  const rawItem = open ? items[activeIndex] : null;
  const item = useRetainedValue(rawItem, open);
  const displayIndex = useRetainedValue(activeIndex, open);
  const [viewMode, setViewMode] = useState<'result' | 'original'>('result');
  const [backdrop, setBackdrop] = useState<BackdropMode>('checker');

  useEffect(() => {
    setViewMode('result');
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && activeIndex > 0) {
        e.preventDefault();
        onChangeIndex(activeIndex - 1);
      } else if (e.key === 'ArrowRight' && activeIndex < items.length - 1) {
        e.preventDefault();
        onChangeIndex(activeIndex + 1);
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setViewMode('original');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setViewMode('result');
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [open, activeIndex, items.length, onChangeIndex]);

  if (!item) return null;

  const showingOriginal = viewMode === 'original';
  const grew = item.outputSize > item.originalSize;
  const shrank = item.outputSize < item.originalSize;

  return (
    <MoteLightbox open={open} onClose={onClose} ariaLabel="流水线结果全尺寸对比预览" overlayClassName="p-4">
      <div
        data-testid="pipeline-preview-lightbox"
        className="flex h-full max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-slate-950/95 text-white shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 whitespace-nowrap rounded bg-white/10 px-1.5 py-0.5 font-mono text-3xs tabular-nums text-slate-200">
              {displayIndex + 1} / {items.length}
            </span>
            <h3 className="truncate text-xs font-semibold text-white" title={`${item.assetName} → ${item.outputName}`}>
              {item.assetName} <span className="text-slate-400">→</span>{' '}
              <span className="font-mono text-sky-300">{item.outputName}</span>
            </h3>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="inline-flex rounded-lg border border-white/15 bg-white/5 p-0.5 text-3xs">
              <button
                type="button"
                onClick={() => setViewMode('result')}
                className={cn('rounded-md px-2 py-0.5 font-medium transition', !showingOriginal ? 'bg-accent text-accent-contrast' : 'text-slate-300 hover:text-white')}
              >
                结果图
              </button>
              <button
                type="button"
                onClick={() => setViewMode('original')}
                className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition', showingOriginal ? 'bg-white/20 text-white' : 'text-slate-300 hover:text-white')}
              >
                <Eye className="h-3 w-3" />
                原图
              </button>
            </div>

            <div className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-2 py-1" title="切换预览底色">
              {(
                [
                  { id: 'checker' as const, label: '棋盘格底色', cls: 'upm-checker-dot border-white/75' },
                  { id: 'light' as const, label: '浅灰底色', cls: 'bg-slate-200 border-white/70' },
                  { id: 'dark' as const, label: '深黑底色', cls: 'bg-slate-950 border-white/45' },
                ] as const
              ).map((dot) => (
                <button
                  key={dot.id}
                  type="button"
                  aria-label={dot.label}
                  onClick={() => setBackdrop(dot.id)}
                  className={cn('h-3.5 w-3.5 rounded-full border transition', dot.cls, backdrop === dot.id && 'scale-110 ring-2 ring-accent')}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭流水线预览"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          className={cn(
            'relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-5',
            backdrop === 'checker' ? 'upm-checkerboard' : backdrop === 'light' ? 'bg-slate-200' : 'bg-slate-950'
          )}
        >
          {items.length > 1 && (
            <button
              type="button"
              disabled={activeIndex <= 0}
              onClick={() => onChangeIndex(activeIndex - 1)}
              aria-label="上一张结果"
              className="absolute left-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/65 text-white transition hover:bg-slate-900 disabled:opacity-25"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          <img
            src={showingOriginal ? item.originalUrl : item.outputBlobUrl || item.originalUrl}
            alt={showingOriginal ? item.assetName : item.outputName}
            className="max-h-full max-w-full rounded object-contain shadow-modal"
          />
          <span className="pointer-events-none absolute left-4 top-3 rounded-md bg-slate-950/75 px-2 py-0.5 text-3xs font-semibold text-white">
            {showingOriginal ? '原图' : '处理结果（按住 Space 瞬切原图）'}
          </span>
          {items.length > 1 && (
            <button
              type="button"
              disabled={activeIndex >= items.length - 1}
              onClick={() => onChangeIndex(activeIndex + 1)}
              aria-label="下一张结果"
              className="absolute right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/65 text-white transition hover:bg-slate-900 disabled:opacity-25"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-slate-900/95 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2 font-mono text-2xs tabular-nums text-slate-300">
            <span>
              {formatDimensions(item.originalWidth, item.originalHeight)} → {formatDimensions(item.outputWidth, item.outputHeight)}
            </span>
            <span>·</span>
            <span>
              {formatBytes(item.originalSize)} → <strong className="text-white">{formatBytes(item.outputSize)}</strong>{' '}
              <span className={cn('font-semibold', shrank ? 'text-emerald-300' : grew ? 'text-amber-300' : 'text-slate-400')}>
                ({formatPercentDelta(item.originalSize, item.outputSize)})
              </span>
            </span>
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-3xs font-semibold uppercase text-white">
              {item.outputFormat}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onCopyResult && (
              <button
                type="button"
                onClick={() => onCopyResult(item)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 text-xs font-medium text-white transition hover:bg-white/20"
              >
                <Copy className="h-3.5 w-3.5" />
                复制
              </button>
            )}
            <button
              type="button"
              onClick={() => onSaveResult(item)}
              className="upm-btn-primary h-8 px-3 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              另存为
            </button>
          </div>
        </div>
      </div>
    </MoteLightbox>
  );
};
