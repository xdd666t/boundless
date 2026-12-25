import React from 'react';
import {
  ArrowUpRight,
  Circle,
  Hash,
  Highlighter,
  ListOrdered,
  MousePointer2,
  Square,
  Type,
} from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { AnnotateToolKind, PrivacyKind } from '../types';

export const MarkupPrivacyPanel: React.FC<{
  kind: PrivacyKind;
  strength: number;
  count: number;
  editingSelected: boolean;
  onChangeKind: (k: PrivacyKind) => void;
  onChangeStrength: (v: number) => void;
  onClearPrivacies: () => void;
}> = ({ kind, strength, count, editingSelected, onChangeKind, onChangeStrength, onClearPrivacies }) => (
  <div className="space-y-3">
    <div className="rounded-lg bg-surface-muted/60 px-2.5 py-2 text-3xs leading-relaxed text-ink-muted">
      在左侧画布上拖拽即可框选隐私区域；点击已有打码块可实时修改样式或缩放，方向键支持微调位置。
    </div>
    <div className="space-y-2.5 rounded-xl border border-line bg-surface/75 p-2.5">
      <div className="flex items-center justify-between text-2xs font-semibold text-ink">
        <span>打码样式</span>
        {editingSelected && <span className="text-3xs font-normal text-accent-ink">编辑选中块</span>}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => onChangeKind('mosaic')}
          className={cn(
            'rounded-lg border py-1.5 text-2xs font-medium transition',
            kind === 'mosaic' ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-line bg-canvas text-ink-muted'
          )}
        >
          像素马赛克
        </button>
        <button
          type="button"
          onClick={() => onChangeKind('blur')}
          className={cn(
            'rounded-lg border py-1.5 text-2xs font-medium transition',
            kind === 'blur' ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-line bg-canvas text-ink-muted'
          )}
        >
          高斯模糊
        </button>
      </div>
      <label className="block space-y-1 text-2xs">
        <div className="flex justify-between text-ink-muted">
          <span>{kind === 'mosaic' ? '马赛克块大小' : '模糊半径'}</span>
          <span className="font-mono font-semibold text-accent-ink">{strength}px</span>
        </div>
        <input
          type="range"
          min={kind === 'mosaic' ? 6 : 4}
          max={kind === 'mosaic' ? 48 : 36}
          value={strength}
          onChange={(e) => onChangeStrength(Number(e.target.value))}
          className="h-1.5 w-full accent-accent"
        />
      </label>
      <div className="flex items-center justify-between border-t border-line/70 pt-2 text-3xs text-ink-subtle">
        <span>已添加 {count} 处隐私遮挡</span>
        {count > 0 && (
          <button type="button" onClick={onClearPrivacies} className="text-danger hover:underline">
            清空打码
          </button>
        )}
      </div>
    </div>
  </div>
);

const ANNOTATE_TOOLS: ReadonlyArray<{ id: AnnotateToolKind; label: string; keyHint: string; icon: React.ReactNode }> = [
  { id: 'select', label: '选择', keyHint: 'V', icon: <MousePointer2 className="h-3.5 w-3.5" /> },
  { id: 'rect', label: '矩形框', keyHint: 'R', icon: <Square className="h-3.5 w-3.5" /> },
  { id: 'ellipse', label: '椭圆框', keyHint: 'O', icon: <Circle className="h-3.5 w-3.5" /> },
  { id: 'arrow', label: '箭头', keyHint: 'A', icon: <ArrowUpRight className="h-3.5 w-3.5" /> },
  { id: 'highlight', label: '荧光笔', keyHint: 'H', icon: <Highlighter className="h-3.5 w-3.5" /> },
  { id: 'badge', label: '序号 ①', keyHint: 'N', icon: <Hash className="h-3.5 w-3.5" /> },
  { id: 'text', label: '文字', keyHint: 'T', icon: <Type className="h-3.5 w-3.5" /> },
];

const QUICK_COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ffffff', '#111827'];
const DARK_SWATCHES = new Set(['#111827']);
const LIGHT_SWATCHES = new Set(['#ffffff']);

export const MarkupAnnotatePanel: React.FC<{
  tool: AnnotateToolKind;
  color: string;
  strokeWidth: number;
  fontSize: number;
  text: string;
  nextStepNumber: number;
  count: number;
  hasBadgeGap: boolean;
  editingSelectedKind: Exclude<AnnotateToolKind, 'select'> | null;
  onChangeTool: (t: AnnotateToolKind) => void;
  onChangeColor: (c: string) => void;
  onChangeStroke: (w: number) => void;
  onChangeFontSize: (s: number) => void;
  onChangeText: (t: string) => void;
  onRenumberBadges: () => void;
  onClearAnnotations: () => void;
}> = (p) => (
  <div className="space-y-3">
    <div className="space-y-1.5 rounded-xl border border-line bg-surface/75 p-2.5">
      <div className="flex items-center justify-between text-2xs font-semibold text-ink">
        <span>标注工具</span>
        <span className="text-3xs font-normal text-ink-subtle">单键速切 · Esc 复位</span>
      </div>
      <div className="grid grid-cols-2 gap-1">
        {ANNOTATE_TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => p.onChangeTool(t.id)}
            className={cn(
              'flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-2xs font-medium transition',
              p.tool === t.id
                ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                : 'border-line bg-canvas text-ink-muted hover:text-ink'
            )}
          >
            <span className="flex items-center gap-1.5 truncate">
              {t.icon}
              <span className="truncate">{t.label}</span>
            </span>
            <kbd className="rounded bg-surface-muted/90 px-1 font-mono text-[9px] text-ink-subtle">{t.keyHint}</kbd>
          </button>
        ))}
      </div>
      {p.tool === 'badge' && (
        <div className="rounded-md bg-accent-soft/60 px-2 py-1 text-3xs text-accent-ink">
          点击画布将自动放置步骤序号 <strong>#{p.nextStepNumber}</strong> 并递增
        </div>
      )}
    </div>

    <div className="space-y-2.5 rounded-xl border border-line bg-surface/75 p-2.5">
      <div className="flex items-center justify-between text-2xs font-semibold text-ink">
        <span>样式属性</span>
        {p.editingSelectedKind && <span className="text-3xs font-normal text-accent-ink">所选实时生效</span>}
      </div>
      <div className="flex items-center gap-1">
        {QUICK_COLORS.map((col) => {
          const isDark = DARK_SWATCHES.has(col);
          const isLight = LIGHT_SWATCHES.has(col);
          const active = p.color.toLowerCase() === col.toLowerCase();
          return (
            <button
              key={col}
              type="button"
              aria-label={`选择标注颜色 ${col}`}
              onClick={() => p.onChangeColor(col)}
              style={{ backgroundColor: col }}
              className={cn(
                'h-5 w-5 shrink-0 rounded-full border transition',
                active
                  ? 'scale-110 ring-2 ring-accent ring-offset-1 ring-offset-surface'
                  : isDark
                    ? 'border-line dark:ring-1 dark:ring-white/35'
                    : isLight
                      ? 'border-slate-300 ring-1 ring-slate-300/80 dark:border-line dark:ring-0'
                      : 'border-line'
              )}
            />
          );
        })}
        <input
          type="color"
          aria-label="自定义标注颜色"
          value={p.color}
          onChange={(e) => p.onChangeColor(e.target.value)}
          className="ml-auto h-5 w-6 shrink-0 cursor-pointer rounded border border-line"
        />
      </div>

      <label className="block space-y-1 text-3xs text-ink-muted">
        <div className="flex justify-between"><span>线条粗细</span><span className="font-mono">{p.strokeWidth}px</span></div>
        <input type="range" min={2} max={18} value={p.strokeWidth} onChange={(e) => p.onChangeStroke(Number(e.target.value))} className="h-1.5 w-full accent-accent" />
      </label>

      <label className="block space-y-1 text-3xs text-ink-muted">
        <div className="flex justify-between"><span>字号 / 序号大小</span><span className="font-mono">{p.fontSize}px</span></div>
        <input type="range" min={14} max={76} value={p.fontSize} onChange={(e) => p.onChangeFontSize(Number(e.target.value))} className="h-1.5 w-full accent-accent" />
      </label>

      {(p.tool === 'text' || p.editingSelectedKind === 'text') && (
        <input
          type="text"
          value={p.text}
          onChange={(e) => p.onChangeText(e.target.value)}
          placeholder="输入文字注释（画布双击也可改字）..."
          className="w-full rounded-lg border border-line bg-canvas px-2 py-1 text-2xs text-ink outline-none focus:border-accent"
        />
      )}

      <div className="flex items-center justify-between gap-1 border-t border-line/70 pt-2 text-3xs text-ink-subtle">
        <span>已添加 {p.count} 个标注</span>
        <div className="flex items-center gap-2">
          {p.hasBadgeGap && (
            <button
              type="button"
              data-testid="renumber-badges-btn"
              onClick={p.onRenumberBadges}
              className="inline-flex items-center gap-0.5 font-medium text-accent-ink hover:underline"
            >
              <ListOrdered className="h-3 w-3" />
              重排 1..N
            </button>
          )}
          {p.count > 0 && (
            <button type="button" onClick={p.onClearAnnotations} className="text-danger hover:underline">
              清空
            </button>
          )}
        </div>
      </div>
    </div>
  </div>
);
