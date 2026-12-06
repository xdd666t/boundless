import React from 'react';
import { AlertCircle, Calendar, ImagePlus, Type } from 'lucide-react';
import { cn } from '../../../shared/utils';
import {
  buildRangeTrackStyle,
  validateImageUploadFile,
  validateScopeRangeText,
} from '../services/stampGeometry';
import type { PageScopeMode, WatermarkConfig } from '../types';

const COLOR_PRESETS = [
  { label: '经典灰', value: '#475569' },
  { label: '印章红', value: '#dc2626' },
  { label: '商务蓝', value: '#2563eb' },
  { label: '石墨黑', value: '#111827' },
];

const TEXT_SCENE_PRESETS = [
  '内部机密 · 严禁外传',
  '仅供投标使用',
  '样稿 DRAFT',
  '仅限办理业务 · 复印无效',
];

function getTodayDateStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface WatermarkTabPanelProps {
  config: WatermarkConfig;
  totalPages: number;
  onChange: (next: WatermarkConfig) => void;
  onToast?: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

const WatermarkSlidersGrid: React.FC<{
  config: WatermarkConfig;
  onPatch: (partial: Partial<WatermarkConfig>) => void;
}> = ({ config, onPatch }) => (
  <div className="grid grid-cols-2 gap-3">
    <div>
      <div className="mb-1 flex justify-between text-3xs text-ink-muted">
        <span>{config.kind === 'text' ? '字号' : '缩放比例'}</span>
        <span className="font-mono text-ink tabular-nums">
          {config.kind === 'text' ? `${config.fontSize}px` : `${Math.round(config.imageScale * 100)}%`}
        </span>
      </div>
      {config.kind === 'text' ? (
        <input
          type="range"
          aria-label="水印字号"
          min={14}
          max={64}
          value={config.fontSize}
          onChange={(e) => onPatch({ fontSize: Number(e.target.value) })}
          className="om-range w-full"
          style={buildRangeTrackStyle(config.fontSize, 14, 64)}
        />
      ) : (
        <input
          type="range"
          aria-label="水印缩放比例"
          min={10}
          max={75}
          value={Math.round(config.imageScale * 100)}
          onChange={(e) => onPatch({ imageScale: Number(e.target.value) / 100 })}
          className="om-range w-full"
          style={buildRangeTrackStyle(Math.round(config.imageScale * 100), 10, 75)}
        />
      )}
    </div>

    <div>
      <div className="mb-1 flex justify-between text-3xs text-ink-muted">
        <span>透明度</span>
        <span className="font-mono text-ink tabular-nums">{Math.round(config.opacity * 100)}%</span>
      </div>
      <input
        type="range"
        aria-label="水印透明度"
        min={5}
        max={80}
        value={Math.round(config.opacity * 100)}
        onChange={(e) => onPatch({ opacity: Number(e.target.value) / 100 })}
        className="om-range w-full"
        style={buildRangeTrackStyle(Math.round(config.opacity * 100), 5, 80)}
      />
    </div>

    <div>
      <div className="mb-1 flex justify-between text-3xs text-ink-muted">
        <span>倾斜角度</span>
        <span className="font-mono text-ink tabular-nums">{config.angleDeg}°</span>
      </div>
      <input
        type="range"
        aria-label="水印倾斜角度"
        min={-60}
        max={60}
        value={config.angleDeg}
        onChange={(e) => onPatch({ angleDeg: Number(e.target.value) })}
        className="om-range w-full"
        style={buildRangeTrackStyle(config.angleDeg, -60, 60)}
      />
    </div>

    {config.layout === 'tile' && (
      <div>
        <div className="mb-1 flex justify-between text-3xs text-ink-muted">
          <span>平铺间距</span>
          <span className="font-mono text-ink tabular-nums">{config.gapPx}px</span>
        </div>
        <input
          type="range"
          aria-label="水印平铺间距"
          min={110}
          max={320}
          step={10}
          value={config.gapPx}
          onChange={(e) => onPatch({ gapPx: Number(e.target.value) })}
          className="om-range w-full"
          style={buildRangeTrackStyle(config.gapPx, 110, 320)}
        />
      </div>
    )}
  </div>
);

export const WatermarkTabPanel: React.FC<WatermarkTabPanelProps> = ({
  config,
  totalPages,
  onChange,
  onToast,
}) => {
  const patch = (partial: Partial<WatermarkConfig>) => onChange({ ...config, ...partial });
  const rangeError = validateScopeRangeText(totalPages, config.scope, config.rangeText);

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateImageUploadFile(file);
    if (err) {
      onToast?.(err, 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') patch({ imageDataUrl: reader.result });
    };
    reader.readAsDataURL(file);
  };

  const appendTodayDate = () => {
    const stamp = getTodayDateStamp();
    if (config.text.includes(stamp)) return;
    const base = config.text.trim();
    patch({ text: base ? `${base} · ${stamp}` : stamp });
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-2 gap-1.5">
        {([
          { id: 'text', label: '文字水印', icon: Type },
          { id: 'image', label: 'Logo 图片水印', icon: ImagePlus },
        ] as const).map((item) => {
          const Icon = item.icon;
          const active = config.kind === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => patch({ kind: item.id })}
              className={cn(
                'flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 font-semibold transition',
                active ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-muted'
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {item.label}
            </button>
          );
        })}
      </div>

      {config.kind === 'text' ? (
        <div className="space-y-1.5">
          <label htmlFor="wm-text-input" className="block font-semibold text-ink">
            水印文案（支持全汉字与 Emoji）
          </label>
          <input
            id="wm-text-input"
            type="text"
            value={config.text}
            onChange={(e) => patch({ text: e.target.value })}
            placeholder="例如：内部机密 · 严禁外传"
            className="om-input text-xs"
          />
          <div className="flex flex-wrap items-center gap-1">
            {TEXT_SCENE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => patch({ text: preset })}
                className={cn(
                  'rounded-md border px-2 py-0.5 text-3xs transition',
                  config.text === preset
                    ? 'border-accent bg-accent-soft text-accent-ink'
                    : 'border-line bg-sidebar/45 text-ink-muted hover:text-ink'
                )}
              >
                {preset}
              </button>
            ))}
            <button
              type="button"
              onClick={appendTodayDate}
              className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-3xs font-medium text-accent-ink hover:border-accent/50"
            >
              <Calendar className="h-3 w-3" />
              + 今日日期
            </button>
          </div>
        </div>
      ) : (
        <div>
          <label className="mb-1 block font-semibold text-ink">上传水印 Logo（PNG/JPG/WebP）</label>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-sidebar/50 px-3 py-3 text-ink-muted transition hover:border-accent">
            <ImagePlus className="h-4 w-4 text-accent-ink" />
            <span>{config.imageDataUrl ? '已选择 Logo（点击更换）' : '点击选择本地图片'}</span>
            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleUploadImage} />
          </label>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        {([
          { id: 'tile', label: '全页斜铺平铺' },
          { id: 'center', label: '单枚居中水印' },
        ] as const).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => patch({ layout: m.id })}
            className={cn(
              'whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-medium transition',
              config.layout === m.id ? 'border-accent bg-accent text-accent-contrast' : 'border-line bg-surface text-ink-muted'
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      {config.kind === 'text' && (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="font-semibold text-ink">颜色</span>
            <input
              type="color"
              value={config.color}
              onChange={(e) => patch({ color: e.target.value })}
              className="h-5 w-7 cursor-pointer rounded border border-line bg-transparent"
              aria-label="自定义水印颜色"
            />
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {COLOR_PRESETS.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => patch({ color: c.value })}
                className={cn(
                  'flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-1.5 py-1 text-3xs font-medium',
                  config.color === c.value ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-muted'
                )}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.value }} />
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <WatermarkSlidersGrid config={config} onPatch={patch} />

      <div className="space-y-1.5">
        <span className="block font-semibold text-ink">应用页码范围</span>
        <div className="grid grid-cols-3 gap-1.5">
          {([
            { id: 'all', label: '全部页面' },
            { id: 'first', label: '仅首页' },
            { id: 'range', label: '自定义区间' },
          ] as Array<{ id: PageScopeMode; label: string }>).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => patch({ scope: s.id })}
              className={cn(
                'whitespace-nowrap rounded-lg border px-2 py-1 text-3xs font-medium',
                config.scope === s.id ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-muted'
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        {config.scope === 'range' && (
          <>
            <input
              type="text"
              value={config.rangeText}
              onChange={(e) => patch({ rangeText: e.target.value })}
              placeholder={`例如：1-${Math.min(3, Math.max(1, totalPages))}`}
              aria-label="水印自定义页码区间"
              className={cn('om-input font-mono text-xs', rangeError && 'border-danger focus:border-danger')}
            />
            {rangeError && (
              <p role="alert" className="inline-flex items-center gap-1 text-3xs font-medium text-danger">
                <AlertCircle className="h-3 w-3 shrink-0" />
                {rangeError}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
};
