import React from 'react';
import { AlertCircle, Check, Gauge, Sparkles, Wrench } from 'lucide-react';
import { cn } from '../../../shared/utils';
import {
  COMPRESS_PRESETS,
  type CompressPresetId,
  type TargetSizeConfig,
  type TargetSizePreset,
} from '../types';

const TARGET_PRESET_PILLS: readonly { id: TargetSizePreset; label: string }[] = [
  { id: 'none', label: '不限（按上方模式）' },
  { id: '2mb', label: '≤ 2 MB' },
  { id: '5mb', label: '≤ 5 MB' },
  { id: '10mb', label: '≤ 10 MB' },
  { id: 'custom', label: '自定义' },
];

export interface CompressModeSelectorProps {
  preset: CompressPresetId;
  targetConfig: TargetSizeConfig;
  targetError?: string | null;
  disabled?: boolean;
  onSelect: (preset: CompressPresetId) => void;
  onChangeTargetConfig: (next: TargetSizeConfig) => void;
}

export const CompressModeSelector: React.FC<CompressModeSelectorProps> = ({
  preset,
  targetConfig,
  targetError,
  disabled = false,
  onSelect,
  onChangeTargetConfig,
}) => {
  const isRepair = preset === 'repair';
  const targetActive = !isRepair && targetConfig.preset !== 'none';

  return (
    <section className="space-y-2.5">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {COMPRESS_PRESETS.map((opt) => {
          const selected = preset === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(opt.id)}
              aria-pressed={selected}
              className={cn(
                'relative flex flex-col rounded-xl border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-55',
                selected
                  ? 'border-accent-ink/55 bg-accent-soft/50 ring-1 ring-accent-ink/25'
                  : 'border-line bg-surface hover:border-accent-ink/45'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {opt.id === 'repair' ? (
                    <Wrench className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
                  )}
                  <span className="text-xs font-bold text-ink">{opt.title}</span>
                  <span className="rounded bg-accent/15 px-1.5 py-0.5 text-3xs font-semibold text-accent-ink">
                    {opt.tag}
                  </span>
                </div>
                {selected && (
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent text-accent-contrast">
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-2xs leading-relaxed text-ink-muted">{opt.description}</p>
              <div className={cn('mt-2 text-3xs font-medium', selected ? 'text-ink-muted' : 'text-ink-subtle')}>
                {opt.preservesVectorText ? '保留原始文字可复制可搜索' : '按清晰度压缩页面画面，大幅减小体积'}
              </div>
            </button>
          );
        })}
      </div>

      <div
        className={cn(
          'rounded-xl border border-line bg-surface px-3.5 py-2.5 shadow-soft transition-opacity',
          (disabled || isRepair) && 'opacity-65'
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-2xs font-semibold text-ink">
              <Gauge className="h-3.5 w-3.5 text-accent-ink" />
              目标体积达标
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {TARGET_PRESET_PILLS.map((pill) => {
                const active = !isRepair && targetConfig.preset === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    disabled={disabled || isRepair}
                    onClick={() => onChangeTargetConfig({ ...targetConfig, preset: pill.id })}
                    className={cn(
                      'whitespace-nowrap rounded-lg border px-2 py-1 text-2xs font-medium transition-colors disabled:cursor-not-allowed',
                      active
                        ? 'border-accent-ink/55 bg-accent-soft text-accent-ink'
                        : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
                    )}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          {!isRepair && targetConfig.preset === 'custom' && (
            <label className="inline-flex items-center gap-1.5 text-2xs text-ink-muted">
              <input
                type="number"
                min={0.1}
                max={200}
                step={0.5}
                disabled={disabled}
                aria-label="自定义目标体积（MB）"
                value={targetConfig.customMb}
                onChange={(e) =>
                  onChangeTargetConfig({ ...targetConfig, customMb: e.target.value })
                }
                className={cn(
                  'om-input w-20 py-1 text-center font-mono text-xs',
                  targetError && 'border-danger focus:border-danger'
                )}
              />
              <span className="font-mono font-semibold text-ink">MB</span>
            </label>
          )}
        </div>

        {isRepair ? (
          <p className="mt-1.5 text-3xs text-ink-subtle">
            结构修复模式仅修复受损文档结构并优化打开速度，不按目标体积压缩画面。
          </p>
        ) : targetError ? (
          <p role="alert" className="mt-1.5 inline-flex items-center gap-1 text-2xs font-medium text-danger">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {targetError}
          </p>
        ) : targetActive ? (
          <p className="mt-1.5 text-3xs text-accent-ink">
            已启用目标体积智能逼近：引擎将从原始母本按画质由高到低阶梯试探，命中首个达标档位即止，优先保留清晰度。
          </p>
        ) : null}
      </div>
    </section>
  );
};
