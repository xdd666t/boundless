import React from 'react';
import { Layers, Loader2, Target, X, Zap } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { BatchProgress } from '../../../shared/wasm';
import { validateTargetKb } from '../services/compressFormatHelpers';
import {
  type ArenaCandidateResult,
  type CompressEngineMode,
  type CompressParams,
  type CompressPresetId,
  type EffectiveCompressEngine,
} from '../types';
import { CompressArenaCard } from './CompressArenaCard';
import { CompressQualityCard } from './CompressQualityCard';

const ENGINE_OPTIONS: ReadonlyArray<{ value: CompressEngineMode; label: string; title?: string }> = [
  { value: 'auto', label: '智能保持' },
  { value: 'mozjpeg', label: 'JPG', title: 'JPG 智能压缩' },
  { value: 'png-lossy', label: 'PNG 有损' },
  { value: 'png-lossless', label: 'PNG 无损', title: 'PNG 像素级无损压缩' },
  { value: 'webp', label: 'WebP' },
  { value: 'avif', label: 'AVIF' },
  { value: 'svgo', label: 'SVG 精简', title: 'SVG 矢量无损精简' },
];

export interface CompressControlPanelProps {
  params: CompressParams;
  effectiveEngine: EffectiveCompressEngine;
  isSvgAsset: boolean;
  activePreset: CompressPresetId | null;
  livePreview: boolean;
  autoPreviewEligible: boolean;
  livePreviewBusy: boolean;
  targetKb: string;
  busy: boolean;
  arenaBusy: boolean;
  isProcessing: boolean;
  batchProgress: BatchProgress | null;
  batchCount: number;
  isPartialBatch: boolean;
  arenaResults: ArenaCandidateResult[];
  arenaRunSeq: number;
  activeArenaEngine: ArenaCandidateResult['engine'] | null;
  disabled: boolean;
  onChangeParams: (patch: Partial<CompressParams>) => void;
  onApplyPreset: (id: CompressPresetId) => void;
  onToggleLivePreview: () => void;
  onChangeTargetKb: (val: string) => void;
  onRunCompress: () => void;
  onRunTargetSize: (kb: number) => void;
  onRunArena: () => void;
  onAdoptArena: (candidate: ArenaCandidateResult) => void;
  onRunBatch: () => void;
  onCancelBatch: () => void;
}

export const CompressControlPanel: React.FC<CompressControlPanelProps> = React.memo((p) => {
  const { params, effectiveEngine } = p;
  const targetValidation = validateTargetKb(p.targetKb);
  const locked = p.disabled || p.isProcessing;
  const batchPercent = p.batchProgress
    ? Math.round((p.batchProgress.completed / Math.max(1, p.batchProgress.total)) * 100)
    : 0;

  return (
    <aside
      aria-label="压缩参数面板"
      className="nm-scroll-stable flex w-[236px] min-[960px]:w-[264px] shrink-0 flex-col space-y-2.5 overflow-y-auto border-l border-line/80 bg-sidebar/45 p-2.5"
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xs font-semibold text-ink">输出格式与引擎</span>
          <button
            type="button"
            aria-pressed={p.livePreview}
            onClick={p.onToggleLivePreview}
            title="开启后调参 320ms 自动实时预览（AVIF/高阶无损/超大图除外）"
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium transition',
              p.livePreview
                ? 'border-accent/50 bg-accent-soft text-accent-ink'
                : 'border-line bg-surface/80 text-ink-subtle hover:text-ink'
            )}
          >
            <Zap className={cn('h-2.5 w-2.5', p.livePreviewBusy && 'animate-pulse')} />
            实时预览
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1">
          {ENGINE_OPTIONS.map((opt) => {
            const isDisabled = opt.value === 'svgo' && !p.isSvgAsset;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={isDisabled}
                title={isDisabled ? '仅支持 SVG 矢量图' : (opt.title ?? opt.label)}
                onClick={() => p.onChangeParams({ engine: opt.value })}
                className={cn(
                  'truncate whitespace-nowrap rounded-lg border px-1 py-1 text-2xs font-medium transition',
                  opt.value === 'auto' && 'col-span-3',
                  isDisabled
                    ? 'cursor-not-allowed border-line bg-[var(--mote-disabled-bg)] text-[var(--mote-disabled-fg)]'
                    : params.engine === opt.value
                      ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                      : 'border-line bg-surface/80 text-ink-muted hover:border-accent/40 hover:text-ink'
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main quality / lossless level card */}
      <CompressQualityCard
        params={params}
        effectiveEngine={effectiveEngine}
        activePreset={p.activePreset}
        livePreview={p.livePreview}
        autoPreviewEligible={p.autoPreviewEligible}
        busy={p.busy}
        hasBatchProgress={Boolean(p.batchProgress)}
        disabled={p.disabled}
        locked={locked}
        onChangeParams={p.onChangeParams}
        onApplyPreset={p.onApplyPreset}
        onRunCompress={p.onRunCompress}
      />

      {/* Target size binary search */}
      <div className="space-y-1.5 rounded-xl border border-line bg-surface/75 p-2.5">
        <div className="flex items-center gap-1.5 text-2xs font-semibold text-ink">
          <Target className="h-3.5 w-3.5 text-accent-ink" />
          <span>智能锁定目标体积</span>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min={5}
            max={10240}
            value={p.targetKb}
            onChange={(e) => p.onChangeTargetKb(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && targetValidation.valid && targetValidation.value && !locked) {
                e.preventDefault();
                p.onRunTargetSize(targetValidation.value);
              }
            }}
            aria-label="目标体积 KB"
            aria-invalid={!targetValidation.valid}
            className={cn(
              'upm-input min-w-0 py-1 font-mono text-xs',
              !targetValidation.valid && 'border-danger focus:border-danger'
            )}
          />
          <span className="shrink-0 font-mono text-2xs text-ink-subtle">KB</span>
          <button
            type="button"
            disabled={locked || !targetValidation.valid}
            onClick={() => targetValidation.value && p.onRunTargetSize(targetValidation.value)}
            className="upm-btn-secondary shrink-0 whitespace-nowrap px-2 py-1 text-2xs"
          >
            反推锁定
          </button>
        </div>
        {!targetValidation.valid && targetValidation.error && (
          <p data-testid="target-kb-error" className="text-3xs font-medium text-danger">
            {targetValidation.error}
          </p>
        )}
        <div className="grid grid-cols-4 gap-1">
          {[50, 100, 200, 500].map((kb) => (
            <button
              key={kb}
              type="button"
              disabled={locked}
              onClick={() => {
                p.onChangeTargetKb(String(kb));
                p.onRunTargetSize(kb);
              }}
              className="whitespace-nowrap rounded-md border border-line bg-sidebar/60 px-1 py-0.5 text-center font-mono text-3xs text-ink-muted transition hover:border-accent/45 hover:text-ink disabled:cursor-not-allowed disabled:bg-[var(--mote-disabled-bg)] disabled:text-[var(--mote-disabled-fg)]"
            >
              {kb} KB
            </button>
          ))}
        </div>
      </div>

      {/* 4-Format Arena */}
      <CompressArenaCard
        results={p.arenaResults}
        runSeq={p.arenaRunSeq}
        activeEngine={p.activeArenaEngine}
        busy={p.arenaBusy}
        disabled={locked}
        onRunArena={p.onRunArena}
        onAdopt={p.onAdoptArena}
      />

      {/* Batch compress with progress bar & cancel */}
      <div className="space-y-1.5">
        {p.batchProgress ? (
          <div className="space-y-1.5 rounded-xl border border-line bg-surface/80 p-2">
            <div className="flex items-center justify-between gap-2 text-2xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <Loader2 className="h-3 w-3 animate-spin text-accent-ink" />
                批量压缩中 ({p.batchProgress.completed}/{p.batchProgress.total})
              </span>
              <button
                type="button"
                onClick={p.onCancelBatch}
                className="inline-flex items-center gap-0.5 rounded-md border border-line px-1.5 py-0.5 text-3xs font-medium text-ink-muted transition hover:border-danger/50 hover:text-danger"
              >
                <X className="h-3 w-3" />
                取消
              </button>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-150"
                style={{ width: `${batchPercent}%` }}
              />
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={p.batchCount === 0 || p.isProcessing}
            onClick={p.onRunBatch}
            className="upm-btn-secondary w-full py-1.5 text-xs"
          >
            <Layers className="h-3.5 w-3.5" />
            {p.isPartialBatch
              ? `批量压缩已选 (${p.batchCount} 张)`
              : `批量压缩全部 (${p.batchCount} 张)`}
          </button>
        )}
      </div>
    </aside>
  );
});
