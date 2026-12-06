import React, { useCallback, useState } from 'react';
import { Check, ShieldCheck, Trash2 } from 'lucide-react';
import {
  applyExportNamingRule,
  FileDropZone,
  formatRejectedFilesNotice,
  OutputActionBar,
  useConsumePendingFiles,
  useToolPreferences,
  useWorkflowRuntime,
  type OfficeFileItem,
} from '../../../business';
import { useTwoStepConfirm } from '../../../shared/hooks';
import { usePlatform } from '../../../shared/platform';
import { cn } from '../../../shared/utils';
import type { PrivacyScrubWorkspaceProps } from '../contracts';
import {
  auditDocumentPrivacy,
  countAutoScrubFindings,
  extractPrivacyErrorInfo,
  PRIVACY_SUPPORTED_EXTS,
  scrubAndReAuditDocument,
} from '../services/privacyScrubEngine';
import { DEFAULT_SCRUB_OPTIONS, type PrivacyAuditEntry, type ScrubOptions } from '../types';
import { PrivacyAuditCard } from './PrivacyAuditCard';

interface PrivacyScrubPrefs extends ScrubOptions, Record<string, unknown> {}

const DEFAULT_PRIVACY_PREFS: PrivacyScrubPrefs = { ...DEFAULT_SCRUB_OPTIONS };

function sanitizePrivacyScrubPrefs(raw: Record<string, unknown>, defaults: PrivacyScrubPrefs): PrivacyScrubPrefs {
  return {
    clearCoreProps: typeof raw.clearCoreProps === 'boolean' ? raw.clearCoreProps : defaults.clearCoreProps,
    clearAppAndHistory: typeof raw.clearAppAndHistory === 'boolean' ? raw.clearAppAndHistory : defaults.clearAppAndHistory,
    clearCommentsAndRevisions:
      typeof raw.clearCommentsAndRevisions === 'boolean'
        ? raw.clearCommentsAndRevisions
        : defaults.clearCommentsAndRevisions,
  };
}

const SCRUB_PILLS: Array<{ key: keyof ScrubOptions; label: string; tip: string }> = [
  { key: 'clearCoreProps', label: '作者与属性', tip: '抹除作者、最后修改人、标题、关键词、创建时间、XMP、自定义属性与缩略图' },
  { key: 'clearAppAndHistory', label: '公司与编辑痕', tip: '抹除所属公司、管理者、编辑软件、累计编辑时长与封面缩略图' },
  { key: 'clearCommentsAndRevisions', label: '批注修订备注', tip: '清除隐藏批注流、Word 修订追踪残留与 PPT 演讲者备注' },
];

function buildPrivacySummaryTitle(entries: readonly PrivacyAuditEntry[]): string {
  if (entries.length === 0) return '批量拖入 PDF / Word / Excel / PPT 进行隐私体检';
  const validEntries = entries.filter((e) => e.status === 'ready');
  const errorCount = entries.filter((e) => e.status === 'encrypted' || e.status === 'corrupted').length;
  const skipSuffix = errorCount > 0 ? ` · 跳过 ${errorCount} 份异常/加密件` : '';

  const totalFindings = validEntries.reduce((sum, e) => sum + countAutoScrubFindings(e.findings), 0);
  const allValidScrubbed = validEntries.length > 0 && validEntries.every((e) => e.postFindings !== undefined);
  const totalAfter = validEntries.reduce(
    (sum, e) => sum + countAutoScrubFindings(e.postFindings ?? e.findings),
    0
  );

  if (allValidScrubbed && totalAfter === 0) {
    return `已清洗复检 ${validEntries.length} 份有效文档（${totalFindings} 项 → 0 项 · 绿盾通过）${skipSuffix}`;
  }
  if (allValidScrubbed) {
    return `已清洗复检 ${validEntries.length} 份有效文档（${totalFindings} 项 → ${totalAfter} 项）${skipSuffix}`;
  }
  if (validEntries.length === 0 && errorCount > 0) {
    return `队列含 ${errorCount} 份异常/加密件（无法体检）· 请移除或解密后重试`;
  }
  return `已体检 ${validEntries.length} 份有效文档（共检出 ${totalFindings} 项可清洗痕迹）${skipSuffix}`;
}

export const PrivacyScrubWorkspace: React.FC<PrivacyScrubWorkspaceProps> = ({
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
  const [entries, setEntries] = useState<PrivacyAuditEntry[]>([]);
  const [options, updateOptions] = useToolPreferences('privacy-scrub', DEFAULT_PRIVACY_PREFS, sanitizePrivacyScrubPrefs);
  const [scrubbing, setScrubbing] = useState(false);
  const clearConfirm = useTwoStepConfirm(entries.length);

  const addFiles = useCallback((incoming: readonly OfficeFileItem[]) => {
    const valid = incoming.filter((f) =>
      PRIVACY_SUPPORTED_EXTS.includes(f.extension as (typeof PRIVACY_SUPPORTED_EXTS)[number])
    );
    if (valid.length === 0) return;

    setEntries((prev) => {
      const seen = new Set(prev.map((e) => e.file.id));
      const fresh = valid.filter((f) => !seen.has(f.id));
      if (fresh.length === 0) return prev;
      return [...prev, ...fresh.map((file) => ({ file, status: 'auditing' as const, findings: [], auditing: true }))];
    });

    for (const file of valid) {
      void auditDocumentPrivacy(file)
        .then((findings) => {
          setEntries((prev) =>
            prev.map((e) => (e.file.id === file.id ? { ...e, status: 'ready', findings, auditing: false, error: undefined } : e))
          );
        })
        .catch((err) => {
          const info = extractPrivacyErrorInfo(err);
          setEntries((prev) =>
            prev.map((e) =>
              e.file.id === file.id
                ? { ...e, status: info.status, auditing: false, error: info.message }
                : e
            )
          );
        });
    }
  }, []);

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, addFiles);

  const toggleOption = (key: keyof ScrubOptions) => {
    if (scrubbing) return;
    updateOptions({ [key]: !options[key] });
    setEntries((prev) => prev.map((e) => ({ ...e, cleanedFile: undefined, postFindings: undefined })));
  };

  const handleSaveSingle = async (cleanedFile: OfficeFileItem) => {
    const namingMode = runtime.workflowPrefs?.defaultExportNaming ?? 'suffix';
    const exportName = applyExportNamingRule(cleanedFile.name, namingMode);
    const saved = await bridge.saveFileDialog({
      title: `保存 ${exportName}`,
      defaultFileName: exportName,
      filters: cleanedFile.extension
        ? [{ name: `${cleanedFile.extension.toUpperCase()} 文件`, extensions: [cleanedFile.extension] }]
        : undefined,
      content: cleanedFile.bytes,
    });
    if (saved) onToast(`已保存 ${exportName}`, 'success');
  };

  const validEntries = entries.filter((e) => e.status === 'ready');
  const anyOptionEnabled =
    options.clearCoreProps || options.clearAppAndHistory || options.clearCommentsAndRevisions;

  const handleScrubAll = async () => {
    if (validEntries.length === 0 || !anyOptionEnabled || scrubbing) return;
    setScrubbing(true);
    const cleanedOutputs: OfficeFileItem[] = [];
    const processedInputs: string[] = [];
    let totalBefore = 0;
    let totalAfter = 0;

    try {
      const nextEntries = [...entries];
      for (let i = 0; i < nextEntries.length; i += 1) {
        const entry = nextEntries[i];
        if (entry.status !== 'ready') continue;
        totalBefore += countAutoScrubFindings(entry.findings);
        try {
          const { cleanedFile, postFindings } = await scrubAndReAuditDocument(entry.file, options);
          totalAfter += countAutoScrubFindings(postFindings);
          cleanedOutputs.push(cleanedFile);
          processedInputs.push(entry.file.name);
          nextEntries[i] = { ...entry, cleanedFile, postFindings, error: undefined };
        } catch (err) {
          const info = extractPrivacyErrorInfo(err);
          nextEntries[i] = { ...entry, status: info.status, error: info.message };
        }
        setEntries([...nextEntries]);
      }

      if (cleanedOutputs.length > 0) {
        onRecordHistory({
          toolId: 'privacy-scrub',
          toolName: '文档隐私体检与元数据抹除',
          inputNames: processedInputs,
          outputNames: cleanedOutputs.map((o) => o.name),
          summary: `批量抹除 ${cleanedOutputs.length} 份文档敏感痕迹（${totalBefore} 项 → ${totalAfter} 项）`,
          status: 'success',
        });
        onToast(`清洗并二次复检完成：可清洗痕迹 ${totalBefore} 项 → ${totalAfter} 项！`, 'success');
      }
    } finally {
      setScrubbing(false);
    }
  };

  const cleanedFiles = entries.flatMap((e) => (e.cleanedFile ? [e.cleanedFile] : []));
  const dropTitle = buildPrivacySummaryTitle(entries);

  return (
    <div className="space-y-3">
      <FileDropZone
        compact={entries.length > 0}
        acceptedExtensions={PRIVACY_SUPPORTED_EXTS}
        multiple
        trayFiles={trayFiles}
        className={scrubbing ? 'pointer-events-none opacity-60' : undefined}
        onFilesSelected={(files) => { if (!scrubbing) addFiles(files); }}
        onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('PDF/DOCX/XLSX/PPTX', names), 'warning')}
        title={dropTitle}
        subtitle="自动检出作者/公司/自定义属性/缩略图/批注修订/PPT 演讲者备注/Excel 隐藏表 · 清洗后自动二次复检"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-2xs font-semibold text-ink-subtle">抹除范围：</span>
          {SCRUB_PILLS.map((pill) => {
            const active = options[pill.key];
            return (
              <button
                key={pill.key}
                type="button"
                disabled={scrubbing}
                aria-pressed={active}
                title={pill.tip}
                onClick={() => toggleOption(pill.key)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-2xs font-semibold transition disabled:opacity-45',
                  active
                    ? 'border-accent bg-accent-soft text-accent-ink'
                    : 'border-line bg-sidebar/45 text-ink-muted hover:text-ink'
                )}
              >
                {active && <Check className="h-3 w-3 shrink-0" />}
                {pill.label}
              </button>
            );
          })}
        </div>
        {!anyOptionEnabled && (
          <span className="text-3xs font-medium text-amber-700 dark:text-amber-300">请至少开启 1 项抹除范围</span>
        )}
      </div>

      {entries.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={scrubbing}
              onClick={() => clearConfirm.trigger(() => setEntries([]))}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:opacity-45',
                clearConfirm.confirming
                  ? 'border-danger bg-danger text-white'
                  : 'border-line bg-surface text-ink-muted hover:text-rose-500'
              )}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {clearConfirm.confirming ? '再次点击确认清空队列' : '清空体检队列'}
            </button>
            <button
              type="button"
              disabled={scrubbing || !anyOptionEnabled || validEntries.length === 0}
              onClick={() => void handleScrubAll()}
              className="om-btn-primary px-5 py-2 text-xs"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {scrubbing ? '正在抹除并二次复检...' : `一键抹除并复检（${validEntries.length} 份有效）`}
            </button>
          </div>

          <div className="space-y-2.5">
            {entries.map((entry) => (
              <PrivacyAuditCard
                key={entry.file.id}
                entry={entry}
                disabled={scrubbing}
                onRemove={(id) => setEntries((prev) => prev.filter((e) => e.file.id !== id))}
                onSaveSingle={(file) => void handleSaveSingle(file)}
                onRelayToSecurity={(file) => onRelayToTool('pdf-security', [file])}
              />
            ))}
          </div>
        </>
      )}

      {cleanedFiles.length > 0 && (
        <OutputActionBar
          outputs={cleanedFiles}
          currentToolId="privacy-scrub"
          zipFileName="privacy-scrubbed-docs.zip"
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, 'success')}
        />
      )}
    </div>
  );
};
