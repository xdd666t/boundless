import React, { useEffect, useState } from 'react';
import { AlertCircle, Eye, EyeOff, Layers, Scissors } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { SplitMode, SplitPreviewResult } from '../types';

const SPLIT_MODES: readonly { id: SplitMode; label: string; desc: string }[] = [
  { id: 'selected', label: '提取已选页', desc: '将勾选页面合并导出为 1 份新 PDF' },
  { id: 'ranges', label: '按区间拆分', desc: '按 1-3, 4-6 区间拆为多份打 ZIP' },
  { id: 'chunk', label: '每N页均分', desc: '固定每 N 页切一份打 ZIP' },
  { id: 'odd-even', label: '奇偶页拆分', desc: '拆分为奇数页与偶数页两份 PDF' },
  { id: 'single', label: '逐页单拆', desc: '每页各自保存为独立 PDF 打 ZIP' },
];

export interface SplitExportPanelProps {
  totalPages: number;
  selectedCount: number;
  splitMode: SplitMode;
  rangeText: string;
  chunkSize: number;
  splitPreview: SplitPreviewResult;
  showSplitPreview: boolean;
  busy: boolean;
  onChangeSplitMode: (mode: SplitMode) => void;
  onChangeRangeText: (val: string) => void;
  onChangeChunkSize: (val: number) => void;
  onToggleSplitPreview: () => void;
  onExportMerged: () => void;
  onExportSplit: () => void;
}

export const SplitExportPanel: React.FC<SplitExportPanelProps> = (p) => {
  const [chunkDraft, setChunkDraft] = useState(String(p.chunkSize));

  useEffect(() => {
    setChunkDraft((prev) => (prev === '' ? prev : String(p.chunkSize)));
  }, [p.chunkSize]);

  const clampChunk = (raw: string): number => {
    const parsed = Number.parseInt(raw, 10);
    const maxVal = Math.max(1, p.totalPages);
    if (!Number.isFinite(parsed) || parsed < 1) return 1;
    return Math.min(maxVal, parsed);
  };

  const hasRangeError = p.splitMode === 'ranges' && Boolean(p.splitPreview.error);
  const splitDisabled =
    p.busy ||
    p.totalPages === 0 ||
    hasRangeError ||
    (p.splitMode === 'selected' && p.selectedCount === 0);

  return (
    <section className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-ink">合并与智能拆分导出</h3>
          <p className="text-2xs text-ink-muted">
            所见即所得保留当前所有排序、旋转、删页与空白页改动
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={p.onToggleSplitPreview}
            aria-pressed={p.showSplitPreview}
            className={cn(
              'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-2xs font-medium transition-colors',
              p.showSplitPreview
                ? 'border-accent bg-accent-soft text-accent-ink'
                : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
            )}
            title="在上方缩略图画布中实时显示每页归属的拆分卷标"
          >
            {p.showSplitPreview ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            画布分卷预览
          </button>
          <button
            type="button"
            disabled={p.busy || p.totalPages === 0}
            onClick={p.onExportMerged}
            className="om-btn-primary px-4 py-1.5 text-xs"
          >
            <Layers className="h-3.5 w-3.5" />
            导出合并 PDF（{p.totalPages} 页）
          </button>
        </div>
      </div>

      <div className="space-y-2.5 border-t border-line/70 pt-3">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(88px,1fr))] gap-1">
          {SPLIT_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => p.onChangeSplitMode(m.id)}
              title={m.desc}
              className={cn(
                'whitespace-nowrap rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors',
                p.splitMode === m.id
                  ? 'border-accent bg-accent-soft text-accent-ink'
                  : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
              )}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {p.splitMode === 'ranges' && (
              <input
                type="text"
                value={p.rangeText}
                onChange={(e) => p.onChangeRangeText(e.target.value)}
                placeholder="输入区间如：1-3, 4-6, 7-10"
                aria-label="拆分页面区间"
                aria-invalid={hasRangeError}
                className={cn(
                  'om-input max-w-sm py-1 font-mono text-xs',
                  hasRangeError && 'border-danger focus:border-danger'
                )}
              />
            )}

            {p.splitMode === 'chunk' && (
              <label className="inline-flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                <span>每份包含</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="每份包含页数"
                  value={chunkDraft}
                  onChange={(e) => {
                    const digitsOnly = e.target.value.replace(/[^\d]/g, '');
                    setChunkDraft(digitsOnly);
                    if (digitsOnly !== '') {
                      p.onChangeChunkSize(clampChunk(digitsOnly));
                    }
                  }}
                  onBlur={() => {
                    const clamped = clampChunk(chunkDraft);
                    setChunkDraft(String(clamped));
                    p.onChangeChunkSize(clamped);
                  }}
                  className="om-input w-20 py-1 text-center font-mono text-xs"
                />
                <span>
                  页（预计拆为 {p.totalPages > 0 ? Math.ceil(p.totalPages / Math.max(1, p.chunkSize)) : 0} 份）
                </span>
              </label>
            )}

            {hasRangeError ? (
              <div role="alert" className="inline-flex items-center gap-1 text-2xs font-medium text-danger">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{p.splitPreview.error}</span>
              </div>
            ) : (
              <p className="text-2xs text-ink-muted" title={p.splitPreview.summaryText}>
                {p.splitPreview.summaryText}
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={splitDisabled}
            title={hasRangeError ? p.splitPreview.error ?? '请先修正拆分参数' : undefined}
            onClick={p.onExportSplit}
            className="om-btn-secondary shrink-0 px-3.5 py-1.5 text-xs"
          >
            <Scissors className="h-3.5 w-3.5 text-accent-ink" />
            执行智能拆分
          </button>
        </div>
      </div>
    </section>
  );
};
