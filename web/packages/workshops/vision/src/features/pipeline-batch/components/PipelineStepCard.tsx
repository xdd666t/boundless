import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, GripVertical, Trash2 } from 'lucide-react';
import type { ColorPreset, PipelineStep } from '../../../business';
import { cn } from '../../../shared/utils';
import { FILM_STYLE_PRESETS } from '../../../shared/webgl';
import {
  clampPipelineDimension,
  formatStepSummaryLabel,
  inferPipelineStepType,
  PIPELINE_MAX_DIMENSION,
  PIPELINE_MIN_DIMENSION,
  resolveEffectiveColorPresetId,
} from '../services/renameAndRecipeService';

export interface PipelineStepCardProps {
  step: PipelineStep;
  index: number;
  expanded: boolean;
  isDragging?: boolean;
  dropIndicator?: 'before' | 'after' | null;
  colorPresets: ColorPreset[];
  onToggleExpand: () => void;
  onToggleEnabled: () => void;
  onRemove: () => void;
  onUpdateParams: (patch: Record<string, string | number | boolean>) => void;
  dragHandlers: {
    draggable: boolean;
    onDragStart: (e: React.DragEvent<HTMLElement>) => void;
    onDragOver: (e: React.DragEvent<HTMLElement>) => void;
    onDrop: (e: React.DragEvent<HTMLElement>) => void;
    onDragEnd: () => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
  };
}

function validateDimensionDraft(raw: string): { valid: boolean; value?: number } {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return { valid: false };
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < PIPELINE_MIN_DIMENSION || num > PIPELINE_MAX_DIMENSION) {
    return { valid: false };
  }
  return { valid: true, value: num };
}

const ResizeStepFields: React.FC<{
  params: Record<string, string | number | boolean>;
  onUpdate: (patch: Record<string, string | number | boolean>) => void;
}> = ({ params, onUpdate }) => {
  const widthVal = clampPipelineDimension(params.width ?? params.maxWidth, 1920);
  const heightVal = clampPipelineDimension(params.height ?? params.maxHeight, 1080);
  const [widthDraft, setWidthDraft] = useState(String(widthVal));
  const [heightDraft, setHeightDraft] = useState(String(heightVal));
  const [dimError, setDimError] = useState('');

  useEffect(() => { setWidthDraft(String(widthVal)); }, [widthVal]);
  useEffect(() => { setHeightDraft(String(heightVal)); }, [heightVal]);

  const handleDimChange = (axis: 'width' | 'height', raw: string) => {
    if (axis === 'width') setWidthDraft(raw);
    else setHeightDraft(raw);
    if (!raw.trim()) {
      setDimError(`请输入 ${PIPELINE_MIN_DIMENSION}–${PIPELINE_MAX_DIMENSION} 像素`);
      return;
    }
    const check = validateDimensionDraft(raw);
    if (!check.valid || check.value === undefined) {
      setDimError(`尺寸需在 ${PIPELINE_MIN_DIMENSION}–${PIPELINE_MAX_DIMENSION} 像素之间`);
      return;
    }
    setDimError('');
    onUpdate({ [axis]: check.value });
  };

  const handleDimBlur = (axis: 'width' | 'height', raw: string, fallback: number) => {
    const num = Number(raw.trim());
    const clamped = Number.isFinite(num) && raw.trim() !== ''
      ? clampPipelineDimension(num, fallback)
      : fallback;
    if (axis === 'width') setWidthDraft(String(clamped));
    else setHeightDraft(String(clamped));
    setDimError('');
    onUpdate({ [axis]: clamped });
  };

  return (
    <div className="space-y-2 text-3xs text-ink-muted">
      <div className="grid grid-cols-3 gap-1">
        {([{ id: 'max-width', l: '限宽' }, { id: 'max-height', l: '限高' }, { id: 'exact', l: '固定宽高' }] as const).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onUpdate({ mode: m.id })}
            className={cn(
              'rounded border py-1',
              (params.mode ?? 'max-width') === m.id
                ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                : 'border-line bg-canvas'
            )}
          >
            {m.l}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <label className="flex items-center gap-1 rounded border border-line bg-canvas px-1.5 py-1">
          <span>宽</span>
          <input
            type="text"
            inputMode="numeric"
            aria-label="缩放宽度"
            value={widthDraft}
            onChange={(e) => handleDimChange('width', e.target.value)}
            onBlur={() => handleDimBlur('width', widthDraft, widthVal)}
            className="w-full bg-transparent text-right font-mono text-ink outline-none"
          />
        </label>
        <label className="flex items-center gap-1 rounded border border-line bg-canvas px-1.5 py-1">
          <span>高</span>
          <input
            type="text"
            inputMode="numeric"
            aria-label="缩放高度"
            value={heightDraft}
            onChange={(e) => handleDimChange('height', e.target.value)}
            onBlur={() => handleDimBlur('height', heightDraft, heightVal)}
            className="w-full bg-transparent text-right font-mono text-ink outline-none"
          />
        </label>
      </div>
      {dimError && <div className="text-3xs text-danger">{dimError}</div>}
      <label className="flex cursor-pointer items-center justify-between text-ink">
        <span>仅缩小不放大</span>
        <input
          type="checkbox"
          checked={params.onlyShrink !== false}
          onChange={(e) => onUpdate({ onlyShrink: e.target.checked })}
          className="h-3.5 w-3.5 accent-accent"
        />
      </label>
    </div>
  );
};

const StepParamFields: React.FC<{
  step: PipelineStep;
  colorPresets: ColorPreset[];
  onUpdate: (patch: Record<string, string | number | boolean>) => void;
}> = ({ step, colorPresets, onUpdate }) => {
  const kind = inferPipelineStepType(step);
  const p = step.params;

  if (kind === 'resize') return <ResizeStepFields params={p} onUpdate={onUpdate} />;

  if (kind === 'auto-trim') {
    return (
      <div className="space-y-2 text-3xs text-ink-muted">
        <div className="grid grid-cols-3 gap-1">
          {(['white', 'transparent', 'auto'] as const).map((m) => (
            <button key={m} type="button" onClick={() => onUpdate({ mode: m })} className={cn('rounded border py-1', p.mode === m ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-line bg-canvas')}>
              {m === 'white' ? '白边' : m === 'transparent' ? '透明边' : '自动'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-0.5">
            <span>容差 ({Number(p.tolerance ?? 14)})</span>
            <input type="range" min={0} max={60} value={Number(p.tolerance ?? 14)} onChange={(e) => onUpdate({ tolerance: Number(e.target.value) })} className="h-1.5 w-full accent-accent" />
          </label>
          <label className="space-y-0.5">
            <span>留白 ({Number(p.padding ?? 0)}px)</span>
            <input type="range" min={0} max={48} value={Number(p.padding ?? 0)} onChange={(e) => onUpdate({ padding: Number(e.target.value) })} className="h-1.5 w-full accent-accent" />
          </label>
        </div>
      </div>
    );
  }

  if (kind === 'pad') {
    return (
      <div className="space-y-2 text-3xs text-ink-muted">
        <div className="grid grid-cols-4 gap-1">
          {(['1:1', '4:3', '16:9', '3:4'] as const).map((r) => (
            <button key={r} type="button" onClick={() => onUpdate({ ratio: r })} className={cn('rounded border py-1 font-mono', p.ratio === r ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-line bg-canvas')}>{r}</button>
          ))}
        </div>
        <div className="flex items-center justify-between">
          <span>扩边底色</span>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => onUpdate({ backgroundColor: 'transparent' })} className={cn('rounded border px-1.5 py-0.5', p.backgroundColor === 'transparent' ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line')}>透明</button>
            <input type="color" aria-label="扩边颜色" value={p.backgroundColor === 'transparent' ? '#ffffff' : String(p.backgroundColor || '#ffffff')} onChange={(e) => onUpdate({ backgroundColor: e.target.value })} className="h-5 w-7 rounded border border-line" />
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'color-preset') {
    const effectivePresetId = resolveEffectiveColorPresetId(p.presetId, colorPresets);
    return (
      <select value={effectivePresetId} onChange={(e) => onUpdate({ presetId: e.target.value })} className="w-full rounded-lg border border-line bg-canvas px-2 py-1 text-2xs text-ink">
        <optgroup label="内置大师胶片预设">
          {FILM_STYLE_PRESETS.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
        </optgroup>
        {colorPresets.length > 0 && (
          <optgroup label="收藏预设库">
            {colorPresets.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
          </optgroup>
        )}
      </select>
    );
  }

  if (kind === 'watermark') {
    return (
      <div className="space-y-1.5 text-3xs text-ink-muted">
        <input type="text" value={String(p.text || '')} onChange={(e) => onUpdate({ text: e.target.value })} placeholder="水印文案..." className="w-full rounded border border-line bg-canvas px-2 py-1 text-2xs text-ink" />
        <div className="grid grid-cols-2 gap-1">
          {([{ id: 'corner', l: '右下角标' }, { id: 'tiled', l: '全屏斜铺' }] as const).map((m) => (
            <button key={m.id} type="button" onClick={() => onUpdate({ mode: m.id })} className={cn('rounded border py-1', (p.mode ?? 'corner') === m.id ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-line bg-canvas')}>{m.l}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-0.5">
            <span>字号 ({Number(p.fontSize ?? 28)}px)</span>
            <input type="range" min={12} max={64} value={Number(p.fontSize ?? 28)} onChange={(e) => onUpdate({ fontSize: Number(e.target.value) })} className="h-1.5 w-full accent-accent" />
          </label>
          <label className="space-y-0.5">
            <span>透明度 ({Math.round(Number(p.opacity ?? 0.65) * 100)}%)</span>
            <input type="range" min={10} max={100} value={Math.round(Number(p.opacity ?? 0.65) * 100)} onChange={(e) => onUpdate({ opacity: Number(e.target.value) / 100 })} className="h-1.5 w-full accent-accent" />
          </label>
        </div>
      </div>
    );
  }

  if (kind === 'compress-convert') {
    const isLosslessPng = String(p.format || 'keep') === 'png';
    return (
      <div className="space-y-2 text-3xs text-ink-muted">
        <select value={String(p.format || 'keep')} onChange={(e) => onUpdate({ format: e.target.value })} className="w-full rounded border border-line bg-canvas px-2 py-1 text-2xs text-ink">
          <option value="keep">保持原格式</option>
          <option value="jpg">JPEG 通用兼容</option>
          <option value="webp">WebP 现代高效</option>
          <option value="avif">AVIF 极致压缩</option>
          <option value="png-lossy">PNG 高效有损</option>
          <option value="png">PNG 无损优化</option>
        </select>
        {!isLosslessPng && (
          <label className="block space-y-0.5">
            <div className="flex justify-between"><span>画质等级</span><span className="font-mono font-semibold text-accent-ink">{Number(p.quality ?? 82)}</span></div>
            <input type="range" min={20} max={100} value={Number(p.quality ?? 82)} onChange={(e) => onUpdate({ quality: Number(e.target.value) })} className="h-1.5 w-full accent-accent" />
          </label>
        )}
      </div>
    );
  }

  return <div className="text-3xs text-ink-subtle">自动清除拍摄设备、时间与 GPS 位置等隐私元数据。</div>;
};

export const PipelineStepCard: React.FC<PipelineStepCardProps> = (p) => {
  const dynamicTitle = formatStepSummaryLabel(p.step, p.colorPresets);
  return (
    <div
      tabIndex={0}
      data-testid={`pipeline-step-${p.step.id}`}
      {...p.dragHandlers}
      className={cn(
        'relative rounded-xl border bg-surface/85 transition focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
        p.step.enabled ? 'border-line' : 'border-line/50 opacity-55',
        p.isDragging && 'opacity-45'
      )}
    >
      {p.dropIndicator === 'before' && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-1.5 -top-[3px] z-10 h-[2px] rounded-full bg-accent" />
      )}
      {p.dropIndicator === 'after' && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-1.5 -bottom-[3px] z-10 h-[2px] rounded-full bg-accent" />
      )}
      <div className="flex items-center gap-1.5 px-2 py-1.5">
        <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-ink-subtle active:cursor-grabbing" />
        <input
          type="checkbox"
          aria-label={`启用步骤 ${dynamicTitle}`}
          checked={p.step.enabled}
          onChange={p.onToggleEnabled}
          className="h-3.5 w-3.5 shrink-0 accent-accent"
        />
        <button
          type="button"
          onClick={p.onToggleExpand}
          title={dynamicTitle}
          className="flex min-w-0 flex-1 items-center gap-1 text-left text-2xs font-semibold text-ink"
        >
          {p.expanded ? <ChevronDown className="h-3 w-3 shrink-0 text-ink-subtle" /> : <ChevronRight className="h-3 w-3 shrink-0 text-ink-subtle" />}
          <span className="truncate">{p.index + 1}. {dynamicTitle}</span>
        </button>
        <button type="button" onClick={p.onRemove} className="upm-icon-btn h-5 w-5 text-ink-subtle hover:text-danger" aria-label="移除步骤">
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
      {p.expanded && (
        <div className="border-t border-line/70 px-2.5 pb-2.5 pt-2">
          <StepParamFields step={p.step} colorPresets={p.colorPresets} onUpdate={p.onUpdateParams} />
        </div>
      )}
    </div>
  );
};
