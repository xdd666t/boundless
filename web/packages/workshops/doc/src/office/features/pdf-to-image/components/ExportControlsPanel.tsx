import React from 'react';
import { Image, ImageDown, Info, Play, Rows3, XCircle } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type {
  DpiPreset,
  ExportMode,
  ImageExportFormat,
  LongImageBackground,
} from '../types';

const FORMAT_OPTIONS: readonly { value: ImageExportFormat; label: string }[] = [
  { value: 'png', label: 'PNG 无损' },
  { value: 'jpeg', label: 'JPEG 轻量' },
  { value: 'webp', label: 'WebP 高效' },
];

const DPI_OPTIONS: readonly { value: DpiPreset; label: string; hint: string }[] = [
  { value: 72, label: '72 DPI', hint: '1x 预览' },
  { value: 144, label: '144 DPI', hint: '2x 推荐' },
  { value: 216, label: '216 DPI', hint: '3x 超清' },
  { value: 300, label: '300 DPI', hint: '印刷级' },
];

const BG_OPTIONS: readonly { value: LongImageBackground; label: string; swatch?: string }[] = [
  { value: '#f1f5f9', label: '浅灰', swatch: '#f1f5f9' },
  { value: '#ffffff', label: '纯白', swatch: '#ffffff' },
  { value: 'transparent', label: '透明' },
];

function rangeTrackStyle(value: number, min: number, max: number): React.CSSProperties {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  return {
    background: `linear-gradient(to right, rgb(var(--color-accent)) ${pct}%, rgb(var(--color-surface-muted)) ${pct}%)`,
  };
}

export interface ExportControlsPanelProps {
  mode: ExportMode;
  format: ImageExportFormat;
  dpi: DpiPreset;
  quality: number;
  longBg: LongImageBackground;
  longGapPx: number;
  selectedCount: number;
  hasRangeError?: boolean;
  estimatedLongSize?: { widthPx: number; heightPx: number } | null;
  exporting: boolean;
  onChangeMode: (mode: ExportMode) => void;
  onChangeFormat: (format: ImageExportFormat) => void;
  onChangeDpi: (dpi: DpiPreset) => void;
  onChangeQuality: (quality: number) => void;
  onChangeLongBg: (bg: LongImageBackground) => void;
  onChangeLongGapPx: (gap: number) => void;
  onStartExport: () => void;
  onCancelExport: () => void;
}

export const ExportControlsPanel: React.FC<ExportControlsPanelProps> = (p) => {
  const exportDisabled = p.selectedCount === 0 || Boolean(p.hasRangeError);
  const primaryLabel =
    p.mode === 'extract-images'
      ? `提取内嵌原图（${p.selectedCount} 页）`
      : p.mode === 'long-image'
        ? `合成超长图（${p.selectedCount} 页）`
        : `导出图片（${p.selectedCount} 页）`;

  return (
    <section className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="PDF 转图片模式" className="inline-flex flex-nowrap rounded-lg bg-surface-muted p-0.5">
          <button
            type="button"
            role="tab"
            aria-selected={p.mode === 'per-page'}
            onClick={() => p.onChangeMode('per-page')}
            className={cn(
              'inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              p.mode === 'per-page' ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
            )}
          >
            <Image className="h-3.5 w-3.5 shrink-0" />
            逐页转图
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={p.mode === 'long-image'}
            onClick={() => p.onChangeMode('long-image')}
            className={cn(
              'inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              p.mode === 'long-image'
                ? 'bg-accent text-accent-contrast shadow-sm'
                : 'text-ink-muted hover:text-ink'
            )}
          >
            <Rows3 className="h-3.5 w-3.5 shrink-0" />
            合成长图
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={p.mode === 'extract-images'}
            onClick={() => p.onChangeMode('extract-images')}
            className={cn(
              'inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              p.mode === 'extract-images'
                ? 'bg-accent text-accent-contrast shadow-sm'
                : 'text-ink-muted hover:text-ink'
            )}
          >
            <ImageDown className="h-3.5 w-3.5 shrink-0" />
            提取原图
          </button>
        </div>

        <div className="flex items-center gap-2">
          {p.exporting ? (
            <button type="button" onClick={p.onCancelExport} className="om-btn-danger px-3.5 py-1.5 text-xs">
              <XCircle className="h-3.5 w-3.5" />
              取消中止
            </button>
          ) : (
            <button
              type="button"
              disabled={exportDisabled}
              title={p.hasRangeError ? '请先修正页码区间格式' : undefined}
              onClick={p.onStartExport}
              className="om-btn-primary px-4 py-1.5 text-xs"
            >
              <Play className="h-3.5 w-3.5" />
              {primaryLabel}
            </button>
          )}
        </div>
      </div>

      {p.mode === 'extract-images' ? (
        <div className="flex items-start gap-2 rounded-xl border border-line/80 bg-sidebar/45 px-3 py-2.5 text-2xs text-ink-muted">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-ink" />
          <span>
            直接从所选 PDF 页面中无损提取独立内嵌照片与插图（自动像素指纹去重，保持原始像素尺寸，不重新渲染压缩）。
          </span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 border-t border-line/70 pt-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="text-2xs font-semibold text-ink-muted">输出格式</span>
              <div className="flex gap-1.5">
                {FORMAT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => p.onChangeFormat(opt.value)}
                    className={cn(
                      'flex-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors',
                      p.format === opt.value
                        ? 'border-accent bg-accent-soft text-accent-ink'
                        : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-2xs font-semibold text-ink-muted">渲染清晰度</span>
              <div className="grid grid-cols-4 gap-1">
                {DPI_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => p.onChangeDpi(opt.value)}
                    className={cn(
                      'rounded-lg border px-1.5 py-1 text-center transition-colors',
                      p.dpi === opt.value
                        ? 'border-accent bg-accent-soft text-accent-ink'
                        : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
                    )}
                  >
                    <div className="font-mono text-2xs font-semibold">{opt.label}</div>
                    <div className="text-3xs opacity-80">{opt.hint}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {p.format !== 'png' && (
            <div className="flex items-center gap-3">
              <span className="shrink-0 text-2xs font-semibold text-ink-muted">图片质量</span>
              <input
                type="range"
                min={50}
                max={100}
                step={2}
                value={p.quality}
                onChange={(e) => p.onChangeQuality(Number(e.target.value))}
                aria-label="图片输出质量"
                className="om-range flex-1"
                style={rangeTrackStyle(p.quality, 50, 100)}
              />
              <span className="w-10 text-right font-mono text-xs font-semibold text-accent-ink tabular-nums">
                {p.quality}%
              </span>
            </div>
          )}

          {p.mode === 'long-image' && (
            <div className="space-y-2 rounded-xl border border-line/80 bg-sidebar/45 px-3 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-2xs font-semibold text-ink-muted">背景色</span>
                  {BG_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => p.onChangeLongBg(opt.value)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-2xs font-medium transition-colors',
                        p.longBg === opt.value
                          ? 'border-accent bg-accent-soft text-accent-ink'
                          : 'border-line bg-surface text-ink-muted hover:text-ink'
                      )}
                    >
                      <span
                        className="h-3 w-3 rounded-full border border-black/20"
                        style={
                          opt.swatch
                            ? { backgroundColor: opt.swatch }
                            : {
                                backgroundImage:
                                  'repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)',
                                backgroundSize: '6px 6px',
                              }
                        }
                      />
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-2xs font-semibold text-ink-muted">页间距</span>
                  <input
                    type="range"
                    min={0}
                    max={48}
                    step={4}
                    value={p.longGapPx}
                    onChange={(e) => p.onChangeLongGapPx(Number(e.target.value))}
                    aria-label="超长图页间距"
                    className="om-range w-24"
                    style={rangeTrackStyle(p.longGapPx, 0, 48)}
                  />
                  <span className="w-10 font-mono text-2xs text-ink-muted tabular-nums">
                    {p.longGapPx}px
                  </span>
                </div>
              </div>

              {p.estimatedLongSize && p.estimatedLongSize.heightPx > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-1.5 text-2xs">
                  <span className="font-mono text-ink-muted tabular-nums">
                    预计 ~{p.estimatedLongSize.widthPx} × {p.estimatedLongSize.heightPx} px
                  </span>
                  {p.estimatedLongSize.heightPx > 6000 && (
                    <span className="text-amber-700 dark:text-amber-300">
                      发微信建议勾选「原图」防压缩
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};
