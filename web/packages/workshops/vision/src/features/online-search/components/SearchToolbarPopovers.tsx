import React from 'react';
import { Check, Clock, Globe, Layers, Ratio, Search, Sparkles, Trash2 } from 'lucide-react';
import type { OnlineSearchAspectFilter } from '../../../shared/platform';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { cn } from '../../../shared/utils';
import {
  ASPECT_FILTER_OPTIONS,
  ONLINE_PROVIDER_METAS,
  type SearchSourceMode,
} from '../types';

export interface SearchToolbarPopoversProps {
  searchBoxRef: React.RefObject<HTMLDivElement | null>;
  filterBtnRef: React.RefObject<HTMLButtonElement | null>;
  showSuggestPopover: boolean;
  filterMenuOpen: boolean;
  suggestions: readonly string[];
  history: readonly string[];
  aspectFilter: OnlineSearchAspectFilter;
  sourceMode: SearchSourceMode;
  onCloseSuggest: () => void;
  onCloseFilter: () => void;
  onPickQuery: (word: string) => void;
  onClearHistory: () => void;
  onChangeAspect: (val: OnlineSearchAspectFilter) => void;
  onChangeSourceMode: (val: SearchSourceMode) => void;
}

export const SearchToolbarPopovers: React.FC<SearchToolbarPopoversProps> = (p) => {
  const hasNonDefaultFilter = p.aspectFilter !== 'all' || p.sourceMode !== 'aggregate';
  return (
    <>
      <MoteAnchoredSurface
        open={p.showSuggestPopover}
        anchor={p.searchBoxRef.current}
        ignoreOutsideRefs={[p.searchBoxRef]}
        onClose={p.onCloseSuggest}
        side="bottom"
        align="start"
        sideOffset={5}
        role="dialog"
        ariaLabel="搜索联想与最近历史"
        className="nm-animate-menu w-[300px] rounded-xl border border-line bg-surface p-1.5 shadow-popover"
      >
        {p.suggestions.length > 0 ? (
          <div className="space-y-0.5">
            <div className="flex items-center gap-1 px-2 py-1 text-3xs font-semibold text-ink-subtle">
              <Sparkles className="h-3 w-3 text-accent-ink" />
              <span>热词联想</span>
            </div>
            {p.suggestions.slice(0, 6).map((word) => (
              <button
                key={word}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => p.onPickQuery(word)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
              >
                <Search className="h-3 w-3 shrink-0 text-ink-subtle" />
                <span className="truncate">{word}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-0.5">
            <div className="flex items-center justify-between px-2 py-1 text-3xs font-semibold text-ink-subtle">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                最近搜索
              </span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={p.onClearHistory}
                className="inline-flex items-center gap-0.5 text-3xs text-ink-subtle hover:text-danger"
              >
                <Trash2 className="h-3 w-3" />
                清空
              </button>
            </div>
            {p.history.slice(0, 6).map((word) => (
              <button
                key={word}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => p.onPickQuery(word)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
              >
                <Clock className="h-3 w-3 shrink-0 text-ink-subtle" />
                <span className="truncate">{word}</span>
              </button>
            ))}
          </div>
        )}
      </MoteAnchoredSurface>

      <MoteAnchoredSurface
        open={p.filterMenuOpen}
        anchor={p.filterBtnRef.current}
        ignoreOutsideRefs={[p.filterBtnRef]}
        onClose={p.onCloseFilter}
        side="bottom"
        align="end"
        sideOffset={5}
        role="dialog"
        ariaLabel="画幅与图源筛选选项"
        className="nm-animate-menu w-[224px] rounded-xl border border-line bg-surface p-2 shadow-popover"
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-1 text-3xs font-semibold text-ink-subtle">
            <span className="inline-flex items-center gap-1">
              <Ratio className="h-3 w-3" />
              画幅比例
            </span>
            {hasNonDefaultFilter && (
              <button
                type="button"
                onClick={() => {
                  p.onChangeAspect('all');
                  p.onChangeSourceMode('aggregate');
                }}
                className="text-3xs font-medium text-accent-ink hover:underline"
              >
                重置
              </button>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1" role="group" aria-label="画幅比例选项">
            {ASPECT_FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={p.aspectFilter === opt.value}
                onClick={() => p.onChangeAspect(opt.value)}
                className={cn(
                  'rounded-lg border px-1.5 py-1 text-center text-2xs font-medium transition',
                  p.aspectFilter === opt.value
                    ? 'border-accent/60 bg-accent-soft font-semibold text-accent-ink'
                    : 'border-line bg-canvas text-ink-muted hover:border-accent/35 hover:text-ink'
                )}
              >
                {opt.shortLabel}
              </button>
            ))}
          </div>
        </div>

        <div className="my-2 border-t border-line/80" />

        <div className="space-y-0.5" role="group" aria-label="图源切换选项">
          <div className="flex items-center gap-1 px-1 pb-1 text-3xs font-semibold text-ink-subtle">
            <Globe className="h-3 w-3" />
            <span>图源范围</span>
          </div>
          {(
            [
              { value: 'aggregate' as const, label: '全网聚合 (5 源竞速)' },
              { value: 'cc' as const, label: '仅知识共享 CC 源' },
            ] as const
          ).map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => p.onChangeSourceMode(item.value)}
              className={cn(
                'flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs transition',
                p.sourceMode === item.value
                  ? 'bg-accent-soft font-semibold text-accent-ink'
                  : 'text-ink hover:bg-surface-hover'
              )}
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Layers className="h-3 w-3 shrink-0" />
                {item.label}
              </span>
              {p.sourceMode === item.value && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>
          ))}
          <div className="my-1 border-t border-line/60" />
          {ONLINE_PROVIDER_METAS.map((meta) => (
            <button
              key={meta.id}
              type="button"
              onClick={() => p.onChangeSourceMode(meta.id)}
              className={cn(
                'flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs transition',
                p.sourceMode === meta.id
                  ? 'bg-accent-soft font-semibold text-accent-ink'
                  : 'text-ink hover:bg-surface-hover'
              )}
            >
              <span className="truncate">{meta.label}</span>
              {p.sourceMode === meta.id && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>
          ))}
        </div>
      </MoteAnchoredSurface>
    </>
  );
};
