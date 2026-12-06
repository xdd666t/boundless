import React, { useEffect, useRef, useState } from 'react';
import { GripVertical, Lock, Trash2 } from 'lucide-react';
import { cn } from '../../../shared/utils';
import type { InvoiceRecord } from '../types';

const AmountCellInput: React.FC<{
  amount: number;
  disabled: boolean;
  ariaLabel: string;
  onChangeAmount: (next: number) => void;
}> = ({ amount, disabled, ariaLabel, onChangeAmount }) => {
  const focusedRef = useRef(false);
  const [draft, setDraft] = useState(() => amount.toFixed(2));

  useEffect(() => {
    if (!focusedRef.current) setDraft(amount.toFixed(2));
  }, [amount]);

  const handleChange = (raw: string) => {
    const cleaned = raw.replace(/[^\d.]/g, '');
    const firstDot = cleaned.indexOf('.');
    const normalized =
      firstDot === -1
        ? cleaned
        : `${cleaned.slice(0, firstDot + 1)}${cleaned.slice(firstDot + 1).replace(/\./g, '').slice(0, 2)}`;
    setDraft(normalized);
    if (normalized === '' || normalized === '.') {
      onChangeAmount(0);
      return;
    }
    const num = Number.parseFloat(normalized);
    if (Number.isFinite(num) && num >= 0) {
      onChangeAmount(Math.round(num * 100) / 100);
    }
  };

  const handleBlur = () => {
    focusedRef.current = false;
    const parsed = Number.parseFloat(draft);
    const finalVal = Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) / 100 : 0;
    setDraft(finalVal.toFixed(2));
    onChangeAmount(finalVal);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      disabled={disabled}
      value={draft}
      draggable={false}
      onFocus={() => { focusedRef.current = true; }}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={handleBlur}
      placeholder="0.00"
      className="w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 text-right font-mono text-2xs font-semibold text-ink tabular-nums focus:border-accent focus:bg-surface focus:outline-none disabled:opacity-50"
    />
  );
};

export interface InvoiceTableRowProps {
  record: InvoiceRecord;
  index: number;
  totalCount: number;
  isDuplicate: boolean;
  disabled: boolean;
  dragging: boolean;
  dropPosition: 'before' | 'after' | null;
  itemDragProps: {
    draggable: boolean;
    onDragStart: (e: React.DragEvent<HTMLElement>) => void;
    onDragOver: (e: React.DragEvent<HTMLElement>) => void;
    onDragLeave: (e: React.DragEvent<HTMLElement>) => void;
    onDrop: (e: React.DragEvent<HTMLElement>) => void;
    onDragEnd: () => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
  };
  onUpdate: (patch: Partial<InvoiceRecord>) => void;
  onRemove: () => void;
  onRelayEncrypted: () => void;
}

export const InvoiceTableRow: React.FC<InvoiceTableRowProps> = ({
  record,
  index,
  totalCount,
  isDuplicate,
  disabled,
  dragging,
  dropPosition,
  itemDragProps,
  onUpdate,
  onRemove,
  onRelayEncrypted,
}) => {
  const [editing, setEditing] = useState(false);
  const isBroken = record.parseStatus === 'corrupted';
  const isEncrypted = record.parseStatus === 'encrypted';
  const isInvalid = isBroken || isEncrypted;
  const needsReview = record.parseStatus === 'ok' && record.amount === 0 && !record.invoiceNo.trim();
  const rowDraggable = itemDragProps.draggable && !disabled && !editing;

  const handleDragStart = (e: React.DragEvent<HTMLTableRowElement>) => {
    const el = e.target as HTMLElement | null;
    if (disabled || el?.closest?.('input, textarea, button, select')) {
      e.preventDefault();
      return;
    }
    itemDragProps.onDragStart(e);
  };

  return (
    <tr
      tabIndex={0}
      title="拖拽行调整拼版与汇总顺序，或按 Alt+↑/↓ 微调"
      {...itemDragProps}
      draggable={rowDraggable}
      onDragStart={handleDragStart}
      onFocusCapture={(e) => {
        if ((e.target as HTMLElement)?.closest?.('input, textarea')) setEditing(true);
      }}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEditing(false);
      }}
      className={cn(
        'transition-colors hover:bg-surface-hover/40 focus:outline-none focus-visible:bg-accent-soft/30',
        isBroken && 'bg-rose-500/5',
        isEncrypted && 'bg-amber-500/5',
        !isInvalid && isDuplicate && 'bg-amber-500/5',
        dragging && 'opacity-45',
        dropPosition === 'before' && 'shadow-[inset_0_2px_0_0_rgb(var(--color-accent))]',
        dropPosition === 'after' && 'shadow-[inset_0_-2px_0_0_rgb(var(--color-accent))]'
      )}
    >
      <td className="px-3 py-1.5 align-top">
        <div
          className={cn(
            'inline-flex items-center gap-1 pt-0.5 font-mono text-3xs text-ink-subtle tabular-nums',
            totalCount > 1 && !disabled && 'cursor-grab active:cursor-grabbing'
          )}
        >
          <GripVertical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{index + 1}</span>
        </div>
      </td>

      <td className="max-w-[180px] px-2 py-1.5 align-top">
        <div className="truncate font-medium text-ink" title={record.fileName}>
          {record.fileName}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          {isBroken && (
            <span
              title={record.parseError}
              className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300"
            >
              文件已损坏
            </span>
          )}
          {isEncrypted && (
            <>
              <span
                title={record.parseError}
                className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200"
              >
                已加密
              </span>
              <button
                type="button"
                disabled={disabled}
                onClick={onRelayEncrypted}
                className="inline-flex items-center gap-0.5 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent-ink hover:bg-accent/20 disabled:opacity-50"
              >
                <Lock className="h-2.5 w-2.5" />
                送安全锁
              </button>
            </>
          )}
          {record.pageCount > 1 && (
            <span
              title={`该文档含 ${record.pageCount} 页，拼版时将连续占 ${record.pageCount} 格，建议拖至末尾或单独打印`}
              className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:text-amber-200"
            >
              {record.pageCount} 页
            </span>
          )}
          {isDuplicate && (
            <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
              重复票号
            </span>
          )}
          {needsReview && (
            <span
              title="未识别到发票号码与金额，建议人工核对或手填"
              className="rounded bg-sidebar px-1.5 py-0.5 text-[10px] font-medium text-ink-subtle"
            >
              待核对
            </span>
          )}
        </div>
      </td>

      <td className="px-2 py-1.5 align-top">
        <input
          type="text"
          aria-label={`发票号码 ${record.fileName}`}
          disabled={disabled || isInvalid}
          value={record.invoiceNo}
          draggable={false}
          onChange={(e) => onUpdate({ invoiceNo: e.target.value })}
          placeholder={isInvalid ? '无法解析' : '待识别/手填'}
          className={cn(
            'w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 font-mono text-2xs text-ink focus:border-accent focus:bg-surface focus:outline-none disabled:opacity-50',
            isDuplicate && 'text-rose-700 dark:text-rose-300'
          )}
        />
      </td>

      <td className="px-2 py-1.5 align-top">
        <input
          type="text"
          aria-label={`开票日期 ${record.fileName}`}
          disabled={disabled || isInvalid}
          value={record.invoiceDate}
          draggable={false}
          onChange={(e) => onUpdate({ invoiceDate: e.target.value })}
          placeholder="YYYY-MM-DD"
          className="w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 font-mono text-2xs text-ink focus:border-accent focus:bg-surface focus:outline-none disabled:opacity-50"
        />
      </td>

      <td className="px-2 py-1.5 align-top">
        <input
          type="text"
          aria-label={`销售方 ${record.fileName}`}
          disabled={disabled || isInvalid}
          value={record.seller}
          draggable={false}
          onChange={(e) => onUpdate({ seller: e.target.value })}
          placeholder="销售方/开票单位"
          className="w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 text-2xs text-ink focus:border-accent focus:bg-surface focus:outline-none disabled:opacity-50"
        />
        {record.buyer && (
          <div className="mt-0.5 max-w-[180px] truncate px-1.5 text-[10px] text-ink-subtle" title={`购买方：${record.buyer}`}>
            买方：{record.buyer}
          </div>
        )}
      </td>

      <td className="px-2 py-1.5 align-top">
        <AmountCellInput
          amount={record.amount}
          disabled={disabled || isInvalid}
          ariaLabel={`价税合计 ${record.fileName}`}
          onChangeAmount={(amount) => onUpdate({ amount })}
        />
      </td>

      <td className="px-2 py-1.5 text-right align-top">
        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          className="om-icon-btn h-6 w-6 text-ink-subtle hover:text-rose-500 disabled:opacity-40"
          aria-label={`移除 ${record.fileName}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </td>
    </tr>
  );
};
