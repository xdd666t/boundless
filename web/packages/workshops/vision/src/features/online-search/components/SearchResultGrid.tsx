import React, { useEffect, useRef } from 'react';
import { Loader2, RefreshCw, SearchX, WifiOff } from 'lucide-react';
import type { ToolId } from '../../../business';
import type { JustifiedLayoutResult } from '../services/justifiedLayout';
import type { OnlineImageItem } from '../types';
import { SearchImageCard } from './SearchImageCard';

export interface SearchResultGridProps {
  layout: JustifiedLayoutResult;
  totalCount: number;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  transparentMode: boolean;
  selectedIds: ReadonlySet<string>;
  enqueuedMap: Readonly<Record<string, string>>;
  busyItemIds: ReadonlySet<string>;
  focusedIndex: number;
  initialScrollTop: number;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onScrollTopChange: (scrollTop: number) => void;
  onFocusCard: (index: number) => void;
  onToggleSelect: (index: number, shiftKey: boolean) => void;
  onEnqueue: (item: OnlineImageItem) => void;
  onSendToTool: (item: OnlineImageItem, toolId: ToolId) => void;
  onOpenLightbox: (index: number) => void;
  onSearchSimilar?: (item: OnlineImageItem) => void;
  onOpenContextMenu?: (index: number, x: number, y: number) => void;
  onMarkBroken: (id: string) => void;
  onLoadMore: () => void;
  hideLoadMore?: boolean;
  allSourcesFailed?: boolean;
  onRetrySearch?: () => void;
  onRetry: () => void;
  onResetFilters: () => void;
}

const SkeletonRows: React.FC = () => (
  <div className="space-y-2 py-1">
    {[
      [28, 22, 26, 24],
      [22, 30, 24, 24],
      [26, 24, 22, 28],
    ].map((row, rIdx) => (
      <div key={rIdx} className="flex gap-2">
        {row.map((flexBasis, cIdx) => (
          <div
            key={cIdx}
            style={{ flexBasis: `${flexBasis}%` }}
            className="h-[164px] animate-pulse rounded-xl bg-surface-muted/85"
          />
        ))}
      </div>
    ))}
  </div>
);

export const SearchResultGrid: React.FC<SearchResultGridProps> = (p) => {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const restoredScrollRef = useRef(false);
  const loadMoreRef = useRef(p.onLoadMore);
  loadMoreRef.current = p.onLoadMore;

  useEffect(() => {
    if (restoredScrollRef.current || p.initialScrollTop <= 0 || p.totalCount === 0) return;
    const el = p.containerRef.current;
    if (!el) return;
    restoredScrollRef.current = true;
    requestAnimationFrame(() => {
      el.scrollTop = p.initialScrollTop;
    });
  }, [p.initialScrollTop, p.totalCount, p.containerRef]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMoreRef.current();
      },
      { rootMargin: '220px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [p.totalCount, p.hasMore]);

  useEffect(() => {
    if (p.focusedIndex < 0) return;
    const card = p.containerRef.current?.querySelector<HTMLElement>(
      `[data-search-card-idx="${p.focusedIndex}"]`
    );
    if (typeof card?.scrollIntoView === 'function') {
      card.scrollIntoView({ block: 'nearest' });
    }
  }, [p.focusedIndex, p.containerRef]);

  return (
    <div
      ref={p.containerRef}
      onScroll={(e) => p.onScrollTopChange(e.currentTarget.scrollTop)}
      className="nm-scroll-stable min-h-0 flex-1 overflow-y-auto px-3 pb-16 pt-2"
    >
      {p.loading && p.totalCount === 0 ? (
        <SkeletonRows />
      ) : p.totalCount === 0 && p.allSourcesFailed ? (
        <div
          data-testid="search-offline-empty"
          className="flex flex-col items-center justify-center py-20 text-center"
        >
          <WifiOff className="mb-3 h-10 w-10 text-warning/80" strokeWidth={1.6} />
          <p className="text-sm font-semibold text-ink">当前网络不可用或图源响应超时</p>
          <p className="mt-1 text-xs text-ink-subtle">
            本地 7 大图像处理工坊仍可 100% 离线使用
          </p>
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={p.onRetrySearch ?? p.onRetry}
              className="upm-btn-primary text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试连接
            </button>
          </div>
        </div>
      ) : p.totalCount === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <SearchX className="mb-3 h-10 w-10 text-ink-subtle/65" strokeWidth={1.5} />
          <p className="text-sm font-semibold text-ink">未找到匹配的在线图片</p>
          <p className="mt-1 text-xs text-ink-subtle">
            请尝试更换关键词、放宽画幅/免扣筛选，或切换其他图源重试
          </p>
          <div className="mt-4 flex items-center gap-2">
            <button type="button" onClick={p.onResetFilters} className="upm-btn-secondary text-xs">
              重置筛选条件
            </button>
            <button type="button" onClick={p.onRetry} className="upm-btn-primary text-xs">
              重新搜索
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2" data-testid="online-search-grid">
          {p.layout.rows.map((row) => (
            <div key={row.rowIndex} className="flex items-stretch gap-2">
              {row.items.map((cell) => (
                <SearchImageCard
                  key={cell.item.id}
                  item={cell.item}
                  index={cell.index}
                  width={cell.width}
                  height={cell.height}
                  transparentMode={p.transparentMode}
                  selected={p.selectedIds.has(cell.item.id)}
                  hasAnySelection={p.selectedIds.size > 0}
                  enqueued={Boolean(p.enqueuedMap[cell.item.id])}
                  busy={p.busyItemIds.has(cell.item.id)}
                  focused={p.focusedIndex === cell.index}
                  onFocusCard={p.onFocusCard}
                  onToggleSelect={p.onToggleSelect}
                  onEnqueue={p.onEnqueue}
                  onSendToTool={p.onSendToTool}
                  onOpenLightbox={p.onOpenLightbox}
                  onSearchSimilar={p.onSearchSimilar}
                  onOpenContextMenu={p.onOpenContextMenu}
                  onMarkBroken={p.onMarkBroken}
                />
              ))}
            </div>
          ))}

          <div ref={sentinelRef} className="flex justify-center pt-4">
            {p.hideLoadMore ? (
              <span className="text-3xs text-ink-subtle">已展示全部以图搜图结果</span>
            ) : p.loadingMore ? (
              <div className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-ink" />
                <span>正在加载更多素材…</span>
              </div>
            ) : p.hasMore ? (
              <button
                type="button"
                onClick={p.onLoadMore}
                className="upm-btn-secondary px-4 py-1.5 text-xs"
              >
                加载更多素材
              </button>
            ) : (
              <span className="text-3xs text-ink-subtle">已展示全部聚合结果</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
