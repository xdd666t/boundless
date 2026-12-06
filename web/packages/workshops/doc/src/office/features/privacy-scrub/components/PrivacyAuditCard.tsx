import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  KeyRound,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { OfficeFileItem } from '../../../business';
import { cn, formatFileSize } from '../../../shared/utils';
import {
  countAutoScrubFindings,
  formatPrivacyFindingValue,
  sortPrivacyFindings,
} from '../services/privacyScrubEngine';
import type { PrivacyAuditEntry, PrivacyRiskLevel } from '../types';

const RISK_STYLES: Record<PrivacyRiskLevel, string> = {
  high: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
  medium: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
  low: 'bg-slate-500/10 text-ink-muted border-line',
};

export interface PrivacyAuditCardProps {
  entry: PrivacyAuditEntry;
  disabled?: boolean;
  onRemove: (fileId: string) => void;
  onSaveSingle?: (cleanedFile: OfficeFileItem) => void;
  onRelayToSecurity?: (file: OfficeFileItem) => void;
}

export const PrivacyAuditCard: React.FC<PrivacyAuditCardProps> = ({
  entry,
  disabled = false,
  onRemove,
  onSaveSingle,
  onRelayToSecurity,
}) => {
  const isErrorState = Boolean(entry.error) || entry.status === 'encrypted' || entry.status === 'corrupted';
  const isEncrypted = entry.status === 'encrypted';
  const sortedFindings = sortPrivacyFindings(entry.findings);
  const autoBeforeCount = countAutoScrubFindings(entry.findings);
  const autoAfterCount = entry.postFindings !== undefined ? countAutoScrubFindings(entry.postFindings) : undefined;
  const manualAfterCount = entry.postFindings !== undefined
    ? entry.postFindings.filter((f) => f.manualCheckOnly).length
    : 0;
  const isCleanVerified = !isErrorState && autoAfterCount !== undefined && autoAfterCount === 0;

  return (
    <div className={cn('overflow-hidden rounded-2xl border bg-surface', isErrorState ? 'border-danger/35' : 'border-line')}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-sidebar/40 px-4 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-accent-ink" />
          <span className="truncate text-xs font-bold text-ink" title={entry.file.name}>{entry.file.name}</span>
          <span className="shrink-0 rounded bg-sidebar px-1.5 py-0.5 font-mono text-3xs uppercase text-ink-subtle">
            {entry.file.extension}
          </span>
          <span className="shrink-0 font-mono text-3xs text-ink-subtle">{formatFileSize(entry.file.size)}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {entry.auditing ? (
            <span className="text-3xs text-ink-subtle">深度体检中...</span>
          ) : isErrorState ? (
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-3xs font-semibold',
                isEncrypted
                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
              )}
            >
              {isEncrypted ? <Lock className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {isEncrypted ? '已加密 · 无法体检' : '无法体检'}
            </span>
          ) : isCleanVerified ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-3xs font-bold text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              清洗前 {autoBeforeCount} 项 → 清洗后 0 项 · 绿盾通过
            </span>
          ) : entry.findings.length > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-3xs font-semibold text-rose-700 dark:text-rose-300">
              <AlertTriangle className="h-3 w-3" />
              检出 {entry.findings.length} 项敏感痕迹
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-3xs font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              体检通过 · 0 风险
            </span>
          )}

          {entry.cleanedFile && !isErrorState && onSaveSingle && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSaveSingle(entry.cleanedFile!)}
              title={`保存已脱敏文件 ${entry.cleanedFile.name}`}
              aria-label={`保存 ${entry.cleanedFile.name}`}
              className="om-btn-secondary h-6 px-2 py-0 text-3xs disabled:opacity-40"
            >
              <Download className="h-3 w-3 text-accent-ink" />
              保存
            </button>
          )}

          <button
            type="button"
            disabled={disabled}
            onClick={() => onRemove(entry.file.id)}
            className="om-icon-btn h-6 w-6 disabled:opacity-40"
            aria-label={`移除 ${entry.file.name}`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {isErrorState ? (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-danger/5 px-4 py-2.5 text-2xs text-rose-700 dark:text-rose-300">
          <span>{entry.error || '无法解析当前文档'}</span>
          {isEncrypted && entry.file.extension === 'pdf' && onRelayToSecurity && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onRelayToSecurity(entry.file)}
              className="om-btn-secondary shrink-0 px-2.5 py-1 text-3xs font-semibold disabled:opacity-40"
            >
              <KeyRound className="h-3 w-3 text-accent-ink" />
              前往安全锁解密
            </button>
          )}
        </div>
      ) : sortedFindings.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 px-4 py-2.5">
          {sortedFindings.map((f, idx) => {
            const displayVal = formatPrivacyFindingValue(f.value);
            const scrubbedThis = isCleanVerified && !f.manualCheckOnly;
            return (
              <span
                key={`${f.label}-${idx}`}
                title={`${f.label}: ${displayVal}`}
                className={cn(
                  'inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-0.5 text-3xs',
                  RISK_STYLES[f.level],
                  scrubbedThis && 'line-through opacity-55'
                )}
              >
                <strong className="shrink-0 font-semibold">{f.label}:</strong>
                <span className="truncate">{displayVal}</span>
              </span>
            );
          })}
        </div>
      ) : null}

      {!isErrorState && autoAfterCount !== undefined && autoAfterCount > 0 && (
        <div className="border-t border-line bg-amber-500/5 px-4 py-2 text-3xs text-amber-700 dark:text-amber-300">
          复检剩余 {autoAfterCount} 项未勾选清洗的属性（可勾选全部清洗开关实现 0 痕迹）
        </div>
      )}

      {!isErrorState && isCleanVerified && manualAfterCount > 0 && (
        <div className="border-t border-line bg-amber-500/5 px-4 py-2 text-3xs text-amber-800 dark:text-amber-200">
          可自动清洗隐私项已全部清零；上方仍有 {manualAfterCount} 项需人工核查的隐藏工作表提醒（不自动删表以防破坏公式）
        </div>
      )}
    </div>
  );
};
