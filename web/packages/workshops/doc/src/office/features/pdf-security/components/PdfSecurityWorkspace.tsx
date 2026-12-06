import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  FileText,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  FileDropZone,
  formatRejectedFilesNotice,
  useConsumePendingFiles,
  useToolPreferences,
  type OfficeFileItem,
} from '../../../business';
import { useTwoStepConfirm } from '../../../shared/hooks';
import { ProgressBar } from '../../../shared/ui';
import { cn, formatFileSize } from '../../../shared/utils';
import type { PdfSecurityWorkspaceProps } from '../contracts';
import {
  decryptPdfFile,
  encryptPdfFile,
  inspectPdfSecurity,
  isWhitespaceOnlyPassword,
  validateEncryptSettings,
} from '../services/pdfSecurityEngine';
import type {
  EncryptSettings,
  SecurityFileEntry,
  SecurityMode,
  SecurityProcessResult,
} from '../types';
import { DecryptOptionsCard } from './DecryptOptionsCard';
import { EncryptOptionsCard } from './EncryptOptionsCard';
import { SecurityResultsList } from './SecurityResultsList';

const DEFAULT_ENCRYPT: EncryptSettings = {
  userPassword: '',
  ownerPassword: '',
  allowPrint: true,
  allowExtract: false,
  allowModify: false,
};

function renderStatusPill(entry: SecurityFileEntry) {
  if (entry.inspecting) {
    return <span className="rounded bg-surface-hover px-1.5 py-0.5 text-3xs text-ink-subtle">检测中...</span>;
  }
  if (!entry.status) return null;
  if (entry.status.isCorrupted) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-3xs font-semibold text-rose-700 dark:text-rose-300">
        <AlertTriangle className="h-3 w-3" />
        文件已损坏
      </span>
    );
  }
  if (entry.status.needsOpenPassword) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-rose-500/10 px-1.5 py-0.5 text-3xs font-medium text-rose-700 dark:text-rose-300">
        <ShieldAlert className="h-3 w-3" />
        {entry.status.summary}
      </span>
    );
  }
  if (entry.status.isEncrypted) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-3xs font-medium text-amber-800 dark:text-amber-200">
        <Lock className="h-3 w-3" />
        {entry.status.summary}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-3xs font-medium text-emerald-700 dark:text-emerald-300">
      <ShieldCheck className="h-3 w-3" />
      {entry.status.summary}
    </span>
  );
}

const SecurityQueueCard: React.FC<{
  entries: readonly SecurityFileEntry[];
  disabled: boolean;
  onRemove: (fileId: string) => void;
  onClear: () => void;
}> = ({ entries, disabled, onRemove, onClear }) => {
  const clearConfirm = useTwoStepConfirm(entries.length === 0);
  if (entries.length === 0) return null;

  return (
    <div className="rounded-2xl border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <span className="text-xs font-semibold text-ink">待处理队列（{entries.length} 份）</span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => clearConfirm.trigger(onClear)}
          className={cn(
            'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-2xs font-medium transition-colors disabled:opacity-40',
            clearConfirm.confirming
              ? 'bg-danger text-white'
              : 'text-ink-subtle hover:bg-danger/10 hover:text-danger'
          )}
        >
          <Trash2 className="h-3 w-3" />
          {clearConfirm.confirming ? '再次点击确认清空' : '清空队列'}
        </button>
      </div>
      <div className="divide-y divide-line">
        {entries.map((entry) => (
          <div key={entry.file.id} className="flex items-center justify-between gap-2 px-4 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-accent-ink" />
              <span className="truncate text-xs font-medium text-ink" title={entry.file.name}>
                {entry.file.name}
              </span>
              <span className="shrink-0 font-mono text-3xs text-ink-subtle tabular-nums">
                {formatFileSize(entry.file.size)}
              </span>
              {renderStatusPill(entry)}
            </div>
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
        ))}
      </div>
    </div>
  );
};

function reportSecurityOutcome(params: {
  activeMode: SecurityMode;
  entries: readonly SecurityFileEntry[];
  results: readonly SecurityProcessResult[];
  onRecordHistory: PdfSecurityWorkspaceProps['onRecordHistory'];
  onToast: PdfSecurityWorkspaceProps['onToast'];
}) {
  const { activeMode, entries, results, onRecordHistory, onToast } = params;
  const ok = results.filter((r) => Boolean(r.outputFile));
  const skipped = results.filter((r) => Boolean(r.skipped));
  if (ok.length > 0) {
    onRecordHistory({
      toolId: 'pdf-security',
      toolName: 'PDF 加密与解密',
      inputNames: entries.map((e) => e.file.name),
      outputNames: ok.map((r) => r.outputFile!.name),
      summary: `${activeMode === 'encrypt' ? 'AES-256 加密' : '无损解密'}成功 ${ok.length}/${results.length} 份`,
      status: ok.length + skipped.length === results.length ? 'success' : 'error',
    });
    const extra = skipped.length > 0 ? `（跳过 ${skipped.length} 份未加密）` : '';
    onToast(`${activeMode === 'encrypt' ? '加密' : '解密'}完成：成功 ${ok.length}/${results.length} 份${extra}`, 'success');
    return;
  }
  if (skipped.length === results.length && skipped.length > 0) {
    onToast('队列文档均未加密，已跳过', 'info');
    return;
  }
  if (results.length > 0) {
    onToast(results.find((r) => r.error)?.error ?? '处理失败', 'error');
  }
}

const SecurityModeTabs: React.FC<{
  mode: SecurityMode;
  disabled: boolean;
  onChange: (next: SecurityMode) => void;
}> = ({ mode, disabled, onChange }) => (
  <div role="tablist" aria-label="PDF 安全锁模式" className="inline-flex flex-nowrap rounded-xl border border-line bg-sidebar/60 p-1">
    {([
      { id: 'encrypt', label: '加密设权限', icon: Lock },
      { id: 'decrypt', label: '解密解锁', icon: Unlock },
    ] as const).map((tab) => {
      const Icon = tab.icon;
      const active = mode === tab.id;
      return (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active}
          disabled={disabled}
          onClick={() => onChange(tab.id)}
          className={cn(
            'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-55',
            active ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
          )}
        >
          <Icon className="h-3.5 w-3.5" />
          {tab.label}
        </button>
      );
    })}
  </div>
);

interface PdfSecurityPersistedPrefs extends Record<string, unknown> {
  mode: SecurityMode;
  allowPrint: boolean;
  allowExtract: boolean;
  allowModify: boolean;
}

const DEFAULT_SECURITY_PREFS: PdfSecurityPersistedPrefs = {
  mode: 'encrypt',
  allowPrint: DEFAULT_ENCRYPT.allowPrint,
  allowExtract: DEFAULT_ENCRYPT.allowExtract,
  allowModify: DEFAULT_ENCRYPT.allowModify,
};

function sanitizeSecurityPrefs(
  raw: Record<string, unknown>,
  defaults: PdfSecurityPersistedPrefs
): PdfSecurityPersistedPrefs {
  return {
    mode: raw.mode === 'encrypt' || raw.mode === 'decrypt' ? raw.mode : defaults.mode,
    allowPrint: typeof raw.allowPrint === 'boolean' ? raw.allowPrint : defaults.allowPrint,
    allowExtract: typeof raw.allowExtract === 'boolean' ? raw.allowExtract : defaults.allowExtract,
    allowModify: typeof raw.allowModify === 'boolean' ? raw.allowModify : defaults.allowModify,
  };
}

const SecurityRunProgressCard: React.FC<{
  mode: SecurityMode;
  progress: { current: number; total: number };
  onCancel: () => void;
}> = ({ mode, progress, onCancel }) => (
  <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
    <ProgressBar
      value={Math.round((progress.current / Math.max(1, progress.total)) * 100)}
      label={`正在${mode === 'encrypt' ? '加密' : '解密'}...`}
      detail={`${progress.current}/${progress.total}`}
      className="flex-1"
    />
    <button type="button" onClick={onCancel} className="om-btn-secondary px-2.5 py-1 text-xs">
      取消
    </button>
  </div>
);

export const PdfSecurityWorkspace: React.FC<PdfSecurityWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [prefs, updatePrefs] = useToolPreferences('pdf-security', DEFAULT_SECURITY_PREFS, sanitizeSecurityPrefs);
  const mode = prefs.mode;
  const setMode = useCallback((next: SecurityMode) => updatePrefs({ mode: next }), [updatePrefs]);
  const [entries, setEntries] = useState<SecurityFileEntry[]>([]);
  const [userPassword, setUserPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const encryptSettings: EncryptSettings = {
    userPassword,
    ownerPassword,
    allowPrint: prefs.allowPrint,
    allowExtract: prefs.allowExtract,
    allowModify: prefs.allowModify,
  };
  const [decryptPassword, setDecryptPassword] = useState('');
  const [running, setRunning] = useState(false);
  const [runningMode, setRunningMode] = useState<SecurityMode>('encrypt');
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [results, setResults] = useState<SecurityProcessResult[]>([]);
  const [sessionOpenPassword, setSessionOpenPassword] = useState('');
  const cancelledRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const clearResults = useCallback(() => {
    setResults([]);
    setSessionOpenPassword('');
  }, []);

  const inspectAndAttach = useCallback((pdfs: readonly OfficeFileItem[], autoSwitchDecrypt = true) => {
    for (const file of pdfs) {
      void inspectPdfSecurity(file.bytes)
        .then((status) => {
          if (!mountedRef.current) return;
          setEntries((prev) => prev.map((e) => (e.file.id === file.id ? { ...e, status, inspecting: false } : e)));
          if (autoSwitchDecrypt && status.isEncrypted) setMode('decrypt');
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setEntries((prev) =>
            prev.map((e) =>
              e.file.id === file.id
                ? { ...e, status: { isEncrypted: false, needsOpenPassword: false, isCorrupted: true, summary: '文件已损坏' }, inspecting: false }
                : e
            )
          );
        });
    }
  }, [setMode]);

  const addFiles = useCallback(
    (files: readonly OfficeFileItem[]) => {
      if (running) return;
      const pdfs = files.filter((f) => f.extension === 'pdf');
      if (pdfs.length === 0) return;
      clearResults();
      setEntries((prev) => {
        const seen = new Set(prev.map((e) => e.file.id));
        const fresh = pdfs.filter((f) => !seen.has(f.id));
        if (fresh.length === 0) return prev;
        return [...prev, ...fresh.map((file) => ({ file, status: null, inspecting: true }))];
      });
      inspectAndAttach(pdfs, true);
    },
    [clearResults, inspectAndAttach, running]
  );

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, addFiles);

  const handleRun = async () => {
    if (entries.length === 0 || running) return;
    const activeMode = mode;
    const activeSettings = { ...encryptSettings };
    const activeDecryptPwd = decryptPassword;
    const snapshotEntries = [...entries];

    if (activeMode === 'encrypt') {
      const check = validateEncryptSettings(activeSettings);
      if (check.error) { onToast(check.error, 'warning'); return; }
    } else if (isWhitespaceOnlyPassword(activeDecryptPwd)) {
      onToast('密码不能仅包含空格', 'warning');
      return;
    }

    cancelledRef.current = false;
    setRunning(true);
    setRunningMode(activeMode);
    clearResults();
    setProgress({ current: 0, total: snapshotEntries.length });

    const nextResults: SecurityProcessResult[] = [];
    for (let i = 0; i < snapshotEntries.length; i += 1) {
      if (cancelledRef.current) break;
      const entry = snapshotEntries[i];
      const res =
        activeMode === 'encrypt'
          ? await encryptPdfFile(entry.file, activeSettings, entry.status)
          : await decryptPdfFile(entry.file, activeDecryptPwd, entry.status);
      nextResults.push(res);
      setResults([...nextResults]);
      setProgress({ current: i + 1, total: snapshotEntries.length });
    }

    setRunning(false);
    if (activeMode === 'encrypt' && activeSettings.userPassword && nextResults.some((r) => Boolean(r.outputFile))) {
      setSessionOpenPassword(activeSettings.userPassword);
    }
    reportSecurityOutcome({ activeMode, entries: snapshotEntries, results: nextResults, onRecordHistory, onToast });
  };

  const handleVerifyInDecrypt = (encryptedOutputs: OfficeFileItem[]) => {
    if (encryptedOutputs.length === 0 || running) return;
    clearResults();
    setDecryptPassword('');
    setMode('decrypt');
    setEntries(encryptedOutputs.map((file) => ({ file, status: null, inspecting: true })));
    inspectAndAttach(encryptedOutputs, false);
    onToast(`已将 ${encryptedOutputs.length} 份加密产物载入解密模式，可直接验锁`, 'info');
  };

  return (
    <div className="space-y-4">
      <SecurityModeTabs mode={mode} disabled={running} onChange={(next) => { setMode(next); clearResults(); }} />

      <div className={cn(running && 'pointer-events-none opacity-60')}>
        <FileDropZone
          acceptedExtensions={['pdf']}
          multiple
          trayFiles={trayFiles}
          onFilesSelected={addFiles}
          onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('PDF', names), 'warning')}
          title={entries.length === 0 ? '拖入一份或多份 PDF 文档' : '继续追加 PDF 文档进行批量处理'}
          subtitle="支持批量 AES-256 加密权限保护与无损解除密码/权限限制，密码绝不离开本机"
          compact={entries.length > 0}
        />
      </div>

      <SecurityQueueCard
        entries={entries}
        disabled={running}
        onRemove={(fileId) => {
          setEntries((prev) => prev.filter((e) => e.file.id !== fileId));
          clearResults();
        }}
        onClear={() => {
          setEntries([]);
          clearResults();
        }}
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleRun();
        }}
        className="space-y-4"
      >
        <input
          type="text"
          name="pdf-document-label"
          autoComplete="username"
          value="pdf-document"
          readOnly
          tabIndex={-1}
          aria-hidden="true"
          className="hidden"
        />

        {mode === 'encrypt' ? (
          <EncryptOptionsCard
            settings={encryptSettings}
            disabled={running}
            onChange={(next) => {
              setUserPassword(next.userPassword);
              setOwnerPassword(next.ownerPassword);
              if (
                next.allowPrint !== prefs.allowPrint ||
                next.allowExtract !== prefs.allowExtract ||
                next.allowModify !== prefs.allowModify
              ) {
                updatePrefs({
                  allowPrint: next.allowPrint,
                  allowExtract: next.allowExtract,
                  allowModify: next.allowModify,
                });
              }
              clearResults();
            }}
            onToast={onToast}
          />
        ) : (
          <DecryptOptionsCard
            entries={entries}
            password={decryptPassword}
            disabled={running}
            onPasswordChange={(val) => { setDecryptPassword(val); clearResults(); }}
          />
        )}

        {running && (
          <SecurityRunProgressCard
            mode={runningMode}
            progress={progress}
            onCancel={() => { cancelledRef.current = true; }}
          />
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={entries.length === 0 || running}
            className="om-btn-primary px-5 py-2 text-xs"
          >
            {mode === 'encrypt' ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            {running
              ? '处理中...'
              : mode === 'encrypt'
                ? `开始 AES-256 加密（${entries.length} 份）`
                : `开始无损解密解锁（${entries.length} 份）`}
          </button>
        </div>
      </form>

      <SecurityResultsList
        results={results}
        sessionOpenPassword={sessionOpenPassword}
        onVerifyInDecrypt={handleVerifyInDecrypt}
        onAddToTray={onAddToTray}
        onRelayToTool={onRelayToTool}
        onToast={onToast}
      />
    </div>
  );
};
