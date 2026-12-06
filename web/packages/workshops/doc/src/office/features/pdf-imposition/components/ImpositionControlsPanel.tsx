import React, { useState } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { ToggleSwitch } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import { buildRangeTrackStyle } from '../services/invoiceFinancialUtils';
import type { ImpositionLayout, ImpositionOptions } from '../types';
import { ImpositionLayoutDiagram } from './ImpositionLayoutDiagram';

const LAYOUTS: Array<{
  id: ImpositionLayout;
  title: string;
  desc: string;
  cols: number;
  rows: number;
  landscape: boolean;
}> = [
  { id: '2up-portrait', title: '2 合 1 · A4 纵向', desc: '上下双拼 · 报销最常用', cols: 1, rows: 2, landscape: false },
  { id: '4up-landscape', title: '4 合 1 · A4 横向', desc: '2×2 四格 · 极致省纸', cols: 2, rows: 2, landscape: true },
  { id: '2up-landscape', title: '2 合 1 · A4 横向', desc: '左右双拼 · 适合竖票', cols: 2, rows: 1, landscape: true },
];

export interface ImpositionControlsPanelProps {
  options: ImpositionOptions;
  disabled?: boolean;
  onChange: (next: ImpositionOptions) => void;
}

export const ImpositionControlsPanel: React.FC<ImpositionControlsPanelProps> = ({
  options,
  disabled = false,
  onChange,
}) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const patch = (partial: Partial<ImpositionOptions>) => {
    if (disabled) return;
    onChange({ ...options, ...partial });
  };

  const summaryParts = [
    `边距 ${options.marginPt}pt`,
    `间距 ${options.gapPt}pt`,
    `裁剪线${options.drawCutLines ? '开' : '关'}`,
    `智能旋转${options.autoRotate ? '开' : '关'}`,
    ...(options.printFileNameLabel ? ['角落文件名开'] : []),
  ];

  return (
    <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-3">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-xs font-semibold text-ink">A4 拼版布局（纯矢量无损缩放）</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {LAYOUTS.map((item) => {
              const active = options.layout === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => patch({ layout: item.id })}
                  className={cn(
                    'flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-55',
                    active
                      ? 'border-accent-ink/55 bg-accent-soft/60 shadow-sm'
                      : 'border-line bg-surface hover:border-accent-ink/40'
                  )}
                >
                  <div
                    className={cn(
                      'grid shrink-0 gap-0.5 rounded border border-line-strong bg-white p-0.5',
                      item.landscape ? 'h-6 w-8' : 'h-8 w-6'
                    )}
                    style={{
                      gridTemplateColumns: `repeat(${item.cols}, 1fr)`,
                      gridTemplateRows: `repeat(${item.rows}, 1fr)`,
                    }}
                  >
                    {Array.from({ length: item.cols * item.rows }, (_, i) => (
                      <span
                        key={i}
                        className={cn('rounded-[1px]', active ? 'bg-accent/75' : 'bg-slate-300')}
                      />
                    ))}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-ink">{item.title}</div>
                    <div className={cn('truncate text-3xs', active ? 'text-ink-muted' : 'text-ink-subtle')}>{item.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        <ImpositionLayoutDiagram options={options} />
      </div>

      <div className="border-t border-line/70 pt-2">
        <button
          type="button"
          onClick={() => setAdvancedOpen((prev) => !prev)}
          aria-expanded={advancedOpen}
          className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-2xs text-ink-muted transition hover:bg-surface-hover/60 hover:text-ink"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
            <span className="truncate font-medium">
              高级排版微调（{summaryParts.join(' · ')}）
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 text-3xs font-semibold text-accent-ink">
            {advancedOpen ? '收起' : '展开调节'}
            {advancedOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </span>
        </button>

        {advancedOpen && (
          <div className="mt-2.5 space-y-3 rounded-xl border border-line/80 bg-sidebar/35 p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <ToggleSwitch
                checked={options.drawCutLines}
                disabled={disabled}
                onChange={(drawCutLines) => patch({ drawCutLines })}
                label="绘制虚线裁剪线"
                description="方便沿浅灰虚线整齐裁切"
              />
              <ToggleSwitch
                checked={options.autoRotate}
                disabled={disabled}
                onChange={(autoRotate) => patch({ autoRotate })}
                label="智能方向适配"
                description="自动旋转最大化票据面积"
              />
              <ToggleSwitch
                checked={options.printFileNameLabel}
                disabled={disabled}
                onChange={(printFileNameLabel) => patch({ printFileNameLabel })}
                label="角落打印文件名"
                description="便于报销核对来源文件"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex justify-between text-3xs text-ink-muted">
                  <span>A4 纸张外边距</span>
                  <span className="font-mono text-ink tabular-nums">{options.marginPt} pt</span>
                </div>
                <input
                  type="range"
                  aria-label="A4 纸张外边距"
                  disabled={disabled}
                  min={6}
                  max={40}
                  value={options.marginPt}
                  onChange={(e) => patch({ marginPt: Number(e.target.value) })}
                  className="om-range w-full disabled:cursor-not-allowed disabled:opacity-50"
                  style={buildRangeTrackStyle(options.marginPt, 6, 40)}
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-3xs text-ink-muted">
                  <span>格子间距</span>
                  <span className="font-mono text-ink tabular-nums">{options.gapPt} pt</span>
                </div>
                <input
                  type="range"
                  aria-label="格子间距"
                  disabled={disabled}
                  min={4}
                  max={32}
                  value={options.gapPt}
                  onChange={(e) => patch({ gapPt: Number(e.target.value) })}
                  className="om-range w-full disabled:cursor-not-allowed disabled:opacity-50"
                  style={buildRangeTrackStyle(options.gapPt, 4, 32)}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
