import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Unlock } from 'lucide-react';
import { cn } from '../../../shared/utils';
import { isWhitespaceOnlyPassword } from '../services/pdfSecurityEngine';
import type { SecurityFileEntry } from '../types';

export interface DecryptOptionsCardProps {
  entries: readonly SecurityFileEntry[];
  password: string;
  disabled?: boolean;
  onPasswordChange: (value: string) => void;
}

export const DecryptOptionsCard: React.FC<DecryptOptionsCardProps> = ({
  entries,
  password,
  disabled = false,
  onPasswordChange,
}) => {
  const [showPwd, setShowPwd] = useState(false);
  const [manualInputOpen, setManualInputOpen] = useState(false);

  const validEntries = entries.filter((e) => !e.inspecting && e.status && !e.status.isCorrupted);
  const anyNeedsOpen = validEntries.some((e) => e.status?.needsOpenPassword);
  const ownerOnlyQueue =
    validEntries.length > 0 &&
    !anyNeedsOpen &&
    validEntries.every((e) => e.status?.isEncrypted && !e.status.needsOpenPassword);
  const wsOnly = isWhitespaceOnlyPassword(password);

  return (
    <div className={cn('space-y-3 rounded-2xl border border-line bg-surface p-4', disabled && 'opacity-70')}>
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-ink">
          <Unlock className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-ink">PDF 解密与权限移除</div>
          <p className="mt-0.5 text-2xs text-ink-muted">
            {anyNeedsOpen
              ? '检测到包含「打开密码」保护的文档，请输入正确密码后一键解锁（同批仅权限锁文件将自动免密解锁）。'
              : ownerOnlyQueue
                ? '已自动检测加密类型，可直接一键无损移除文档权限限制。'
                : '输入已知密码（或留空解除仅权限锁），在本地无损移除文档加密保护。'}
          </p>
        </div>
      </div>

      {ownerOnlyQueue && !manualInputOpen ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="font-medium">
              已识别为仅权限锁，无需密码，直接点击下方按钮即可一键移除打印/复制限制
            </span>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setManualInputOpen(true)}
            className="text-2xs font-medium text-accent-ink underline-offset-2 hover:underline disabled:opacity-40"
          >
            需要手动输入密码？
          </button>
        </div>
      ) : (
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="sec-decrypt-pwd" className="text-xs font-semibold text-ink">
              文档密码 {anyNeedsOpen ? '（必填）' : '（仅权限锁可留空）'}
            </label>
            {ownerOnlyQueue && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setManualInputOpen(false);
                  onPasswordChange('');
                }}
                className="text-3xs text-ink-muted hover:text-ink"
              >
                收起密码框
              </button>
            )}
          </div>
          <div className="relative max-w-md">
            <input
              id="sec-decrypt-pwd"
              type={showPwd ? 'text' : 'password'}
              autoComplete="current-password"
              disabled={disabled}
              value={password}
              onChange={(e) => onPasswordChange(e.target.value)}
              placeholder={anyNeedsOpen ? '请输入打开密码...' : '无打开密码可直接留空解锁'}
              className={cn('om-input pr-9 text-xs', wsOnly && 'border-danger focus:border-danger')}
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => setShowPwd((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-subtle hover:text-ink"
              aria-label={showPwd ? '隐藏密码' : '显示密码'}
            >
              {showPwd ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
          {wsOnly && (
            <p role="alert" className="mt-1 text-3xs font-medium text-danger">
              密码不能仅包含空格
            </p>
          )}
        </div>
      )}
    </div>
  );
};
