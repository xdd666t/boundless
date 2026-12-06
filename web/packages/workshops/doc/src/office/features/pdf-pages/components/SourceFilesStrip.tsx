import React, { useRef, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowLeftRight,
  ChevronDown,
  FilePlus2,
  GripVertical,
  Inbox,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';
import {
  getDropIndicatorClass,
  useListDragReorder,
  useTwoStepConfirm,
} from '../../../shared/hooks';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { cn } from '../../../shared/utils';
import { SOURCE_BADGE_STYLES, type LoadedPdfSource } from '../types';

export interface SourceFilesStripProps {
  sources: readonly LoadedPdfSource[];
  totalCanvasPages: number;
  selectedCount: number;
  canUndo: boolean;
  undoCount: number;
  trayPdfCount: number;
  onAddMorePdf: () => void;
  onAddFromTray: () => void;
  onDropNativeFiles: (files: FileList) => void;
  onReorderSources: (fromIdx: number, toIdx: number) => void;
  onSortSourcesNaturally: () => void;
  onInterleaveSources: (reverseSecond: boolean) => void;
  onRemoveSource: (sourceId: string) => void;
  onUndo: () => void;
  onResetOriginalPages: () => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onInvertSelection: () => void;
  onSelectOdd: () => void;
  onSelectEven: () => void;
  onRotateSelected: (delta: 90 | 270) => void;
  onDeleteSelected: () => void;
}

const InterleaveDropdown: React.FC<{
  onInterleave: (reverseSecond: boolean) => void;
}> = ({ onInterleave }) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="om-btn-secondary px-2.5 py-1 text-2xs"
        title="将两份双面扫描 PDF 交替交叉穿插合并"
      >
        <ArrowLeftRight className="h-3 w-3 text-accent-ink" />
        交叉穿插
        <ChevronDown className="h-3 w-3 opacity-70" />
      </button>

      <MoteAnchoredSurface
        open={open}
        anchor={triggerRef.current}
        ignoreOutsideRefs={[triggerRef]}
        onClose={() => setOpen(false)}
        side="bottom"
        align="start"
        sideOffset={6}
        role="menu"
        ariaLabel="双面扫描交叉穿插选项"
        className="om-animate-menu w-[236px] rounded-xl border border-line bg-surface p-1.5 shadow-popover"
      >
        <div className="px-2 py-1 text-3xs font-semibold text-ink-subtle">双面扫描交叉合并</div>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpen(false);
            onInterleave(false);
          }}
          className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left transition hover:bg-surface-hover"
        >
          <span className="text-xs font-semibold text-ink">F2 正序穿插</span>
          <span className="text-3xs text-ink-muted">正1 - 反1 - 正2 - 反2 依次交替</span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpen(false);
            onInterleave(true);
          }}
          className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left transition hover:bg-surface-hover"
        >
          <span className="text-xs font-semibold text-ink">F2 倒序穿插（翻面扫描）</span>
          <span className="text-3xs text-ink-muted">正1 - 反末 - 正2 - 反倒2 适配翻面进纸</span>
        </button>
      </MoteAnchoredSurface>
    </>
  );
};

export const SourceFilesStrip: React.FC<SourceFilesStripProps> = (p) => {
  const [fileDragOver, setFileDragOver] = useState(false);
  const resetConfirm = useTwoStepConfirm(p.totalCanvasPages);
  const deleteConfirm = useTwoStepConfirm(p.selectedCount);
  const sourceDnd = useListDragReorder({
    itemCount: p.sources.length,
    axis: 'horizontal',
    mimeType: 'application/x-om-pdf-source-idx',
    onReorder: p.onReorderSources,
  });

  const hasPages = p.totalCanvasPages > 0;
  const isNativeFileDrag = (e: React.DragEvent) =>
    Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));

  return (
    <section
      onDragOver={(e) => {
        if (!isNativeFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!fileDragOver) setFileDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFileDragOver(false);
      }}
      onDrop={(e) => {
        if (!isNativeFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setFileDragOver(false);
        if (e.dataTransfer.files?.length) p.onDropNativeFiles(e.dataTransfer.files);
      }}
      className={cn(
        'space-y-2.5 rounded-2xl border bg-surface p-3.5 shadow-soft transition-colors',
        fileDragOver ? 'border-accent bg-accent-soft/25 ring-2 ring-accent/40' : 'border-line'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {p.sources.map((src, idx) => (
            <span
              key={src.sourceId}
              tabIndex={p.sources.length > 1 ? 0 : undefined}
              title={
                p.sources.length > 1
                  ? `${src.file.name}（拖拽调整文档合并顺序 · Alt+←/→ 微调）`
                  : src.file.name
              }
              {...sourceDnd.getItemProps(idx)}
              className={cn(
                'relative inline-flex max-w-[230px] items-center gap-1 rounded-lg border px-2 py-1 text-2xs font-semibold transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                SOURCE_BADGE_STYLES[src.colorIndex % SOURCE_BADGE_STYLES.length],
                p.sources.length > 1 && 'cursor-grab active:cursor-grabbing',
                sourceDnd.draggingIndex === idx && 'opacity-45',
                getDropIndicatorClass('horizontal', sourceDnd.getDropPosition(idx))
              )}
            >
              {p.sources.length > 1 && (
                <GripVertical className="h-3 w-3 shrink-0 opacity-65" aria-hidden="true" />
              )}
              <span className="font-mono">F{idx + 1}</span>
              <span className="truncate">{src.file.name}</span>
              <span className="font-mono opacity-80">({src.pageCount}P)</span>
              <button
                type="button"
                onClick={() => p.onRemoveSource(src.sourceId)}
                className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/15"
                aria-label={`移除源文档 ${src.file.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}

          <button
            type="button"
            onClick={p.onAddMorePdf}
            className="om-btn-secondary px-2.5 py-1 text-2xs"
          >
            <FilePlus2 className="h-3.5 w-3.5 text-accent-ink" />
            追加 PDF
          </button>

          {p.trayPdfCount > 0 && (
            <button
              type="button"
              onClick={p.onAddFromTray}
              className="om-btn-secondary px-2.5 py-1 text-2xs"
              title="从文件暂存箱追加尚未载入的 PDF 文档"
            >
              <Inbox className="h-3 w-3 text-accent-ink" />
              从暂存箱追加 ({p.trayPdfCount})
            </button>
          )}

          {p.sources.length === 2 && <InterleaveDropdown onInterleave={p.onInterleaveSources} />}

          {p.sources.length >= 2 && (
            <button
              type="button"
              onClick={p.onSortSourcesNaturally}
              className="om-btn-secondary px-2 py-1 text-2xs"
              title="按文件名自然序重排源文档及对应画布页面"
            >
              <ArrowDownAZ className="h-3 w-3 text-accent-ink" />
              自然排序
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!p.canUndo}
            onClick={p.onUndo}
            className="om-btn-secondary px-2.5 py-1 text-2xs disabled:opacity-40"
            title="撤销上一步页面编排改动 (Ctrl+Z)"
          >
            <Undo2 className="h-3 w-3 text-accent-ink" />
            撤销{p.undoCount > 0 ? ` (${p.undoCount})` : ''}
          </button>

          <button
            type="button"
            onClick={() => resetConfirm.trigger(p.onResetOriginalPages)}
            className={cn(
              'px-2.5 py-1 text-2xs',
              resetConfirm.confirming ? 'om-btn-danger' : 'om-btn-secondary'
            )}
            title="恢复当前所有源文档的原始页面顺序与方向（可按 Ctrl+Z 撤销）"
          >
            <RotateCcw className="h-3 w-3" />
            {resetConfirm.confirming ? '再次点击确认恢复' : '恢复原始页'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2 text-2xs">
        <span className="text-ink-muted">
          当前画布共 <strong className="text-ink tabular-nums">{p.totalCanvasPages}</strong> 页 · 已选{' '}
          <strong className="text-accent-ink tabular-nums">{p.selectedCount}</strong> 页
          <span className="hidden sm:inline">（拖拽重排 · Shift+单击连选 · Delete 删已选）</span>
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" disabled={!hasPages} onClick={p.onSelectAll} className="om-btn-secondary px-2 py-0.5 text-2xs disabled:opacity-40">
            全选
          </button>
          <button type="button" disabled={!hasPages || p.selectedCount === 0} onClick={p.onClearSelection} className="om-btn-secondary px-2 py-0.5 text-2xs disabled:opacity-40">
            取消全选
          </button>
          <button type="button" disabled={!hasPages} onClick={p.onInvertSelection} className="om-btn-secondary px-2 py-0.5 text-2xs disabled:opacity-40">
            反选
          </button>
          <button type="button" disabled={!hasPages} onClick={p.onSelectOdd} className="om-btn-secondary px-2 py-0.5 text-2xs disabled:opacity-40">
            奇数
          </button>
          <button type="button" disabled={!hasPages} onClick={p.onSelectEven} className="om-btn-secondary px-2 py-0.5 text-2xs disabled:opacity-40">
            偶数
          </button>
          {p.selectedCount > 0 && (
            <>
              <button type="button" onClick={() => p.onRotateSelected(270)} className="om-btn-secondary px-2 py-0.5 text-2xs">
                已选左旋
              </button>
              <button type="button" onClick={() => p.onRotateSelected(90)} className="om-btn-secondary px-2 py-0.5 text-2xs">
                已选右旋
              </button>
              <button
                type="button"
                onClick={() => {
                  if (p.selectedCount >= 2) deleteConfirm.trigger(p.onDeleteSelected);
                  else p.onDeleteSelected();
                }}
                className="om-btn-danger px-2 py-0.5 text-2xs"
              >
                {p.selectedCount >= 2 && deleteConfirm.confirming
                  ? `再次点击确认删除 (${p.selectedCount})`
                  : `删除已选 (${p.selectedCount})`}
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
