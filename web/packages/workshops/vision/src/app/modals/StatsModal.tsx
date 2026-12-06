import React, { useEffect, useState } from 'react';
import { ArrowRight, BarChart3, FileImage, RotateCcw, Sparkles } from 'lucide-react';
import { TOOL_IDS, TOOL_META_MAP, type ToolId } from '../../business';
import { MoteDialogFrame } from '@boundless/workshop-sdk';
import { usePictureStore } from '../store/usePictureStore';
import { formatBytes } from '../../shared/utils';

export const StatsModal: React.FC = () => {
  const open = usePictureStore((s) => s.statsModalOpen);
  const setOpen = usePictureStore((s) => s.setStatsModalOpen);
  const setActiveTool = usePictureStore((s) => s.setActiveTool);
  const stats = usePictureStore((s) => s.stats);
  const resetStats = usePictureStore((s) => s.resetStats);
  const pushToast = usePictureStore((s) => s.pushToast);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!open) setConfirmClear(false);
  }, [open]);

  const handleJumpTool = (toolId: ToolId) => {
    setOpen(false);
    setActiveTool(toolId);
  };

  const avgSavingPct =
    stats.totalOriginalBytes > 0
      ? Math.max(0, Math.min(100, Math.round((stats.totalSavedBytes / stats.totalOriginalBytes) * 100)))
      : 0;

  const maxUsage = Math.max(1, ...TOOL_IDS.map((id) => stats.toolUsage[id] ?? 0));
  const formatEntries = Object.entries(stats.formatUsage ?? {})
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);
  const maxFormatCount = Math.max(1, ...formatEntries.map(([, c]) => c));

  return (
    <MoteDialogFrame
      open={open}
      onClose={() => setOpen(false)}
      title="效率战绩统计"
      subtitle="纯本地离线统计摘要，记录累计瘦身成果、工坊使用与输出格式分布"
      icon={<BarChart3 className="h-4 w-4" />}
      size="lg"
      fixedHeight="min(540px, 86vh)"
      footer={
        stats.totalProcessedCount > 0 ? (
          confirmClear ? (
            <div className="flex items-center gap-1.5">
              <span className="text-2xs text-danger">确认清空所有累计战绩？</span>
              <button type="button" onClick={() => setConfirmClear(false)} className="upm-btn-secondary px-2 py-1 text-2xs">
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  void resetStats();
                  setConfirmClear(false);
                  pushToast('已清空效率战绩统计', 'info');
                }}
                className="upm-btn-danger px-2.5 py-1 text-2xs"
              >
                确认清空
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmClear(true)} className="upm-btn-secondary px-2.5 py-1 text-xs">
              <RotateCcw className="h-3 w-3" />
              清空统计
            </button>
          )
        ) : undefined
      }
    >
      <div className="space-y-4">
        {stats.totalProcessedCount === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-accent/40 bg-accent-soft/45 px-3.5 py-2.5 text-2xs">
            <span className="text-ink-muted">
              还没有处理记录哦！导入任意图片并执行压缩、调色、转格式或流水线后，这里将自动记录你的效率战绩。
            </span>
            <button
              type="button"
              onClick={() => handleJumpTool('compress')}
              className="upm-btn-primary shrink-0 px-2.5 py-1 text-2xs"
            >
              前往极致压缩
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-sidebar/55 p-3.5">
            <div className="text-2xs text-ink-subtle">累计处理图片</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-ink">
              {stats.totalProcessedCount}
              <span className="ml-1 text-xs font-normal text-ink-muted">张</span>
            </div>
          </div>
          <div
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5"
            title="仅累计体积缩减项的节省总量，不含无损放大或转无压缩格式（如 TIFF/BMP）的增体积记录"
          >
            <div className="flex items-center gap-1 text-2xs text-emerald-700 dark:text-emerald-300">
              <Sparkles className="h-3 w-3" />
              累计瘦身节省
            </div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
              {formatBytes(stats.totalSavedBytes)}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-sidebar/55 p-3.5">
            <div className="text-2xs text-ink-subtle">平均瘦身比例</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-accent-ink">
              {avgSavingPct}%
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-line p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-ink">
              <span>各工坊使用分布</span>
              <span
                className="font-mono text-3xs font-normal text-ink-subtle"
                title="所有处理记录的原始总大小与输出总大小（含格式转换增体积记录）"
              >
                总计 {formatBytes(stats.totalOriginalBytes)} → {formatBytes(stats.totalProcessedBytes)}
              </span>
            </div>
            <div className="space-y-1 pt-1">
              {TOOL_IDS.map((toolId) => {
                const count = stats.toolUsage[toolId] ?? 0;
                const widthPct = Math.round((count / maxUsage) * 100);
                return (
                  <button
                    key={toolId}
                    type="button"
                    onClick={() => handleJumpTool(toolId)}
                    title={`前往「${TOOL_META_MAP[toolId].label}」工坊`}
                    className="group flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs transition hover:bg-surface-hover"
                  >
                    <span className="w-16 shrink-0 truncate text-2xs text-ink-muted group-hover:text-accent-ink">
                      {TOOL_META_MAP[toolId].shortLabel}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted">
                      <div
                        className="h-full rounded-full bg-accent transition-all duration-300"
                        style={{ width: `${count > 0 ? Math.max(6, widthPct) : 0}%` }}
                      />
                    </div>
                    <span className="w-7 shrink-0 text-right font-mono text-2xs tabular-nums text-ink-subtle">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-line p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <FileImage className="h-3.5 w-3.5 text-accent-ink" />
              <span>输出格式分布</span>
            </div>
            {formatEntries.length === 0 ? (
              <div className="flex h-[140px] items-center justify-center text-2xs text-ink-subtle">
                暂无输出记录，处理任意图片后自动统计
              </div>
            ) : (
              <div className="space-y-2 pt-1">
                {formatEntries.slice(0, 7).map(([fmt, count]) => {
                  const widthPct = Math.round((count / maxFormatCount) * 100);
                  return (
                    <div key={fmt} className="flex items-center gap-2 text-xs">
                      <span className="w-12 shrink-0 font-mono text-2xs font-semibold uppercase text-ink-muted">
                        {fmt}
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                          style={{ width: `${Math.max(8, widthPct)}%` }}
                        />
                      </div>
                      <span className="w-7 shrink-0 text-right font-mono text-2xs tabular-nums text-ink-subtle">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </MoteDialogFrame>
  );
};
