import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  FilePlus,
  FileText,
  Loader2,
  MoreHorizontal,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { getDropIndicatorClass, useListDragReorder } from '../../../shared/hooks';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { cn } from '../../../shared/utils';
import {
  SOURCE_BADGE_STYLES,
  SPLIT_GROUP_BADGE_STYLES,
  type LoadedPdfSource,
  type PageCardItem,
  type SplitPreviewPageTag,
  type SplitPreviewResult,
} from '../types';

export interface PageCardGridProps {
  sources: readonly LoadedPdfSource[];
  cards: readonly PageCardItem[];
  splitPreview?: SplitPreviewResult | null;
  showSplitPreview?: boolean;
  onReorder: (fromIdx: number, toIdx: number) => void;
  onToggleSelect: (uid: string, shiftKey: boolean) => void;
  onRotate: (uid: string, delta: 90 | 270) => void;
  onDuplicate: (uid: string) => void;
  onInsertBlankAfter: (uid: string) => void;
  onInsertStandaloneBlank: () => void;
  onResetOriginalPages: () => void;
  onDelete: (uid: string) => void;
  onPreview: (card: PageCardItem) => void;
}

const EmptyCanvasRecoveryCard: React.FC<{
  onResetOriginalPages: () => void;
  onInsertStandaloneBlank: () => void;
}> = ({ onResetOriginalPages, onInsertStandaloneBlank }) => (
  <section className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-line bg-sidebar/40 px-6 py-10 text-center">
    <FileText className="h-8 w-8 text-ink-subtle" />
    <div className="space-y-1">
      <h3 className="text-xs font-bold text-ink">画布页面已全部移除</h3>
      <p className="text-2xs text-ink-muted">
        你可以一键恢复已载入文档的全部原始页，或插入空白 A4 页重新编排。
      </p>
    </div>
    <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
      <button type="button" onClick={onResetOriginalPages} className="om-btn-primary px-3.5 py-1.5 text-xs">
        <RotateCcw className="h-3.5 w-3.5" />
        恢复全部原始页
      </button>
      <button type="button" onClick={onInsertStandaloneBlank} className="om-btn-secondary px-3.5 py-1.5 text-xs">
        <FilePlus className="h-3.5 w-3.5 text-accent-ink" />
        插入空白 A4 页
      </button>
    </div>
  </section>
);

const PageCardMoreMenu: React.FC<{
  onRotateLeft: () => void;
  onDuplicate: () => void;
  onInsertBlankAfter: () => void;
}> = ({ onRotateLeft, onDuplicate, onInsertBlankAfter }) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn('om-icon-btn h-5 flex-1', open && 'bg-surface-hover text-ink')}
        title="更多页面操作（左旋 / 复制 / 插空白页）"
        aria-label="更多页面操作"
        aria-expanded={open}
      >
        <MoreHorizontal className="h-3.5 w-3.5" />
      </button>
      <MoteAnchoredSurface
        open={open}
        anchor={triggerRef.current}
        ignoreOutsideRefs={[triggerRef]}
        onClose={() => setOpen(false)}
        side="top"
        align="end"
        sideOffset={4}
        role="menu"
        ariaLabel="页面更多操作"
        className="om-animate-menu w-[148px] rounded-xl border border-line bg-surface p-1 shadow-popover"
      >
        <button
          type="button"
          role="menuitem"
          onClick={() => { setOpen(false); onRotateLeft(); }}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition-colors hover:bg-surface-hover"
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span>左旋 90°</span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => { setOpen(false); onDuplicate(); }}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition-colors hover:bg-surface-hover"
        >
          <Copy className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span>复制此页</span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => { setOpen(false); onInsertBlankAfter(); }}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition-colors hover:bg-surface-hover"
        >
          <FilePlus className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span>后方插空白页</span>
        </button>
      </MoteAnchoredSurface>
    </>
  );
};

const PageCardTile: React.FC<{
  card: PageCardItem;
  idx: number;
  sourceMeta: { src: LoadedPdfSource; num: number } | null;
  splitTag: SplitPreviewPageTag | null;
  showSplitPreview: boolean;
  isDragging: boolean;
  dropPos: 'before' | 'after' | null;
  dragProps: React.HTMLAttributes<HTMLDivElement>;
  onToggleSelect: (uid: string, shiftKey: boolean) => void;
  onRotate: (uid: string, delta: 90 | 270) => void;
  onDuplicate: (uid: string) => void;
  onInsertBlankAfter: (uid: string) => void;
  onDelete: (uid: string) => void;
  onPreview: (card: PageCardItem) => void;
}> = ({
  card,
  idx,
  sourceMeta,
  splitTag,
  showSplitPreview,
  isDragging,
  dropPos,
  dragProps,
  onToggleSelect,
  onRotate,
  onDuplicate,
  onInsertBlankAfter,
  onDelete,
  onPreview,
}) => {
  const isQuarterTurn = card.rotation % 180 !== 0;
  const badgeStyle = sourceMeta
    ? SOURCE_BADGE_STYLES[sourceMeta.src.colorIndex % SOURCE_BADGE_STYLES.length]
    : 'bg-surface-muted text-ink-muted border-line';
  const excludedInSplit = showSplitPreview && !splitTag;
  const splitStyle = splitTag
    ? SPLIT_GROUP_BADGE_STYLES[splitTag.colorIndex % SPLIT_GROUP_BADGE_STYLES.length]
    : 'bg-surface-muted text-ink-subtle border-line';

  return (
    <div
      {...dragProps}
      className={cn(
        'group relative flex flex-col rounded-xl border bg-surface p-2 shadow-soft transition-[border-color,opacity,box-shadow]',
        card.selected ? 'border-accent ring-1 ring-accent/45' : 'border-line hover:border-accent/45',
        isDragging && 'opacity-45',
        excludedInSplit && !isDragging && 'opacity-55',
        getDropIndicatorClass('horizontal', dropPos)
      )}
    >
      {showSplitPreview && (
        <div className="mb-1.5 flex items-center justify-between gap-1">
          <span
            className={cn(
              'inline-flex items-center rounded border px-1.5 py-0.5 text-3xs font-semibold leading-none',
              splitStyle
            )}
          >
            {splitTag ? splitTag.label : '未包含'}
          </span>
          {card.rotation !== 0 && (
            <span className="font-mono text-3xs text-ink-subtle tabular-nums">{card.rotation}°</span>
          )}
        </div>
      )}

      <div
        role="button"
        tabIndex={0}
        aria-pressed={card.selected}
        aria-label={`选择第 ${idx + 1} 页${card.rotation ? `（已旋转 ${card.rotation}°）` : ''}`}
        onClick={(e) => onToggleSelect(card.uid, e.shiftKey)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggleSelect(card.uid, e.shiftKey);
          }
        }}
        className="relative flex aspect-[3/4] w-full cursor-pointer items-center justify-center overflow-hidden rounded-lg bg-sidebar/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {card.kind === 'blank' ? (
          <div className="flex h-full w-full flex-col items-center justify-center bg-white text-slate-500">
            <span className="text-xs font-medium">空白 A4 页</span>
          </div>
        ) : card.thumbUrl ? (
          <img
            src={card.thumbUrl}
            alt={`第 ${idx + 1} 页`}
            style={{
              transform: `rotate(${card.rotation}deg)`,
              maxWidth: isQuarterTurn ? '72%' : '100%',
              maxHeight: isQuarterTurn ? '72%' : '100%',
            }}
            className="object-contain transition-transform duration-150"
          />
        ) : (
          <Loader2 className="h-4 w-4 animate-spin text-ink-subtle" />
        )}

        <span
          className={cn(
            'absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full border transition-colors',
            card.selected
              ? 'border-accent bg-accent text-accent-contrast'
              : 'border-line-strong bg-white/95 text-transparent group-hover:border-accent/70'
          )}
        >
          <Check className="h-2.5 w-2.5" strokeWidth={3} />
        </span>

        {card.kind === 'source' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPreview(card);
            }}
            className="absolute bottom-1.5 right-1.5 hidden h-6 w-6 items-center justify-center rounded-md bg-slate-900/80 text-white transition hover:bg-slate-900 group-hover:flex group-focus-within:flex"
            title="放大查看原页"
            aria-label={`预览第 ${idx + 1} 页`}
          >
            <Eye className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1">
          <span className="font-mono text-2xs font-bold text-ink tabular-nums">#{idx + 1}</span>
          <span
            className={cn(
              'truncate rounded border px-1.5 py-[1px] font-mono text-3xs font-bold leading-tight',
              badgeStyle
            )}
            title={
              card.kind === 'blank'
                ? '空白 A4 页'
                : `${sourceMeta?.src.file.name ?? 'PDF'} 第 ${card.sourcePageIndex + 1} 页`
            }
          >
            {card.kind === 'blank' ? '空白' : `F${sourceMeta?.num ?? 1}·P${card.sourcePageIndex + 1}`}
          </span>
        </div>
        {!showSplitPreview && card.rotation !== 0 && (
          <span className="shrink-0 font-mono text-3xs text-ink-subtle tabular-nums">
            {card.rotation}°
          </span>
        )}
      </div>

      <div className="mt-1 flex items-center justify-between gap-0.5 border-t border-line/60 pt-1">
        <button type="button" onClick={() => onRotate(card.uid, 90)} className="om-icon-btn h-5 flex-1" title="右旋 90°" aria-label="右旋">
          <RotateCw className="h-3 w-3" />
        </button>
        <button type="button" onClick={() => onDelete(card.uid)} className="om-icon-btn h-5 flex-1 hover:text-danger" title="删除此页" aria-label="删除此页">
          <Trash2 className="h-3 w-3" />
        </button>
        <PageCardMoreMenu
          onRotateLeft={() => onRotate(card.uid, 270)}
          onDuplicate={() => onDuplicate(card.uid)}
          onInsertBlankAfter={() => onInsertBlankAfter(card.uid)}
        />
      </div>
    </div>
  );
};

export const PageCardGrid: React.FC<PageCardGridProps> = (p) => {
  const dnd = useListDragReorder({
    itemCount: p.cards.length,
    axis: 'horizontal',
    mimeType: 'application/x-om-pdf-page-card-idx',
    onReorder: p.onReorder,
  });

  if (p.cards.length === 0) {
    return (
      <EmptyCanvasRecoveryCard
        onResetOriginalPages={p.onResetOriginalPages}
        onInsertStandaloneBlank={p.onInsertStandaloneBlank}
      />
    );
  }

  const sourceIndexMap = new Map(p.sources.map((s, idx) => [s.sourceId, { src: s, num: idx + 1 }]));
  const splitActive = Boolean(p.showSplitPreview && p.splitPreview && !p.splitPreview.error);

  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-3">
      {p.cards.map((card, idx) => (
        <PageCardTile
          key={card.uid}
          card={card}
          idx={idx}
          sourceMeta={card.sourceId ? (sourceIndexMap.get(card.sourceId) ?? null) : null}
          splitTag={splitActive ? (p.splitPreview?.pageGroupMap.get(idx + 1) ?? null) : null}
          showSplitPreview={splitActive}
          isDragging={dnd.draggingIndex === idx}
          dropPos={dnd.getDropPosition(idx)}
          dragProps={dnd.getItemProps(idx)}
          onToggleSelect={p.onToggleSelect}
          onRotate={p.onRotate}
          onDuplicate={p.onDuplicate}
          onInsertBlankAfter={p.onInsertBlankAfter}
          onDelete={p.onDelete}
          onPreview={p.onPreview}
        />
      ))}
    </div>
  );
};
