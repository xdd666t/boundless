import React, { useEffect, useState } from 'react';
import { ToggleSwitch } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import { buildRangeTrackStyle, formatHeaderFooterText } from '../services/stampGeometry';
import type { HeaderFooterConfig, HeaderFooterPosition } from '../types';

const GRID_POSITIONS: Array<{ id: HeaderFooterPosition; label: string }> = [
  { id: 'top-left', label: '左上' },
  { id: 'top-center', label: '中上' },
  { id: 'top-right', label: '右上' },
  { id: 'bottom-left', label: '左下' },
  { id: 'bottom-center', label: '中下' },
  { id: 'bottom-right', label: '右下' },
];

const TEMPLATES = [
  '第 {n} 页 / 共 {total} 页',
  '{n} / {total}',
  '- {n} -',
  '机密文档 · 第 {n} 页',
];

export interface HeaderFooterTabPanelProps {
  config: HeaderFooterConfig;
  totalPages: number;
  onChange: (next: HeaderFooterConfig) => void;
}

export const HeaderFooterTabPanel: React.FC<HeaderFooterTabPanelProps> = ({
  config,
  totalPages,
  onChange,
}) => {
  const [startDraft, setStartDraft] = useState(String(config.startNumber));
  const [skipDraft, setSkipDraft] = useState(String(config.skipPages));

  useEffect(() => {
    setStartDraft((prev) => (prev === '' ? prev : String(config.startNumber)));
  }, [config.startNumber]);

  useEffect(() => {
    setSkipDraft((prev) => (prev === '' ? prev : String(config.skipPages)));
  }, [config.skipPages]);

  const patch = (partial: Partial<HeaderFooterConfig>) => onChange({ ...config, ...partial });
  const maxSkip = Math.max(0, totalPages - 1);
  const isSinglePage = totalPages <= 1;
  const effectiveSampleTotal = Math.max(1, totalPages - Math.min(config.skipPages, maxSkip));

  const clampStart = (raw: string) => {
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) ? Math.min(999, Math.max(1, n)) : 1;
  };

  const clampSkip = (raw: string) => {
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) ? Math.min(maxSkip, Math.max(0, n)) : 0;
  };

  return (
    <div className="space-y-3 text-xs">
      <div>
        <span className="mb-1.5 block font-semibold text-ink">6 宫格位置点选</span>
        <div className="grid grid-cols-3 gap-1.5">
          {GRID_POSITIONS.map((pos) => (
            <button
              key={pos.id}
              type="button"
              onClick={() => patch({ position: pos.id })}
              className={cn(
                'rounded-lg border px-2 py-1.5 text-2xs font-medium transition',
                config.position === pos.id
                  ? 'border-accent bg-accent text-accent-contrast shadow-sm'
                  : 'border-line bg-surface text-ink-muted hover:border-accent/40'
              )}
            >
              {pos.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="mb-1 block font-semibold text-ink">页码 / 页眉页脚样式</span>
        <div className="mb-1.5 flex flex-wrap gap-1">
          {TEMPLATES.map((tpl) => {
            const sample = formatHeaderFooterText(tpl, 0, effectiveSampleTotal, config.startNumber);
            return (
              <button
                key={tpl}
                type="button"
                title={`模板：${tpl}`}
                onClick={() => patch({ template: tpl })}
                className={cn(
                  'rounded-md border px-2 py-0.5 text-3xs transition',
                  config.template === tpl ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-muted hover:text-ink'
                )}
              >
                {sample}
              </button>
            );
          })}
        </div>
        <input
          type="text"
          value={config.template}
          onChange={(e) => patch({ template: e.target.value })}
          placeholder="支持 {n}/{page} 表示当前页，{total}/{pages} 表示总页数"
          className="om-input text-xs"
        />
      </div>

      <ToggleSwitch
        checked={!isSinglePage && config.skipPages >= 1}
        disabled={isSinglePage}
        onChange={(checked) => {
          const nextSkip = checked ? 1 : 0;
          setSkipDraft(String(nextSkip));
          patch({ skipPages: nextSkip });
        }}
        label="跳过首页（封面不编页码）"
        description={isSinglePage ? '当前文档仅 1 页，无法跳过封面' : '从第 2 页正文起开始编排页码'}
      />

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="hf-start-num" className="mb-1 block text-3xs font-semibold text-ink">
            起始页码编号
          </label>
          <input
            id="hf-start-num"
            type="text"
            inputMode="numeric"
            value={startDraft}
            onChange={(e) => {
              const digits = e.target.value.replace(/[^\d]/g, '');
              setStartDraft(digits);
              if (digits !== '') patch({ startNumber: clampStart(digits) });
            }}
            onBlur={() => {
              const val = clampStart(startDraft);
              setStartDraft(String(val));
              patch({ startNumber: val });
            }}
            className="om-input font-mono text-xs"
          />
        </div>
        <div>
          <label htmlFor="hf-skip-pages" className="mb-1 block text-3xs font-semibold text-ink">
            跳过前 N 页（0–{maxSkip}）
          </label>
          <input
            id="hf-skip-pages"
            type="text"
            inputMode="numeric"
            disabled={isSinglePage}
            value={isSinglePage ? '0' : skipDraft}
            onChange={(e) => {
              const digits = e.target.value.replace(/[^\d]/g, '');
              setSkipDraft(digits);
              if (digits !== '') patch({ skipPages: clampSkip(digits) });
            }}
            onBlur={() => {
              const val = clampSkip(skipDraft);
              setSkipDraft(String(val));
              patch({ skipPages: val });
            }}
            className="om-input font-mono text-xs disabled:opacity-50"
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div>
          <div className="mb-1 flex justify-between text-3xs text-ink-muted">
            <span>字号</span>
            <span className="font-mono text-ink tabular-nums">{config.fontSize}px</span>
          </div>
          <input
            type="range"
            aria-label="页码字号"
            min={8}
            max={22}
            value={config.fontSize}
            onChange={(e) => patch({ fontSize: Number(e.target.value) })}
            className="om-range w-full"
            style={buildRangeTrackStyle(config.fontSize, 8, 22)}
          />
        </div>

        <div>
          <div className="mb-1 flex justify-between text-3xs text-ink-muted">
            <span>边距</span>
            <span className="font-mono text-ink tabular-nums">{config.marginPt}pt</span>
          </div>
          <input
            type="range"
            aria-label="页码边距"
            min={10}
            max={60}
            value={config.marginPt}
            onChange={(e) => patch({ marginPt: Number(e.target.value) })}
            className="om-range w-full"
            style={buildRangeTrackStyle(config.marginPt, 10, 60)}
          />
        </div>

        <div>
          <span className="mb-1 block text-3xs text-ink-muted">文字颜色</span>
          <input
            type="color"
            aria-label="页码文字颜色"
            value={config.color}
            onChange={(e) => patch({ color: e.target.value })}
            className="h-7 w-full cursor-pointer rounded-lg border border-line bg-transparent"
          />
        </div>
      </div>
    </div>
  );
};
