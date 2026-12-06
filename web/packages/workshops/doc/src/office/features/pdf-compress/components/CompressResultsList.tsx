import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Download, Eye, Info, Wrench } from 'lucide-react';
import {
  applyExportNamingRule,
  OutputActionBar,
  useWorkflowRuntime,
  type OfficeFileItem,
  type ToolId,
} from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { FileSizeDiffBadge } from '../../../shared/ui';
import { cn, formatFileSize } from '../../../shared/utils';
import type {
  CompressFailedItem,
  CompressFileResult,
  CompressPresetId,
} from '../types';
import { CompressQualityCompareModal } from './CompressQualityCompareModal';

export interface CompressResultsListProps {
  results: readonly CompressFileResult[];
  failedItems: readonly CompressFailedItem[];
  executedPreset: CompressPresetId;
  executedTargetBytes?: number | null;
  running: boolean;
  onQuickRecompress: (nextPreset: CompressPresetId) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

interface QuickSwitchSuggestion {
  nextPreset: CompressPresetId;
  buttonLabel: string;
}

function resolveQuickSwitchSuggestion(params: {
  executedPreset: CompressPresetId;
  executedTargetBytes?: number | null;
  hasKeptOriginal: boolean;
  lowSaving: boolean;
  allTargetMatched: boolean;
}): QuickSwitchSuggestion | null {
  if (params.executedPreset === 'repair') return null;
  if (params.executedTargetBytes && params.allTargetMatched) return null;
  if (!params.hasKeptOriginal && !params.lowSaving) return null;

  if (params.executedPreset === 'lossless') {
    return {
      nextPreset: 'balanced',
      buttonLabel: '无损空间有限，一键改用「均衡压缩 (150 DPI)」再试',
    };
  }
  if ((params.executedPreset === 'balanced' || params.executedPreset === 'extreme') && params.hasKeptOriginal) {
    return {
      nextPreset: 'lossless',
      buttonLabel: '原件为紧凑矢量 PDF，一键改用「无损瘦身」',
    };
  }
  if (params.executedPreset === 'balanced' && params.lowSaving) {
    return {
      nextPreset: 'extreme',
      buttonLabel: '节省空间有限，一键改用「极限瘦身 (108 DPI)」再试',
    };
  }
  return null;
}

const FailedFilesAlert: React.FC<{ failedItems: readonly CompressFailedItem[] }> = ({ failedItems }) => {
  if (failedItems.length === 0) return null;
  return (
    <div
      role="alert"
      className="space-y-1.5 rounded-xl border border-danger/35 bg-danger/10 px-3.5 py-2.5 text-xs"
    >
      <div className="flex items-center gap-1.5 font-bold text-danger">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>以下 {failedItems.length} 份文件处理失败（其余合法文件不受影响）</span>
      </div>
      <div className="space-y-1">
        {failedItems.map((item) => (
          <div key={item.sourceId} className="flex flex-wrap items-center gap-1.5 text-2xs text-ink">
            <span className="max-w-[220px] truncate font-semibold" title={item.sourceName}>
              {item.sourceName}
            </span>
            <span className="text-ink-muted">— {item.reason}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const CompressResultsList: React.FC<CompressResultsListProps> = ({
  results,
  failedItems,
  executedPreset,
  executedTargetBytes,
  running,
  onQuickRecompress,
  onAddToTray,
  onRelayToTool,
  onToast,
}) => {
  const bridge = usePlatform();
  const { workflowPrefs } = useWorkflowRuntime();
  const [compareItem, setCompareItem] = useState<CompressFileResult | null>(null);
  const namingMode = workflowPrefs?.defaultExportNaming ?? 'suffix';
  const batchDate = useMemo(() => new Date(), [results, namingMode]);

  if (results.length === 0 && failedItems.length === 0) return null;

  const totalBefore = results.reduce((sum, r) => sum + r.beforeBytes, 0);
  const totalAfter = results.reduce((sum, r) => sum + r.afterBytes, 0);
  const savedBytes = Math.max(0, totalBefore - totalAfter);
  const savedRatio = totalBefore > 0 ? savedBytes / totalBefore : 0;
  const hasKeptOriginal = results.some((r) => r.keptOriginal);
  const lowSaving = executedPreset !== 'repair' && (hasKeptOriginal || savedRatio < 0.05);
  const allTargetMatched = results.length > 0 && results.every((r) => r.targetMatched !== false);
  const isSingleClean = results.length === 1 && failedItems.length === 0;

  const suggestion = resolveQuickSwitchSuggestion({
    executedPreset,
    executedTargetBytes,
    hasKeptOriginal,
    lowSaving,
    allTargetMatched,
  });

  const saveOne = async (item: CompressFileResult) => {
    const exportName = applyExportNamingRule(item.outputFile.name, namingMode, batchDate);
    const saved = await bridge.saveFileDialog({
      title: `保存 ${exportName}`,
      defaultFileName: exportName,
      filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
      content: item.outputFile.bytes,
    });
    if (saved) onToast(`已保存 ${exportName}`, 'success');
  };

  return (
    <section className="space-y-3">
      <FailedFilesAlert failedItems={failedItems} />

      {results.length > 0 && !isSingleClean && (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5',
            executedPreset === 'repair'
              ? 'border-accent/35 bg-accent-soft/45'
              : lowSaving
                ? 'border-amber-500/35 bg-amber-500/10'
                : 'border-emerald-500/30 bg-emerald-500/10'
          )}
        >
          <div className="space-y-0.5">
            {executedPreset === 'repair' ? (
              <>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
                  <Wrench className="h-3.5 w-3.5 text-accent-ink" />
                  结构修复完成（共 {results.length} 份）
                </div>
                <div className="text-2xs text-ink-muted">
                  已修复受损文档结构并优化打开速度（修复模式默认保留修复后版本）
                </div>
              </>
            ) : (
              <>
                <div className="text-xs font-bold text-ink">
                  {lowSaving
                    ? `处理完成（共 ${results.length} 份） · 当前档位压缩空间有限（节省 ${formatFileSize(savedBytes)}）`
                    : `处理完成（共 ${results.length} 份） · 累计节省 ${formatFileSize(savedBytes)}`}
                </div>
                <div className="text-2xs text-ink-muted">
                  已自动执行体积防膨胀护栏校验，如实保留最优版本
                </div>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {executedPreset !== 'repair' && (
              <FileSizeDiffBadge beforeBytes={totalBefore} afterBytes={totalAfter} />
            )}
            {suggestion && (
              <button
                type="button"
                disabled={running}
                onClick={() => onQuickRecompress(suggestion.nextPreset)}
                className="om-btn-secondary px-2.5 py-1 text-2xs font-semibold text-accent-ink"
              >
                {suggestion.buttonLabel}
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {results.length > 0 && (
        <OutputActionBar
          outputs={results.map((r) => r.outputFile)}
          currentToolId="pdf-compress"
          zipFileName={executedPreset === 'repair' ? 'pdf_repaired_batch.zip' : 'pdf_compressed_batch.zip'}
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, 'success')}
        />
      )}

      {results.length > 0 && (
        <div className="space-y-2">
          {results.map((item) => {
            const displayName = applyExportNamingRule(item.outputFile.name, namingMode, batchDate);
            const singleBannerText =
              executedPreset === 'repair'
                ? '结构修复完成 · 已修复文档结构并优化打开速度（修复模式默认保留修复后版本）'
                : item.note;
            return (
              <div
                key={item.sourceId}
                className={cn(
                  'space-y-2 rounded-xl border bg-surface px-3.5 py-2.5 shadow-soft',
                  isSingleClean && lowSaving
                    ? 'border-amber-500/40 bg-amber-500/5'
                    : 'border-line'
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-ink" title={displayName}>
                      {displayName}
                    </div>
                    {singleBannerText && (
                      <div className="mt-0.5 flex items-center gap-1 text-2xs text-ink-muted">
                        <Info className="h-3 w-3 shrink-0 text-accent-ink" />
                        <span className="truncate" title={singleBannerText}>
                          {singleBannerText}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <FileSizeDiffBadge beforeBytes={item.beforeBytes} afterBytes={item.afterBytes} />
                    <button
                      type="button"
                      onClick={() => setCompareItem(item)}
                      className="om-btn-secondary px-2 py-1 text-2xs"
                      title="打开 200% 压前/压后画质验货镜"
                    >
                      <Eye className="h-3.5 w-3.5 text-accent-ink" />
                      对比画质
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveOne(item)}
                      className="om-icon-btn h-7 w-7"
                      title={`保存 ${displayName}`}
                      aria-label={`保存 ${displayName}`}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isSingleClean && suggestion && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/20 pt-2">
                    <span className="text-2xs text-amber-800 dark:text-amber-200">
                      当前模式减重空间较小，可一键切换更匹配档位重压：
                    </span>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => onQuickRecompress(suggestion.nextPreset)}
                      className="om-btn-secondary px-2.5 py-1 text-2xs font-semibold text-accent-ink"
                    >
                      {suggestion.buttonLabel}
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <CompressQualityCompareModal
        item={compareItem}
        onClose={() => setCompareItem(null)}
      />
    </section>
  );
};
