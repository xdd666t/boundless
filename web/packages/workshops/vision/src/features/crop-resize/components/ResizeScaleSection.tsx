import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Layers,
  Link2,
  Loader2,
  Maximize,
  Unlink2,
  X,
} from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { BatchProgress, ResizeAlgorithm } from '../../../shared/wasm';
import {
  MAX_DIMENSION_PX,
  MAX_SLICE_3X_EDGE_PX,
  type CropResizeActiveOp,
  type ResizeControlState,
} from '../types';

const ALGORITHMS: ReadonlyArray<{
  id: ResizeAlgorithm;
  label: string;
  shortLabel: string;
  title: string;
}> = [
  { id: 'lanczos3', label: '锐利高清', shortLabel: '高清', title: 'Lanczos3 高清重采样，保留边缘锐度' },
  { id: 'mitchell', label: '柔和均衡', shortLabel: '均衡', title: 'Mitchell 平衡重采样，画面过渡自然' },
  { id: 'catrom', label: '细节增强', shortLabel: '细节', title: 'Catmull-Rom 细节增强采样，突出清晰纹理' },
  { id: 'triangle', label: '极速线性', shortLabel: '极速', title: 'Triangle 极速线性采样，适合快速预览' },
];

export interface ResizeScaleSectionProps {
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
}

function parseDimensionDraft(raw: string): { valid: boolean; value: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, value: null, error: '请输入目标像素尺寸' };
  const n = Number(trimmed);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > MAX_DIMENSION_PX) {
    return { valid: false, value: null, error: `尺寸须为 1–${MAX_DIMENSION_PX} 整数` };
  }
  return { valid: true, value: n, error: null };
}

export const ResizeScaleSection: React.FC<ResizeScaleSectionProps> = (p) => {
  const { state } = p;
  const [widthDraft, setWidthDraft] = useState(() => String(state.width));
  const [heightDraft, setHeightDraft] = useState(() => String(state.height));
  const [editing, setEditing] = useState<'width' | 'height' | null>(null);
  const [engineOpen, setEngineOpen] = useState(false);

  useEffect(() => {
    if (editing !== 'width') setWidthDraft(String(state.width));
  }, [state.width, editing]);

  useEffect(() => {
    if (editing !== 'height') setHeightDraft(String(state.height));
  }, [state.height, editing]);

  const wCheck = parseDimensionDraft(widthDraft);
  const hCheck = parseDimensionDraft(heightDraft);
  const dimError = wCheck.error ?? hCheck.error;
  const dimsInvalid = !wCheck.valid || !hCheck.valid;
  const effectiveW = wCheck.value ?? state.width;
  const effectiveH = hCheck.value ?? state.height;
  const slicesExceeded = Math.max(effectiveW, effectiveH) * 3 > MAX_SLICE_3X_EDGE_PX;
  const upscaleRatio = Math.max(effectiveW / Math.max(1, p.srcWidth), effectiveH / Math.max(1, p.srcHeight));
  const isBusy = p.activeOp !== null;
  const progressPct = p.batchProgress
    ? Math.round((p.batchProgress.completed / Math.max(1, p.batchProgress.total)) * 100)
    : 0;
  const algShortLabel = ALGORITHMS.find((a) => a.id === state.method)?.shortLabel ?? '高清';

  return (
    <div className="space-y-2.5">
      <div className="space-y-2.5 rounded-xl border border-line bg-surface/75 p-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate text-2xs font-semibold text-ink">目标像素尺寸</span>
          <button
            type="button"
            onClick={() => p.onChange({ lockAspect: !state.lockAspect })}
            className={cn(
              'inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md px-1.5 py-0.5 text-3xs font-medium',
              state.lockAspect ? 'bg-accent-soft text-accent-ink' : 'bg-surface-muted text-ink-muted'
            )}
          >
            {state.lockAspect ? <Link2 className="h-3 w-3" /> : <Unlink2 className="h-3 w-3" />}
            {state.lockAspect ? '锁比例' : '自由'}
          </button>
        </div>

        <div className="flex items-center gap-1 font-mono text-2xs">
          <label className={cn('flex min-w-0 flex-1 items-center gap-1 rounded-md border bg-sidebar/50 px-2 py-1 focus-within:border-accent', wCheck.error ? 'border-danger' : 'border-line')}>
            <span className="text-ink-subtle">宽</span>
            <input
              type="text"
              inputMode="numeric"
              aria-label="缩放目标宽度"
              value={widthDraft}
              onFocus={() => setEditing('width')}
              onChange={(e) => {
                setWidthDraft(e.target.value);
                const parsed = parseDimensionDraft(e.target.value);
                if (parsed.valid && parsed.value !== null) p.onChangeWidth(parsed.value);
              }}
              onBlur={() => setEditing(null)}
              className="w-full min-w-0 bg-transparent text-right text-ink outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              p.onSwapDimensions();
            }}
            aria-label="互换宽高"
            title="一键互换宽高"
            className="upm-icon-btn h-7 w-6 shrink-0"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
          </button>
          <label className={cn('flex min-w-0 flex-1 items-center gap-1 rounded-md border bg-sidebar/50 px-2 py-1 focus-within:border-accent', hCheck.error ? 'border-danger' : 'border-line')}>
            <span className="text-ink-subtle">高</span>
            <input
              type="text"
              inputMode="numeric"
              aria-label="缩放目标高度"
              value={heightDraft}
              onFocus={() => setEditing('height')}
              onChange={(e) => {
                setHeightDraft(e.target.value);
                const parsed = parseDimensionDraft(e.target.value);
                if (parsed.valid && parsed.value !== null) p.onChangeHeight(parsed.value);
              }}
              onBlur={() => setEditing(null)}
              className="w-full min-w-0 bg-transparent text-right text-ink outline-none"
            />
          </label>
        </div>

        {dimError && (
          <p data-testid="resize-dim-error" className="text-3xs font-medium text-danger">
            {dimError}
          </p>
        )}

        {!dimError && upscaleRatio > 1.5 && (
          <div className="flex items-center gap-1 rounded-md bg-warning/10 px-2 py-1 text-3xs text-warning">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            <span>放大超过 1.5×，细节可能轻微柔化</span>
          </div>
        )}

        <div className="flex flex-wrap gap-1">
          {[25, 50, 75, 150, 200].map((pct) => (
            <button key={pct} type="button" onClick={() => { setEditing(null); p.onApplyPercent(pct); }} className="rounded-md border border-line bg-sidebar/60 px-1.5 py-0.5 font-mono text-3xs text-ink-muted hover:border-accent/45 hover:text-ink">
              {pct}%
            </button>
          ))}
          {[1080, 1920].map((edge) => (
            <button key={edge} type="button" onClick={() => { setEditing(null); p.onApplyLongEdge(edge); }} className="rounded-md border border-line bg-sidebar/60 px-1.5 py-0.5 font-mono text-3xs text-ink-muted hover:border-accent/45 hover:text-ink">
              长边 {edge}
            </button>
          ))}
        </div>

        <div className="border-t border-line/70 pt-2">
          <button
            type="button"
            aria-expanded={engineOpen}
            onClick={() => setEngineOpen((v) => !v)}
            className="flex w-full items-center justify-between text-2xs font-medium text-ink-muted transition hover:text-ink"
          >
            <span>重采样引擎 ({algShortLabel})</span>
            {engineOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {engineOpen && (
            <div className="mt-2 space-y-2">
              <div className="grid grid-cols-2 gap-1">
                {ALGORITHMS.map((alg) => (
                  <button
                    key={alg.id}
                    type="button"
                    title={alg.title}
                    onClick={() => p.onChange({ method: alg.id })}
                    className={cn(
                      'rounded-md border py-1 text-2xs font-medium transition',
                      state.method === alg.id ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
                    )}
                  >
                    {alg.label}
                  </button>
                ))}
              </div>
              <label
                title="在线性光域（linearRGB）中计算采样权重，可避免缩放暗边与色偏"
                className="inline-flex cursor-pointer items-center gap-1.5 text-2xs text-ink-muted"
              >
                <input type="checkbox" checked={state.linearRGB} onChange={(e) => p.onChange({ linearRGB: e.target.checked })} className="accent-accent" />
                高保真线性色彩采样（防缩放发暗）
              </label>
            </div>
          )}
        </div>

        <div className="space-y-1.5 pt-0.5">
          <button
            type="button"
            disabled={p.disabled || isBusy || dimsInvalid}
            onClick={p.onRunResize}
            className="upm-btn-primary w-full py-1.5 text-xs"
          >
            {p.activeOp === 'resize' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Maximize className="h-3.5 w-3.5" />}
            执行高质量缩放
          </button>
          <button
            type="button"
            disabled={p.disabled || isBusy || dimsInvalid || slicesExceeded}
            onClick={p.onExportSlicesZip}
            title={slicesExceeded ? `切图 @3x 单边不可超过 ${MAX_SLICE_3X_EDGE_PX} px` : undefined}
            className="upm-btn-secondary w-full whitespace-nowrap px-2 py-1 text-2xs"
          >
            {p.activeOp === 'slices' ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <Archive className="h-3.5 w-3.5 shrink-0" />}
            导出 @1x/@2x/@3x 切图 ZIP
          </button>
          {!dimError && slicesExceeded && (
            <p className="text-3xs text-danger">
              切图 @3x 单边需 ≤ {MAX_SLICE_3X_EDGE_PX} px（基准 ≤ 4000 px）
            </p>
          )}
        </div>
      </div>

      {p.batchProgress ? (
        <div className="space-y-1.5 rounded-xl border border-accent/35 bg-accent-soft/45 p-2">
          <div className="flex items-center justify-between text-2xs">
            <span className="font-medium text-accent-ink tabular-nums">
              批量缩放中 {p.batchProgress.completed}/{p.batchProgress.total}
            </span>
            <button type="button" onClick={p.onCancelBatchResize} className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-3xs font-medium text-danger hover:bg-danger/10">
              <X className="h-3 w-3" />
              取消
            </button>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
            <div className="h-full rounded-full bg-accent transition-all duration-150" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={p.batchCount === 0 || isBusy || dimsInvalid}
          onClick={p.onRunBatchResize}
          className="upm-btn-secondary w-full py-1.5 text-xs"
        >
          <Layers className="h-3.5 w-3.5 shrink-0" />
          {p.hasSelection
            ? `批量缩放已选 (${p.batchCount} 张)`
            : `批量缩放队列全部 (${p.batchCount} 张)`}
        </button>
      )}
    </div>
  );
};
