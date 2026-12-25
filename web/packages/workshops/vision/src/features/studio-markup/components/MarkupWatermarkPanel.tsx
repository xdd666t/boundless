import React, { useRef, useState } from 'react';
import { ImagePlus, Plus } from 'lucide-react';
import { cn } from '../../../shared/utils';
import {
  TILED_WATERMARK_PRESETS,
  type FloatingWatermarkItem,
  type TiledWatermarkConfig,
} from '../types';

export interface MarkupWatermarkPanelProps {
  tiled: TiledWatermarkConfig;
  selectedWatermark: FloatingWatermarkItem | null;
  disabled: boolean;
  onUpdateTiled: (patch: Partial<TiledWatermarkConfig>, coalesceKey?: string) => void;
  onAddTextWatermark: (text: string, color: string) => void;
  onAddImageWatermark: (imageUrl: string, width: number, height: number) => void;
  onSnapNineGrid: (row: 0 | 1 | 2, col: 0 | 1 | 2) => void;
  onUpdateSelectedWatermark: (patch: Partial<FloatingWatermarkItem>, coalesceKey?: string) => void;
}

const GRID_LABELS = ['左上', '中上', '右上', '左中', '居中', '右中', '左下', '中下', '右下'];

export const MarkupWatermarkPanel: React.FC<MarkupWatermarkPanelProps> = (p) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [badgeText, setBadgeText] = useState('© 无界工坊');
  const [badgeColor, setBadgeColor] = useState('#ffffff');

  const isTextSelected = p.selectedWatermark?.kind === 'text';
  const displayedText = isTextSelected ? (p.selectedWatermark?.text ?? '') : badgeText;
  const displayedColor = isTextSelected ? (p.selectedWatermark?.color ?? '#ffffff') : badgeColor;

  const handlePickLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const ratio = img.naturalHeight / Math.max(1, img.naturalWidth);
      const w = Math.min(180, img.naturalWidth || 120);
      p.onAddImageWatermark(url, w, Math.max(24, Math.round(w * ratio)));
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
    e.target.value = '';
  };

  return (
    <div className="space-y-3">
      {/* Tiled full-screen watermark */}
      <div className="space-y-2 rounded-xl border border-line bg-surface/75 p-2.5">
        <label className="flex cursor-pointer items-center justify-between text-2xs font-semibold text-ink">
          <span>全屏斜向平铺防盗水印</span>
          <input
            type="checkbox"
            disabled={p.disabled}
            checked={p.tiled.enabled}
            onChange={(e) => p.onUpdateTiled({ enabled: e.target.checked })}
            className="h-3.5 w-3.5 accent-accent"
          />
        </label>
        <input
          type="text"
          disabled={p.disabled}
          value={p.tiled.text}
          onChange={(e) => p.onUpdateTiled({ text: e.target.value, enabled: true }, 'tiled-text')}
          placeholder="输入水印文字..."
          className="w-full rounded-lg border border-line bg-canvas px-2 py-1 text-2xs text-ink outline-none focus:border-accent"
        />

        {/* 3 Anti-theft scenario preset capsules */}
        <div className="flex flex-wrap gap-1">
          {TILED_WATERMARK_PRESETS.map((preset) => {
            const active = p.tiled.enabled && p.tiled.text === preset.text;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={p.disabled}
                onClick={() => p.onUpdateTiled({ text: preset.text, enabled: true })}
                title={preset.text}
                className={cn(
                  'rounded-full border px-2 py-0.5 text-3xs font-medium transition disabled:cursor-not-allowed disabled:border-line disabled:bg-[var(--mote-disabled-bg)] disabled:text-[var(--mote-disabled-fg)]',
                  active
                    ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                    : 'border-line bg-canvas text-ink-muted hover:border-accent/60 hover:text-ink'
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2 text-3xs text-ink-muted">
          <label className="space-y-1">
            <div className="flex justify-between"><span>角度</span><span className="font-mono">{p.tiled.angle}°</span></div>
            <input type="range" min={-75} max={75} value={p.tiled.angle} onChange={(e) => p.onUpdateTiled({ angle: Number(e.target.value) }, 'tiled-angle')} className="h-1.5 w-full accent-accent" />
          </label>
          <label className="space-y-1">
            <div className="flex justify-between"><span>间距</span><span className="font-mono">{p.tiled.spacing}px</span></div>
            <input type="range" min={80} max={420} value={p.tiled.spacing} onChange={(e) => p.onUpdateTiled({ spacing: Number(e.target.value) }, 'tiled-spacing')} className="h-1.5 w-full accent-accent" />
          </label>
          <label className="space-y-1">
            <div className="flex justify-between"><span>字号</span><span className="font-mono">{p.tiled.fontSize}px</span></div>
            <input type="range" min={12} max={72} value={p.tiled.fontSize} onChange={(e) => p.onUpdateTiled({ fontSize: Number(e.target.value) }, 'tiled-font')} className="h-1.5 w-full accent-accent" />
          </label>
          <label className="space-y-1">
            <div className="flex justify-between"><span>不透明度</span><span className="font-mono">{Math.round(p.tiled.opacity * 100)}%</span></div>
            <input type="range" min={5} max={90} value={Math.round(p.tiled.opacity * 100)} onChange={(e) => p.onUpdateTiled({ opacity: Number(e.target.value) / 100 }, 'tiled-opacity')} className="h-1.5 w-full accent-accent" />
          </label>
        </div>
        <div className="flex items-center justify-between text-3xs text-ink-muted">
          <span>平铺颜色</span>
          <input type="color" aria-label="平铺水印颜色" value={p.tiled.color} onChange={(e) => p.onUpdateTiled({ color: e.target.value }, 'tiled-color')} className="h-6 w-10 cursor-pointer rounded border border-line bg-transparent" />
        </div>
      </div>

      {/* Floating text / logo watermark */}
      <div className="space-y-2 rounded-xl border border-line bg-surface/75 p-2.5">
        <div className="flex items-center justify-between text-2xs font-semibold text-ink">
          <span>自由角标 / Logo 水印</span>
          {isTextSelected && <span className="text-3xs font-normal text-accent-ink">正在编辑选中</span>}
        </div>
        <div className="flex gap-1.5">
          <input
            type="text"
            disabled={p.disabled}
            value={displayedText}
            onChange={(e) => {
              setBadgeText(e.target.value);
              if (isTextSelected && p.selectedWatermark) {
                p.onUpdateSelectedWatermark({ text: e.target.value }, `wm-text-${p.selectedWatermark.id}`);
              }
            }}
            placeholder="输入角标文字..."
            className="min-w-0 flex-1 rounded-lg border border-line bg-canvas px-2 py-1 text-2xs text-ink outline-none focus:border-accent"
          />
          <input
            type="color"
            aria-label="角标颜色"
            value={displayedColor}
            onChange={(e) => {
              setBadgeColor(e.target.value);
              if (isTextSelected && p.selectedWatermark) {
                p.onUpdateSelectedWatermark({ color: e.target.value }, `wm-color-${p.selectedWatermark.id}`);
              }
            }}
            className="h-7 w-7 shrink-0 cursor-pointer rounded border border-line"
          />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" disabled={p.disabled} onClick={() => p.onAddTextWatermark(badgeText, badgeColor)} className="upm-btn-secondary whitespace-nowrap px-1.5 py-1 text-2xs">
            <Plus className="h-3 w-3 shrink-0" />
            文字角标
          </button>
          <button type="button" disabled={p.disabled} onClick={() => fileRef.current?.click()} className="upm-btn-secondary whitespace-nowrap px-1.5 py-1 text-2xs">
            <ImagePlus className="h-3 w-3 shrink-0" />
            图片 Logo
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handlePickLogo} />
        </div>

        {/* Nine-grid alignment */}
        <div className="space-y-1 pt-1">
          <div className="text-3xs text-ink-muted">九宫格一键贴边对齐（先选中角标）</div>
          <div className="grid grid-cols-3 gap-1">
            {GRID_LABELS.map((label, idx) => (
              <button
                key={label}
                type="button"
                disabled={!p.selectedWatermark}
                onClick={() => p.onSnapNineGrid(Math.floor(idx / 3) as 0 | 1 | 2, (idx % 3) as 0 | 1 | 2)}
                className="rounded-md border border-line bg-canvas py-1 text-3xs font-medium text-ink-muted transition hover:border-accent hover:text-accent-ink disabled:cursor-not-allowed disabled:border-line disabled:bg-[var(--mote-disabled-bg)] disabled:text-[var(--mote-disabled-fg)] disabled:opacity-45"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {p.selectedWatermark && (
          <div className="space-y-2 border-t border-line/70 pt-2">
            {isTextSelected && (
              <label className="block space-y-1 text-3xs text-ink-muted">
                <div className="flex justify-between">
                  <span>选中角标字号</span>
                  <span className="font-mono">{p.selectedWatermark.fontSize ?? 28}px</span>
                </div>
                <input
                  type="range"
                  min={14}
                  max={84}
                  value={p.selectedWatermark.fontSize ?? 28}
                  onChange={(e) => p.onUpdateSelectedWatermark({ fontSize: Number(e.target.value) }, `wm-fs-${p.selectedWatermark!.id}`)}
                  className="h-1.5 w-full accent-accent"
                />
              </label>
            )}
            <label className="block space-y-1 text-3xs text-ink-muted">
              <div className="flex justify-between">
                <span>选中水印不透明度</span>
                <span className="font-mono">{Math.round(p.selectedWatermark.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={Math.round(p.selectedWatermark.opacity * 100)}
                onChange={(e) => p.onUpdateSelectedWatermark({ opacity: Number(e.target.value) / 100 }, `wm-op-${p.selectedWatermark!.id}`)}
                className="h-1.5 w-full accent-accent"
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
