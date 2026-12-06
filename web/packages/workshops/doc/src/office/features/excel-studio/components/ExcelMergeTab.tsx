import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownAZ, FileSpreadsheet, GripVertical, Merge, Trash2 } from 'lucide-react';
import { FileDropZone, formatRejectedFilesNotice, OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { getDropIndicatorClass, useListDragReorder, useTwoStepConfirm } from '../../../shared/hooks';
import { ToggleSwitch } from '../../../shared/ui';
import { cn, formatFileSize } from '../../../shared/utils';
import { mergeSpreadsheets, precheckMergeHeaders } from '../services/excelTransformEngine';
import type { ExcelMergeMode, HeaderPrecheckColumn, SkippedExcelFile } from '../types';

export interface ExcelMergeTabProps {
  files: readonly OfficeFileItem[];
  trayFiles: readonly OfficeFileItem[];
  mode?: ExcelMergeMode;
  includeSource?: boolean;
  onChangeMode?: (mode: ExcelMergeMode) => void;
  onChangeIncludeSource?: (next: boolean) => void;
  onAddFiles: (files: readonly OfficeFileItem[]) => void;
  onReorderFiles: (fromIdx: number, toIdx: number) => void;
  onSortFilesNaturally: () => void;
  onRemoveFile: (id: string) => void;
  onClearFiles: () => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory: (entry: { toolId: ToolId; toolName: string; inputNames: string[]; outputNames: string[]; summary: string; status: 'success' | 'error' }) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

const MergeHeaderPrecheckStrip: React.FC<{
  loading: boolean;
  columns: readonly HeaderPrecheckColumn[];
  validFileCount: number;
  skippedFiles: readonly SkippedExcelFile[];
}> = ({ loading, columns, validFileCount, skippedFiles }) => {
  if (loading) {
    return (
      <div className="rounded-xl border border-line bg-sidebar/40 px-3.5 py-2 text-2xs text-ink-subtle">
        正在预检各表格表头并集...
      </div>
    );
  }
  if (columns.length === 0 && skippedFiles.length === 0) return null;

  return (
    <div className="space-y-2 rounded-2xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-2xs">
        <span className="font-semibold text-ink">
          表头并集预检（共 {columns.length} 列 · 覆盖 {validFileCount} 份有效表）
        </span>
        {skippedFiles.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded bg-rose-500/10 px-2 py-0.5 text-3xs font-medium text-rose-700 dark:text-rose-300">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            发现 {skippedFiles.length} 份异常表，合并时将自动跳过
          </span>
        )}
      </div>
      {columns.length > 0 && (
        <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
          {columns.map((col) => {
            const isPartial = validFileCount > 1 && col.presentCount < col.totalCount;
            return (
              <span
                key={col.header}
                title={isPartial ? `「${col.header}」仅存在于 ${col.presentCount}/${col.totalCount} 份表格` : col.header}
                className={cn(
                  'inline-flex max-w-[190px] items-center gap-1 rounded-lg border px-2 py-0.5 text-3xs',
                  isPartial
                    ? 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                    : 'border-line bg-sidebar/60 text-ink'
                )}
              >
                <span className="truncate font-medium">{col.header}</span>
                {isPartial && (
                  <span className="shrink-0 font-mono font-semibold">
                    仅 {col.presentCount}/{col.totalCount} 份
                  </span>
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const ExcelMergeTab: React.FC<ExcelMergeTabProps> = ({
  files,
  trayFiles,
  mode: controlledMode,
  includeSource: controlledIncludeSource,
  onChangeMode,
  onChangeIncludeSource,
  onAddFiles,
  onReorderFiles,
  onSortFilesNaturally,
  onRemoveFile,
  onClearFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [localMode, setLocalMode] = useState<ExcelMergeMode>('stack-align');
  const [localIncludeSource, setLocalIncludeSource] = useState(true);
  const mode = controlledMode ?? localMode;
  const setMode = onChangeMode ?? setLocalMode;
  const includeSource = controlledIncludeSource ?? localIncludeSource;
  const setIncludeSource = onChangeIncludeSource ?? setLocalIncludeSource;
  const [outputName, setOutputName] = useState('');
  const [running, setRunning] = useState(false);
  const [outputFile, setOutputFile] = useState<OfficeFileItem | null>(null);
  const [precheck, setPrecheck] = useState<{
    loading: boolean;
    columns: HeaderPrecheckColumn[];
    validFileCount: number;
    skippedFiles: SkippedExcelFile[];
  }>({ loading: false, columns: [], validFileCount: 0, skippedFiles: [] });
  const clearConfirm = useTwoStepConfirm(files.length);

  useEffect(() => {
    if (mode !== 'stack-align' || files.length === 0) {
      setPrecheck({ loading: false, columns: [], validFileCount: 0, skippedFiles: [] });
      return;
    }
    let cancelled = false;
    setPrecheck((prev) => ({ ...prev, loading: true }));
    void precheckMergeHeaders(files).then((res) => {
      if (!cancelled) setPrecheck({ loading: false, ...res });
    });
    return () => { cancelled = true; };
  }, [files, mode]);

  const dnd = useListDragReorder({
    itemCount: files.length,
    axis: 'vertical',
    disabled: running,
    mimeType: 'application/x-om-excel-merge-idx',
    onReorder: (from, to) => {
      onReorderFiles(from, to);
      setOutputFile(null);
    },
  });

  const handleMerge = async () => {
    if (files.length === 0 || running) return;
    setRunning(true);
    setOutputFile(null);
    try {
      const outcome = await mergeSpreadsheets({
        files,
        mode,
        includeSourceColumn: includeSource,
        outputFileName: outputName,
      });
      setOutputFile(outcome.outputFile);
      onRecordHistory({
        toolId: 'excel-studio',
        toolName: 'Excel / CSV 数据工坊',
        inputNames: files.map((f) => f.name),
        outputNames: [outcome.outputFile.name],
        summary: mode === 'multi-sheet'
          ? `多 Sheet 合并（${outcome.sheetCount} 页）`
          : `表头对齐纵向合并（${outcome.totalRows} 行）`,
        status: 'success',
      });
      if (outcome.skippedFiles.length > 0) {
        const badNames = outcome.skippedFiles.map((s) => s.fileName).join('、');
        onToast(`已合并 ${outcome.mergedFileCount} 份有效表格（${outcome.totalRows} 行），自动跳过损坏文件：${badNames}`, 'warning');
      } else {
        onToast(`合并完成，共 ${outcome.totalRows} 行数据`, 'success');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '表格合并失败', 'error');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-3">
      <FileDropZone
        compact={files.length > 0}
        acceptedExtensions={['xlsx', 'csv', 'tsv']}
        multiple
        trayFiles={trayFiles}
        className={running ? 'pointer-events-none opacity-60' : undefined}
        onFilesSelected={(incoming) => {
          if (running) return;
          onAddFiles(incoming);
          setOutputFile(null);
        }}
        onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('XLSX/CSV/TSV', names), 'warning')}
        title="批量拖入多个 .xlsx / .csv / .tsv 表格文件"
        subtitle="支持合并为多 Sheet 工作簿（重名自动编号）或智能表头并集对齐纵向合并单表"
      />

      {files.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
            <span className="text-xs font-semibold text-ink">待合并表格（{files.length} 份 · 拖拽行调序）</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={running || files.length <= 1}
                onClick={() => { onSortFilesNaturally(); setOutputFile(null); }}
                className="om-btn-secondary px-2 py-1 text-3xs"
              >
                <ArrowDownAZ className="h-3 w-3 text-accent-ink" />
                自然排序
              </button>
              <button
                type="button"
                disabled={running}
                onClick={() => clearConfirm.trigger(() => { onClearFiles(); setOutputFile(null); })}
                className={cn(
                  'rounded-md px-2 py-1 text-2xs font-medium transition disabled:opacity-45',
                  clearConfirm.confirming ? 'bg-danger text-white' : 'text-ink-subtle hover:text-rose-500'
                )}
              >
                {clearConfirm.confirming ? '确认清空?' : '清空'}
              </button>
            </div>
          </div>
          <div className="divide-y divide-line">
            {files.map((f, idx) => (
              <div
                key={f.id}
                tabIndex={0}
                title="拖拽调整合并顺序，或聚焦后按 Alt+↑/↓ 微调"
                {...dnd.getItemProps(idx)}
                className={cn(
                  'relative flex items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-surface-hover/40 focus:outline-none focus-visible:bg-accent-soft/40',
                  files.length > 1 && !running && 'cursor-grab active:cursor-grabbing',
                  dnd.draggingIndex === idx && 'opacity-45',
                  getDropIndicatorClass('vertical', dnd.getDropPosition(idx))
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <GripVertical className="h-3.5 w-3.5 shrink-0 text-ink-subtle" aria-hidden="true" />
                  <span className="w-5 font-mono text-3xs text-ink-subtle tabular-nums">{idx + 1}.</span>
                  <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span className="truncate text-xs font-medium text-ink" title={f.name}>{f.name}</span>
                  <span className="shrink-0 font-mono text-3xs text-ink-subtle tabular-nums">{formatFileSize(f.size)}</span>
                </div>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => { onRemoveFile(f.id); setOutputFile(null); }}
                  className="om-icon-btn h-6 w-6 text-ink-subtle hover:text-rose-500 disabled:opacity-40"
                  aria-label={`移除 ${f.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {mode === 'stack-align' && files.length > 0 && (
        <MergeHeaderPrecheckStrip
          loading={precheck.loading}
          columns={precheck.columns}
          validFileCount={precheck.validFileCount}
          skippedFiles={precheck.skippedFiles}
        />
      )}

      <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-3.5">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {([
            { id: 'stack-align', title: '智能表头对齐纵向合并单表', desc: '自动求所有表头并集，跨表同名列自动对齐合并' },
            { id: 'multi-sheet', title: '合并为多 Sheet 工作簿', desc: '每个文件独立成为工作表，重名 Sheet 自动编号防冲突' },
          ] as const).map((m) => (
            <button
              key={m.id}
              type="button"
              disabled={running}
              onClick={() => { setMode(m.id); setOutputFile(null); }}
              className={cn(
                'rounded-xl border p-2.5 text-left transition disabled:opacity-50',
                mode === m.id ? 'border-accent-ink/55 bg-accent-soft/60' : 'border-line bg-sidebar/30 hover:border-accent-ink/40'
              )}
            >
              <div className="text-xs font-bold text-ink">{m.title}</div>
              <div className={cn('mt-0.5 text-3xs', mode === m.id ? 'text-ink-muted' : 'text-ink-subtle')}>{m.desc}</div>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {mode === 'stack-align' ? (
            <ToggleSwitch
              checked={includeSource}
              disabled={running}
              onChange={(v) => { setIncludeSource(v); setOutputFile(null); }}
              label="附加「来源文件」溯源列"
              className="py-1"
            />
          ) : (
            <span className="text-3xs text-ink-subtle">保留每份表格为独立工作表</span>
          )}
          <input
            type="text"
            aria-label="自定义输出文件名"
            disabled={running}
            value={outputName}
            onChange={(e) => { setOutputName(e.target.value); setOutputFile(null); }}
            placeholder={mode === 'multi-sheet' ? `输出文件名（默认：合并工作簿_${files.length}份）` : '输出文件名（默认：纵向对齐合并）'}
            className="om-input max-w-[230px] py-1 text-xs"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button type="button" disabled={files.length === 0 || running} onClick={() => void handleMerge()} className="om-btn-primary px-5 py-2 text-xs">
          <Merge className="h-3.5 w-3.5" />
          {running ? '正在合并表格...' : `开始合并（${files.length} 份）`}
        </button>
      </div>

      {outputFile && (
        <OutputActionBar
          outputs={[outputFile]}
          currentToolId="excel-studio"
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, 'success')}
        />
      )}
    </div>
  );
};
