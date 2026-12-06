import React from 'react';
import { Loader2, Play } from 'lucide-react';
import type {
  CompressParams,
  CompressPresetId,
  EffectiveCompressEngine,
} from '../types';
import { COMPRESS_PRESETS } from '../types';
import { cn } from '../../../shared/utils';
import { CompressAdvancedSection } from './CompressAdvancedSection';

const OXIPNG_LEVEL_TAGS: Record<number, string> = {
  1: '极速',
  2: '推荐',
  3: '均衡',
  4: '深度',
  5: '强力',
  6: '极限',
};

export interface CompressQualityCardProps {
  params: CompressParams;
  effectiveEngine: EffectiveCompressEngine;
  activePreset: CompressPresetId | null;
  livePreview: boolean;
  autoPreviewEligible: boolean;
  busy: boolean;
  hasBatchProgress: boolean;
  disabled: boolean;
  locked: boolean;
  onChangeParams: (patch: Partial<CompressParams>) => void;
  onApplyPreset: (id: CompressPresetId) => void;
  onRunCompress: () => void;
}

export const CompressQualityCard: React.FC<CompressQualityCardProps> = ({
  params,
  effectiveEngine,
  activePreset,
  livePreview,
  autoPreviewEligible,
  busy,
  hasBatchProgress,
  disabled,
  locked,
  onChangeParams,
  onApplyPreset,
  onRunCompress,
}) => {
  const isLossy = effectiveEngine !== 'png-lossless' && effectiveEngine !== 'svgo';
  const levelTag = OXIPNG_LEVEL_TAGS[params.losslessLevel] ?? '推荐';

  return (
    <div className="space-y-2 rounded-xl border border-line bg-surface/75 p-2.5">
      {isLossy ? (
        <>
          <div className="grid grid-cols-3 gap-1" role="group" aria-label="压缩档位预设">
            {COMPRESS_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.desc}
                onClick={() => onApplyPreset(preset.id)}
                className={cn(
                  'whitespace-nowrap rounded-lg border px-1 py-1 text-[11px] font-medium transition',
                  activePreset === preset.id
                    ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                    : 'border-line bg-sidebar/60 text-ink-muted hover:border-accent/40 hover:text-ink'
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-2xs">
              <span className="font-medium text-ink-muted">画质 / 压缩强度</span>
              <span className="font-mono font-semibold text-accent-ink tabular-nums">
                Q{params.quality}
              </span>
            </div>
            <input
              type="range"
              aria-label="压缩画质"
              min={10}
              max={100}
              value={params.quality}
              onChange={(e) => onChangeParams({ quality: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-accent"
            />
          </div>

          <CompressAdvancedSection
            params={params}
            effectiveEngine={effectiveEngine}
            onChangeParams={onChangeParams}
          />
        </>
      ) : effectiveEngine === 'png-lossless' ? (
        <div className="space-y-1.5" data-testid="png-lossless-level-card">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-2xs">
              <span className="font-medium text-ink-muted">PNG 无损压缩等级</span>
              <span className="shrink-0 font-mono font-semibold text-accent-ink tabular-nums">
                Lv.{params.losslessLevel} · {levelTag}
              </span>
            </div>
            <input
              type="range"
              aria-label="PNG 无损压缩等级"
              min={1}
              max={6}
              value={params.losslessLevel}
              onChange={(e) => onChangeParams({ losslessLevel: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-accent"
            />
            <div className="flex justify-between text-3xs text-ink-subtle/85">
              <span>Lv.1 极速</span>
              <span>Lv.6 极限</span>
            </div>
          </div>
          <p className="text-3xs leading-snug text-ink-subtle">
            像素级零画质损失；推荐 Lv.2，等级越高压缩越深但越耗时（自动清除 EXIF）
          </p>
        </div>
      ) : (
        <p className="text-3xs leading-snug text-ink-subtle">
          SVG 矢量无损精简模式，自动清理冗余节点与路径精度
        </p>
      )}

      {livePreview && !autoPreviewEligible && !disabled && (
        <p className="text-[10.5px] leading-snug text-ink-subtle">
          当前引擎或超大图已跳过自动预览，请手动点击压缩
        </p>
      )}

      <button
        type="button"
        disabled={locked}
        onClick={onRunCompress}
        className="upm-btn-primary w-full py-1.5 text-xs"
      >
        {busy && !hasBatchProgress ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Play className="h-3.5 w-3.5" />
        )}
        {busy && !hasBatchProgress ? '压缩计算中…' : '立即压缩当前图片'}
      </button>
    </div>
  );
};
