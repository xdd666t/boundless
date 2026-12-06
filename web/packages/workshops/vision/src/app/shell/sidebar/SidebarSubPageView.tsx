import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bookmark, Clock, Palette, Trash2, Workflow } from 'lucide-react';
import {
  TOOL_META_MAP,
  type ColorPreset,
  type PipelineRecipe,
  type ProcessHistoryEntry,
} from '../../../business';
import { cn, formatBytes, formatPercentDelta, formatRelativeTime } from '../../../shared/utils';

const PRESET_CATEGORY_LABELS: Record<ColorPreset['category'], string> = {
  film: '胶片',
  portrait: '人像',
  landscape: '风景',
  mono: '黑白',
  custom: '自定义',
};

export interface SidebarSubPageViewProps {
  page: 'history' | 'presets';
  history: ProcessHistoryEntry[];
  recipes: PipelineRecipe[];
  colorPresets: ColorPreset[];
  onBackMain: () => void;
  onClearHistory: () => void;
  onSelectHistoryEntry: (entry: ProcessHistoryEntry) => void;
  onSelectRecipe: (recipe: PipelineRecipe) => void;
  onSelectColorPreset: (preset: ColorPreset) => void;
}

export const SidebarSubPageView: React.FC<SidebarSubPageViewProps> = ({
  page,
  history,
  recipes,
  colorPresets,
  onBackMain,
  onClearHistory,
  onSelectHistoryEntry,
  onSelectRecipe,
  onSelectColorPreset,
}) => {
  const isHistory = page === 'history';
  const title = isHistory ? '处理历史' : '配方预设';
  const count = isHistory ? history.length : recipes.length + colorPresets.length;
  const [confirmClear, setConfirmClear] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetClearConfirm = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setConfirmClear(false);
  };

  useEffect(() => {
    resetClearConfirm();
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [page]);

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setConfirmClear(false);
      }, 3000);
      return;
    }
    resetClearConfirm();
    onClearHistory();
  };

  return (
    <div
      key={`sidebar-page-${page}`}
      data-sidebar-subpage={page}
      className="nm-animate-page-forward flex min-h-0 flex-1 flex-col"
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-1 border-b border-line/80 px-2">
        <button
          type="button"
          onClick={() => {
            resetClearConfirm();
            onBackMain();
          }}
          aria-label={`返回工作台主页（${title} ${count}）`}
          className="flex min-w-0 items-center gap-1 rounded-lg px-1.5 py-1 text-[13px] font-semibold text-ink transition hover:bg-surface-hover"
          title="返回工作台主页"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-accent-ink" strokeWidth={2.1} />
          <span className="whitespace-nowrap">{title}</span>
          <span className="shrink-0 rounded-full bg-surface-muted px-1.5 py-[1px] text-[11px] font-medium tabular-nums text-ink-muted">
            {count}
          </span>
        </button>

        {isHistory && history.length > 0 && (
          <button
            type="button"
            onClick={handleClearClick}
            aria-label={confirmClear ? '确认清空处理历史' : '清空处理历史'}
            className={cn(
              'shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[11.5px] font-medium transition',
              confirmClear
                ? 'bg-danger font-semibold text-white hover:opacity-90'
                : 'text-danger hover:bg-danger/10'
            )}
            title={confirmClear ? '再次点击立即清空全部处理历史' : '清空处理历史记录'}
          >
            {confirmClear ? '确认?' : '清空'}
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2.5 py-2">
        {isHistory ? (
          history.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-3 py-10 text-center text-[12.5px] text-ink-subtle">
              <Clock className="mb-2 h-5 w-5 opacity-60" />
              <span>暂无处理历史记录</span>
            </div>
          ) : (
            history.map((entry) => {
              const saved = entry.processedSize < entry.originalSize;
              const grew = entry.processedSize > entry.originalSize;
              const toolLabel = TOOL_META_MAP[entry.toolId]?.shortLabel ?? entry.toolId;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onSelectHistoryEntry(entry)}
                  title={`前往「${TOOL_META_MAP[entry.toolId]?.label ?? entry.toolId}」工坊`}
                  className="block w-full rounded-[8px] border border-line/70 bg-surface/75 px-2.5 py-2 text-left text-xs transition hover:border-accent/45 hover:bg-surface-hover/80"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-ink">{entry.fileName}</span>
                    <span
                      className={cn(
                        'shrink-0 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold',
                        saved
                          ? 'bg-success/15 text-success'
                          : grew
                            ? 'bg-warning/15 text-warning'
                            : 'bg-surface-muted text-ink-muted'
                      )}
                    >
                      {formatPercentDelta(entry.originalSize, entry.processedSize)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-ink-subtle">
                    <span className="truncate">
                      {toolLabel} · {entry.sourceFormat.toUpperCase()}→{entry.targetFormat.toUpperCase()}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {formatBytes(entry.processedSize)} · {formatRelativeTime(entry.createdAt)}
                    </span>
                  </div>
                </button>
              );
            })
          )
        ) : (
          <div className="space-y-3">
            <div>
              <div className="mb-1 flex items-center gap-1.5 px-1 text-[11.5px] font-semibold text-ink-muted">
                <Workflow className="h-3.5 w-3.5 text-accent-ink" />
                <span>流水线配方 ({recipes.length})</span>
              </div>
              <div className="space-y-1">
                {recipes.map((recipe) => (
                  <button
                    key={recipe.id}
                    type="button"
                    onClick={() => onSelectRecipe(recipe)}
                    className="flex w-full flex-col rounded-[8px] border border-line/70 bg-surface/75 px-2.5 py-2 text-left transition hover:border-accent/45 hover:bg-surface-hover/80"
                  >
                    <span className="truncate text-[12.5px] font-medium text-ink">{recipe.name}</span>
                    <span className="mt-0.5 line-clamp-2 text-[11px] text-ink-subtle">
                      {recipe.description}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center gap-1.5 px-1 text-[11.5px] font-semibold text-ink-muted">
                <Palette className="h-3.5 w-3.5 text-accent-ink" />
                <span>调色预设 ({colorPresets.length})</span>
              </div>
              <div className="space-y-1">
                {colorPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectColorPreset(preset)}
                    className="flex w-full items-center justify-between gap-2 rounded-[8px] border border-line/70 bg-surface/75 px-2.5 py-1.5 text-left transition hover:border-accent/45 hover:bg-surface-hover/80"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Bookmark className="h-3 w-3 shrink-0 text-accent-ink" />
                      <span className="truncate text-[12.5px] font-medium text-ink">
                        {preset.name}
                      </span>
                    </span>
                    <span className="shrink-0 rounded bg-surface-muted px-1.5 py-0.5 text-[10.5px] text-ink-subtle">
                      {PRESET_CATEGORY_LABELS[preset.category] ?? preset.category}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {recipes.length === 0 && colorPresets.length === 0 && (
              <div className="flex flex-col items-center py-8 text-xs text-ink-subtle">
                <Trash2 className="mb-1.5 h-4 w-4 opacity-50" />
                <span>暂无收藏配方与预设</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
