import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FlipHorizontal2,
  FlipVertical2,
  Grid3x3,
  Loader2,
  RotateCcw,
  RotateCw,
  Scissors,
} from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { CropMaskShape } from '../../../shared/wasm';
import {
  CROP_RATIO_PRESETS,
  CROP_SCENE_PRESETS,
  MAX_DIMENSION_PX,
  type CropControlState,
  type CropCoordsState,
  type CropResizeActiveOp,
  type CropTemplatePreset,
} from '../types';

export interface CropPanelProps {
  state: CropControlState;
  coords: CropCoordsState;
  activeOp: CropResizeActiveOp;
  disabled: boolean;
  onSelectPreset: (preset: CropTemplatePreset) => void;
  onChangeStraighten: (angle: number) => void;
  onRotate90: (delta: -90 | 90) => void;
  onFlip: (horizontal: boolean, vertical: boolean) => void;
  onToggleGrid: () => void;
  onChangeMask: (shape: CropMaskShape, radius?: number) => void;
  onChangeCoords: (patch: Partial<CropCoordsState>) => void;
  onResetCrop: () => void;
  onApplyCrop: () => void;
}

const MASK_OPTIONS: ReadonlyArray<{ id: CropMaskShape; label: string }> = [
  { id: 'none', label: '直角' },
  { id: 'rounded', label: '圆角' },
  { id: 'circle', label: '圆形' },
  { id: 'squircle', label: '超椭圆' },
];

type CoordKey = keyof CropCoordsState;

const CropCoordsDisclosure: React.FC<{
  coords: CropCoordsState;
  onChangeCoords: (patch: Partial<CropCoordsState>) => void;
  onResetCrop: () => void;
}> = ({ coords, onChangeCoords, onResetCrop }) => {
  const [expanded, setExpanded] = useState(false);
  const [drafts, setDrafts] = useState<Record<CoordKey, string>>(() => ({
    left: String(Math.round(coords.left)),
    top: String(Math.round(coords.top)),
    width: String(Math.round(coords.width)),
    height: String(Math.round(coords.height)),
  }));
  const [editingKey, setEditingKey] = useState<CoordKey | null>(null);
  const [coordError, setCoordError] = useState<string | null>(null);

  useEffect(() => {
    setDrafts((prev) => ({
      left: editingKey === 'left' ? prev.left : String(Math.round(coords.left)),
      top: editingKey === 'top' ? prev.top : String(Math.round(coords.top)),
      width: editingKey === 'width' ? prev.width : String(Math.round(coords.width)),
      height: editingKey === 'height' ? prev.height : String(Math.round(coords.height)),
    }));
  }, [coords.left, coords.top, coords.width, coords.height, editingKey]);

  const validateAndApply = (key: CoordKey, raw: string, commitOnBlur: boolean) => {
    const min = key === 'width' || key === 'height' ? 1 : 0;
    const trimmed = raw.trim();
    if (!trimmed) {
      if (commitOnBlur) {
        setDrafts((d) => ({ ...d, [key]: String(Math.round(coords[key])) }));
        setCoordError(null);
      }
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < min || num > MAX_DIMENSION_PX) {
      setCoordError(`坐标/宽高须在 ${min}–${MAX_DIMENSION_PX} 之间`);
      return;
    }
    setCoordError(null);
    onChangeCoords({ [key]: num });
  };

  return (
    <div className="space-y-1.5 rounded-xl border border-line bg-surface/75 p-2">
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          aria-expanded={expanded}
          data-testid="crop-coords-toggle"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-1 text-left text-2xs font-medium text-ink transition hover:text-accent-ink"
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
          )}
          <span className="truncate font-mono tabular-nums">
            选区 {Math.round(coords.width)}×{Math.round(coords.height)} px
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            setCoordError(null);
            onResetCrop();
          }}
          className="shrink-0 text-3xs font-medium text-accent-ink hover:underline"
        >
          重置
        </button>
      </div>

      {expanded && (
        <div className="space-y-1.5 pt-1">
          <div className="grid grid-cols-2 gap-1.5 font-mono text-2xs">
            {(
              [
                { key: 'left' as const, label: 'X' },
                { key: 'top' as const, label: 'Y' },
                { key: 'width' as const, label: 'W' },
                { key: 'height' as const, label: 'H' },
              ] as const
            ).map((field) => (
              <label
                key={field.key}
                className="flex items-center gap-1 rounded-md border border-line bg-sidebar/50 px-2 py-1 focus-within:border-accent"
              >
                <span className="text-ink-subtle">{field.label}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={`选区 ${field.label}`}
                  value={drafts[field.key]}
                  onFocus={() => setEditingKey(field.key)}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setDrafts((d) => ({ ...d, [field.key]: nextVal }));
                    validateAndApply(field.key, nextVal, false);
                  }}
                  onBlur={() => {
                    setEditingKey(null);
                    validateAndApply(field.key, drafts[field.key], true);
                  }}
                  className="w-full bg-transparent text-right text-ink outline-none"
                />
              </label>
            ))}
          </div>
          {coordError && <p className="text-3xs text-danger">{coordError}</p>}
        </div>
      )}
    </div>
  );
};

export const CropPanel: React.FC<CropPanelProps> = (p) => {
  const isBusy = p.activeOp !== null;
  const isCropRunning = p.activeOp === 'crop';

  return (
    <aside
      aria-label="精准裁剪参数面板"
      className="flex w-[236px] min-[960px]:w-[256px] shrink-0 flex-col overflow-hidden border-l border-line/80 bg-sidebar/45"
    >
      <div className="nm-scroll-stable min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5">
        <div className="space-y-1.5">
          <div className="text-2xs font-semibold text-ink">比例预设</div>
          <div className="grid grid-cols-4 gap-1">
            {CROP_RATIO_PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.title ?? item.label}
                onClick={() => p.onSelectPreset(item)}
                className={cn(
                  'whitespace-nowrap rounded-lg border px-1 py-1 text-2xs font-medium transition',
                  p.state.presetId === item.id
                    ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                    : 'border-line bg-surface/80 text-ink-muted hover:text-ink'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-2xs font-semibold text-ink">高频场景尺寸模板</div>
          <div className="grid grid-cols-2 gap-1">
            {CROP_SCENE_PRESETS.map((item, idx) => {
              const isLoneTail = CROP_SCENE_PRESETS.length % 2 === 1 && idx === CROP_SCENE_PRESETS.length - 1;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.dpiLabel ? `${item.label} · ${item.dpiLabel}` : `${item.label} (${item.sizeLabel})`}
                  onClick={() => p.onSelectPreset(item)}
                  className={cn(
                    'flex flex-col rounded-lg border px-2 py-1.5 text-left transition',
                    isLoneTail && 'col-span-2',
                    p.state.presetId === item.id
                      ? 'border-accent bg-accent-soft text-accent-ink'
                      : 'border-line bg-surface/80 text-ink-muted hover:text-ink'
                  )}
                >
                  <span className="truncate text-2xs font-semibold">{item.label}</span>
                  <span className="truncate font-mono text-3xs">
                    {item.dpiLabel ?? item.sizeLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-line bg-surface/75 p-2.5">
          <div className="flex items-center justify-between text-2xs">
            <span className="font-medium text-ink-muted">无级拉直角度</span>
            <button
              type="button"
              onClick={() => p.onChangeStraighten(0)}
              title="点击一键归零 0.0°"
              aria-label="重置拉直角度为 0.0°"
              className="rounded px-1 py-0.5 font-mono font-semibold text-accent-ink tabular-nums transition hover:bg-accent-soft"
            >
              {p.state.straightenAngle > 0
                ? `+${p.state.straightenAngle.toFixed(1)}°`
                : `${p.state.straightenAngle.toFixed(1)}°`}
            </button>
          </div>
          <input
            type="range"
            aria-label="无级拉直角度"
            min={-45}
            max={45}
            step={0.1}
            value={p.state.straightenAngle}
            onChange={(e) => p.onChangeStraighten(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer accent-accent"
          />
          <div className="grid grid-cols-5 gap-1 pt-0.5">
            <button type="button" onClick={() => p.onRotate90(-90)} className="upm-btn-secondary px-1 py-1" title="逆时针旋转 90°" aria-label="逆时针旋转 90°">
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => p.onRotate90(90)} className="upm-btn-secondary px-1 py-1" title="顺时针旋转 90°" aria-label="顺时针旋转 90°">
              <RotateCw className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => p.onFlip(true, false)} className="upm-btn-secondary px-1 py-1" title="水平翻转" aria-label="水平翻转">
              <FlipHorizontal2 className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => p.onFlip(false, true)} className="upm-btn-secondary px-1 py-1" title="垂直翻转" aria-label="垂直翻转">
              <FlipVertical2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={p.onToggleGrid}
              className={cn(
                'upm-btn-secondary px-1 py-1',
                p.state.showGrid && 'border-accent bg-accent-soft text-accent-ink'
              )}
              title="切换参考线与证件照轮廓"
              aria-label="切换参考线与证件照轮廓"
            >
              <Grid3x3 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-line bg-surface/75 p-2.5">
          <div className="text-2xs font-semibold text-ink">蒙版裁剪（透明 PNG）</div>
          <div className="grid grid-cols-4 gap-1">
            {MASK_OPTIONS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => p.onChangeMask(m.id)}
                className={cn(
                  'rounded-md border py-1 text-2xs font-medium transition',
                  p.state.maskShape === m.id
                    ? 'border-accent bg-accent-soft text-accent-ink'
                    : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          {p.state.maskShape === 'rounded' && (
            <div className="space-y-1">
              <div className="flex justify-between text-3xs text-ink-muted">
                <span>圆角半径</span>
                <span className="font-mono">{p.state.maskRadiusPercent}%</span>
              </div>
              <input
                type="range"
                aria-label="圆角蒙版半径"
                min={2}
                max={48}
                value={p.state.maskRadiusPercent}
                onChange={(e) => p.onChangeMask('rounded', Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-accent"
              />
            </div>
          )}
        </div>

        <CropCoordsDisclosure
          coords={p.coords}
          onChangeCoords={p.onChangeCoords}
          onResetCrop={p.onResetCrop}
        />
      </div>

      <div className="shrink-0 border-t border-line/80 bg-sidebar/95 p-3">
        <button
          type="button"
          disabled={p.disabled || isBusy}
          onClick={p.onApplyCrop}
          className="upm-btn-primary w-full py-1.5 text-xs"
        >
          {isCropRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scissors className="h-3.5 w-3.5" />}
          {isCropRunning ? '生成裁剪结果中...' : '确认执行精准裁剪'}
        </button>
      </div>
    </aside>
  );
};
