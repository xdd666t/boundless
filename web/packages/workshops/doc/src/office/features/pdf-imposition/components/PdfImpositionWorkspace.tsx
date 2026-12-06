import React, { useCallback, useState } from 'react';
import { ArrowRightLeft, FileSpreadsheet, Grid2X2, Inbox, Trash2 } from 'lucide-react';
import {
  applyExportNamingRule,
  createOfficeFileFromBytes,
  FileDropZone,
  OutputActionBar,
  useConsumePendingFiles,
  useToolPreferences,
  useWorkflowRuntime,
  type OfficeFileItem,
  type ToolId,
} from '../../../business';
import { reorderArray, useTwoStepConfirm } from '../../../shared/hooks';
import { usePlatform } from '../../../shared/platform';
import { cn } from '../../../shared/utils';
import type { PdfImpositionWorkspaceProps } from '../contracts';
import {
  buildImposedPdf,
  exportInvoiceSummaryXlsx,
  extractInvoiceFromPdf,
} from '../services/impositionEngine';
import { getImpositionSheetSpec } from '../services/impositionGeometry';
import {
  deduplicateInvoiceRecords,
  sortRecordIndicesByDate,
} from '../services/invoiceFinancialUtils';
import { sumInvoiceAmounts } from '../services/invoiceParser';
import { DEFAULT_IMPOSITION_OPTIONS, type ImpositionOptions, type InvoiceRecord } from '../types';
import { ImpositionControlsPanel } from './ImpositionControlsPanel';
import { InvoiceSummaryTable } from './InvoiceSummaryTable';

function buildRejectedFilesNotice(names: readonly string[]): string {
  const hasOfdOrXml = names.some((n) => /\.(ofd|xml)$/i.test(n));
  if (hasOfdOrXml) {
    return `暂不支持直接拼版 OFD/XML 文件（${names.join(', ')}），建议先用系统发票查看器「另存为 / 打印为 PDF」后再拖入`;
  }
  return `仅支持 PDF 文件，已忽略：${names.join(', ')}`;
}

function createPlaceholderRecord(file: OfficeFileItem): InvoiceRecord {
  return {
    fileId: file.id,
    fileName: file.name,
    pageCount: 1,
    parseStatus: 'ok',
    invoiceNo: '',
    invoiceDate: '',
    amount: 0,
    buyer: '',
    seller: '',
  };
}

const XlsxOutputBanner: React.FC<{
  file: OfficeFileItem;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}> = ({ file, onAddToTray, onRelayToTool, onToast }) => (
  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3.5 py-2 text-xs">
    <div className="flex min-w-0 items-center gap-2">
      <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600" />
      <span className="truncate font-semibold text-ink">{file.name}</span>
      <span className="text-3xs text-ink-subtle">报销汇总表已就绪</span>
    </div>
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => {
          onAddToTray([file]);
          onToast(`已将 ${file.name} 存入暂存箱`, 'success');
        }}
        className="om-btn-secondary px-2.5 py-1 text-2xs"
      >
        <Inbox className="h-3.5 w-3.5 text-accent-ink" />
        存入暂存箱
      </button>
      <button
        type="button"
        onClick={() => onRelayToTool('excel-studio', [file])}
        className="om-btn-secondary px-2.5 py-1 text-2xs"
      >
        <ArrowRightLeft className="h-3.5 w-3.5 text-accent-ink" />
        接力至 Excel 工坊
      </button>
    </div>
  </div>
);

interface ImpositionPersistedPrefs extends Record<string, unknown> {
  layout: ImpositionOptions['layout'];
  drawCutLines: boolean;
  marginPt: number;
  gapPt: number;
  autoRotate: boolean;
  printFileNameLabel: boolean;
}

const DEFAULT_IMPOSITION_PREFS: ImpositionPersistedPrefs = { ...DEFAULT_IMPOSITION_OPTIONS };

function sanitizeImpositionPrefs(
  raw: Record<string, unknown>,
  d: ImpositionPersistedPrefs
): ImpositionPersistedPrefs {
  const validLayouts: readonly ImpositionOptions['layout'][] = ['2up-portrait', '4up-landscape', '2up-landscape'];
  const clampNum = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fb;
  return {
    layout: validLayouts.includes(raw.layout as ImpositionOptions['layout']) ? (raw.layout as ImpositionOptions['layout']) : d.layout,
    drawCutLines: typeof raw.drawCutLines === 'boolean' ? raw.drawCutLines : d.drawCutLines,
    marginPt: clampNum(raw.marginPt, 0, 72, d.marginPt),
    gapPt: clampNum(raw.gapPt, 0, 72, d.gapPt),
    autoRotate: typeof raw.autoRotate === 'boolean' ? raw.autoRotate : d.autoRotate,
    printFileNameLabel: typeof raw.printFileNameLabel === 'boolean' ? raw.printFileNameLabel : d.printFileNameLabel,
  };
}

export const PdfImpositionWorkspace: React.FC<PdfImpositionWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const bridge = usePlatform();
  const { workflowPrefs } = useWorkflowRuntime();
  const [files, setFiles] = useState<OfficeFileItem[]>([]);
  const [records, setRecords] = useState<InvoiceRecord[]>([]);
  const [options, updateOptions] = useToolPreferences(
    'pdf-imposition',
    DEFAULT_IMPOSITION_PREFS,
    sanitizeImpositionPrefs
  );
  const [imposing, setImposing] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);
  const [imposedOutput, setImposedOutput] = useState<OfficeFileItem | null>(null);
  const [xlsxOutput, setXlsxOutput] = useState<OfficeFileItem | null>(null);
  const clearConfirm = useTwoStepConfirm(files.length);

  const invalidateOutputs = useCallback(() => {
    setImposedOutput(null);
    setXlsxOutput(null);
  }, []);

  const addInvoicePdfs = useCallback(
    (incoming: readonly OfficeFileItem[]) => {
      if (imposing) return;
      const pdfs = incoming.filter((f) => f.extension === 'pdf');
      if (pdfs.length === 0) return;
      invalidateOutputs();
      setFiles((prev) => {
        const seen = new Set(prev.map((f) => f.id));
        const fresh = pdfs.filter((f) => !seen.has(f.id));
        return fresh.length > 0 ? [...prev, ...fresh] : prev;
      });
      setRecords((prev) => {
        const seen = new Set(prev.map((r) => r.fileId));
        const fresh = pdfs.filter((f) => !seen.has(f.id));
        return fresh.length > 0 ? [...prev, ...fresh.map(createPlaceholderRecord)] : prev;
      });
      for (const pdf of pdfs) {
        void extractInvoiceFromPdf(pdf).then((parsed) => {
          setRecords((prev) => prev.map((r) => (r.fileId === pdf.id ? parsed : r)));
        });
      }
    },
    [imposing, invalidateOutputs]
  );

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, addInvoicePdfs);

  const handleReorder = (fromIdx: number, toIdx: number) => {
    setFiles((prev) => reorderArray(prev, fromIdx, toIdx));
    setRecords((prev) => reorderArray(prev, fromIdx, toIdx));
    invalidateOutputs();
  };

  const handleRemove = (fileId: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== fileId));
    setRecords((prev) => prev.filter((r) => r.fileId !== fileId));
    invalidateOutputs();
  };

  const handleDeduplicate = () => {
    const { keptIds, removedCount } = deduplicateInvoiceRecords(records);
    if (removedCount === 0) return;
    setFiles((prev) => prev.filter((f) => keptIds.has(f.id)));
    setRecords((prev) => prev.filter((r) => keptIds.has(r.fileId)));
    invalidateOutputs();
    onToast(`已保留首份并移除 ${removedCount} 份重复发票`, 'success');
  };

  const handleSortByDate = () => {
    const order = sortRecordIndicesByDate(records);
    setFiles((prev) => order.map((i) => prev[i]).filter(Boolean));
    setRecords((prev) => order.map((i) => prev[i]).filter(Boolean));
    invalidateOutputs();
    onToast('已按开票日期升序重排（空日期自动沉底）', 'info');
  };

  const handleBuildImposed = async () => {
    if (files.length === 0 || imposing) return;
    setImposing(true);
    try {
      const outcome = await buildImposedPdf(files, options);
      setImposedOutput(outcome.file);
      onRecordHistory({
        toolId: 'pdf-imposition',
        toolName: '发票拼版与报销汇总',
        inputNames: files.map((f) => f.name),
        outputNames: [outcome.file.name],
        summary: `${outcome.totalInputPages} 页拼版为 ${outcome.sheetCount} 页 A4`,
        status: 'success',
      });
      if (outcome.skippedFiles.length > 0) {
        const names = outcome.skippedFiles.map((s) => s.fileName).join('、');
        onToast(`拼版完成（${outcome.sheetCount} 张 A4），已隔离跳过 ${outcome.skippedFiles.length} 份无效/加密文件：${names}`, 'warning');
      } else {
        onToast(`矢量拼版完成！共 ${outcome.totalInputPages} 页已排入 ${outcome.sheetCount} 张 A4`, 'success');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PDF 拼版失败', 'error');
    } finally {
      setImposing(false);
    }
  };

  const handleExportXlsx = async () => {
    if (records.length === 0 || exportingXlsx) return;
    setExportingXlsx(true);
    try {
      const rawXlsx = await exportInvoiceSummaryXlsx(records);
      const exportName = applyExportNamingRule(rawXlsx.name, workflowPrefs?.defaultExportNaming ?? 'suffix');
      const namedFile = createOfficeFileFromBytes({ name: exportName, bytes: rawXlsx.bytes, sourceLabel: '发票报销汇总' });
      setXlsxOutput(namedFile);
      const total = sumInvoiceAmounts(records);
      onRecordHistory({
        toolId: 'pdf-imposition',
        toolName: '发票拼版与报销汇总',
        inputNames: records.map((r) => r.fileName),
        outputNames: [exportName],
        summary: `导出 ${records.length} 张发票报销汇总表（合计 ¥${total.toFixed(2)}）`,
        status: 'success',
      });
      const saved = await bridge.saveFileDialog({
        title: '保存发票报销汇总表',
        defaultFileName: exportName,
        filters: [{ name: 'Excel 工作簿', extensions: ['xlsx'] }],
        content: namedFile.bytes,
      });
      if (saved) onToast(`已导出 ${exportName}（合计 ¥${total.toFixed(2)}）`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '导出 Excel 报销汇总表失败', 'error');
    } finally {
      setExportingXlsx(false);
    }
  };

  const validRecords = records.filter((r) => r.parseStatus === 'ok');
  const invalidCount = records.length - validRecords.length;
  const totalPages = validRecords.reduce((s, r) => s + r.pageCount, 0);
  const estimatedSheets = Math.ceil(Math.max(0, totalPages) / getImpositionSheetSpec(options.layout).perSheet);

  return (
    <div className="space-y-3">
      <FileDropZone
        acceptedExtensions={['pdf']}
        multiple
        trayFiles={trayFiles}
        onFilesSelected={addInvoicePdfs}
        onRejectedFiles={(names) => onToast(buildRejectedFilesNotice(names), 'warning')}
        title={files.length === 0 ? '批量拖入多张电子发票 PDF（一次支持 20+ 张）' : `已载入 ${files.length} 份 PDF · 点击或拖入继续追加`}
        subtitle="纯矢量无损缩放拼版，放大 1000% 字迹锐利 · 自动解析发票金额并导出 Excel 报销汇总表"
        compact={files.length > 0}
      />

      <ImpositionControlsPanel
        options={options}
        disabled={imposing}
        onChange={(next) => {
          const sliderChanged = next.marginPt !== options.marginPt || next.gapPt !== options.gapPt;
          updateOptions({ ...next }, { immediate: !sliderChanged });
          invalidateOutputs();
        }}
      />

      {files.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-4 py-2.5">
          <div className="text-xs text-ink-muted">
            有效 <strong className="text-ink">{validRecords.length}</strong> 份（{totalPages} 页），预计拼版为{' '}
            <strong className="text-accent-ink">{estimatedSheets}</strong> 张 A4 纸
            {invalidCount > 0 && (
              <span className="ml-2 text-2xs font-medium text-amber-700 dark:text-amber-300">
                · 已隔离 {invalidCount} 份异常/加密文件
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={imposing}
              onClick={() => clearConfirm.trigger(() => { setFiles([]); setRecords([]); invalidateOutputs(); })}
              className={cn(clearConfirm.confirming ? 'om-btn-danger' : 'om-btn-secondary', 'px-2.5 py-1.5 text-xs')}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {clearConfirm.confirming ? '再次点击确认清空' : '清空'}
            </button>
            <button
              type="button"
              disabled={imposing || validRecords.length === 0}
              onClick={() => void handleBuildImposed()}
              className="om-btn-primary px-4 py-1.5 text-xs"
            >
              <Grid2X2 className="h-3.5 w-3.5" />
              {imposing ? '正在生成拼版 PDF...' : '开始 A4 矢量拼版'}
            </button>
          </div>
        </div>
      )}

      {imposedOutput && (
        <OutputActionBar
          outputs={[imposedOutput]}
          currentToolId="pdf-imposition"
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, 'success')}
        />
      )}

      {xlsxOutput && (
        <XlsxOutputBanner file={xlsxOutput} onAddToTray={onAddToTray} onRelayToTool={onRelayToTool} onToast={onToast} />
      )}

      <InvoiceSummaryTable
        records={records}
        exportingXlsx={exportingXlsx}
        disabled={imposing}
        onUpdateRecord={(id, patch) => {
          setRecords((prev) => prev.map((r) => (r.fileId === id ? { ...r, ...patch } : r)));
          setXlsxOutput(null);
        }}
        onReorderRecords={handleReorder}
        onRemoveRecord={handleRemove}
        onDeduplicate={handleDeduplicate}
        onSortByDate={handleSortByDate}
        onRelayEncrypted={(fileId) => {
          const target = files.find((f) => f.id === fileId);
          if (target) onRelayToTool('pdf-security', [target]);
        }}
        onExportXlsx={() => void handleExportXlsx()}
        onToast={onToast}
      />
    </div>
  );
};
