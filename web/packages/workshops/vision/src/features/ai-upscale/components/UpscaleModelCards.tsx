import React, { useMemo, useState } from 'react';
import { Check, FolderPlus, Sparkles, X } from 'lucide-react';
import type { UpscaleModelInfo } from '../../../shared/platform';
import { cn } from '../../../shared/utils';
import type { UpscaleCategoryFilter } from '../types';

export interface UpscaleModelCardsProps {
  models: readonly UpscaleModelInfo[];
  selectedModelId: string;
  customModelsDir: string;
  disabled?: boolean;
  onSelectModel: (id: string) => void;
  onPickCustomDir: () => void;
  onClearCustomDir: () => void;
}

const CATEGORY_TABS: ReadonlyArray<{ id: UpscaleCategoryFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'photo', label: '写真' },
  { id: 'anime', label: '动漫' },
  { id: 'sharp', label: '锐化' },
  { id: 'fast', label: '极速' },
  { id: 'custom', label: '自定义' },
];

const CATEGORY_TAG_LABEL: Record<UpscaleModelInfo['category'], string> = {
  photo: '写真',
  anime: '动漫',
  sharp: '锐化',
  fast: '极速',
  custom: '自定义',
};

export const UpscaleModelCards: React.FC<UpscaleModelCardsProps> = ({
  models,
  selectedModelId,
  customModelsDir,
  disabled = false,
  onSelectModel,
  onPickCustomDir,
  onClearCustomDir,
}) => {
  const [category, setCategory] = useState<UpscaleCategoryFilter>('all');

  const hasCustom = useMemo(
    () => Boolean(customModelsDir) || models.some((m) => m.source === 'custom' || m.category === 'custom'),
    [customModelsDir, models]
  );

  const visibleTabs = useMemo(
    () => CATEGORY_TABS.filter((t) => t.id !== 'custom' || hasCustom),
    [hasCustom]
  );

  const filteredModels = useMemo(() => {
    if (category === 'all') return models;
    return models.filter((m) => m.category === category);
  }, [category, models]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-ink">AI 场景模型</span>
        <button
          type="button"
          disabled={disabled}
          onClick={onPickCustomDir}
          title="挂载外部 NCNN 模型目录（.param + .bin）"
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium text-accent-ink transition hover:bg-accent-soft/70 disabled:opacity-50"
        >
          <FolderPlus className="h-3 w-3" />
          自定义目录
        </button>
      </div>

      {customModelsDir && (
        <div className="flex items-center justify-between gap-1.5 rounded-lg border border-accent/30 bg-accent-soft/40 px-2 py-1 text-[10.5px] text-ink-muted">
          <span className="min-w-0 truncate font-mono" title={customModelsDir}>
            {customModelsDir}
          </span>
          <button
            type="button"
            onClick={onClearCustomDir}
            aria-label="移除自定义模型目录"
            className="shrink-0 rounded p-0.5 text-ink-subtle transition hover:bg-surface hover:text-ink"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      <div
        role="tablist"
        aria-label="超分模型场景筛选"
        className="flex flex-wrap gap-1 rounded-lg bg-surface-muted/75 p-0.5"
      >
        {visibleTabs.map((tab) => {
          const active = category === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCategory(tab.id)}
              className={cn(
                'flex-1 whitespace-nowrap rounded-md px-1.5 py-1 text-[10.5px] font-medium transition',
                active ? 'bg-surface font-semibold text-accent-ink shadow-soft' : 'text-ink-muted hover:text-ink'
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div role="radiogroup" aria-label="选择超分模型" className="space-y-1.5">
        {filteredModels.map((model) => {
          const selected = model.id === selectedModelId;
          return (
            <button
              key={model.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              data-testid={`upscale-model-${model.id}`}
              onClick={() => onSelectModel(model.id)}
              className={cn(
                'group relative flex w-full flex-col gap-0.5 rounded-xl border px-2.5 py-2 text-left transition-all disabled:opacity-55',
                selected
                  ? 'border-accent/65 bg-accent-soft/55 shadow-soft'
                  : 'border-line/85 bg-surface/70 hover:border-line-strong hover:bg-surface-hover/70'
              )}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Sparkles
                    className={cn(
                      'h-3 w-3 shrink-0',
                      selected ? 'text-accent-ink' : 'text-ink-subtle group-hover:text-ink-muted'
                    )}
                  />
                  <span className="truncate text-[11.5px] font-semibold text-ink">{model.displayName}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="rounded bg-surface-muted px-1 py-[1px] font-mono text-[9.5px] font-semibold text-ink-muted">
                    {CATEGORY_TAG_LABEL[model.category]} · {model.nativeScale}×
                  </span>
                  {selected && (
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-accent text-accent-contrast">
                      <Check className="h-2.5 w-2.5" strokeWidth={2.8} />
                    </span>
                  )}
                </div>
              </div>
              <p className="line-clamp-2 text-[10.5px] leading-snug text-ink-muted">{model.summary}</p>
            </button>
          );
        })}
        {filteredModels.length === 0 && (
          <div className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-[11px] text-ink-subtle">
            当前分类暂无模型，可切换「全部」或挂载自定义 NCNN 目录
          </div>
        )}
      </div>
    </div>
  );
};
