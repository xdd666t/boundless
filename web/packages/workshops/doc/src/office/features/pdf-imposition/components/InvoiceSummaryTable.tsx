import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  Copy,
  FileSpreadsheet,
  Sparkles,
} from 'lucide-react';
import { useListDragReorder } from '../../../shared/hooks';
import { usePlatform } from '../../../shared/platform';
import {
  buildOaSummaryText,
  findDuplicateInvoiceNumbers,
  formatRmbUppercase,
} from '../services/invoiceFinancialUtils';
import { sumInvoiceAmounts } from '../services/invoiceParser';
import type { InvoiceRecord } from '../types';
import { InvoiceTableRow } from './InvoiceTableRow';

export interface InvoiceSummaryTableProps {
  records: readonly InvoiceRecord[];
  exportingXlsx: boolean;
  disabled?: boolean;
  onUpdateRecord: (fileId: string, patch: Partial<InvoiceRecord>) => void;
  onReorderRecords: (fromIdx: number, toIdx: number) => void;
  onRemoveRecord: (fileId: string) => void;
  onDeduplicate: () => void;
  onSortByDate: () => void;
  onRelayEncrypted: (fileId: string) => void;
  onExportXlsx: () => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const InvoiceSummaryTable: React.FC<InvoiceSummaryTableProps> = ({
  records,
  exportingXlsx,
  disabled = false,
  onUpdateRecord,
  onReorderRecords,
  onRemoveRecord,
  onDeduplicate,
  onSortByDate,
  onRelayEncrypted,
  onExportXlsx,
  onToast,
}) => {
  const bridge = usePlatform();
  const [copiedKey, setCopiedKey] = useState<'rmb' | 'oa' | null>(null);
  const dnd = useListDragReorder({
    itemCount: records.length,
    axis: 'vertical',
    disabled,
    mimeType: 'application/x-om-invoice-row-idx',
    onReorder: onReorderRecords,
  });

  const duplicateSummary = useMemo(() => findDuplicateInvoiceNumbers(records), [records]);
  if (records.length === 0) return null;

  const totalAmount = sumInvoiceAmounts(records);
  const rmbUppercase = formatRmbUppercase(totalAmount);

  const copyWithFeedback = async (key: 'rmb' | 'oa', text: string, msg: string) => {
    try {
      await bridge.copyText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1600);
      onToast(msg, 'success');
    } catch {
      onToast('复制到剪贴板失败，请手动选中复制', 'warning');
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-sidebar/40 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-ink">
            发票报销汇总表（拖拽行首手柄调序 · 在线微调）
          </span>
          <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 font-mono text-xs font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
            合计：¥ {totalAmount.toFixed(2)}
          </span>
          <button
            type="button"
            onClick={() => void copyWithFeedback('rmb', rmbUppercase, `已复制大写金额：${rmbUppercase}`)}
            title="点击一键复制人民币大写金额"
            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-3xs font-medium text-ink-muted transition hover:border-accent/50 hover:text-ink"
          >
            {copiedKey === 'rmb' ? (
              <Check className="h-3 w-3 text-success" />
            ) : (
              <Copy className="h-3 w-3 text-accent-ink" />
            )}
            <span>大写：{rmbUppercase}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={disabled || records.length <= 1}
            onClick={onSortByDate}
            className="om-btn-secondary px-2.5 py-1.5 text-2xs"
            title="按开票日期升序排列，空日期自动沉底"
          >
            <ArrowUpDown className="h-3 w-3 text-accent-ink" />
            按日期排序
          </button>
          <button
            type="button"
            onClick={() => void copyWithFeedback('oa', buildOaSummaryText(records), '已复制报销汇总文本，可直接粘贴至钉钉 / 飞书 / OA')}
            className="om-btn-secondary px-2.5 py-1.5 text-2xs"
          >
            {copiedKey === 'oa' ? (
              <Check className="h-3 w-3 text-success" />
            ) : (
              <Copy className="h-3 w-3 text-accent-ink" />
            )}
            {copiedKey === 'oa' ? '已复制摘要' : '复制汇总文本'}
          </button>
          <button
            type="button"
            disabled={disabled || exportingXlsx}
            onClick={onExportXlsx}
            className="om-btn-secondary px-3 py-1.5 text-2xs"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            {exportingXlsx ? '正在生成 Excel...' : '导出 .xlsx 报销汇总表'}
          </button>
        </div>
      </div>

      {duplicateSummary.duplicateGroupCount > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-2xs text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
            <span>
              发现 {duplicateSummary.duplicateGroupCount} 组重复发票号（共多出 {duplicateSummary.redundantCount} 份，防重复报销）
            </span>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={onDeduplicate}
            className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-3xs font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
          >
            <Sparkles className="h-3 w-3" />
            一键保留首份并去重
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[700px] border-collapse text-left text-2xs">
          <thead>
            <tr className="border-b border-line bg-sidebar/30 text-3xs font-semibold text-ink-subtle">
              <th className="w-14 px-3 py-2">顺序</th>
              <th className="px-2 py-2">来源文件 / 状态</th>
              <th className="px-2 py-2">发票号码</th>
              <th className="w-28 px-2 py-2">开票日期</th>
              <th className="px-2 py-2">销售方</th>
              <th className="w-28 px-2 py-2 text-right">价税合计 (¥)</th>
              <th className="w-10 px-2 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {records.map((rec, idx) => (
              <InvoiceTableRow
                key={rec.fileId}
                record={rec}
                index={idx}
                totalCount={records.length}
                isDuplicate={Boolean(rec.invoiceNo.trim() && duplicateSummary.duplicateNos.has(rec.invoiceNo.trim()))}
                disabled={disabled}
                dragging={dnd.draggingIndex === idx}
                dropPosition={dnd.getDropPosition(idx)}
                itemDragProps={dnd.getItemProps(idx)}
                onUpdate={(patch) => onUpdateRecord(rec.fileId, patch)}
                onRemove={() => onRemoveRecord(rec.fileId)}
                onRelayEncrypted={() => onRelayEncrypted(rec.fileId)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
