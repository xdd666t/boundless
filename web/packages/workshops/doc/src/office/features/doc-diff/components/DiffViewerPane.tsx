import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, UnfoldVertical } from 'lucide-react';
import { cn } from '../../../shared/utils';
import { buildFoldedRowBlocks, buildFoldedUnifiedItems } from '../services/docDiffEngine';
import type { DiffComputationResult, DiffInlineSpan, DiffViewMode } from '../types';

function renderSpansOrText(spans: readonly DiffInlineSpan[] | undefined, fallback: string, side: 'left' | 'right') {
  if (!spans || spans.length === 0) return fallback;
  return spans.map((sp, idx) => {
    if (side === 'left' && sp.kind === 'remove') {
      return (
        <mark key={idx} className="rounded-[3px] bg-rose-500/25 px-0.5 font-semibold text-rose-800 dark:text-rose-200">
          {sp.text}
        </mark>
      );
    }
    if (side === 'right' && sp.kind === 'add') {
      return (
        <mark key={idx} className="rounded-[3px] bg-emerald-500/25 px-0.5 font-semibold text-emerald-800 dark:text-emerald-200">
          {sp.text}
        </mark>
      );
    }
    return <React.Fragment key={idx}>{sp.text}</React.Fragment>;
  });
}

export interface DiffViewerPaneProps {
  result: DiffComputationResult;
  viewMode: DiffViewMode;
  onlyChanged: boolean;
  onlyNumeric?: boolean;
  activeChangeIdx: number;
  jumpSeq?: number;
}

export const DiffViewerPane: React.FC<DiffViewerPaneProps> = ({
  result,
  viewMode,
  onlyChanged,
  onlyNumeric = false,
  activeChangeIdx,
  jumpSeq = 0,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [renderLimit, setRenderLimit] = useState(300);

  useEffect(() => {
    setExpandedIds(new Set());
    setRenderLimit(300);
  }, [result, onlyChanged, onlyNumeric, viewMode]);

  useEffect(() => {
    const target = containerRef.current?.querySelector(`[data-change-idx="${activeChangeIdx}"]`);
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeChangeIdx, viewMode, jumpSeq]);

  const expandBlock = (id: string) => {
    setExpandedIds((prev) => new Set(prev).add(id));
  };

  const foldedUnified = useMemo(
    () => (onlyChanged ? buildFoldedUnifiedItems(result.segments, expandedIds) : null),
    [result.segments, onlyChanged, expandedIds]
  );

  const splitItems = useMemo(() => {
    if (onlyChanged || onlyNumeric) {
      return buildFoldedRowBlocks(result.rows, 2, expandedIds, onlyNumeric);
    }
    return result.rows.map((row) => ({ type: 'row' as const, row }));
  }, [result.rows, onlyChanged, onlyNumeric, expandedIds]);

  useEffect(() => {
    const idx = splitItems.findIndex((it) => it.type === 'row' && it.row.changeIndex === activeChangeIdx);
    if (idx >= renderLimit) setRenderLimit(idx + 120);
  }, [activeChangeIdx, splitItems, renderLimit]);

  const visibleSplitItems = splitItems.length > renderLimit ? splitItems.slice(0, renderLimit) : splitItems;
  const remainingSplitCount = Math.max(0, splitItems.length - visibleSplitItems.length);

  if (viewMode === 'unified') {
    if (onlyChanged && result.segmentChangeCount === 0) {
      return (
        <div className="rounded-2xl border border-line bg-surface py-10 text-center text-xs text-ink-subtle">
          两份文档内容完全一致，未检测到差异
        </div>
      );
    }
    const items = foldedUnified ?? result.segments.map((segment, i) => ({ type: 'segment' as const, segment, key: `u-${i}` }));
    return (
      <div
        ref={containerRef}
        className="max-h-[460px] overflow-auto rounded-2xl border border-line bg-surface p-4 text-xs leading-7 whitespace-pre-wrap break-words"
      >
        {items.map((item) => {
          if (item.type === 'fold') {
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => expandBlock(item.id)}
                className="mx-1 my-1 inline-flex items-center gap-1 rounded-md border border-dashed border-line bg-sidebar/70 px-2 py-0.5 text-3xs font-medium text-ink-muted hover:border-accent/50 hover:text-ink"
              >
                <UnfoldVertical className="h-3 w-3" />
                ⋯ 已折叠 {item.charCount} 字一致内容（点击展开） ⋯
              </button>
            );
          }
          const seg = item.segment;
          const isFocused = seg.changeIndex !== undefined && seg.changeIndex === activeChangeIdx;
          if (seg.kind === 'add') {
            return (
              <ins
                key={item.key}
                data-change-idx={seg.changeIndex}
                className={cn(
                  'rounded bg-emerald-500/15 px-0.5 font-semibold text-emerald-700 no-underline dark:text-emerald-300',
                  isFocused && 'ring-2 ring-accent'
                )}
              >
                {seg.text}
              </ins>
            );
          }
          if (seg.kind === 'remove') {
            return (
              <del
                key={item.key}
                data-change-idx={seg.changeIndex}
                className={cn(
                  'rounded bg-rose-500/15 px-0.5 text-rose-700 dark:text-rose-300',
                  isFocused && 'ring-2 ring-accent'
                )}
              >
                {seg.text}
              </del>
            );
          }
          return <span key={item.key} className="text-ink">{seg.text}</span>;
        })}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="max-h-[460px] overflow-auto rounded-2xl border border-line bg-surface">
      <div className="sticky top-0 z-10 grid grid-cols-2 border-b border-line bg-sidebar/95 text-3xs font-semibold text-ink-subtle backdrop-blur-sm">
        <div className="border-r border-line px-3 py-1.5">基准文档 A（原文）</div>
        <div className="px-3 py-1.5">对比文档 B（修订版）</div>
      </div>
      <div className="divide-y divide-line/60 font-mono text-2xs leading-6">
        {splitItems.length === 0 ? (
          <div className="py-10 text-center text-xs text-ink-subtle">
            {onlyNumeric ? '未检测到金额/数字/日期变动条款' : '两份文档内容完全一致，未检测到差异'}
          </div>
        ) : (
          <>
            {visibleSplitItems.map((item) => {
            if (item.type === 'fold') {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => expandBlock(item.id)}
                  className="flex w-full items-center justify-center gap-1.5 bg-sidebar/55 px-3 py-1.5 font-sans text-3xs font-medium text-ink-muted transition hover:bg-surface-hover hover:text-ink"
                >
                  <UnfoldVertical className="h-3 w-3 shrink-0" />
                  ⋯ 已折叠 {item.count} 行一致条款（点击展开） ⋯
                </button>
              );
            }
            const { row } = item;
            const isFocused = row.changeIndex !== undefined && row.changeIndex === activeChangeIdx;
            return (
              <div
                key={row.id}
                data-change-idx={row.changeIndex}
                className={cn(
                  'grid grid-cols-2',
                  isFocused && 'ring-2 ring-inset ring-accent',
                  row.hasNumericChange && 'border-l-2 border-l-amber-500'
                )}
              >
                <div
                  className={cn(
                    'flex gap-2 border-r border-line px-2.5 py-1 whitespace-pre-wrap break-all',
                    (row.kind === 'remove' || row.kind === 'modify') && 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  )}
                >
                  <span className="w-7 shrink-0 select-none text-right text-3xs text-ink-subtle">{row.leftLineNo ?? ''}</span>
                  <span className="min-w-0 flex-1">{renderSpansOrText(row.leftSpans, row.leftText, 'left')}</span>
                </div>
                <div
                  className={cn(
                    'flex gap-2 px-2.5 py-1 whitespace-pre-wrap break-all',
                    (row.kind === 'add' || row.kind === 'modify') && 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  )}
                >
                  <span className="w-7 shrink-0 select-none text-right text-3xs text-ink-subtle">{row.rightLineNo ?? ''}</span>
                  <span className="min-w-0 flex-1">{renderSpansOrText(row.rightSpans, row.rightText, 'right')}</span>
                  {row.hasNumericChange && (
                    <span
                      title="此条款包含金额、数字或日期变动"
                      className="inline-flex h-5 shrink-0 items-center gap-0.5 self-start rounded bg-amber-500/15 px-1.5 font-sans text-3xs font-semibold text-amber-800 dark:text-amber-200"
                    >
                      <AlertTriangle className="h-2.5 w-2.5" />
                      数值
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          {remainingSplitCount > 0 && (
            <div className="flex items-center justify-center gap-2 bg-sidebar/40 px-3 py-2.5 font-sans text-2xs text-ink-muted">
              <span>还有 {remainingSplitCount} 行未渲染（按需加载防卡顿）</span>
              <button
                type="button"
                onClick={() => setRenderLimit((n) => n + 400)}
                className="om-btn-secondary px-2.5 py-1 text-3xs"
              >
                再加载 400 行
              </button>
              <button
                type="button"
                onClick={() => setRenderLimit(splitItems.length)}
                className="om-btn-secondary px-2.5 py-1 text-3xs"
              >
                全部展开
              </button>
            </div>
          )}
          </>
        )}
      </div>
    </div>
  );
};
