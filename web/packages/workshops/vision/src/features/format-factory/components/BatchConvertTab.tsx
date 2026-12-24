import React, { useMemo } from 'react';
import { AlertTriangle, Layers, Loader2, Play, Sparkles, X } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { cn, formatBytes } from '../../../shared/utils';
import { optimizeSvgCode, type BatchProgress } from '../../../shared/wasm';
import type { BatchConvertOptions, ConvertTargetFormat } from '../types';

const PRIMARY_FORMATS: ReadonlyArray<{ id: ConvertTargetFormat; label: string; desc: string }> = [
  { id: 'webp', label: 'WebP', desc: '现代网页首选' },
  { id: 'jpg', label: 'JPEG', desc: 'JPG 通用兼容' },
  { id: 'png', label: 'PNG', desc: 'PNG 无损兼容' },
  { id: 'avif', label: 'AVIF', desc: '极致高压缩率' },
];

const SECONDARY_FORMATS: ReadonlyArray<{ id: ConvertTargetFormat; label: string; desc: string }> = [
  { id: 'jxl', label: 'JXL', desc: '下一代 JPEG XL' },
  { id: 'qoi', label: 'QOI', desc: '极速无损格式' },
  { id: 'ico', label: 'ICO', desc: '多分辨率图标' },
  { id: 'tiff', label: 'TIFF', desc: '印刷与存档' },
  { id: 'bmp', label: 'BMP', desc: '无损位图' },
  { id: 'svg', label: 'SVG 精简', desc: '仅支持 SVG 矢量图' },
];

const OPAQUE_BG_SWATCHES = [
  { hex: '#ffffff', label: '纯白底色', cls: 'bg-white border-slate-300' },
  { hex: '#000000', label: '纯黑底色', cls: 'bg-slate-950 border-slate-500' },
  { hex: '#f1f5f9', label: '浅灰底色', cls: 'bg-slate-100 border-slate-300' },
] as const;

const TRANSPARENT_CAPABLE_FORMATS = new Set(['png', 'webp', 'svg', 'gif', 'avif', 'ico', 'tiff', 'qoi', 'jxl']);

function isAssetPotentiallyTransparent(asset: ImageAsset | null): boolean {
  if (!asset) return false;
  return Boolean(asset.hasAlpha || TRANSPARENT_CAPABLE_FORMATS.has(asset.format.toLowerCase()));
}

const FormatTierPicker: React.FC<{
  targetFormat: ConvertTargetFormat;
  hasActiveAsset: boolean;
  isSvgSource: boolean;
  onSelect: (fmt: ConvertTargetFormat) => void;
}> = ({ targetFormat, hasActiveAsset, isSvgSource, onSelect }) => (
  <div className="space-y-2">
    <div className="text-2xs font-semibold text-ink">高频主流格式</div>
    <div className="grid grid-cols-2 gap-1.5">
      {PRIMARY_FORMATS.map((fmt) => (
        <button
          key={fmt.id}
          type="button"
          onClick={() => onSelect(fmt.id)}
          className={cn(
            'flex flex-col rounded-lg border px-2 py-1.5 text-left transition',
            targetFormat === fmt.id
              ? 'border-accent bg-accent-soft text-accent-ink'
              : 'border-line bg-surface/80 text-ink-muted hover:border-accent/45 hover:text-ink'
          )}
        >
          <span className="text-xs font-semibold">{fmt.label}</span>
          <span className="truncate text-3xs">{fmt.desc}</span>
        </button>
      ))}
    </div>

    <div className="flex items-center gap-2 pt-0.5">
      <span className="h-px flex-1 bg-line/80" />
      <span className="shrink-0 text-3xs font-medium text-ink-subtle">专业 / 图标 / 矢量</span>
      <span className="h-px flex-1 bg-line/80" />
    </div>

    <div className="grid grid-cols-3 gap-1">
      {SECONDARY_FORMATS.map((fmt) => {
        const svgoDisabled = fmt.id === 'svg' && hasActiveAsset && !isSvgSource;
        return (
          <button
            key={fmt.id}
            type="button"
            disabled={svgoDisabled}
            title={svgoDisabled ? '仅支持 SVG 矢量图' : `${fmt.label} · ${fmt.desc}`}
            onClick={() => onSelect(fmt.id)}
            className={cn(
              'flex flex-col items-center justify-center rounded-lg border px-1.5 py-1.5 text-center transition',
              svgoDisabled
                ? 'cursor-not-allowed border-line bg-[var(--mote-disabled-bg)] text-[var(--mote-disabled-fg)]'
                : targetFormat === fmt.id
                  ? 'border-accent bg-accent-soft text-accent-ink'
                  : 'border-line bg-surface/80 text-ink-muted hover:border-accent/45 hover:text-ink'
            )}
          >
            <span className="text-2xs font-semibold">{fmt.label}</span>
          </button>
        );
      })}
    </div>
  </div>
);

export interface BatchConvertTabProps {
  activeAsset: ImageAsset | null;
  options: BatchConvertOptions;
  busy: boolean;
  batchCount: number;
  hasSelection: boolean;
  batchProgress: BatchProgress | null;
  onChange: (patch: Partial<BatchConvertOptions>) => void;
  onConvertSingle: () => void;
  onConvertBatch: () => void;
  onCancelBatch: () => void;
}

export const BatchConvertTab: React.FC<BatchConvertTabProps> = (p) => {
  const { options, activeAsset } = p;
  const isOpaqueTarget = options.targetFormat === 'jpg' || options.targetFormat === 'bmp';
  const showQuality = ['webp', 'avif', 'jpg', 'jxl'].includes(options.targetFormat);
  const isSvgSource = activeAsset?.format === 'svg';
  const showAlphaWarning = isOpaqueTarget && isAssetPotentiallyTransparent(activeAsset);
  const isCustomColor = !OPAQUE_BG_SWATCHES.some(
    (s) => s.hex === options.backgroundColor.toLowerCase()
  );

  const svgPreviewStats = useMemo(() => {
    if (!isSvgSource || !activeAsset) return null;
    try {
      const src = new TextDecoder('utf-8').decode(activeAsset.originalBytes);
      return optimizeSvgCode(src, { multipass: true, keepViewBox: true });
    } catch {
      return null;
    }
  }, [activeAsset, isSvgSource]);

  const progressPct = p.batchProgress
    ? Math.round((p.batchProgress.completed / Math.max(1, p.batchProgress.total)) * 100)
    : 0;

  return (
    <aside
      aria-label="格式转换参数面板"
      className="nm-scroll-stable flex w-[236px] min-[960px]:w-[256px] shrink-0 flex-col space-y-3 overflow-y-auto border-l border-line/80 bg-sidebar/45 p-2.5"
    >
      <FormatTierPicker
        targetFormat={options.targetFormat}
        hasActiveAsset={Boolean(activeAsset)}
        isSvgSource={Boolean(isSvgSource)}
        onSelect={(targetFormat) => p.onChange({ targetFormat })}
      />

      <div className="space-y-2.5 rounded-xl border border-line bg-surface/75 p-2.5">
        {showQuality && (
          <div className="space-y-1">
            <div className="flex justify-between text-2xs">
              <span className="text-ink-muted">编码质量</span>
              <span className="font-mono font-semibold text-accent-ink tabular-nums">
                {options.lossless ? '无损' : options.quality}
              </span>
            </div>
            <input
              type="range"
              aria-label="目标格式编码质量"
              disabled={options.lossless}
              min={15}
              max={100}
              value={options.quality}
              onChange={(e) => p.onChange({ quality: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-accent disabled:opacity-45"
            />
          </div>
        )}

        {['webp', 'avif', 'jxl'].includes(options.targetFormat) && (
          <label
            title="Lossless 无损编码：完全保留原像素不失真"
            className="inline-flex cursor-pointer items-center gap-1.5 text-2xs text-ink-muted"
          >
            <input
              type="checkbox"
              checked={options.lossless}
              onChange={(e) => p.onChange({ lossless: e.target.checked })}
              className="accent-accent"
            />
            启用无损模式
          </label>
        )}

        {isOpaqueTarget && (
          <div className="space-y-2">
            {showAlphaWarning && (
              <div
                data-testid="opaque-alpha-warning"
                className="flex items-start gap-1.5 rounded-lg border border-warning/35 bg-warning/10 px-2 py-1.5 text-3xs leading-snug text-warning"
              >
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                <span>JPG/BMP 不支持透明，将使用下方底色填充</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 text-2xs">
              <span className="text-ink-muted">透明铺底色</span>
              <div className="flex items-center gap-1.5">
                {OPAQUE_BG_SWATCHES.map((swatch) => {
                  const active = options.backgroundColor.toLowerCase() === swatch.hex;
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      aria-label={swatch.label}
                      title={`${swatch.label} (${swatch.hex.toUpperCase()})`}
                      onClick={() => p.onChange({ backgroundColor: swatch.hex })}
                      className={cn(
                        'h-5 w-5 rounded-full border transition',
                        swatch.cls,
                        active && 'scale-110 ring-2 ring-accent ring-offset-1 ring-offset-surface'
                      )}
                    />
                  );
                })}
                <label
                  title={`自定义底色 (${options.backgroundColor.toUpperCase()})`}
                  className={cn(
                    'relative flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-line-strong',
                    isCustomColor && 'scale-110 ring-2 ring-accent ring-offset-1 ring-offset-surface'
                  )}
                  style={{
                    background: isCustomColor
                      ? options.backgroundColor
                      : 'conic-gradient(#ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444)',
                  }}
                >
                  <input
                    type="color"
                    aria-label="自定义透明背景填充色"
                    value={options.backgroundColor}
                    onChange={(e) => p.onChange({ backgroundColor: e.target.value })}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>
              </div>
            </div>
          </div>
        )}

        {isSvgSource && options.targetFormat !== 'svg' && (
          <div className="space-y-1">
            <div className="flex justify-between text-2xs">
              <span className="text-ink-muted">SVG 栅格化清晰度</span>
              <span className="font-mono font-semibold text-accent-ink">{options.svgScale}x</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[1, 2, 3, 4].map((scale) => (
                <button
                  key={scale}
                  type="button"
                  onClick={() => p.onChange({ svgScale: scale })}
                  className={cn(
                    'rounded-md border py-1 font-mono text-2xs font-medium transition',
                    options.svgScale === scale
                      ? 'border-accent bg-accent-soft text-accent-ink'
                      : 'border-line bg-sidebar/60 text-ink-muted hover:text-ink'
                  )}
                >
                  {scale}x
                </button>
              ))}
            </div>
          </div>
        )}

        {svgPreviewStats && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-2xs">
            <div className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
              <Sparkles className="h-3 w-3" />
              SVG 代码实时瘦身预估
            </div>
            <div className="mt-1 font-mono tabular-nums text-ink-muted">
              {formatBytes(svgPreviewStats.originalBytes)} → {formatBytes(svgPreviewStats.optimizedBytes)}{' '}
              <span className="font-semibold text-success">(-{svgPreviewStats.savedPercent}%)</span>
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={!activeAsset || p.busy}
          onClick={p.onConvertSingle}
          className="upm-btn-primary w-full py-1.5 text-xs"
        >
          {p.busy && !p.batchProgress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          转换当前图片为 {options.targetFormat.toUpperCase()}
        </button>
      </div>

      <div className="space-y-1.5">
        {p.batchProgress ? (
          <div className="space-y-1.5 rounded-xl border border-accent/35 bg-accent-soft/45 p-2">
            <div className="flex items-center justify-between text-2xs">
              <span className="font-medium text-accent-ink tabular-nums">
                批量转换中 {p.batchProgress.completed}/{p.batchProgress.total}
                {p.batchProgress.failed > 0 ? ` · 失败 ${p.batchProgress.failed}` : ''}
              </span>
              <button
                type="button"
                onClick={p.onCancelBatch}
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-3xs font-medium text-danger hover:bg-danger/10"
              >
                <X className="h-3 w-3" />
                取消
              </button>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
              <div
                className="h-full rounded-full bg-accent transition-all duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={p.batchCount === 0 || p.busy}
            onClick={p.onConvertBatch}
            className="upm-btn-secondary w-full py-1.5 text-xs"
          >
            <Layers className="h-3.5 w-3.5" />
            {p.hasSelection
              ? `批量转换已选 (${p.batchCount} 张)`
              : `批量转换队列全部 (${p.batchCount} 张)`}
          </button>
        )}
      </div>
    </aside>
  );
};
