import React, { useEffect } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Download, X } from 'lucide-react';
import { applyExportNamingRule, useWorkflowRuntime } from '../../../business';
import { MoteLightbox, useRetainedValue } from '@boundless/workshop-sdk';
import type { PptMediaEntry } from '../types';

export interface PptMediaLightboxProps {
  images: readonly PptMediaEntry[];
  activeIndex: number | null;
  copiedPath: string | null;
  namingMode: 'suffix' | 'timestamp' | 'original';
  onChangeIndex: (next: number | null) => void;
  onCopyImage: (item: PptMediaEntry) => void;
  onSaveOne: (item: PptMediaEntry) => void;
}

export const PptMediaLightbox: React.FC<PptMediaLightboxProps> = ({
  images,
  activeIndex,
  copiedPath,
  namingMode,
  onChangeIndex,
  onCopyImage,
  onSaveOne,
}) => {
  const { isWorkspaceActive = true } = useWorkflowRuntime();
  const item = activeIndex !== null ? images[activeIndex] ?? null : null;
  const open = Boolean(item);
  const displayItem = useRetainedValue(item, open);
  const displayIndex = useRetainedValue(activeIndex ?? 0, open);
  const exportName = displayItem ? applyExportNamingRule(displayItem.file.name, namingMode) : '';

  useEffect(() => {
    if (!isWorkspaceActive && activeIndex !== null) onChangeIndex(null);
  }, [isWorkspaceActive, activeIndex, onChangeIndex]);

  useEffect(() => {
    if (!isWorkspaceActive || activeIndex === null || images.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onChangeIndex((activeIndex - 1 + images.length) % images.length);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onChangeIndex((activeIndex + 1) % images.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isWorkspaceActive, activeIndex, images.length, onChangeIndex]);

  return (
    <MoteLightbox open={open} onClose={() => onChangeIndex(null)} ariaLabel={exportName || '媒体原图预览'}>
      {displayItem && displayItem.previewUrl && (
        <div className="relative flex max-h-[90vh] w-full max-w-[92vw] flex-col items-center gap-3">
          <div className="flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900/[0.92] px-4 py-2 text-xs text-white">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 rounded bg-white/15 px-1.5 py-0.5 font-mono text-2xs tabular-nums">
                {displayIndex + 1} / {images.length}
              </span>
              <span className="truncate font-semibold" title={exportName}>
                {exportName}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onCopyImage(displayItem)}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-2xs font-medium text-white hover:bg-white/20"
              >
                {copiedPath === displayItem.path ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedPath === displayItem.path ? '已复制' : '复制图片'}
              </button>
              <button type="button" onClick={() => onSaveOne(displayItem)} className="om-btn-primary px-2.5 py-1 text-2xs">
                <Download className="h-3.5 w-3.5" />
                保存素材
              </button>
              <button type="button" onClick={() => onChangeIndex(null)} className="rounded-lg p-1 text-white/80 hover:bg-white/10 hover:text-white" aria-label="关闭预览">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative flex w-full max-w-4xl items-center justify-center">
            {images.length > 1 && (
              <button type="button" onClick={() => onChangeIndex((displayIndex - 1 + images.length) % images.length)} aria-label="上一张" className="absolute left-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/75 text-white shadow hover:bg-slate-900">
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            <div className="flex max-h-[76vh] items-center justify-center overflow-hidden rounded-xl bg-white p-3 shadow-2xl">
              <img src={displayItem.previewUrl} alt={exportName} className="max-h-[72vh] max-w-[82vw] object-contain" />
            </div>
            {images.length > 1 && (
              <button type="button" onClick={() => onChangeIndex((displayIndex + 1) % images.length)} aria-label="下一张" className="absolute right-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/75 text-white shadow hover:bg-slate-900">
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      )}
    </MoteLightbox>
  );
};
