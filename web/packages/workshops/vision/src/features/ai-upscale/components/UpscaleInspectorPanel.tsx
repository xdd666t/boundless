import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Layers,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  Square,
} from 'lucide-react';
import type { ImageAsset } from '../../../business';
import type { UpscaleModelInfo } from '../../../shared/platform';
import { cn } from '../../../shared/utils';
import {
  computeEffectiveUpscaleFactor,
  computeUpscaleForecast,
  type UpscaleActiveJob,
  type UpscaleOutputFormat,
  type UpscaleSettings,
} from '../types';
import { UpscaleModelCards } from './UpscaleModelCards';

export interface UpscaleInspectorPanelProps {
  activeAsset: ImageAsset | null;
  batchCount: number;
  hasSelection: boolean;
  upscaylReady: boolean;
  models: readonly UpscaleModelInfo[];
  settings: UpscaleSettings;
  activeJob: UpscaleActiveJob | null;
  onUpdateSettings: (patch: Partial<UpscaleSettings>) => void;
  onPickCustomDir: () => void;
  onClearCustomDir: () => void;
  onRunSingle: () => void;
  onRunBatch: () => void;
  onCancelJob: () => void;
}

const SCALE_OPTIONS: ReadonlyArray<2 | 3 | 4> = [2, 3, 4];
const FORMAT_OPTIONS: ReadonlyArray<{ id: UpscaleOutputFormat; label: string }> = [
  { id: 'png', label: 'PNG 无损' },
  { id: 'webp', label: 'WebP' },
  { id: 'jpg', label: 'JPG' },
];
const TILE_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: '自动' },
  { value: 128, label: '128' },
  { value: 256, label: '256' },
  { value: 512, label: '512' },
];

export const UpscaleInspectorPanel: React.FC<UpscaleInspectorPanelProps> = (p) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const busy = Boolean(p.activeJob);
  const effectiveFactor = computeEffectiveUpscaleFactor(p.settings.scale, p.settings.doubleUpscale);
  const forecast = p.activeAsset
    ? computeUpscaleForecast(p.activeAsset.width, p.activeAsset.height, p.settings.scale, p.settings.doubleUpscale)
    : null;

  return (
    <aside
      aria-label="AI 超分参数面板"
      data-testid="upscale-inspector"
      className="flex h-full w-[274px] shrink-0 flex-col border-l border-line bg-sidebar/90"
    >
      <div className="nm-scroll-stable min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {/* 1. 倍率与双重超分 */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-ink">目标放大倍率</span>
            <span className="rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-accent-ink tabular-nums">
              净放大 {effectiveFactor}×
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-muted/80 p-1">
            {SCALE_OPTIONS.map((s) => {
              const active = p.settings.scale === s;
              return (
                <button
                  key={s}
                  type="button"
                  disabled={busy}
                  data-testid={`upscale-scale-${s}`}
                  onClick={() => p.onUpdateSettings({ scale: s })}
                  className={cn(
                    'rounded-lg py-1.5 font-mono text-xs font-semibold transition disabled:opacity-50',
                    active ? 'bg-surface text-accent-ink shadow-soft' : 'text-ink-muted hover:text-ink'
                  )}
                >
                  {s}×
                </button>
              );
            })}
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-line/85 bg-surface/70 px-2.5 py-2 transition hover:border-line-strong">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-ink">
                <Layers className="h-3.5 w-3.5 text-accent-ink" />
                <span>双重超分 (Double)</span>
              </div>
              <div className="mt-0.5 text-[10px] text-ink-subtle">
                两轮无缝接力推理，实现 {p.settings.scale * p.settings.scale}× 超大尺寸
              </div>
            </div>
            <input
              type="checkbox"
              disabled={busy}
              checked={p.settings.doubleUpscale}
              onChange={(e) => p.onUpdateSettings({ doubleUpscale: e.target.checked })}
              data-testid="upscale-double-toggle"
              className="h-4 w-4 accent-[rgb(var(--color-accent))]"
            />
          </label>

          {p.activeAsset && forecast && (
            <div
              data-testid="upscale-forecast-card"
              className={cn(
                'rounded-xl border px-2.5 py-2 text-[11px]',
                forecast.vramRisk === 'high'
                  ? 'border-danger/40 bg-danger/10'
                  : forecast.vramRisk === 'warn'
                    ? 'border-warning/40 bg-warning/10'
                    : 'border-line/80 bg-surface/65'
              )}
            >
              <div className="flex items-center justify-between font-mono tabular-nums">
                <span className="text-ink-muted">
                  {p.activeAsset.width}×{p.activeAsset.height}
                </span>
                <span className="font-semibold text-ink">
                  → {forecast.outWidth}×{forecast.outHeight}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[10px]">
                <span className="font-mono text-ink-subtle tabular-nums">
                  预计输出 {forecast.megapixels.toFixed(1)} MP
                </span>
                {forecast.vramRisk !== 'safe' && (
                  <span className="inline-flex items-center gap-1 font-medium text-warning">
                    <AlertTriangle className="h-3 w-3" />
                    建议 Tile 256 防爆显存
                  </span>
                )}
              </div>
            </div>
          )}
        </section>

        {/* 2. AI 场景模型卡 */}
        <UpscaleModelCards
          models={p.models}
          selectedModelId={p.settings.modelId}
          customModelsDir={p.settings.customModelsDir}
          disabled={busy}
          onSelectModel={(modelId) => p.onUpdateSettings({ modelId })}
          onPickCustomDir={p.onPickCustomDir}
          onClearCustomDir={p.onClearCustomDir}
        />

        {/* 3. 高级渲染参数（折叠） */}
        <section className="rounded-xl border border-line/85 bg-surface/55">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            aria-expanded={advancedOpen}
            className="flex w-full items-center justify-between px-2.5 py-2 text-[11px] font-semibold text-ink transition hover:bg-surface-hover/50"
          >
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-ink-muted" />
              高级渲染与显存选项
            </span>
            {advancedOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-ink-muted" />
            )}
          </button>

          {advancedOpen && (
            <div className="space-y-3 border-t border-line/70 px-2.5 py-2.5 text-[11px]">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-ink">TTA 无缝抗伪影 (-x)</div>
                  <div className="text-[10px] text-ink-subtle">8 向翻转融合降噪，耗时会增加</div>
                </div>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={p.settings.ttaMode}
                  onChange={(e) => p.onUpdateSettings({ ttaMode: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[rgb(var(--color-accent))]"
                />
              </label>

              <div className="space-y-1.5">
                <div className="font-medium text-ink">输出格式</div>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-surface-muted/80 p-0.5">
                  {FORMAT_OPTIONS.map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      disabled={busy}
                      onClick={() => p.onUpdateSettings({ outputFormat: fmt.id })}
                      className={cn(
                        'rounded-md py-1 text-[10.5px] font-medium transition',
                        p.settings.outputFormat === fmt.id
                          ? 'bg-surface font-semibold text-accent-ink shadow-soft'
                          : 'text-ink-muted hover:text-ink'
                      )}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>

              {p.settings.outputFormat !== 'png' && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-ink">编码画质 (-c)</span>
                    <span className="font-mono text-[10.5px] tabular-nums text-accent-ink">
                      {p.settings.compression}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={100}
                    step={1}
                    disabled={busy}
                    value={p.settings.compression}
                    onChange={(e) => p.onUpdateSettings({ compression: Number(e.target.value) })}
                    className="w-full accent-[rgb(var(--color-accent))]"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-ink">Tile 显存分块 (-t)</span>
                  <span className="text-[10px] text-ink-subtle">小显存防崩溃</span>
                </div>
                <div className="grid grid-cols-4 gap-1 rounded-lg bg-surface-muted/80 p-0.5">
                  {TILE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={busy}
                      onClick={() => p.onUpdateSettings({ tileSize: opt.value })}
                      className={cn(
                        'rounded-md py-1 font-mono text-[10.5px] font-medium transition',
                        p.settings.tileSize === opt.value
                          ? 'bg-surface font-semibold text-accent-ink shadow-soft'
                          : 'text-ink-muted hover:text-ink'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-ink">GPU 设备 ID (-g)</span>
                  <span className="text-[10px] text-ink-subtle">多卡可用 0,1</span>
                </div>
                <input
                  type="text"
                  disabled={busy}
                  value={p.settings.gpuId}
                  onChange={(e) => p.onUpdateSettings({ gpuId: e.target.value })}
                  placeholder="auto / 0 / 1 / 0,1"
                  className="upm-input py-1 font-mono text-[11px]"
                />
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 4. 底部粘性执行栏 */}
      <div className="shrink-0 space-y-1.5 border-t border-line/80 bg-sidebar/95 p-3">
        {busy ? (
          <button
            type="button"
            onClick={p.onCancelJob}
            data-testid="upscale-cancel-btn"
            className="upm-btn-danger w-full justify-center py-2 text-xs"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            中止 GPU 推理 ({p.activeJob?.progress ?? 0}%)
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={!p.activeAsset || !p.upscaylReady}
              onClick={p.onRunSingle}
              data-testid="upscale-run-single-btn"
              className="upm-btn-primary w-full justify-center py-2 text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              GPU 超分当前图（{effectiveFactor}×）
            </button>

            {p.batchCount > 1 && (
              <button
                type="button"
                disabled={!p.upscaylReady}
                onClick={p.onRunBatch}
                data-testid="upscale-run-batch-btn"
                className="upm-btn-secondary w-full justify-center py-1.5 text-[11.5px]"
              >
                <Loader2 className="hidden h-3.5 w-3.5" />
                {p.hasSelection
                  ? `批量超分已选 (${p.batchCount} 张)`
                  : `批量超分全部队列 (${p.batchCount} 张)`}
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
