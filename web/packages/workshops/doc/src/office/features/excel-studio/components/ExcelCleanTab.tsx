import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { MoteSelect } from '@boundless/workshop-sdk';
import { OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { cn, stripFileExtension } from '../../../shared/utils';
import {
  buildCleanOptionsFromPrefs,
  type ExcelStudioPersistedPrefs,
} from '../services/excelPrefs';
import { buildXlsxFromSheets } from '../services/excelTableParser';
import { cleanAndMaskWorkbookAsync } from '../services/excelTransformEngine';
import {
  DEFAULT_CLEAN_OPTIONS,
  type CleanDiffSampleRow,
  type CleanOptions,
  type CleanStats,
  type ParsedTableSheet,
} from '../types';

export interface ExcelCleanTabProps {
  sourceName: string;
  sheets: readonly ParsedTableSheet[];
  activeSheetIdx: number;
  persistedCleanPrefs?: ExcelStudioPersistedPrefs;
  onPatchCleanPrefs?: (patch: Partial<ExcelStudioPersistedPrefs>) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory: (entry: { toolId: ToolId; toolName: string; inputNames: string[]; outputNames: string[]; summary: string; status: 'success' | 'error' }) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

type BoolCleanKey = Exclude<keyof CleanOptions, 'dedupeColIndex'>;

const CLEAN_PILLS: Array<{ key: BoolCleanKey; label: string; tip: string }> = [
  { key: 'deduplicate', label: '去重', tip: '保留首次出现的记录' },
  { key: 'trimSpaces', label: '去首尾空格', tip: '清理隐藏制表符与多余空格' },
  { key: 'dropEmptyRows', label: '删空行', tip: '剔除整行为空的无效记录' },
  { key: 'dropEmptyCols', label: '删空列', tip: '剔除整列无数据的空白列' },
];

const MASK_PILLS: Array<{ key: BoolCleanKey; label: string; tip: string }> = [
  { key: 'maskPhone', label: '手机号', tip: '如 138****1234' },
  { key: 'maskIdCard', label: '身份证', tip: '如 110101********1234' },
  { key: 'maskBankCard', label: '银行卡', tip: '保留前 4 位与后 4 位' },
  { key: 'maskEmail', label: '邮箱', tip: '如 u***@company.com' },
];

const CleanDiffSamplesCard: React.FC<{
  sheetName: string;
  samples: readonly CleanDiffSampleRow[];
}> = ({ sheetName, samples }) => (
  <div className="space-y-2 rounded-2xl border border-line bg-surface p-3.5">
    <div className="flex items-center justify-between gap-2 text-2xs">
      <span className="font-semibold text-ink">清洗/脱敏前后对比样本（{sheetName} · 前 4 行受影响记录）</span>
      <span className="font-mono text-3xs text-ink-subtle">
        {samples.length > 0 ? `已命中 ${samples.length} 行样本` : '当前未检测到单元格改写'}
      </span>
    </div>
    {samples.length === 0 ? (
      <div className="rounded-xl border border-dashed border-line bg-sidebar/30 px-3 py-3 text-center text-2xs text-ink-subtle">
        当前工作表单元格未触发空格裁剪或敏感信息打码（若开启去重/删空行，请查看上方统计）
      </div>
    ) : (
      <div className="space-y-1.5">
        {samples.map((sample) => (
          <div
            key={sample.rowNumber}
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line/80 bg-sidebar/40 px-2.5 py-1.5 text-3xs"
          >
            <span className="shrink-0 rounded bg-sidebar px-1.5 py-0.5 font-mono font-semibold text-ink-subtle">
              第 {sample.rowNumber} 行
            </span>
            {sample.changes.map((c, idx) => (
              <span key={`${c.header}-${idx}`} className="inline-flex max-w-full items-center gap-1">
                <span className="shrink-0 font-semibold text-ink-muted">{c.header}:</span>
                <span
                  title={c.before}
                  className="max-w-[160px] truncate rounded bg-rose-500/10 px-1 font-mono text-rose-700 line-through dark:text-rose-300"
                >
                  {c.before}
                </span>
                <span className="text-ink-subtle">→</span>
                <span
                  title={c.after}
                  className="max-w-[160px] truncate rounded bg-emerald-500/15 px-1 font-mono font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  {c.after}
                </span>
              </span>
            ))}
          </div>
        ))}
      </div>
    )}
  </div>
);

export const ExcelCleanTab: React.FC<ExcelCleanTabProps> = ({
  sourceName,
  sheets,
  activeSheetIdx,
  persistedCleanPrefs,
  onPatchCleanPrefs,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [localOptions, setLocalOptions] = useState<CleanOptions>(DEFAULT_CLEAN_OPTIONS);
  const [dedupeColIndex, setDedupeColIndex] = useState<number | null>(DEFAULT_CLEAN_OPTIONS.dedupeColIndex ?? null);
  const options = useMemo(
    () => (persistedCleanPrefs ? buildCleanOptionsFromPrefs(persistedCleanPrefs, dedupeColIndex) : localOptions),
    [persistedCleanPrefs, dedupeColIndex, localOptions]
  );
  const [exporting, setExporting] = useState(false);
  const [computing, setComputing] = useState(false);
  const [outputFile, setOutputFile] = useState<OfficeFileItem | null>(null);
  const [previewState, setPreviewState] = useState<{
    cleanedSheets: ParsedTableSheet[];
    total: CleanStats;
    samples: CleanDiffSampleRow[];
  }>({
    cleanedSheets: [...sheets],
    total: { removedDuplicates: 0, removedEmptyRows: 0, removedEmptyCols: 0, trimmedCells: 0, maskedCells: 0 },
    samples: [],
  });
  const reqSeqRef = useRef(0);

  const activeSheet = sheets[activeSheetIdx] ?? sheets[0];

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    const controller = new AbortController();
    setComputing(true);
    void cleanAndMaskWorkbookAsync({
      sheets,
      activeSheetIdx,
      options,
      sampleLimit: 4,
      signal: controller.signal,
    })
      .then((res) => {
        if (reqSeqRef.current === seq) setPreviewState(res);
      })
      .catch(() => {
        // Ignore aborted stale calculation
      })
      .finally(() => {
        if (reqSeqRef.current === seq) setComputing(false);
      });
    return () => controller.abort();
  }, [sheets, activeSheetIdx, options]);

  const previewOutcome = previewState;
  const diffSamples = previewState.samples;

  const patch = (p: Partial<CleanOptions>) => {
    if (persistedCleanPrefs && onPatchCleanPrefs) {
      if (p.dedupeColIndex !== undefined) setDedupeColIndex(p.dedupeColIndex);
      const { dedupeColIndex: _ignored, ...boolPatch } = p;
      if (Object.keys(boolPatch).length > 0) onPatchCleanPrefs(boolPatch);
    } else {
      setLocalOptions((o) => ({ ...o, ...p }));
    }
    setOutputFile(null);
  };

  const handleExport = async () => {
    if (exporting || sheets.length === 0) return;
    setExporting(true);
    try {
      const file = await buildXlsxFromSheets(
        previewOutcome.cleanedSheets,
        `${stripFileExtension(sourceName)}_已清洗脱敏.xlsx`
      );
      setOutputFile(file);
      const t = previewOutcome.total;
      onRecordHistory({
        toolId: 'excel-studio',
        toolName: 'Excel / CSV 数据工坊',
        inputNames: [sourceName],
        outputNames: [file.name],
        summary: `去重 ${t.removedDuplicates} 行 · 清空行 ${t.removedEmptyRows} 行 · 脱敏 ${t.maskedCells} 格`,
        status: 'success',
      });
      onToast(`已生成干净脱敏表格 ${file.name}`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '生成清洗表格失败', 'error');
    } finally {
      setExporting(false);
    }
  };

  const t = previewOutcome.total;
  const dedupeSelectVal =
    typeof options.dedupeColIndex === 'number' &&
    activeSheet &&
    options.dedupeColIndex < activeSheet.headers.length
      ? String(options.dedupeColIndex)
      : 'all';

  return (
    <div className="space-y-3">
      <div className="space-y-2 rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-2xs font-semibold text-ink-subtle">数据清洗：</span>
            {CLEAN_PILLS.map((item) => {
              const active = options[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  title={item.tip}
                  onClick={() => patch({ [item.key]: !active })}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-2xs font-semibold transition',
                    active
                      ? 'border-accent-ink/55 bg-accent-soft text-accent-ink'
                      : 'border-line bg-sidebar/45 text-ink-muted hover:text-ink'
                  )}
                >
                  {active && <Check className="h-3 w-3 shrink-0" />}
                  {item.label}
                </button>
              );
            })}
          </div>

          {options.deduplicate && activeSheet && activeSheet.headers.length > 0 && (
            <div className="flex items-center gap-1.5">
              <label htmlFor="excel-dedupe-col" className="text-2xs text-ink-subtle">依据：</label>
              <MoteSelect
                id="excel-dedupe-col"
                compact
                aria-label="去重依据列"
                value={dedupeSelectVal}
                onValueChange={(val) => patch({ dedupeColIndex: val === 'all' ? null : Number(val) })}
                options={[
                  { value: 'all', label: '整行一致' },
                  ...activeSheet.headers.map((h, i) => ({ value: String(i), label: `按「${h}」去重` })),
                ]}
                className="max-w-[180px]"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-2xs font-semibold text-ink-subtle">隐私打码：</span>
          {MASK_PILLS.map((item) => {
            const active = options[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                title={item.tip}
                onClick={() => patch({ [item.key]: !active })}
                className={cn(
                  'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-2xs font-semibold transition',
                  active
                    ? 'border-accent bg-accent-soft text-accent-ink'
                    : 'border-line bg-sidebar/45 text-ink-muted hover:text-ink'
                )}
              >
                {active && <Check className="h-3 w-3 shrink-0" />}
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: '预计去重', val: `${t.removedDuplicates} 行` },
          { label: '清理空行/列', val: `${t.removedEmptyRows} 行 / ${t.removedEmptyCols} 列` },
          { label: '清理空格', val: `${t.trimmedCells} 格` },
          { label: '隐私脱敏', val: `${t.maskedCells} 格` },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-line bg-sidebar/50 px-3 py-2">
            <div className="text-3xs text-ink-subtle">{stat.label}</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-ink">{stat.val}</div>
          </div>
        ))}
      </div>

      {activeSheet && <CleanDiffSamplesCard sheetName={activeSheet.name} samples={diffSamples} />}

      <div className="flex justify-end">
        <button type="button" disabled={exporting || computing} onClick={() => void handleExport()} className="om-btn-primary px-5 py-2 text-xs">
          <Sparkles className="h-3.5 w-3.5" />
          {exporting ? '正在导出干净表格...' : computing ? '正在后台计算预览...' : '导出清洗脱敏版 .xlsx'}
        </button>
      </div>

      {outputFile && (
        <OutputActionBar
          outputs={[outputFile]}
          currentToolId="excel-studio"
          recommendedToolIds={['privacy-scrub']}
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, 'success')}
        />
      )}
    </div>
  );
};
