import React from 'react';
import { Sparkles } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { AdaptiveMockupPalette } from '../services/adaptiveMockupPalette';
import {
  ADAPTIVE_BG_ID,
  MOCKUP_BACKGROUNDS,
  type MockupAspectPreset,
  type MockupConfig,
  type MockupFrameStyle,
  type MockupFrameTheme,
} from '../types';

export interface MarkupMockupPanelProps {
  mockup: MockupConfig;
  adaptivePalette: AdaptiveMockupPalette | null;
  disabled: boolean;
  onUpdateMockup: (patch: Partial<MockupConfig>, coalesceKey?: string) => void;
  onOneClickSmartMockup: () => void;
  onSelectAdaptiveBackground: () => void;
}

const FRAME_STYLES: ReadonlyArray<{ id: MockupFrameStyle; label: string }> = [
  { id: 'macos', label: 'macOS' },
  { id: 'browser', label: '浏览器' },
  { id: 'none', label: '极简无框' },
];

const FRAME_THEMES: ReadonlyArray<{ id: MockupFrameTheme; label: string }> = [
  { id: 'auto', label: '自动' },
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
];

const ASPECT_OPTIONS: ReadonlyArray<{ id: MockupAspectPreset; label: string }> = [
  { id: 'auto', label: '自适应' },
  { id: '16:9', label: '16:9' },
  { id: '4:3', label: '4:3' },
  { id: '1:1', label: '1:1' },
  { id: '3:4', label: '小红书 3:4' },
];

export const MarkupMockupPanel: React.FC<MarkupMockupPanelProps> = ({
  mockup,
  adaptivePalette,
  disabled,
  onUpdateMockup,
  onOneClickSmartMockup,
  onSelectAdaptiveBackground,
}) => {
  const isAdaptiveActive = mockup.enabled && mockup.backgroundId === ADAPTIVE_BG_ID;
  const adaptivePreviewStops =
    isAdaptiveActive && mockup.adaptiveVariant === 1
      ? (adaptivePalette?.complementStops ?? ['#ec4899', '#f59e0b'])
      : (adaptivePalette?.primaryStops ?? ['#6366f1', '#06b6d4']);
  const currentTheme = mockup.frameTheme ?? 'auto';
  const recommendedLabel = adaptivePalette?.recommendedFrameTheme === 'light' ? '浅色' : '深色';

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        disabled={disabled}
        data-testid="smart-mockup-btn"
        onClick={onOneClickSmartMockup}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent-soft/80 px-3 py-2 text-left transition hover:border-accent/70 hover:bg-accent-soft disabled:opacity-45"
      >
        <span className="flex items-center gap-1.5 text-2xs font-semibold text-accent-ink">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
          一键智能套壳
        </span>
        <span className="truncate text-3xs text-ink-muted">随图配色 · 自动明暗</span>
      </button>

      <div className="space-y-2.5 rounded-xl border border-line bg-surface/75 p-2.5">
        <label className="flex cursor-pointer items-center justify-between text-2xs font-semibold text-ink">
          <span>启用截图质感套壳</span>
          <input
            type="checkbox"
            disabled={disabled}
            checked={mockup.enabled}
            onChange={(e) => onUpdateMockup({ enabled: e.target.checked })}
            className="h-3.5 w-3.5 accent-accent"
          />
        </label>

        <div className="space-y-1">
          <div className="text-3xs text-ink-muted">窗口外观</div>
          <div className="grid grid-cols-3 gap-1">
            {FRAME_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                disabled={disabled}
                onClick={() => onUpdateMockup({ enabled: true, frameStyle: st.id })}
                className={cn(
                  'rounded-md border py-1 text-3xs font-medium transition',
                  mockup.frameStyle === st.id && mockup.enabled
                    ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                    : 'border-line bg-canvas text-ink-muted hover:text-ink'
                )}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {mockup.frameStyle !== 'none' && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-3xs text-ink-muted">
              <span>窗体明暗</span>
              {currentTheme === 'auto' && adaptivePalette && (
                <span className="text-ink-subtle">推荐：{recommendedLabel}</span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {FRAME_THEMES.map((th) => (
                <button
                  key={th.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onUpdateMockup({ enabled: true, frameTheme: th.id })}
                  className={cn(
                    'rounded-md border py-1 text-3xs font-medium transition',
                    currentTheme === th.id && mockup.enabled
                      ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                      : 'border-line bg-canvas text-ink-muted hover:text-ink'
                  )}
                >
                  {th.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {mockup.frameStyle === 'browser' && (
          <input
            type="text"
            disabled={disabled}
            value={mockup.browserUrl}
            onChange={(e) => onUpdateMockup({ enabled: true, browserUrl: e.target.value }, 'mockup-url')}
            placeholder="地址栏文字..."
            className="w-full rounded-lg border border-line bg-canvas px-2 py-1 text-2xs text-ink outline-none focus:border-accent"
          />
        )}
      </div>

      {/* Adaptive Smart Gradient + 11 Presets (4×3 Grid) */}
      <div className="space-y-2 rounded-xl border border-line bg-surface/75 p-2.5">
        <div className="flex items-center justify-between text-2xs font-semibold text-ink">
          <span>质感背景</span>
          {isAdaptiveActive && (
            <span className="text-3xs font-normal text-accent-ink">
              {mockup.adaptiveVariant === 1 ? '补色变体 · 再点切换' : '本色渐变 · 再点切换'}
            </span>
          )}
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          <button
            type="button"
            disabled={disabled}
            data-testid="adaptive-bg-swatch"
            title="随图智能取色（再次点击切换本色/补色变体）"
            aria-label="随图取色"
            onClick={onSelectAdaptiveBackground}
            style={{
              backgroundImage: `linear-gradient(135deg, ${adaptivePreviewStops[0]}, ${adaptivePreviewStops[1]})`,
            }}
            className={cn(
              'relative flex h-8 items-center justify-center rounded-lg border transition',
              isAdaptiveActive
                ? 'scale-[1.04] border-accent ring-2 ring-accent/70'
                : 'border-line/70 hover:scale-[1.02]'
            )}
          >
            <Sparkles className="h-3.5 w-3.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]" />
          </button>

          {MOCKUP_BACKGROUNDS.map((bg) => (
            <button
              key={bg.id}
              type="button"
              disabled={disabled}
              title={bg.label}
              aria-label={bg.label}
              onClick={() => onUpdateMockup({ enabled: true, backgroundId: bg.id, customGradient: undefined })}
              style={{
                backgroundImage: `linear-gradient(${bg.angleDeg}deg, ${bg.stops[0]}, ${bg.stops[1]})`,
              }}
              className={cn(
                'h-8 rounded-lg border transition',
                mockup.backgroundId === bg.id && mockup.enabled
                  ? 'scale-[1.03] border-accent ring-2 ring-accent/60'
                  : 'border-line/70 hover:scale-[1.02]'
              )}
            />
          ))}
        </div>
      </div>

      {/* Sliders & Aspect ratio */}
      <div className="space-y-2.5 rounded-xl border border-line bg-surface/75 p-2.5">
        <label className="block space-y-1 text-3xs text-ink-muted">
          <div className="flex justify-between"><span>背景留白</span><span className="font-mono">{mockup.padding}px</span></div>
          <input type="range" min={16} max={160} value={mockup.padding} onChange={(e) => onUpdateMockup({ enabled: true, padding: Number(e.target.value) }, 'mockup-pad')} className="h-1.5 w-full accent-accent" />
        </label>
        <label className="block space-y-1 text-3xs text-ink-muted">
          <div className="flex justify-between"><span>窗口圆角</span><span className="font-mono">{mockup.borderRadius}px</span></div>
          <input type="range" min={0} max={36} value={mockup.borderRadius} onChange={(e) => onUpdateMockup({ enabled: true, borderRadius: Number(e.target.value) }, 'mockup-rad')} className="h-1.5 w-full accent-accent" />
        </label>
        <label className="block space-y-1 text-3xs text-ink-muted">
          <div className="flex justify-between"><span>柔化投影强度</span><span className="font-mono">{mockup.shadowBlur}px</span></div>
          <input type="range" min={0} max={72} value={mockup.shadowBlur} onChange={(e) => onUpdateMockup({ enabled: true, shadowBlur: Number(e.target.value) }, 'mockup-shadow')} className="h-1.5 w-full accent-accent" />
        </label>
        <div className="space-y-1 pt-0.5">
          <div className="text-3xs text-ink-muted">输出画幅比例</div>
          <div className="grid grid-cols-3 gap-1">
            {ASPECT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                onClick={() => onUpdateMockup({ enabled: true, aspectRatio: opt.id })}
                className={cn(
                  'whitespace-nowrap rounded-md border px-0.5 py-1 text-3xs font-medium transition',
                  mockup.aspectRatio === opt.id && mockup.enabled
                    ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                    : 'border-line bg-canvas text-ink-muted hover:text-ink'
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
