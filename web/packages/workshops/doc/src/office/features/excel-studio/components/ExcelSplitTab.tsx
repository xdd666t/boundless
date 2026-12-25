import React, { useEffect, useMemo, useState } from 'react';
import { Check, Scissors } from 'lucide-react';
import { MoteSelect } from '@boundless/workshop-sdk';
import { OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { cn, stripFileExtension } from '../../../shared/utils';
import { reSliceSheetWithHeaderRow } from '../services/excelTableParser';
import { previewSplitGroups, splitSheetByColumn } from '../services/excelTransformEngine';
import type { ExcelSplitOutputMode, ParsedTableSheet } from '../types';

export interface ExcelSplitTabProps {
  sourceName: string;
  activeSheet: ParsedTableSheet;
  outputMode?: ExcelSplitOutputMode;
  headerRow?: number;
  onChangeOutputMode?: (mode: ExcelSplitOutputMode) => void;
  onChangeHeaderRow?: (row: number) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory: (entry: { toolId: ToolId; toolName: string; inputNames: string[]; outputNames: string[]; summary: string; status: 'success' | 'error' }) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const ExcelSplitTab: React.FC<ExcelSplitTabProps> = ({
  sourceName,
  activeSheet,
  outputMode: controlledOutputMode,
  headerRow: controlledHeaderRow,
  onChangeOutputMode,
  onChangeHeaderRow,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [localHeaderRow, setLocalHeaderRow] = useState(1);
  const [colIdx, setColIdx] = useState(0);
  const [localOutputMode, setLocalOutputMode] = useState<ExcelSplitOutputMode>('multi-file');
  const [excludedGroups, setExcludedGroups] = useState<Set<string>>(() => new Set());
  const [splitting, setSplitting] = useState(false);
  const [outputs, setOutputs] = useState<OfficeFileItem[]>([]);

  const maxHeaderRow = Math.min(5, Math.max(1, activeSheet.rawGrid?.length ?? activeSheet.rows.length + 1));
  const rawHeaderRow = controlledHeaderRow ?? localHeaderRow;
  const headerRow = Math.min(maxHeaderRow, Math.max(1, rawHeaderRow));
  const setHeaderRow = onChangeHeaderRow ?? setLocalHeaderRow;
  const outputMode = controlledOutputMode ?? localOutputMode;
  const setOutputMode = onChangeOutputMode ?? setLocalOutputMode;

  useEffect(() => {
    setColIdx(0);
    setExcludedGroups(new Set());
    setOutputs([]);
  }, [activeSheet]);
  const slicedSheet = useMemo(() => reSliceSheetWithHeaderRow(activeSheet, headerRow), [activeSheet, headerRow]);
  const safeColIdx = Math.min(colIdx, Math.max(0, slicedSheet.headers.length - 1));
  const groups = useMemo(() => previewSplitGroups(slicedSheet, safeColIdx), [slicedSheet, safeColIdx]);
  const selectedGroups = useMemo(
    () => groups.filter((g) => !excludedGroups.has(g.groupValue)),
    [groups, excludedGroups]
  );
  const hasUncategorized = groups.some((g) => g.groupValue === '未分类');

  const toggleGroup = (groupValue: string) => {
    setExcludedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupValue)) next.delete(groupValue);
      else next.add(groupValue);
      return next;
    });
    setOutputs([]);
  };

  const handleSplit = async () => {
    if (splitting || selectedGroups.length === 0) return;
    setSplitting(true);
    try {
      const selectedSet = new Set(selectedGroups.map((g) => g.groupValue));
      const files = await splitSheetByColumn(slicedSheet, safeColIdx, stripFileExtension(sourceName), {
        selectedGroups: selectedSet,
        outputMode,
      });
      setOutputs(files);
      const colName = slicedSheet.headers[safeColIdx] ?? `列${safeColIdx + 1}`;
      const modeDesc =
        outputMode === 'multi-sheet'
          ? `按「${colName}」拆分为单工作簿 ${selectedGroups.length} 个 Sheet`
          : `按「${colName}」拆分出 ${files.length} 份独立 .xlsx`;
      onRecordHistory({
        toolId: 'excel-studio',
        toolName: 'Excel / CSV 数据工坊',
        inputNames: [sourceName],
        outputNames: files.map((f) => f.name),
        summary: modeDesc,
        status: 'success',
      });
      onToast(
        outputMode === 'multi-sheet'
          ? `拆表完成！已生成含 ${selectedGroups.length} 个独立 Sheet 的工作簿`
          : `拆表完成！共生成 ${files.length} 份独立工作簿`,
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : '按列拆表失败', 'error');
    } finally {
      setSplitting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="space-y-3 rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'multi-file', label: `多份独立文件 (.xlsx × ${selectedGroups.length})` },
              { id: 'multi-sheet', label: '单工作簿多 Sheet (.xlsx)' },
            ] as const).map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={splitting}
                onClick={() => { setOutputMode(m.id); setOutputs([]); }}
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-2xs font-semibold transition disabled:opacity-50',
                  outputMode === m.id
                    ? 'border-accent bg-accent text-accent-contrast'
                    : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <label htmlFor="excel-split-header-row" className="shrink-0 whitespace-nowrap text-2xs font-medium text-ink-subtle">
              表头行
            </label>
            <MoteSelect
              id="excel-split-header-row"
              compact
              aria-label="表头行"
              disabled={splitting}
              value={String(headerRow)}
              onValueChange={(val) => {
                setHeaderRow(Number(val));
                setColIdx(0);
                setExcludedGroups(new Set());
                setOutputs([]);
              }}
              options={Array.from({ length: maxHeaderRow }, (_, idx) => idx + 1).map((n) => ({
                value: String(n),
                label: `第 ${n} 行`,
              }))}
            />
          </div>
        </div>

        <div>
          <label htmlFor="excel-split-col" className="mb-1 block text-xs font-semibold text-ink">
            拆分依据列（如：部门 / 区域 / 负责人）
          </label>
          <MoteSelect
            id="excel-split-col"
            aria-label="拆分依据列"
            disabled={splitting}
            value={String(safeColIdx)}
            onValueChange={(val) => {
              setColIdx(Number(val));
              setExcludedGroups(new Set());
              setOutputs([]);
            }}
            options={slicedSheet.headers.map((h, i) => ({ value: String(i), label: h }))}
            className="w-full"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-ink">
            分组勾选预览（已选 {selectedGroups.length} / {groups.length} 组 · 共 {slicedSheet.rows.length} 行）
          </span>
          <div className="flex items-center gap-2 text-2xs">
            <button
              type="button"
              disabled={splitting || excludedGroups.size === 0}
              onClick={() => { setExcludedGroups(new Set()); setOutputs([]); }}
              className="font-medium text-accent-ink hover:underline disabled:opacity-40"
            >
              全选
            </button>
            {hasUncategorized && (
              <button
                type="button"
                disabled={splitting}
                onClick={() => {
                  setExcludedGroups((prev) => new Set(prev).add('未分类'));
                  setOutputs([]);
                }}
                className="font-medium text-ink-muted hover:text-ink hover:underline disabled:opacity-40"
              >
                排除未分类
              </button>
            )}
          </div>
        </div>
        <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
          {groups.map((g) => {
            const selected = !excludedGroups.has(g.groupValue);
            return (
              <button
                key={g.groupValue}
                type="button"
                disabled={splitting}
                aria-pressed={selected}
                title={`${g.groupValue}（${g.rowCount} 行）· 点击勾选或排除`}
                onClick={() => toggleGroup(g.groupValue)}
                className={cn(
                  'inline-flex max-w-[200px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-2xs transition',
                  selected
                    ? 'border-accent-ink/50 bg-accent-soft/45 text-ink'
                    : 'border-line bg-sidebar/30 text-ink-subtle line-through opacity-60 hover:opacity-85'
                )}
              >
                {selected && <Check className="h-3 w-3 shrink-0 text-accent-ink" />}
                <span className="truncate font-medium">{g.groupValue}</span>
                <span className="shrink-0 rounded bg-accent-soft px-1.5 font-mono text-3xs font-semibold text-accent-ink">
                  {g.rowCount} 行
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={splitting || selectedGroups.length === 0}
          onClick={() => void handleSplit()}
          className="om-btn-primary px-5 py-2 text-xs"
        >
          <Scissors className="h-3.5 w-3.5" />
          {splitting
            ? '正在按列拆分生成...'
            : outputMode === 'multi-sheet'
              ? `一键拆分为单工作簿（${selectedGroups.length} 个 Sheet）`
              : `一键拆分生成 ${selectedGroups.length} 份工作簿`}
        </button>
      </div>

      {outputs.length > 0 && (
        <OutputActionBar
          outputs={outputs}
          currentToolId="excel-studio"
          zipFileName={`${stripFileExtension(sourceName)}_按列拆分.zip`}
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, 'success')}
        />
      )}
    </div>
  );
};
