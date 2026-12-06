import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  WorkspaceAssetQuickSwitcher,
  WorkspaceHeader,
  WorkspaceTitle,
} from '../../../business';
import type {
  OnlineSearchAspectFilter,
  OnlineSearchSceneFilter,
} from '../../../shared/platform';
import { cn } from '../../../shared/utils';
import type { OnlineSearchHostPort } from '../contracts';
import {
  ASPECT_FILTER_OPTIONS,
  ONLINE_PROVIDER_METAS,
  SCENE_FILTER_OPTIONS,
  type SearchSourceMode,
} from '../types';
import { SearchToolbarPopovers } from './SearchToolbarPopovers';
import { ReverseImageTrigger } from './ReverseImageTrigger';

export interface SearchToolbarProps {
  port: OnlineSearchHostPort;
  inputRef: React.RefObject<HTMLInputElement | null>;
  inputValue: string;
  commitSeq: number;
  sceneFilter: OnlineSearchSceneFilter;
  aspectFilter: OnlineSearchAspectFilter;
  sourceMode: SearchSourceMode;
  suggestions: readonly string[];
  history: readonly string[];
  reverseImageActive?: boolean;
  onInputChange: (val: string) => void;
  onCompositionStart: () => void;
  onCompositionEnd: (val: string) => void;
  onCommitSearch: (val: string) => void;
  onEnterGridNavigation: () => void;
  onChangeScene: (val: OnlineSearchSceneFilter) => void;
  onChangeAspect: (val: OnlineSearchAspectFilter) => void;
  onChangeSourceMode: (val: SearchSourceMode) => void;
  onClearHistory: () => void;
  onSearchActiveAsset?: () => void;
  onSearchClipboardImage?: () => void;
  onPickLocalImage?: () => void;
  onSelectLocalImageFile?: (file: File) => void;
}

const SOURCE_DROPDOWN_LABEL: Record<string, string> = {
  aggregate: '全网聚合',
  cc: '知识共享 CC',
};

export const SearchToolbar: React.FC<SearchToolbarProps> = (p) => {
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const filterBtnRef = useRef<HTMLButtonElement | null>(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);

  useEffect(() => {
    setSuggestOpen(false);
  }, [p.commitSeq]);

  const aspectLabel = useMemo(
    () => ASPECT_FILTER_OPTIONS.find((o) => o.value === p.aspectFilter)?.shortLabel ?? '画幅',
    [p.aspectFilter]
  );

  const sourceLabel = useMemo(() => {
    if (SOURCE_DROPDOWN_LABEL[p.sourceMode]) return SOURCE_DROPDOWN_LABEL[p.sourceMode];
    return ONLINE_PROVIDER_METAS.find((m) => m.id === p.sourceMode)?.shortLabel ?? '全网聚合';
  }, [p.sourceMode]);

  const activeFilterCount =
    (p.aspectFilter !== 'all' ? 1 : 0) + (p.sourceMode !== 'aggregate' ? 1 : 0);
  const filterButtonLabel =
    activeFilterCount === 0
      ? '筛选'
      : activeFilterCount === 1
        ? p.aspectFilter !== 'all'
          ? aspectLabel
          : sourceLabel
        : `筛选·${activeFilterCount}`;
  const filterButtonTitle =
    activeFilterCount === 0
      ? '筛选画幅比例与图源范围'
      : `当前筛选：${aspectLabel} · ${sourceLabel}`;

  const showSuggestPopover =
    suggestOpen &&
    (p.suggestions.length > 0 || (p.inputValue.trim() === '' && p.history.length > 0));

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      setSuggestOpen(false);
      p.onCommitSearch(p.inputValue);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setSuggestOpen(false);
      if (p.inputValue) p.onInputChange('');
      else p.inputRef.current?.blur();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSuggestOpen(false);
      p.inputRef.current?.blur();
      p.onEnterGridNavigation();
    }
  };

  return (
    <WorkspaceHeader className="gap-1.5 pr-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {p.port.sidebarCollapsed && (
          <WorkspaceTitle
            title="全网搜图"
            activeTool={p.port.activeTool}
            orderedToolIds={p.port.orderedToolIds}
            showToolSwitcher
            isOnlineSearchActive
            onSelectTool={p.port.onSelectTool}
            onOpenOnlineSearch={p.port.onOpenOnlineSearch}
          />
        )}

        <div
          ref={searchBoxRef}
          className="relative flex h-8 min-w-[140px] flex-1 items-center rounded-lg border border-line-strong/80 bg-surface px-2 transition focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15"
        >
          <Search className="mr-1.5 h-3.5 w-3.5 shrink-0 text-ink-subtle" />
          <input
            ref={p.inputRef}
            type="text"
            value={p.inputValue}
            onChange={(e) => {
              p.onInputChange(e.target.value);
              if (document.activeElement === e.currentTarget) {
                setSuggestOpen(true);
              }
            }}
            onCompositionStart={p.onCompositionStart}
            onCompositionEnd={(e) => {
              p.onCompositionEnd(e.currentTarget.value);
              if (document.activeElement === e.currentTarget) {
                setSuggestOpen(true);
              }
            }}
            onBlur={() => setSuggestOpen(false)}
            onKeyDown={handleInputKeyDown}
            placeholder="全网搜图（输入关键词，或 Ctrl+V 贴图搜相似…）"
            aria-label="全网搜图关键词"
            data-testid="online-search-input"
            className="min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-ink-subtle"
          />
          {p.inputValue && (
            <button
              type="button"
              onClick={() => {
                setSuggestOpen(false);
                p.onInputChange('');
                p.inputRef.current?.focus();
              }}
              aria-label="清空搜索词"
              className="ml-1 flex h-5 w-5 shrink-0 items-center justify-center rounded text-ink-subtle hover:bg-surface-hover hover:text-ink"
            >
              <X className="h-3 w-3" />
            </button>
          )}
          {(p.onSearchClipboardImage || p.onPickLocalImage || p.onSelectLocalImageFile) && (
            <ReverseImageTrigger
              active={p.reverseImageActive}
              activeAsset={p.port.activeAsset}
              onSearchActiveAsset={p.onSearchActiveAsset}
              onSearchClipboard={p.onSearchClipboardImage}
              onPickLocal={p.onPickLocalImage}
              onSelectLocalFile={p.onSelectLocalImageFile}
            />
          )}
        </div>

        <div
          role="radiogroup"
          aria-label="素材场景筛选"
          className="flex shrink-0 items-center gap-0.5 rounded-lg bg-surface-muted/80 p-0.5"
        >
          {SCENE_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={p.sceneFilter === opt.value}
              title={opt.title}
              onClick={() => p.onChangeScene(opt.value)}
              className={cn(
                'shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-2xs font-medium transition',
                p.sceneFilter === opt.value
                  ? 'bg-surface font-semibold text-accent-ink shadow-soft'
                  : 'text-ink-muted hover:text-ink'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          ref={filterBtnRef}
          type="button"
          data-testid="search-filter-trigger"
          onClick={() => setFilterMenuOpen((v) => !v)}
          aria-label="画幅与图源筛选"
          aria-expanded={filterMenuOpen}
          title={filterButtonTitle}
          className={cn(
            'inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-2xs font-medium transition',
            activeFilterCount > 0
              ? 'border-accent/55 bg-accent-soft text-accent-ink'
              : 'border-line bg-sidebar/70 text-ink-muted hover:border-accent/35 hover:text-ink',
            filterMenuOpen && 'ring-1 ring-accent/40'
          )}
        >
          <SlidersHorizontal className="h-3 w-3 shrink-0" />
          <span>{filterButtonLabel}</span>
          {activeFilterCount > 0 && (
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
          )}
          <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
        </button>
      </div>

      {p.port.assets.length > 0 && (
        <div className="flex shrink-0 items-center gap-1.5">
          <WorkspaceAssetQuickSwitcher
            assets={p.port.assets}
            activeAsset={p.port.activeAsset}
            onSelectAsset={p.port.onSelectAsset}
            onSelectAdjacent={p.port.onSelectAdjacent}
            onRemoveAsset={p.port.onRemoveAsset}
            onImportFiles={p.port.onImportFiles}
          />
        </div>
      )}

      <SearchToolbarPopovers
        searchBoxRef={searchBoxRef}
        filterBtnRef={filterBtnRef}
        showSuggestPopover={showSuggestPopover}
        filterMenuOpen={filterMenuOpen}
        suggestions={p.suggestions}
        history={p.history}
        aspectFilter={p.aspectFilter}
        sourceMode={p.sourceMode}
        onCloseSuggest={() => setSuggestOpen(false)}
        onCloseFilter={() => setFilterMenuOpen(false)}
        onPickQuery={(word) => {
          setSuggestOpen(false);
          p.onInputChange(word);
          p.onCommitSearch(word);
        }}
        onClearHistory={p.onClearHistory}
        onChangeAspect={p.onChangeAspect}
        onChangeSourceMode={p.onChangeSourceMode}
      />
    </WorkspaceHeader>
  );
};
