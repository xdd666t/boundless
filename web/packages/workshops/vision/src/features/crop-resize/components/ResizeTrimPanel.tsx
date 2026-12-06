import React, { useEffect, useState } from 'react';
import { Crop, Expand, Loader2, Maximize } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { BatchProgress } from '../../../shared/wasm';
import {
  MAX_DIMENSION_PX,
  type CropResizeActiveOp,
  type ResizeControlState,
  type ResizeSubTab,
} from '../types';
import { ResizeScaleSection } from './ResizeScaleSection';

export interface ResizeTrimPanelProps {
  subTab: ResizeSubTab;
  onChangeSubTab: (next: ResizeSubTab) => void;
  state: ResizeControlState;
  srcWidth: number;
  srcHeight: number;
  activeOp: CropResizeActiveOp;
  disabled: boolean;
  batchCount: number;
  hasSelection: boolean;
  batchProgress: BatchProgress | null;
  onChange: (patch: Partial<ResizeControlState>) => void;
  onChangeWidth: (w: number) => void;
  onChangeHeight: (h: number) => void;
  onSwapDimensions: () => void;
  onApplyPercent: (pct: number) => void;
  onApplyLongEdge: (edge: number) => void;
  onRunResize: () => void;
  onRunBatchResize: () => void;
  onCancelBatchResize: () => void;
  onExportSlicesZip: () => void;
  onRunAutoTrim: () => void;
  onRunPadCanvas: () => void;
}

const SUB_TABS: ReadonlyArray<{ id: ResizeSubTab; label: string; icon: React.ReactNode }> = [
  { id: 'scale', label: '缩放', icon: <Maximize className="h-3 w-3 shrink-0" /> },
  { id: 'trim', label: '裁边', icon: <Crop className="h-3 w-3 shrink-0" /> },
  { id: 'pad', label: '扩边', icon: <Expand className="h-3 w-3 shrink-0" /> },
];

function validatePadDraft(raw: string): { valid: boolean; value: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, value: null, error: '请输入扩边尺寸' };
  const n = Number(trimmed);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > MAX_DIMENSION_PX) {
    return { valid: false, value: null, error: `扩边尺寸须在 1–${MAX_DIMENSION_PX} 之间` };
  }
  return { valid: true, value: n, error: null };
}

const AutoTrimSection: React.FC<{
  state: ResizeControlState;
  activeOp: CropResizeActiveOp;
  disabled: boolean;
  onChange: (patch: Partial<ResizeControlState>) => void;
  onRunAutoTrim: () => void;
}> = ({ state, activeOp, disabled, onChange, onRunAutoTrim }) => (
  <div className="space-y-3 rounded-xl border border-line bg-surface/75 p-2.5">
    <div className="flex items-center gap-1.5 text-2xs font-semibold text-ink">
      <Crop className="h-3.5 w-3.5 text-accent-ink" />
      <span title="Auto-Trim：自动识别并裁剪四周白边或透明留白">智能裁白边 / 透明边</span>
    </div>
    <div className="grid grid-cols-3 gap-1">
      {(
        [
          { id: 'auto', label: '自动边缘' },
          { id: 'transparent', label: '裁透明边' },
          { id: 'white', label: '裁纯白边' },
        ] as const
      ).map((m) => (
        <button
          key={m.id}
          type="button"
          onClick={() => onChange({ trimMode: m.id })}
          className={cn(
            'rounded-md border py-1 text-3xs font-medium transition',
            state.trimMode === m.id
              ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
              : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
          )}
        >
          {m.label}
        </button>
      ))}
    </div>
    <div className="space-y-2.5 text-2xs text-ink-muted">
      <label className="block space-y-1">
        <div className="flex justify-between">
          <span>边缘色差容差</span>
          <span className="font-mono font-semibold text-accent-ink">{state.trimTolerance}</span>
        </div>
        <input
          type="range"
          aria-label="智能裁边容差"
          min={0}
          max={64}
          value={state.trimTolerance}
          onChange={(e) => onChange({ trimTolerance: Number(e.target.value) })}
          className="h-1.5 w-full cursor-pointer accent-accent"
        />
      </label>
      <label className="block space-y-1">
        <div className="flex justify-between">
          <span>安全留白</span>
          <span className="font-mono font-semibold text-accent-ink">{state.trimPadding}px</span>
        </div>
        <input
          type="range"
          aria-label="裁边安全留白"
          min={0}
          max={40}
          value={state.trimPadding}
          onChange={(e) => onChange({ trimPadding: Number(e.target.value) })}
          className="h-1.5 w-full cursor-pointer accent-accent"
        />
      </label>
    </div>
    <button
      type="button"
      disabled={disabled || activeOp !== null}
      onClick={onRunAutoTrim}
      className="upm-btn-primary w-full py-1.5 text-xs"
    >
      {activeOp === 'trim' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Crop className="h-3.5 w-3.5" />}
      {activeOp === 'trim' ? '智能裁边中...' : '执行智能裁边'}
    </button>
  </div>
);

const PadCanvasSection: React.FC<{
  state: ResizeControlState;
  activeOp: CropResizeActiveOp;
  disabled: boolean;
  onChange: (patch: Partial<ResizeControlState>) => void;
  onRunPadCanvas: () => void;
}> = ({ state, activeOp, disabled, onChange, onRunPadCanvas }) => {
  const [wDraft, setWDraft] = useState(() => String(state.padWidth));
  const [hDraft, setHDraft] = useState(() => String(state.padHeight));
  const [editing, setEditing] = useState<'w' | 'h' | null>(null);

  useEffect(() => { if (editing !== 'w') setWDraft(String(state.padWidth)); }, [state.padWidth, editing]);
  useEffect(() => { if (editing !== 'h') setHDraft(String(state.padHeight)); }, [state.padHeight, editing]);

  const wCheck = state.padRatio === 'custom' ? validatePadDraft(wDraft) : { valid: true, value: state.padWidth, error: null };
  const hCheck = state.padRatio === 'custom' ? validatePadDraft(hDraft) : { valid: true, value: state.padHeight, error: null };
  const padError = wCheck.error ?? hCheck.error;

  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface/75 p-2.5">
      <div className="flex items-center gap-1.5 text-2xs font-semibold text-ink">
        <Expand className="h-3.5 w-3.5 text-accent-ink" />
        <span title="Pad：按目标比例扩展画布并居中保留原图">画布扩边居中</span>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {(['1:1', '4:3', '16:9', 'custom'] as const).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => onChange({ padRatio: r })}
            className={cn(
              'rounded-md border py-1 text-3xs font-medium transition',
              state.padRatio === r
                ? 'border-accent bg-accent-soft font-semibold text-accent-ink'
                : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
            )}
          >
            {r === 'custom' ? '自定义' : r}
          </button>
        ))}
      </div>
      {state.padRatio === 'custom' && (
        <div className="space-y-1">
          <div className="grid grid-cols-2 gap-1.5 font-mono text-2xs">
            <label className={cn('flex items-center gap-1 rounded-md border bg-sidebar/50 px-2 py-1', wCheck.error ? 'border-danger' : 'border-line')}>
              <span className="text-ink-subtle">宽</span>
              <input
                type="text"
                inputMode="numeric"
                value={wDraft}
                onFocus={() => setEditing('w')}
                onChange={(e) => {
                  setWDraft(e.target.value);
                  const parsed = validatePadDraft(e.target.value);
                  if (parsed.valid && parsed.value !== null) onChange({ padWidth: parsed.value });
                }}
                onBlur={() => setEditing(null)}
                aria-label="扩边目标宽度"
                className="w-full min-w-0 bg-transparent text-right text-ink outline-none"
              />
            </label>
            <label className={cn('flex items-center gap-1 rounded-md border bg-sidebar/50 px-2 py-1', hCheck.error ? 'border-danger' : 'border-line')}>
              <span className="text-ink-subtle">高</span>
              <input
                type="text"
                inputMode="numeric"
                value={hDraft}
                onFocus={() => setEditing('h')}
                onChange={(e) => {
                  setHDraft(e.target.value);
                  const parsed = validatePadDraft(e.target.value);
                  if (parsed.valid && parsed.value !== null) onChange({ padHeight: parsed.value });
                }}
                onBlur={() => setEditing(null)}
                aria-label="扩边目标高度"
                className="w-full min-w-0 bg-transparent text-right text-ink outline-none"
              />
            </label>
          </div>
          {padError && <p className="text-3xs font-medium text-danger">{padError}</p>}
        </div>
      )}
      <div className="flex items-center justify-between gap-1 text-2xs">
        <span className="text-ink-muted">扩边背景</span>
        <div className="flex items-center gap-1">
          {(['transparent', '#ffffff', '#0f172a'] as const).map((bg) => (
            <button
              key={bg}
              type="button"
              onClick={() => onChange({ padBackground: bg })}
              className={cn(
                'rounded border px-1.5 py-0.5 text-3xs',
                state.padBackground === bg
                  ? 'border-accent bg-accent-soft text-accent-ink'
                  : 'border-line bg-sidebar/60 text-ink-muted'
              )}
            >
              {bg === 'transparent' ? '透明' : bg === '#ffffff' ? '纯白' : '纯黑'}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        disabled={disabled || activeOp !== null || !wCheck.valid || !hCheck.valid}
        onClick={onRunPadCanvas}
        className="upm-btn-primary w-full py-1.5 text-xs"
      >
        {activeOp === 'pad' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Expand className="h-3.5 w-3.5" />}
        {activeOp === 'pad' ? '画布扩边中...' : '执行画布扩边居中'}
      </button>
    </div>
  );
};

export const ResizeTrimPanel: React.FC<ResizeTrimPanelProps> = (p) => (
  <aside
    aria-label="缩放与裁边参数面板"
    className="flex w-[236px] min-[960px]:w-[256px] shrink-0 flex-col overflow-hidden border-l border-line/80 bg-sidebar/45"
  >
    <div className="shrink-0 border-b border-line/80 p-2">
      <div
        role="tablist"
        aria-label="缩放裁边功能分段"
        className="grid grid-cols-3 gap-1 rounded-lg bg-surface-muted/80 p-0.5"
      >
        {SUB_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={p.subTab === item.id}
            onClick={() => p.onChangeSubTab(item.id)}
            className={cn(
              'flex items-center justify-center gap-1 whitespace-nowrap rounded-md py-1 text-2xs font-medium transition',
              p.subTab === item.id
                ? 'bg-surface font-semibold text-accent-ink shadow-soft'
                : 'text-ink-muted hover:text-ink'
            )}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </div>

    <div className="nm-scroll-stable min-h-0 flex-1 overflow-y-auto p-2.5">
      {p.subTab === 'scale' && (
        <ResizeScaleSection
          state={p.state}
          srcWidth={p.srcWidth}
          srcHeight={p.srcHeight}
          activeOp={p.activeOp}
          disabled={p.disabled}
          batchCount={p.batchCount}
          hasSelection={p.hasSelection}
          batchProgress={p.batchProgress}
          onChange={p.onChange}
          onChangeWidth={p.onChangeWidth}
          onChangeHeight={p.onChangeHeight}
          onSwapDimensions={p.onSwapDimensions}
          onApplyPercent={p.onApplyPercent}
          onApplyLongEdge={p.onApplyLongEdge}
          onRunResize={p.onRunResize}
          onRunBatchResize={p.onRunBatchResize}
          onCancelBatchResize={p.onCancelBatchResize}
          onExportSlicesZip={p.onExportSlicesZip}
        />
      )}
      {p.subTab === 'trim' && (
        <AutoTrimSection
          state={p.state}
          activeOp={p.activeOp}
          disabled={p.disabled}
          onChange={p.onChange}
          onRunAutoTrim={p.onRunAutoTrim}
        />
      )}
      {p.subTab === 'pad' && (
        <PadCanvasSection
          state={p.state}
          activeOp={p.activeOp}
          disabled={p.disabled}
          onChange={p.onChange}
          onRunPadCanvas={p.onRunPadCanvas}
        />
      )}
    </div>
  </aside>
);
