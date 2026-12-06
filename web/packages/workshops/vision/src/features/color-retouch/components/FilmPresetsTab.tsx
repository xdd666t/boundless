import React, { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Loader2, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react';
import type { ColorPreset } from '../../../business';
import { cn } from '../../../shared/utils';
import {
  FILM_STYLE_PRESETS,
  type ColorAdjustments,
  type FilmStylePreset,
} from '../../../shared/webgl';

export interface FilmPresetsTabProps {
  activePresetId: string | null;
  presetIntensity: number;
  thumbnails: Record<string, string>;
  customPresets: ColorPreset[];
  disabled: boolean;
  savingPreset: boolean;
  onChangePresetIntensity: (intensity: number) => void;
  onApplyBuiltIn: (preset: FilmStylePreset) => void;
  onApplyCustom: (preset: ColorPreset) => void;
  onSaveCurrentPreset: (name: string) => Promise<boolean>;
  onDeleteCustomPreset: (id: string) => Promise<void>;
}

export const FilmPresetsTab: React.FC<FilmPresetsTabProps> = ({
  activePresetId,
  presetIntensity,
  thumbnails,
  customPresets,
  disabled,
  savingPreset,
  onChangePresetIntensity,
  onApplyBuiltIn,
  onApplyCustom,
  onSaveCurrentPreset,
  onDeleteCustomPreset,
}) => {
  const [presetName, setPresetName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
  }, []);

  const armDeleteConfirm = (id: string) => {
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    setConfirmDeleteId(id);
    confirmTimerRef.current = setTimeout(() => {
      confirmTimerRef.current = null;
      setConfirmDeleteId(null);
    }, 3000);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed || savingPreset) return;
    const saved = await onSaveCurrentPreset(trimmed);
    if (saved) setPresetName('');
  };

  return (
    <div className="space-y-3">
      {activePresetId && (
        <div
          data-testid="preset-intensity-card"
          className="space-y-1.5 rounded-xl border border-accent/40 bg-accent-soft/65 p-2.5"
        >
          <div className="flex items-center justify-between text-2xs">
            <span className="flex items-center gap-1 font-semibold text-accent-ink">
              <SlidersHorizontal className="h-3 w-3" />
              预设强度
            </span>
            <span className="font-mono text-2xs font-semibold tabular-nums text-accent-ink">
              {presetIntensity}%
            </span>
          </div>
          <input
            type="range"
            aria-label="预设强度"
            data-testid="preset-intensity-slider"
            disabled={disabled}
            min={0}
            max={100}
            step={1}
            value={presetIntensity}
            onChange={(e) => onChangePresetIntensity(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer accent-accent disabled:opacity-45"
          />
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-2xs font-semibold text-ink">
          <Sparkles className="h-3.5 w-3.5 text-accent-ink" />
          大师胶片与风格预设 (10)
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {FILM_STYLE_PRESETS.map((preset) => {
            const thumb = thumbnails[preset.id];
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                onClick={() => onApplyBuiltIn(preset)}
                className={cn(
                  'group flex flex-col overflow-hidden rounded-xl border text-left transition disabled:opacity-45',
                  active
                    ? 'border-accent bg-accent-soft ring-1 ring-accent/40'
                    : 'border-line bg-surface/80 hover:border-accent/55'
                )}
              >
                <div className="upm-checkerboard-sm relative h-[64px] w-full overflow-hidden">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={preset.name}
                      draggable={false}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-3xs text-ink-subtle">
                      {preset.tag}
                    </div>
                  )}
                  <span className="absolute right-1 top-1 rounded bg-slate-900/70 px-1 py-0.5 text-[9px] font-medium text-white">
                    {preset.tag}
                  </span>
                </div>
                <div className="truncate px-2 py-1.5 text-3xs font-semibold text-ink">
                  {preset.name}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Save custom preset */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="space-y-2 rounded-xl border border-line bg-surface/75 p-2.5"
      >
        <div className="text-2xs font-semibold text-ink">保存为我的预设</div>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={presetName}
            disabled={disabled || savingPreset}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="输入预设名称..."
            maxLength={32}
            className="min-w-0 flex-1 rounded-lg border border-line bg-canvas px-2 py-1 text-2xs text-ink outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={disabled || savingPreset || !presetName.trim()}
            className="upm-btn-primary shrink-0 px-2.5 py-1 text-2xs"
          >
            {savingPreset ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <BookmarkPlus className="h-3.5 w-3.5" />
            )}
            保存
          </button>
        </div>
      </form>

      {/* Saved user & store presets */}
      {customPresets.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-line bg-surface/75 p-2.5">
          <div className="text-2xs font-semibold text-ink">
            收藏预设库 ({customPresets.length})
          </div>
          <div className="space-y-1">
            {customPresets.map((preset) => (
              <div
                key={preset.id}
                className={cn(
                  'flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 transition',
                  activePresetId === preset.id
                    ? 'border-accent bg-accent-soft text-accent-ink'
                    : 'border-line/80 bg-canvas/70 text-ink hover:border-accent/50'
                )}
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onApplyCustom(preset)}
                  className="min-w-0 flex-1 truncate text-left text-2xs font-medium"
                >
                  {preset.name}
                </button>
                {!preset.builtIn && (
                  confirmDeleteId === preset.id ? (
                    <button
                      type="button"
                      aria-label={`确认删除预设 ${preset.name}`}
                      onClick={() => {
                        if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
                        confirmTimerRef.current = null;
                        setConfirmDeleteId(null);
                        void onDeleteCustomPreset(preset.id);
                      }}
                      className="inline-flex h-5 shrink-0 items-center rounded bg-danger px-1.5 text-[10px] font-semibold leading-none text-white transition hover:opacity-90"
                    >
                      确认?
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`删除预设 ${preset.name}`}
                      onClick={() => armDeleteConfirm(preset.id)}
                      className="upm-icon-btn h-5 w-5 shrink-0 text-ink-subtle hover:text-danger"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export type { ColorAdjustments };
