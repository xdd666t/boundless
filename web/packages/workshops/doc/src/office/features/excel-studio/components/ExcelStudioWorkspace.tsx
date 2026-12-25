import React, { useCallback, useRef, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, Merge, Scissors, ShieldCheck, Unlock } from 'lucide-react';
import {
  FileDropZone,
  formatRejectedFilesNotice,
  useConsumePendingFiles,
  useToolPreferences,
  type OfficeFileItem,
} from '../../../business';
import { reorderArray } from '../../../shared/hooks';
import { cn } from '../../../shared/utils';
import type { ExcelStudioWorkspaceProps } from '../contracts';
import { DEFAULT_EXCEL_PREFS, sanitizeExcelPrefs } from '../services/excelPrefs';
import { classifyExcelError, parseSpreadsheetFile } from '../services/excelTableParser';
import { sortExcelFilesNaturally } from '../services/excelTransformEngine';
import type { ExcelStudioTab, ParsedTableSheet } from '../types';
import { ExcelCleanTab } from './ExcelCleanTab';
import { ExcelConvertTab } from './ExcelConvertTab';
import { ExcelMergeTab } from './ExcelMergeTab';
import { ExcelSheetTabsBar } from './ExcelSheetTabsBar';
import { ExcelSplitTab } from './ExcelSplitTab';
import { ExcelUnlockTab } from './ExcelUnlockTab';

const TABS: Array<{ id: ExcelStudioTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'split', label: '按列拆表', icon: Scissors },
  { id: 'merge', label: '多表合并', icon: Merge },
  { id: 'convert', label: '格式互转', icon: ArrowRightLeft },
  { id: 'clean', label: '清洗脱敏', icon: ShieldCheck },
  { id: 'unlock', label: '解除保护', icon: Unlock },
];

const EXCEL_EXTS = ['xlsx', 'csv', 'tsv', 'json'] as const;
const MERGE_EXTS = ['xlsx', 'csv', 'tsv'] as const;

export const ExcelStudioWorkspace: React.FC<ExcelStudioWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [prefs, updatePrefs] = useToolPreferences('excel-studio', DEFAULT_EXCEL_PREFS, sanitizeExcelPrefs);
  const tab = prefs.activeTab;
  const setTab = useCallback(
    (nextOrFn: ExcelStudioTab | ((cur: ExcelStudioTab) => ExcelStudioTab)) => {
      updatePrefs((prev) => ({
        activeTab: typeof nextOrFn === 'function' ? nextOrFn(prev.activeTab) : nextOrFn,
      }));
    },
    [updatePrefs]
  );
  const [mergeFiles, setMergeFiles] = useState<OfficeFileItem[]>([]);
  const [activeFile, setActiveFile] = useState<OfficeFileItem | null>(null);
  const [parsedSheets, setParsedSheets] = useState<ParsedTableSheet[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const loadSeqRef = useRef(0);

  const appendMergeFiles = useCallback((incoming: readonly OfficeFileItem[]) => {
    const valid = incoming.filter((f) => MERGE_EXTS.includes(f.extension as (typeof MERGE_EXTS)[number]));
    if (valid.length === 0) return;
    setMergeFiles((prev) => {
      const seen = new Set(prev.map((f) => f.id));
      const fresh = valid.filter((f) => !seen.has(f.id));
      return fresh.length > 0 ? [...prev, ...fresh] : prev;
    });
  }, []);

  const loadSingleSheetFile = useCallback(async (files: readonly OfficeFileItem[]) => {
    const first = files.find((f) => EXCEL_EXTS.includes(f.extension as (typeof EXCEL_EXTS)[number]));
    if (!first) return;
    const seq = ++loadSeqRef.current;
    setActiveFile(first);
    setParsedSheets([]);
    setActiveSheetIdx(0);
    setLoadError(null);
    setParsing(true);
    try {
      const sheets = await parseSpreadsheetFile(first);
      if (loadSeqRef.current !== seq) return;
      setParsedSheets(sheets);
    } catch (err) {
      if (loadSeqRef.current !== seq) return;
      const friendly = classifyExcelError(err, first.name, first.bytes);
      setParsedSheets([]);
      setLoadError(friendly);
      onToast(friendly, 'error');
    } finally {
      if (loadSeqRef.current === seq) setParsing(false);
    }
  }, [onToast]);

  const handleEmptyOrRelayFiles = useCallback((files: readonly OfficeFileItem[]) => {
    const validMerge = files.filter((f) => MERGE_EXTS.includes(f.extension as (typeof MERGE_EXTS)[number]));
    if (validMerge.length >= 2) {
      setTab('merge');
      appendMergeFiles(validMerge);
      return;
    }
    if (files.length >= 1) {
      setTab((cur) => (cur === 'merge' ? 'split' : cur));
      void loadSingleSheetFile(files);
    }
  }, [appendMergeFiles, loadSingleSheetFile]);

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, handleEmptyOrRelayFiles);

  const clearActiveFile = () => {
    loadSeqRef.current += 1;
    setActiveFile(null);
    setParsedSheets([]);
    setActiveSheetIdx(0);
    setLoadError(null);
    setParsing(false);
  };

  const activeSheet = parsedSheets[activeSheetIdx] ?? parsedSheets[0];
  const showSheetTabs = Boolean(
    activeFile && !loadError && parsedSheets.length > 1 && (tab === 'split' || tab === 'convert' || tab === 'clean')
  );

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Excel 工坊模式" className="grid grid-cols-5 gap-1 rounded-xl border border-line bg-sidebar/60 p-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              title={t.label}
              onClick={() => setTab(t.id)}
              className={cn(
                'inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-xs font-semibold transition',
                active ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'merge' ? (
        <ExcelMergeTab
          files={mergeFiles}
          trayFiles={trayFiles}
          mode={prefs.mergeMode}
          includeSource={prefs.mergeIncludeSource}
          onChangeMode={(m) => updatePrefs({ mergeMode: m })}
          onChangeIncludeSource={(v) => updatePrefs({ mergeIncludeSource: v })}
          onAddFiles={appendMergeFiles}
          onReorderFiles={(fromIdx, toIdx) => setMergeFiles((prev) => reorderArray(prev, fromIdx, toIdx))}
          onSortFilesNaturally={() => setMergeFiles((prev) => sortExcelFilesNaturally(prev))}
          onRemoveFile={(id) => setMergeFiles((prev) => prev.filter((f) => f.id !== id))}
          onClearFiles={() => setMergeFiles([])}
          onAddToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onRecordHistory={onRecordHistory}
          onToast={onToast}
        />
      ) : (
        <>
          <FileDropZone
            compact={Boolean(activeFile)}
            hideExtBadges={Boolean(activeFile)}
            acceptedExtensions={EXCEL_EXTS}
            multiple={!activeFile}
            trayFiles={trayFiles}
            onFilesSelected={activeFile ? (f) => void loadSingleSheetFile(f) : handleEmptyOrRelayFiles}
            onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('XLSX/CSV/TSV/JSON', names), 'warning')}
            title={activeFile ? `当前表格：${activeFile.name}` : '拖入或选择 .xlsx / .csv / .tsv / .json 表格文件'}
            subtitle={parsing ? '正在解析工作表结构...' : '单份进拆表/互转/脱敏 · 一次拖入 ≥2 份自动切换多表合并'}
          />

          {activeFile && loadError ? (
            <section role="alert" className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-danger/35 bg-danger/5 px-6 py-7 text-center">
              <AlertTriangle className="h-8 w-8 text-danger" />
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-ink">无法解析当前表格文件</h2>
                <p className="max-w-md text-xs text-ink-muted">{loadError}</p>
              </div>
              <button type="button" onClick={clearActiveFile} className="om-btn-secondary px-3.5 py-1.5 text-xs">
                清除并重选表格
              </button>
            </section>
          ) : (
            <>
              {showSheetTabs && (
                <ExcelSheetTabsBar
                  sheets={parsedSheets}
                  activeIdx={activeSheetIdx}
                  onSelect={setActiveSheetIdx}
                />
              )}

              {activeFile && tab === 'split' && activeSheet && (
                <ExcelSplitTab
                  key={activeFile.id}
                  sourceName={activeFile.name}
                  activeSheet={activeSheet}
                  outputMode={prefs.splitOutputMode}
                  headerRow={prefs.headerRowCount}
                  onChangeOutputMode={(m) => updatePrefs({ splitOutputMode: m })}
                  onChangeHeaderRow={(n) => updatePrefs({ headerRowCount: n })}
                  onAddToTray={onAddToTray}
                  onRelayToTool={onRelayToTool}
                  onRecordHistory={onRecordHistory}
                  onToast={onToast}
                />
              )}
              {activeFile && tab === 'convert' && activeSheet && (
                <ExcelConvertTab
                  key={activeFile.id}
                  sourceName={activeFile.name}
                  activeSheet={activeSheet}
                  target={prefs.convertFormat}
                  withBom={prefs.csvWithBom}
                  onChangeTarget={(t) => updatePrefs({ convertFormat: t })}
                  onChangeWithBom={(v) => updatePrefs({ csvWithBom: v })}
                  onAddToTray={onAddToTray}
                  onRelayToTool={onRelayToTool}
                  onRecordHistory={onRecordHistory}
                  onToast={onToast}
                />
              )}
              {activeFile && tab === 'clean' && parsedSheets.length > 0 && (
                <ExcelCleanTab
                  key={activeFile.id}
                  sourceName={activeFile.name}
                  sheets={parsedSheets}
                  activeSheetIdx={activeSheetIdx}
                  persistedCleanPrefs={prefs}
                  onPatchCleanPrefs={(p) => updatePrefs(p)}
                  onAddToTray={onAddToTray}
                  onRelayToTool={onRelayToTool}
                  onRecordHistory={onRecordHistory}
                  onToast={onToast}
                />
              )}
              {activeFile && tab === 'unlock' && (
                <ExcelUnlockTab
                  key={activeFile.id}
                  sourceFile={activeFile}
                  onClearFile={clearActiveFile}
                  onAddToTray={onAddToTray}
                  onRelayToTool={onRelayToTool}
                  onRecordHistory={onRecordHistory}
                  onToast={onToast}
                />
              )}
            </>
          )}
        </>
      )}
    </div>
  );
};
