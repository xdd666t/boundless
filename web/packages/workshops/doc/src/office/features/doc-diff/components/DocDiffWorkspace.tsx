import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlignJustify, ArrowLeftRight, ClipboardPaste, Columns2 } from 'lucide-react';
import {
  applyExportNamingRule,
  createOfficeFileFromBytes,
  formatRejectedFilesNotice,
  useConsumePendingFiles,
  useToolPreferences,
  useWorkflowRuntime,
  type OfficeFileItem,
} from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { cn } from '../../../shared/utils';
import type { DocDiffWorkspaceProps } from '../contracts';
import {
  buildDiffReportsAsync,
  computeDocumentDiff,
} from '../services/docDiffEngine';
import { extractComparableText } from '../services/docTextExtractor';
import {
  DEFAULT_DIFF_OPTIONS,
  type DiffComputationResult,
  type DiffGranularity,
  type DiffOptions,
  type DiffViewMode,
} from '../types';
import { DiffDocumentSlot } from './DiffDocumentSlot';
import { CollapsedDocPairBar, DiffBottomActionBar, DiffOptionsBar, DiffStatsNavBar } from './DiffToolbarAndFooter';
import { DiffViewerPane } from './DiffViewerPane';

interface DocDiffPrefs extends Record<string, unknown> {
  viewMode: DiffViewMode;
  granularity: DiffGranularity;
  onlyChanges: boolean;
  ignoreWhitespace: boolean;
  ignoreCase: boolean;
  ignorePunctuation: boolean;
  onlyHighRisk: boolean;
}

const DEFAULT_DOC_DIFF_PREFS: DocDiffPrefs = {
  viewMode: 'split',
  granularity: DEFAULT_DIFF_OPTIONS.granularity,
  onlyChanges: DEFAULT_DIFF_OPTIONS.onlyChanged,
  ignoreWhitespace: DEFAULT_DIFF_OPTIONS.ignoreWhitespace,
  ignoreCase: DEFAULT_DIFF_OPTIONS.ignoreCase,
  ignorePunctuation: DEFAULT_DIFF_OPTIONS.ignorePunctuation,
  onlyHighRisk: false,
};

function sanitizeDocDiffPrefs(raw: Record<string, unknown>, defaults: DocDiffPrefs): DocDiffPrefs {
  return {
    viewMode: raw.viewMode === 'split' || raw.viewMode === 'unified' ? raw.viewMode : defaults.viewMode,
    granularity: raw.granularity === 'line' || raw.granularity === 'word-cjk' ? raw.granularity : defaults.granularity,
    onlyChanges: typeof raw.onlyChanges === 'boolean' ? raw.onlyChanges : defaults.onlyChanges,
    ignoreWhitespace: typeof raw.ignoreWhitespace === 'boolean' ? raw.ignoreWhitespace : defaults.ignoreWhitespace,
    ignoreCase: typeof raw.ignoreCase === 'boolean' ? raw.ignoreCase : defaults.ignoreCase,
    ignorePunctuation: typeof raw.ignorePunctuation === 'boolean' ? raw.ignorePunctuation : defaults.ignorePunctuation,
    onlyHighRisk: typeof raw.onlyHighRisk === 'boolean' ? raw.onlyHighRisk : defaults.onlyHighRisk,
  };
}

function mapDiffOptionsToPrefsPatch(patch: Partial<DiffOptions>): Partial<DocDiffPrefs> {
  const next: Partial<DocDiffPrefs> = {};
  if (patch.granularity !== undefined) next.granularity = patch.granularity;
  if (patch.ignoreWhitespace !== undefined) next.ignoreWhitespace = patch.ignoreWhitespace;
  if (patch.ignoreCase !== undefined) next.ignoreCase = patch.ignoreCase;
  if (patch.ignorePunctuation !== undefined) next.ignorePunctuation = patch.ignorePunctuation;
  if (patch.onlyChanged !== undefined) next.onlyChanges = patch.onlyChanged;
  return next;
}

interface DiffReportBundle {
  htmlFile: OfficeFileItem;
  mdFile: OfficeFileItem;
  mdText: string;
  changeTableMd: string;
}

const PASTE_DIFF_DEBOUNCE_MS = 220;

export const DocDiffWorkspace: React.FC<DocDiffWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const bridge = usePlatform();
  const runtime = useWorkflowRuntime();
  const [prefs, updatePrefs] = useToolPreferences('doc-diff', DEFAULT_DOC_DIFF_PREFS, sanitizeDocDiffPrefs);
  const { viewMode } = prefs;
  const options = useMemo<DiffOptions>(() => ({
    granularity: prefs.granularity,
    ignoreWhitespace: prefs.ignoreWhitespace,
    ignoreCase: prefs.ignoreCase,
    ignorePunctuation: prefs.ignorePunctuation,
    onlyChanged: prefs.onlyChanges,
  }), [prefs.granularity, prefs.ignoreWhitespace, prefs.ignoreCase, prefs.ignorePunctuation, prefs.onlyChanges]);

  const [nameA, setNameA] = useState('');
  const [nameB, setNameB] = useState('');
  const [textA, setTextA] = useState('');
  const [textB, setTextB] = useState('');
  const [pasteMode, setPasteMode] = useState(false);
  const [slotsExpanded, setSlotsExpanded] = useState(false);
  const [result, setResult] = useState<DiffComputationResult | null>(null);
  const [reportBundle, setReportBundle] = useState<DiffReportBundle | null>(null);
  const [computing, setComputing] = useState(false);
  const [activeChangeIdx, setActiveChangeIdx] = useState(0);
  const [numericCursor, setNumericCursor] = useState(-1);
  const [jumpSeq, setJumpSeq] = useState(0);
  const [copiedKey, setCopiedKey] = useState<'table' | 'md' | null>(null);

  const loadIntoSlot = useCallback(async (side: 'A' | 'B', file: OfficeFileItem) => {
    try {
      const text = await extractComparableText(file);
      if (side === 'A') { setNameA(file.name); setTextA(text); }
      else { setNameB(file.name); setTextB(text); }
      onToast(`已载入${side === 'A' ? '基准文档 A' : '对比文档 B'}：${file.name}`, 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : `无法读取 ${file.name}`, 'error');
    }
  }, [onToast]);

  const handlePending = useCallback((files: OfficeFileItem[]) => {
    if (files[0]) void loadIntoSlot('A', files[0]);
    if (files[1]) void loadIntoSlot('B', files[1]);
  }, [loadIntoSlot]);

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, handlePending);

  const hasA = textA.length > 0;
  const hasB = textB.length > 0;
  const bothLoaded = hasA && hasB;
  const reportNameA = nameA || '基准文档 A';
  const reportNameB = nameB || '对比文档 B';
  const onlyNumeric = Boolean(result && viewMode === 'split' && prefs.onlyHighRisk && result.numericChangeIndices.length > 0);

  useEffect(() => {
    if (!bothLoaded) {
      setResult(null);
      setReportBundle(null);
      setComputing(false);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setComputing(true);

    const run = async () => {
      try {
        const res = await computeDocumentDiff(textA, textB, options, controller.signal);
        if (cancelled) return;
        const reports = await buildDiffReportsAsync({
          nameA: reportNameA,
          nameB: reportNameB,
          result: res,
          signal: controller.signal,
        });
        if (cancelled) return;
        setResult(res);
        setReportBundle({
          htmlFile: createOfficeFileFromBytes({ name: '文档差异比对报告.html', bytes: reports.htmlBytes, sourceLabel: '差异比对' }),
          mdFile: createOfficeFileFromBytes({ name: '文档差异比对报告.md', bytes: reports.mdBytes, sourceLabel: '差异比对' }),
          mdText: reports.mdText,
          changeTableMd: reports.changeTableMd,
        });
        const startAtNumeric = viewMode === 'split' && prefs.onlyHighRisk && res.numericChangeIndices.length > 0;
        setActiveChangeIdx(startAtNumeric ? res.numericChangeIndices[0] : 0);
        setNumericCursor(startAtNumeric ? 0 : -1);
        setSlotsExpanded(false);
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError' && !cancelled) {
          onToast(err instanceof Error ? err.message : '差异比对计算失败', 'error');
        }
      } finally {
        if (!cancelled) setComputing(false);
      }
    };

    const delayMs = pasteMode ? PASTE_DIFF_DEBOUNCE_MS : 0;
    const timer = delayMs > 0 ? window.setTimeout(() => void run(), delayMs) : null;
    if (delayMs === 0) void run();

    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      controller.abort();
    };
  }, [bothLoaded, textA, textB, options, viewMode, prefs.onlyHighRisk, pasteMode, reportNameA, reportNameB, onToast]);

  const switchViewMode = (next: DiffViewMode) => {
    updatePrefs({ viewMode: next });
    setActiveChangeIdx(0);
    setNumericCursor(-1);
  };

  const patchOptions = (patch: Partial<DiffOptions>) => updatePrefs(mapDiffOptionsToPrefsPatch(patch));

  const navigableCount = !result
    ? 0
    : viewMode === 'split'
      ? (onlyNumeric ? result.numericChangeIndices.length : result.rowChangeCount)
      : result.segmentChangeCount;

  const displayNavPosition = !result || navigableCount === 0
    ? 0
    : viewMode === 'split' && onlyNumeric
      ? Math.max(1, result.numericChangeIndices.indexOf(activeChangeIdx) + 1)
      : Math.min(navigableCount, activeChangeIdx + 1);

  const swapSides = () => {
    if (!hasA && !hasB) return;
    setNameA(nameB); setNameB(nameA);
    setTextA(textB); setTextB(textA);
  };

  const stepChange = (delta: -1 | 1) => {
    if (!result || navigableCount === 0) return;
    if (viewMode === 'split' && onlyNumeric) {
      const list = result.numericChangeIndices;
      const nextPos = (Math.max(0, list.indexOf(activeChangeIdx)) + delta + list.length) % list.length;
      setActiveChangeIdx(list[nextPos]);
      setNumericCursor(nextPos);
      setJumpSeq((s) => s + 1);
      return;
    }
    setActiveChangeIdx((idx) => (idx + delta + navigableCount) % navigableCount);
    setJumpSeq((s) => s + 1);
  };

  const jumpNextNumericChange = () => {
    if (!result || result.numericChangeIndices.length === 0) return;
    if (viewMode !== 'split') updatePrefs({ viewMode: 'split' });
    const nextPos = (numericCursor + 1) % result.numericChangeIndices.length;
    setNumericCursor(nextPos);
    setActiveChangeIdx(result.numericChangeIndices[nextPos]);
    setJumpSeq((s) => s + 1);
  };

  const toggleOnlyNumeric = () => {
    if (!result) return;
    const next = !onlyNumeric;
    updatePrefs(viewMode !== 'split' ? { viewMode: 'split', onlyHighRisk: next } : { onlyHighRisk: next });
    if (next && result.numericChangeIndices.length > 0) {
      setActiveChangeIdx(result.numericChangeIndices[0]);
      setNumericCursor(0);
    } else {
      setActiveChangeIdx(0);
    }
  };

  const handleDownloadHtml = async () => {
    if (!reportBundle || !result) return;
    const namingMode = runtime.workflowPrefs?.defaultExportNaming ?? 'suffix';
    const exportName = applyExportNamingRule(reportBundle.htmlFile.name, namingMode);
    const saved = await bridge.saveFileDialog({
      title: '保存 HTML 差异比对报告',
      defaultFileName: exportName,
      filters: [{ name: 'HTML 报告', extensions: ['html'] }],
      content: reportBundle.htmlFile.bytes,
    });
    if (saved) {
      onRecordHistory({
        toolId: 'doc-diff', toolName: '合同与文档差异比对', inputNames: [reportNameA, reportNameB],
        outputNames: [exportName],
        summary: `相似度 ${result.similarityPct}% · 新增 +${result.addedCount} / 删除 -${result.removedCount}`,
        status: 'success',
      });
      onToast(`已保存 ${exportName}`, 'success');
    }
  };

  const handleCopyText = async (mode: 'table' | 'md') => {
    if (!reportBundle) return;
    try {
      await bridge.copyText(mode === 'table' ? reportBundle.changeTableMd : reportBundle.mdText);
      setCopiedKey(mode);
      onToast(mode === 'table' ? '已复制变更对照清单表，可直接贴进微信/邮件对质' : '已复制 Markdown 差异报告到剪贴板', 'success');
      setTimeout(() => setCopiedKey((cur) => (cur === mode ? null : cur)), 1600);
    } catch {
      onToast('无法访问剪贴板，请直接导出文件', 'warning');
    }
  };

  const showCollapsedBar = Boolean(result && bothLoaded && !pasteMode && !slotsExpanded);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => { setPasteMode((v) => !v); setSlotsExpanded(true); }} className={cn('om-btn-secondary px-3 py-1.5 text-xs', pasteMode && 'border-accent text-accent-ink')}>
            <ClipboardPaste className="h-3.5 w-3.5" />
            {pasteMode ? '切换文件拖入模式' : '切换直接粘贴文本'}
          </button>
          <button type="button" disabled={!hasA && !hasB} onClick={swapSides} className="om-btn-secondary px-3 py-1.5 text-xs disabled:opacity-45">
            <ArrowLeftRight className="h-3.5 w-3.5" />
            一键对调 A / B
          </button>
        </div>
        <div role="tablist" aria-label="差异展示视图" className="flex items-center gap-1.5">
          {([{ id: 'split', label: '左右并排', icon: Columns2 }, { id: 'unified', label: '行内修订', icon: AlignJustify }] as const).map((v) => {
            const Icon = v.icon;
            return (
              <button key={v.id} type="button" role="tab" aria-selected={viewMode === v.id} onClick={() => switchViewMode(v.id)} className={cn('inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-2xs font-semibold', viewMode === v.id ? 'border-accent bg-accent text-accent-contrast' : 'border-line bg-surface text-ink-muted')}>
                <Icon className="h-3.5 w-3.5" />
                {v.label}
              </button>
            );
          })}
        </div>
      </div>

      {showCollapsedBar ? (
        <CollapsedDocPairBar nameA={reportNameA} nameB={reportNameB} onSwap={swapSides} onClearA={() => { setNameA(''); setTextA(''); }} onClearB={() => { setNameB(''); setTextB(''); }} onExpand={() => setSlotsExpanded(true)} />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <DiffDocumentSlot label="基准文档 A" badgeColor="bg-rose-500/10 text-rose-700 dark:text-rose-300" docName={nameA} text={textA} pasteMode={pasteMode} multiple trayFiles={trayFiles} onFilesSelected={(f) => { if (f[0]) void loadIntoSlot('A', f[0]); if (f[1]) void loadIntoSlot('B', f[1]); }} onTextChange={setTextA} onClear={() => { setNameA(''); setTextA(''); }} onRejected={(names) => onToast(formatRejectedFilesNotice('DOCX/PDF/MD/TXT', names), 'warning')} />
          <DiffDocumentSlot label="对比文档 B" badgeColor="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" docName={nameB} text={textB} pasteMode={pasteMode} trayFiles={trayFiles} onFilesSelected={(f) => { if (f[0]) void loadIntoSlot('B', f[0]); }} onTextChange={setTextB} onClear={() => { setNameB(''); setTextB(''); }} onRejected={(names) => onToast(formatRejectedFilesNotice('DOCX/PDF/MD/TXT', names), 'warning')} />
        </div>
      )}

      <DiffOptionsBar options={options} onPatch={patchOptions} />

      {hasA !== hasB && (
        <div className="rounded-2xl border border-dashed border-line bg-sidebar/40 px-5 py-6 text-center text-xs text-ink-muted">
          已载入{hasA ? `基准文档 A（${reportNameA}）` : `对比文档 B（${reportNameB}）`}，请继续载入另一侧文档开始比对
        </div>
      )}

      {computing && !result && (
        <div className="rounded-2xl border border-line bg-sidebar/40 px-5 py-6 text-center text-xs text-ink-muted">
          正在后台线程比对文档差异...
        </div>
      )}

      {result && reportBundle && (
        <>
          <DiffStatsNavBar result={result} onlyNumeric={onlyNumeric} displayNavPosition={displayNavPosition} navigableCount={navigableCount} onJumpNumeric={jumpNextNumericChange} onToggleOnlyNumeric={toggleOnlyNumeric} onStep={stepChange} />
          <DiffViewerPane result={result} viewMode={viewMode} onlyChanged={options.onlyChanged} onlyNumeric={onlyNumeric} activeChangeIdx={activeChangeIdx} jumpSeq={jumpSeq} />
          <DiffBottomActionBar
            htmlFile={reportBundle.htmlFile}
            mdFile={reportBundle.mdFile}
            copiedKey={copiedKey}
            onDownloadHtml={() => void handleDownloadHtml()}
            onCopyTable={() => void handleCopyText('table')}
            onCopyMd={() => void handleCopyText('md')}
            onSaveToTray={onAddToTray}
            onRelayToTool={onRelayToTool}
            onSaved={(msg) => {
              onRecordHistory({ toolId: 'doc-diff', toolName: '合同与文档差异比对', inputNames: [reportNameA, reportNameB], outputNames: [reportBundle.htmlFile.name, reportBundle.mdFile.name], summary: `相似度 ${result.similarityPct}% · 新增 +${result.addedCount} / 删除 -${result.removedCount}`, status: 'success' });
              onToast(msg, 'success');
            }}
          />
        </>
      )}
    </div>
  );
};
