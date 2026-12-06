import React, { useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { CompressParams, EffectiveCompressEngine } from '../types';

export interface CompressAdvancedSectionProps {
  params: CompressParams;
  effectiveEngine: EffectiveCompressEngine;
  onChangeParams: (patch: Partial<CompressParams>) => void;
}

export const CompressAdvancedSection: React.FC<CompressAdvancedSectionProps> = ({
  params,
  effectiveEngine,
  onChangeParams,
}) => {
  const [open, setOpen] = useState(false);

  if (effectiveEngine === 'png-lossless' || effectiveEngine === 'svgo') {
    return null;
  }

  const showJpeg = effectiveEngine === 'mozjpeg';
  const showPngLossy = effectiveEngine === 'png-lossy';
  const showOxiLevel = effectiveEngine === 'png-lossy';

  return (
    <div className="border-t border-line/70 pt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        data-testid="compress-advanced-toggle"
        className="flex w-full items-center justify-between text-2xs font-medium text-ink-muted transition hover:text-ink"
      >
        <span className="inline-flex items-center gap-1">
          <SlidersHorizontal className="h-3 w-3 text-ink-subtle" />
          专业微调
        </span>
        <ChevronDown
          className={cn('h-3.5 w-3.5 text-ink-subtle transition-transform', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div className="nm-animate-fade mt-2 space-y-2.5">
          {showJpeg && (
            <label
              title="Progressive JPEG：网页加载时由模糊渐进清晰"
              className="inline-flex cursor-pointer items-center gap-1.5 text-2xs text-ink-muted"
            >
              <input
                type="checkbox"
                checked={params.progressive}
                onChange={(e) => onChangeParams({ progressive: e.target.checked })}
                className="accent-accent"
              />
              渐进式加载扫描
            </label>
          )}

          {showPngLossy && (
            <>
              <div className="space-y-1">
                <div className="flex justify-between text-2xs">
                  <span className="text-ink-muted">PNG 调色板色数</span>
                  <span className="font-mono text-ink-subtle tabular-nums">{params.pngColors} 色</span>
                </div>
                <input
                  type="range"
                  aria-label="PNG 调色板色数"
                  min={16}
                  max={256}
                  step={16}
                  value={params.pngColors}
                  onChange={(e) => onChangeParams({ pngColors: Number(e.target.value) })}
                  className="h-1.5 w-full cursor-pointer accent-accent"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-2xs">
                  <span className="text-ink-muted">量化抖动强度</span>
                  <span className="font-mono text-ink-subtle tabular-nums">
                    {Math.round(params.pngDither * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="量化抖动强度"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(params.pngDither * 100)}
                  onChange={(e) => onChangeParams({ pngDither: Number(e.target.value) / 100 })}
                  className="h-1.5 w-full cursor-pointer accent-accent"
                />
              </div>
            </>
          )}

          {showOxiLevel && (
            <div className="space-y-1">
              <div className="flex justify-between text-2xs">
                <span className="text-ink-muted">PNG 无损压缩等级</span>
                <span className="font-mono text-ink-subtle tabular-nums">Lv.{params.oxipngLevel}</span>
              </div>
              <input
                type="range"
                aria-label="PNG 无损压缩等级"
                min={1}
                max={6}
                value={params.oxipngLevel}
                onChange={(e) => onChangeParams({ oxipngLevel: Number(e.target.value) })}
                className="h-1.5 w-full cursor-pointer accent-accent"
              />
            </div>
          )}

          {!showJpeg && !showPngLossy && !showOxiLevel && (
            <p className="text-3xs text-ink-subtle">
              当前格式（{effectiveEngine.toUpperCase()}）已自动启用最优编码策略，无需额外微调
            </p>
          )}

          <p className="text-3xs text-ink-subtle/85">重编码默认自动清除冗余 EXIF 元数据</p>
        </div>
      )}
    </div>
  );
};
