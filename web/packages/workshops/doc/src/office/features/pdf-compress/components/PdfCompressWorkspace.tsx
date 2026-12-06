import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Play, Trash2, XCircle } from 'lucide-react';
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
import type { PdfCompressWorkspaceProps } from '../contracts';
import {
  formatPdfCompressError,
  isAbortError,
  resolveTargetSizeBytes,
  runBatchCompressWithIsolation,
} from '../services/pdfCompressEngine';
import {
  DEFAULT_TARGET_SIZE_CONFIG,
  type CompressFailedItem,
  type CompressFileResult,
  type CompressPresetId,
  type CompressProgressState,
  type TargetSizeConfig,
} from '../types';
import { CompressModeSelector } from './CompressModeSelector';
import { CompressResultsList } from './CompressResultsList';

function reportBatchCompressOutcome(params: {
  succeeded: readonly CompressFileResult[];
  failed: readonly CompressFailedItem[];
  activePreset: CompressPresetId;
  activeTargetBytes: number | null;
  onRecordHistory: PdfCompressWorkspaceProps['onRecordHistory'];
  onToast: PdfCompressWorkspaceProps['onToast'];
}) {
  const { succeeded, failed, activePreset, activeTargetBytes, onRecordHistory, onToast } = params;
  if (succeeded.length === 0) {
    if (failed.length > 0) onToast(`全部 ${failed.length} 份文件处理失败，请查看下方原因`, 'error');
    return;
  }
  const totalBefore = succeeded.reduce((s, r) => s + r.beforeBytes, 0);
  const totalAfter = succeeded.reduce((s, r) => s + r.afterBytes, 0);
  const keptAll = succeeded.every((r) => r.keptOriginal);
  onRecordHistory({
    toolId: 'pdf-compress',
    toolName: 'PDF 压缩与修复',
    inputNames: succeeded.map((r) => r.sourceName),
    outputNames: succeeded.map((r) => r.outputFile.name),
    beforeBytes: totalBefore,
    afterBytes: totalAfter,
    summary:
      activePreset === 'repair'
        ? `结构修复完成 ${succeeded.length} 份 PDF`
        : `压缩 ${succeeded.length} 份 PDF（节省 ${formatFileSize(Math.max(0, totalBefore - totalAfter))}）`,
    status: 'success',
  });
  if (failed.length > 0) {
    onToast(`完成 ${succeeded.length} 份，${failed.length} 份失败（已隔离）`, 'warning');
  } else if (keptAll && activePreset !== 'repair' && !activeTargetBytes) {
    onToast('所选 PDF 已高度优化，均保留较小原版', 'info');
  } else {
    onToast(`处理完成，共输出 ${succeeded.length} 份 PDF`, 'success');
  }
}

interface PdfCompressPersistedPrefs extends Record<string, unknown> {
  mode: CompressPresetId;
  targetPreset: TargetSizeConfig['preset'];
  targetSizeMb: string;
}

const DEFAULT_COMPRESS_PREFS: PdfCompressPersistedPrefs = {
  mode: 'lossless',
  targetPreset: DEFAULT_TARGET_SIZE_CONFIG.preset,
  targetSizeMb: DEFAULT_TARGET_SIZE_CONFIG.customMb,
};

function sanitizeCompressPrefs(
  raw: Record<string, unknown>,
  defaults: PdfCompressPersistedPrefs
): PdfCompressPersistedPrefs {
  const validModes: readonly CompressPresetId[] = ['lossless', 'balanced', 'extreme', 'repair'];
  const validTargets: readonly TargetSizeConfig['preset'][] = ['none', '2mb', '5mb', '10mb', 'custom'];
  const mode = validModes.includes(raw.mode as CompressPresetId) ? (raw.mode as CompressPresetId) : defaults.mode;
  const targetPreset = validTargets.includes(raw.targetPreset as TargetSizeConfig['preset'])
    ? (raw.targetPreset as TargetSizeConfig['preset'])
    : defaults.targetPreset;
  const targetSizeMb =
    typeof raw.targetSizeMb === 'string' && raw.targetSizeMb.length <= 16 ? raw.targetSizeMb : defaults.targetSizeMb;
  return { mode, targetPreset, targetSizeMb };
}

export const PdfCompressWorkspace: React.FC<PdfCompressWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [files, setFiles] = useState<OfficeFileItem[]>([]);
  const [prefs, updatePrefs] = useToolPreferences('pdf-compress', DEFAULT_COMPRESS_PREFS, sanitizeCompressPrefs);
  const preset = prefs.mode;
  const targetConfig = useMemo<TargetSizeConfig>(
    () => ({ preset: prefs.targetPreset, customMb: prefs.targetSizeMb }),
    [prefs.targetPreset, prefs.targetSizeMb]
  );
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<CompressProgressState | null>(null);
  const [results, setResults] = useState<CompressFileResult[]>([]);
  const [failedItems, setFailedItems] = useState<CompressFailedItem[]>([]);
  const [executedPreset, setExecutedPreset] = useState<CompressPresetId>('lossless');
  const [executedTargetBytes, setExecutedTargetBytes] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const clearConfirm = useTwoStepConfirm(files.length === 0);

  useEffect(() => () => abortRef.current?.abort(), []);

  const clearRunState = useCallback(() => {
    setResults([]);
    setFailedItems([]);
  }, []);

  const targetResolved = useMemo(
    () => (preset === 'repair' ? { bytes: null, error: null } : resolveTargetSizeBytes(targetConfig)),
    [preset, targetConfig]
  );

  const appendPdfs = useCallback(
    (incoming: OfficeFileItem[]) => {
      const pdfs = incoming.filter((f) => f.extension === 'pdf');
      if (pdfs.length === 0) return;
      setFiles((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...pdfs.filter((p) => !seen.has(p.id))];
      });
      clearRunState();
    },
    [clearRunState]
  );

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, appendPdfs);

  const executeCompress = async (
    activePreset: CompressPresetId,
    activeTargetBytes: number | null
  ) => {
    if (files.length === 0 || running) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    clearRunState();
    setExecutedPreset(activePreset);
    setExecutedTargetBytes(activeTargetBytes);

    try {
      const outcome = await runBatchCompressWithIsolation({
        files,
        preset: activePreset,
        targetBytes: activeTargetBytes,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setResults(outcome.succeeded);
      setFailedItems(outcome.failed);
      reportBatchCompressOutcome({
        succeeded: outcome.succeeded,
        failed: outcome.failed,
        activePreset,
        activeTargetBytes,
        onRecordHistory,
        onToast,
      });
    } catch (err) {
      if (isAbortError(err)) onToast('已取消压缩任务', 'info');
      else onToast(formatPdfCompressError(err), 'error');
    } finally {
      setRunning(false);
      setProgress(null);
    }
  };

  const handleQuickRecompress = (nextPreset: CompressPresetId) => {
    updatePrefs({
      mode: nextPreset,
      targetPreset: DEFAULT_TARGET_SIZE_CONFIG.preset,
      targetSizeMb: DEFAULT_TARGET_SIZE_CONFIG.customMb,
    });
    void executeCompress(nextPreset, null);
  };

  const canStart = files.length > 0 && !targetResolved.error;

  return (
    <div className="space-y-4">
      <FileDropZone
        compact={files.length > 0}
        acceptedExtensions={['pdf']}
        multiple
        title="拖入 1 份或多份 PDF 进行深度瘦身或结构修复"
        subtitle="无损结构瘦身 · 目标体积智能逼近 · 200% 画质验货镜"
        trayFiles={trayFiles}
        onFilesSelected={appendPdfs}
        onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('PDF', names), 'warning')}
      />

      {files.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-line bg-surface p-3.5 shadow-soft">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-ink">
              待处理队列（{files.length} 份 · 共 {formatFileSize(files.reduce((s, f) => s + f.size, 0))}）
            </span>
            <button
              type="button"
              disabled={running}
              onClick={() => clearConfirm.trigger(() => { setFiles([]); clearRunState(); })}
              className={cn(
                'rounded-md px-2 py-0.5 text-2xs font-medium transition-colors disabled:opacity-40',
                clearConfirm.confirming
                  ? 'bg-danger text-white'
                  : 'text-ink-muted hover:bg-danger/10 hover:text-danger'
              )}
            >
              {clearConfirm.confirming ? '再次点击确认清空' : '清空队列'}
            </button>
          </div>
          <div className="space-y-1.5">
            {files.map((file) => (
              <div key={file.id} className="flex items-center justify-between gap-2 rounded-lg border border-line/80 bg-sidebar/45 px-2.5 py-1.5">
                <div className="flex min-w-0 items-center gap-2">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
                  <span className="truncate text-xs font-medium text-ink" title={file.name}>
                    {file.name}
                  </span>
                  <span className="shrink-0 font-mono text-2xs text-ink-subtle tabular-nums">
                    {formatFileSize(file.size)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => {
                    setFiles((prev) => prev.filter((f) => f.id !== file.id));
                    clearRunState();
                  }}
                  className="om-icon-btn h-6 w-6 hover:text-danger disabled:opacity-40"
                  aria-label={`移除 ${file.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <CompressModeSelector
        preset={preset}
        targetConfig={targetConfig}
        targetError={targetResolved.error}
        disabled={running}
        onSelect={(next) => { updatePrefs({ mode: next }); clearRunState(); }}
        onChangeTargetConfig={(next) => {
          const onlyTextChanged = next.preset === targetConfig.preset && next.customMb !== targetConfig.customMb;
          updatePrefs({ targetPreset: next.preset, targetSizeMb: next.customMb }, { immediate: !onlyTextChanged });
          clearRunState();
        }}
      />

      <div className="flex justify-end gap-2">
        {running ? (
          <button type="button" onClick={() => abortRef.current?.abort()} className="om-btn-danger px-4 py-1.5 text-xs">
            <XCircle className="h-3.5 w-3.5" />
            取消中止
          </button>
        ) : (
          <button
            type="button"
            disabled={!canStart}
            onClick={() => void executeCompress(preset, targetResolved.bytes)}
            className="om-btn-primary px-5 py-2 text-xs"
          >
            <Play className="h-3.5 w-3.5" />
            {preset === 'repair'
              ? `开始结构修复（${files.length} 份）`
              : targetResolved.bytes
                ? `按目标 ≤ ${formatFileSize(targetResolved.bytes)} 压缩（${files.length} 份）`
                : `开始压缩瘦身（${files.length} 份）`}
          </button>
        )}
      </div>

      {progress && (
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <ProgressBar
            value={progress.percent}
            label={progress.stage}
            detail={`文件 ${progress.fileIndex}/${progress.totalFiles} · ${progress.percent}%`}
          />
        </div>
      )}

      <CompressResultsList
        results={results}
        failedItems={failedItems}
        executedPreset={executedPreset}
        executedTargetBytes={executedTargetBytes}
        running={running}
        onQuickRecompress={handleQuickRecompress}
        onAddToTray={onAddToTray}
        onRelayToTool={onRelayToTool}
        onToast={onToast}
      />
    </div>
  );
};
