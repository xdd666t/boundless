import type React from 'react';
import type { InvoiceRecord } from '../types';
import { sumInvoiceAmounts } from './invoiceParser';

const RMB_DIGITS = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'] as const;
const RMB_SMALL_UNITS = ['', '拾', '佰', '仟'] as const;
const RMB_BIG_UNITS = ['', '万', '亿', '兆'] as const;

function formatFourDigitSection(section: number): string {
  let rem = section;
  let str = '';
  let zeroPending = false;
  for (let i = 0; i < 4; i += 1) {
    const digit = rem % 10;
    rem = Math.floor(rem / 10);
    if (digit === 0) {
      if (str.length > 0) zeroPending = true;
      continue;
    }
    if (zeroPending) {
      str = RMB_DIGITS[0] + str;
      zeroPending = false;
    }
    str = RMB_DIGITS[digit] + RMB_SMALL_UNITS[i] + str;
  }
  return str;
}

function formatRmbIntegerPart(intPart: number): string {
  if (intPart === 0) return '';
  const sections: number[] = [];
  let rem = intPart;
  while (rem > 0) {
    sections.push(rem % 10000);
    rem = Math.floor(rem / 10000);
  }
  let result = '';
  let pendingZero = false;
  for (let idx = sections.length - 1; idx >= 0; idx -= 1) {
    const sec = sections[idx];
    if (sec === 0) {
      if (result.length > 0) pendingZero = true;
      continue;
    }
    if (result.length > 0 && (pendingZero || sec < 1000)) {
      result += RMB_DIGITS[0];
    }
    result += formatFourDigitSection(sec) + (RMB_BIG_UNITS[idx] ?? '');
    pendingZero = false;
  }
  return `${result}元`;
}

function formatRmbDecimalPart(hasInteger: boolean, jiao: number, fen: number): string {
  if (jiao === 0 && fen === 0) return hasInteger ? '整' : '零元整';
  if (jiao > 0 && fen === 0) return `${RMB_DIGITS[jiao]}角整`;
  if (jiao === 0 && fen > 0) return hasInteger ? `零${RMB_DIGITS[fen]}分` : `${RMB_DIGITS[fen]}分`;
  return `${RMB_DIGITS[jiao]}角${RMB_DIGITS[fen]}分`;
}

export function formatRmbUppercase(amount: number): string {
  if (!Number.isFinite(amount)) return '零元整';
  const negative = amount < 0;
  const totalCents = Math.round(Math.abs(amount) * 100);
  if (totalCents === 0) return '零元整';
  const intPart = Math.floor(totalCents / 100);
  const jiao = Math.floor((totalCents % 100) / 10);
  const fen = totalCents % 10;
  const text = `${formatRmbIntegerPart(intPart)}${formatRmbDecimalPart(intPart > 0, jiao, fen)}`;
  return negative ? `负${text}` : text;
}

export interface DuplicateInvoiceSummary {
  duplicateNos: Set<string>;
  duplicateGroupCount: number;
  redundantCount: number;
}

export function findDuplicateInvoiceNumbers(
  records: readonly InvoiceRecord[]
): DuplicateInvoiceSummary {
  const counts = new Map<string, number>();
  for (const rec of records) {
    const key = rec.invoiceNo.trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const duplicateNos = new Set<string>();
  let redundantCount = 0;
  for (const [key, count] of counts.entries()) {
    if (count > 1) {
      duplicateNos.add(key);
      redundantCount += count - 1;
    }
  }
  return { duplicateNos, duplicateGroupCount: duplicateNos.size, redundantCount };
}

export function deduplicateInvoiceRecords(
  records: readonly InvoiceRecord[]
): { keptIds: Set<string>; removedCount: number } {
  const seen = new Set<string>();
  const keptIds = new Set<string>();
  let removedCount = 0;
  for (const rec of records) {
    const key = rec.invoiceNo.trim();
    if (key && seen.has(key)) {
      removedCount += 1;
      continue;
    }
    if (key) seen.add(key);
    keptIds.add(rec.fileId);
  }
  return { keptIds, removedCount };
}

export function sortRecordIndicesByDate(records: readonly InvoiceRecord[]): number[] {
  return records
    .map((rec, idx) => ({ date: rec.invoiceDate.trim(), idx }))
    .sort((a, b) => {
      if (a.date && !b.date) return -1;
      if (!a.date && b.date) return 1;
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.idx - b.idx;
    })
    .map((item) => item.idx);
}

export function buildOaSummaryText(records: readonly InvoiceRecord[]): string {
  const valid = records.filter((r) => r.parseStatus === 'ok');
  const list = valid.length > 0 ? valid : records;
  const total = sumInvoiceAmounts(list);
  const header = [
    `【报销发票汇总】共 ${list.length} 张`,
    `价税合计：¥ ${total.toFixed(2)}（人民币大写：${formatRmbUppercase(total)}）`,
    '---',
  ];
  const lines = list.map((rec, idx) => {
    const date = rec.invoiceDate.trim() || '未知日期';
    const party = rec.seller.trim() || rec.buyer.trim() || rec.fileName;
    const noPart = rec.invoiceNo.trim() ? `票号 ${rec.invoiceNo.trim()}` : '无票号';
    return `${idx + 1}. ${date} | ${party} | ${noPart} | ¥ ${rec.amount.toFixed(2)}`;
  });
  return [...header, ...lines].join('\n');
}

export function classifyImpositionPdfError(err: unknown): {
  status: 'corrupted' | 'encrypted';
  message: string;
} {
  const errName = (err as { name?: string })?.name ?? '';
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (errName === 'PasswordException' || /password|encrypt|decrypt/i.test(raw)) {
    return {
      status: 'encrypted',
      message: '该 PDF 已加密保护，请先前往「PDF 安全锁」解密后再拼版',
    };
  }
  return {
    status: 'corrupted',
    message: 'PDF 文件损坏或格式无效，已自动隔离跳过',
  };
}

export function buildRangeTrackStyle(value: number, min: number, max: number): React.CSSProperties {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  return { '--om-range-pct': `${pct}%` } as React.CSSProperties;
}
