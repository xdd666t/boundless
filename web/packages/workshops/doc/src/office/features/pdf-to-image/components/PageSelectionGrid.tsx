import React from 'react';
import { Check, Loader2 } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { PageThumbnailItem } from '../types';

export interface PageSelectionGridProps {
  totalPages: number;
  thumbnails: readonly PageThumbnailItem[];
  selectedPages: readonly number[];
  rangeText: string;
  rangeError: string | null;
  loadingThumbs: boolean;
  onRangeTextChange: (value: string) => void;
  onTogglePage: (pageNumber: number) => void;
  onSelectSinglePage: (pageNumber: number) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onInvertSelection: () => void;
  onSelectOdd: () => void;
  onSelectEven: () => void;
}

export const PageSelectionGrid: React.FC<PageSelectionGridProps> = (p) => {
  const selectedSet = new Set(p.selectedPages);
  const thumbMap = new Map(p.thumbnails.map((t) => [t.pageNumber, t]));
  const allNumbers = Array.from({ length: p.totalPages }, (_, i) => i + 1);

  return (
    <section className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-bold text-ink">
            选页范围（已选 {p.selectedPages.length} / {p.totalPages} 页）
          </h2>
          {p.loadingThumbs && (
            <span className="inline-flex items-center gap-1 text-2xs text-ink-muted">
              <Loader2 className="h-3 w-3 animate-spin text-accent-ink" />
              渲染缩略图 {p.thumbnails.length}/{p.totalPages}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" onClick={p.onSelectAll} className="om-btn-secondary px-2 py-1 text-2xs">
            全选
          </button>
          <button
            type="button"
            disabled={p.selectedPages.length === 0}
            onClick={p.onClearSelection}
            className="om-btn-secondary px-2 py-1 text-2xs"
          >
            清空
          </button>
          <button type="button" onClick={p.onInvertSelection} className="om-btn-secondary px-2 py-1 text-2xs">
            反选
          </button>
          <button type="button" onClick={p.onSelectOdd} className="om-btn-secondary px-2 py-1 text-2xs">
            奇数页
          </button>
          <button type="button" onClick={p.onSelectEven} className="om-btn-secondary px-2 py-1 text-2xs">
            偶数页
          </button>
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-2xs font-medium text-ink-muted">页码区间</span>
          <input
            type="text"
            value={p.rangeText}
            onChange={(e) => p.onRangeTextChange(e.target.value)}
            placeholder="例如：1-3, 5, 8-10（双击缩略图仅选单页）"
            aria-label="页码区间输入"
            aria-invalid={Boolean(p.rangeError)}
            className={cn('om-input py-1 font-mono text-xs', p.rangeError && 'border-danger')}
          />
        </div>
        {p.rangeError && <p className="text-2xs text-danger">{p.rangeError}</p>}
      </div>

      <div className="grid max-h-[340px] grid-cols-3 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-4 md:grid-cols-5">
        {allNumbers.map((pageNum) => {
          const thumb = thumbMap.get(pageNum);
          const isSelected = selectedSet.has(pageNum);
          const isOnlySelected = isSelected && p.selectedPages.length === 1;
          return (
            <div
              key={pageNum}
              className={cn(
                'group relative flex flex-col overflow-hidden rounded-xl border p-1.5 transition-colors',
                isSelected
                  ? 'border-accent bg-accent-soft/45 ring-1 ring-accent/40'
                  : 'border-line bg-sidebar/50 hover:border-accent/40'
              )}
            >
              <button
                type="button"
                onClick={() => p.onTogglePage(pageNum)}
                onDoubleClick={() => p.onSelectSinglePage(pageNum)}
                aria-pressed={isSelected}
                title={`点击勾选/取消第 ${pageNum} 页 · 双击仅选此页`}
                className="flex flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-lg"
              >
                <div className="relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-lg bg-white">
                  {thumb ? (
                    <img
                      src={thumb.thumbUrl}
                      alt={`第 ${pageNum} 页缩略图`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-ink-subtle" />
                  )}
                  <span
                    className={cn(
                      'absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full border transition-colors',
                      isSelected
                        ? 'border-accent bg-accent text-accent-contrast'
                        : 'border-line bg-white/90 text-transparent group-hover:border-accent/60'
                    )}
                  >
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between px-0.5 text-2xs">
                  <span className="font-mono font-semibold text-ink tabular-nums">P{pageNum}</span>
                  <span className="text-3xs text-ink-subtle">{isSelected ? '已选' : '未选'}</span>
                </div>
              </button>

              {!isOnlySelected && (
                <button
                  type="button"
                  onClick={() => p.onSelectSinglePage(pageNum)}
                  aria-label={`仅选第 ${pageNum} 页`}
                  className="pointer-events-none absolute bottom-7 right-2 rounded-md bg-slate-900/80 px-1.5 py-0.5 text-3xs font-medium text-white opacity-0 shadow-sm transition-opacity hover:bg-accent hover:text-accent-contrast group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
                >
                  仅选此页
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
