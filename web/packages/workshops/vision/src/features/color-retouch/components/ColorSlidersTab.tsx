import React, { useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Sparkles } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { ColorAdjustments } from '../../../shared/webgl';
import { COLOR_SLIDER_GROUPS, type SliderGroupDef } from '../types';

export interface ColorSlidersTabProps {
  adjustments: ColorAdjustments;
  disabled: boolean;
  onAutoEnhance: () => void;
  onChangeField: (key: keyof ColorAdjustments, value: number) => void;
  onResetField: (key: keyof ColorAdjustments) => void;
  onResetGroup: (keys: ReadonlyArray<keyof ColorAdjustments>) => void;
}

const SliderGroupSection: React.FC<{
  group: SliderGroupDef;
  adjustments: ColorAdjustments;
  disabled: boolean;
  collapsible?: boolean;
  expanded: boolean;
  onToggleExpand?: () => void;
  onChangeField: (key: keyof ColorAdjustments, value: number) => void;
  onResetField: (key: keyof ColorAdjustments) => void;
  onResetGroup: (keys: ReadonlyArray<keyof ColorAdjustments>) => void;
}> = ({
  group,
  adjustments,
  disabled,
  collapsible,
  expanded,
  onToggleExpand,
  onChangeField,
  onResetField,
  onResetGroup,
}) => {
  const modifiedCount = group.fields.filter((f) => adjustments[f.key] !== 0).length;
  const groupKeys = group.fields.map((f) => f.key);

  return (
    <section className="space-y-2 rounded-xl border border-line bg-surface/75 p-2.5">
      <div className="flex items-center justify-between gap-1.5">
        {collapsible ? (
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            data-testid={`slider-group-toggle-${group.id}`}
            className="flex min-w-0 flex-1 items-center gap-1 text-left text-2xs font-semibold text-ink transition hover:text-accent-ink"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
            )}
            <span className="truncate">{group.title}</span>
            {modifiedCount > 0 && (
              <span
                data-testid={`slider-group-badge-${group.id}`}
                className="ml-0.5 inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-accent px-1 font-mono text-[10px] font-semibold text-accent-contrast"
              >
                {modifiedCount}
              </span>
            )}
          </button>
        ) : (
          <div className="flex min-w-0 items-center gap-1.5 text-2xs font-semibold text-ink">
            <span className="truncate">{group.title}</span>
            {modifiedCount > 0 && (
              <span className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
            )}
          </div>
        )}

        {modifiedCount > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onResetGroup(groupKeys)}
            title={`重置「${group.title}」`}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-3xs font-medium text-ink-muted transition hover:bg-surface-hover hover:text-accent-ink disabled:opacity-40"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            重置本组
          </button>
        )}
      </div>

      {expanded && (
        <div className="space-y-2.5 pt-0.5">
          {group.fields.map((field) => {
            const val = adjustments[field.key];
            const isActive = val !== 0;
            return (
              <div key={field.key} className="space-y-1">
                <div className="flex items-center justify-between text-2xs">
                  <span
                    onDoubleClick={() => onResetField(field.key)}
                    title={field.title ? `${field.title}（双击重置为 0）` : '双击重置为 0'}
                    className="cursor-pointer select-none font-medium text-ink-muted transition hover:text-accent-ink"
                  >
                    {field.label}
                  </span>
                  <span
                    className={cn(
                      'font-mono text-3xs tabular-nums transition-colors',
                      isActive ? 'font-semibold text-accent-ink' : 'font-normal text-ink-subtle'
                    )}
                  >
                    {val > 0 && field.min < 0 ? `+${val}` : val}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label={field.label}
                  disabled={disabled}
                  min={field.min}
                  max={field.max}
                  step={field.step ?? 1}
                  value={val}
                  onChange={(e) => onChangeField(field.key, Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-accent disabled:opacity-45"
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export const ColorSlidersTab: React.FC<ColorSlidersTabProps> = ({
  adjustments,
  disabled,
  onAutoEnhance,
  onChangeField,
  onResetField,
  onResetGroup,
}) => {
  const [detailExpanded, setDetailExpanded] = useState(false);

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        disabled={disabled}
        onClick={onAutoEnhance}
        data-testid="color-auto-enhance-btn"
        title="分析画面直方图与色偏，一键生成克制自然的光影建议（双击滑块标题可单重置）"
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-accent/35 bg-accent-soft/75 px-3 py-2 text-left transition hover:border-accent/65 hover:bg-accent-soft disabled:cursor-not-allowed disabled:border-line disabled:bg-[var(--mote-disabled-bg)] disabled:text-[var(--mote-disabled-fg)]"
      >
        <span className="flex items-center gap-1.5 text-2xs font-semibold text-accent-ink">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
          自动光影
        </span>
        <span className="truncate text-3xs text-ink-muted">一键通透 · 双击项归零</span>
      </button>

      {COLOR_SLIDER_GROUPS.map((group) => {
        const isDetail = group.id === 'detail';
        return (
          <SliderGroupSection
            key={group.id}
            group={group}
            adjustments={adjustments}
            disabled={disabled}
            collapsible={isDetail}
            expanded={isDetail ? detailExpanded : true}
            onToggleExpand={isDetail ? () => setDetailExpanded((v) => !v) : undefined}
            onChangeField={onChangeField}
            onResetField={onResetField}
            onResetGroup={onResetGroup}
          />
        );
      })}
    </div>
  );
};
