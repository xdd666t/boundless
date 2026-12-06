import React from 'react';
import { AlertCircle, CheckCircle2, Copy, Info, Unlock } from 'lucide-react';
import { OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { formatFileSize } from '../../../shared/utils';
import type { SecurityProcessResult } from '../types';

export interface SecurityResultsListProps {
  results: readonly SecurityProcessResult[];
  sessionOpenPassword?: string;
  onVerifyInDecrypt?: (files: OfficeFileItem[]) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const SecurityResultsList: React.FC<SecurityResultsListProps> = ({
  results,
  sessionOpenPassword,
  onVerifyInDecrypt,
  onAddToTray,
  onRelayToTool,
  onToast,
}) => {
  const bridge = usePlatform();
  if (results.length === 0) return null;

  const outputs = results.flatMap((r) => (r.outputFile ? [r.outputFile] : []));
  const isEncryptSuccess = outputs.length > 0 && results.some((r) => r.mode === 'encrypt' && Boolean(r.outputFile));
  const isSingleSuccess = results.length === 1 && Boolean(results[0].outputFile);

  const handleCopyOpenPassword = async () => {
    if (!sessionOpenPassword) return;
    await bridge.copyText(sessionOpenPassword);
    onToast('已复制本次加密的打开密码到剪贴板', 'success');
  };

  return (
    <div className="space-y-3">
      {isEncryptSuccess && (onVerifyInDecrypt || sessionOpenPassword) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/35 bg-accent-soft/40 px-3.5 py-2 text-2xs">
          <span className="font-medium text-ink">
            加密已完成，可 1 秒载入至「解密解锁」验证密码与权限锁定效果
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {sessionOpenPassword && (
              <button
                type="button"
                onClick={() => void handleCopyOpenPassword()}
                className="om-btn-secondary px-2.5 py-1 text-2xs"
              >
                <Copy className="h-3 w-3 text-accent-ink" />
                复制打开密码
              </button>
            )}
            {onVerifyInDecrypt && (
              <button
                type="button"
                onClick={() => onVerifyInDecrypt(outputs)}
                className="om-btn-primary px-3 py-1 text-2xs"
              >
                <Unlock className="h-3 w-3" />
                一键载入至解密验锁
              </button>
            )}
          </div>
        </div>
      )}

      {isSingleSuccess ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="min-w-0 flex-1 truncate font-medium text-ink" title={results[0].detail}>
            {results[0].detail}
          </span>
        </div>
      ) : (
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {results.map((item, idx) => (
            <div key={`${item.sourceName}-${idx}`} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                {item.error ? (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
                ) : item.skipped ? (
                  <Info className="h-4 w-4 shrink-0 text-ink-muted" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                )}
                <div className="min-w-0">
                  <div
                    className="truncate text-xs font-semibold text-ink"
                    title={item.outputFile?.name ?? item.sourceName}
                  >
                    {item.outputFile?.name ?? item.sourceName}
                  </div>
                  <div
                    className={
                      item.error
                        ? 'text-2xs font-medium text-rose-600 dark:text-rose-400'
                        : 'text-2xs text-ink-subtle'
                    }
                    title={item.detail}
                  >
                    {item.detail}
                  </div>
                </div>
              </div>
              {item.outputFile && (
                <span className="shrink-0 font-mono text-2xs text-ink-subtle tabular-nums">
                  {formatFileSize(item.outputFile.size)}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {outputs.length > 0 && (
        <OutputActionBar
          outputs={outputs}
          currentToolId="pdf-security"
          zipFileName="pdf-security-outputs.zip"
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, 'success')}
        />
      )}
    </div>
  );
};
