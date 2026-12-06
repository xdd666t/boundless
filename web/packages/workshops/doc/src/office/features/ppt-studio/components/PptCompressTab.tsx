import React, { useState } from 'react';
import { AlertCircle, Minimize2 } from 'lucide-react';
import { OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { cn, formatFileSize } from '../../../shared/utils';
import { compressPptxPackage } from '../services/pptCompressAndBuild';
import {
  PPT_COMPRESS_PRESETS,
  type PptCompressLevel,
  type PptCompressOutcome,
  type PptScanReport,
} from '../types';

export interface PptCompressTabProps {
  sourceFile: OfficeFileItem;
  report: PptScanReport;
  level?: PptCompressLevel;
  onChangeLevel?: (next: PptCompressLevel) => void;
  onCompressingChange?: (running: boolean) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory: (entry: { toolId: ToolId; toolName: string; inputNames: string[]; outputNames: string[]; beforeBytes?: number; afterBytes?: number; summary: string; status: 'success' | 'error' }) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

const SizeDiagnosisBar: React.FC<{ report: PptScanReport; fileSize: number }> = ({ report, fileSize }) => {
  const { totalBytes, imageBytes, avBytes, otherBytes } = report.sizeBreakdown;
  const denom = Math.max(1, totalBytes);
  const imgPct = Math.round((imageBytes / denom) * 100);
  const avPct = Math.round((avBytes / denom) * 100);
  const otherPct = Math.max(0, 100 - imgPct - avPct);
  const heavyAv = avBytes / denom > 0.3;
  const over25Mb = fileSize > 25 * 1024 * 1024;

  return (
    <div className="space-y-1.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-ink">体积构成体检</span>
        <div className="flex flex-wrap items-center gap-2.5 font-mono text-3xs text-ink-muted tabular-nums">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-accent" />
            图片 {formatFileSize(imageBytes)} ({imgPct}%)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            音视频 {formatFileSize(avBytes)} ({avPct}%)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-slate-400" />
            结构/字体 {formatFileSize(otherBytes)} ({otherPct}%)
          </span>
        </div>
      </div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-sidebar">
        {imgPct > 0 && <div className="bg-accent transition-[width]" style={{ width: `${imgPct}%` }} />}
        {avPct > 0 && <div className="bg-amber-500 transition-[width]" style={{ width: `${avPct}%` }} />}
        {otherPct > 0 && <div className="bg-slate-400 transition-[width]" style={{ width: `${otherPct}%` }} />}
      </div>
      {(heavyAv || over25Mb) && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-3xs text-amber-800 dark:text-amber-200">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
          {heavyAv && <span>音视频占比超 30%，建议先切至「素材讲稿」提取备份音视频再精简演示文稿。</span>}
          {over25Mb && <span>当前体积超 25MB，推荐使用「均衡/极限瘦身」便于微信或邮件传输。</span>}
        </div>
      )}
    </div>
  );
};

export const PptCompressTab: React.FC<PptCompressTabProps> = ({
  sourceFile,
  report,
  level: controlledLevel,
  onChangeLevel,
  onCompressingChange,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [localLevel, setLocalLevel] = useState<PptCompressLevel>('balanced');
  const level = controlledLevel ?? localLevel;
  const setLevel = onChangeLevel ?? setLocalLevel;
  const [compressing, setCompressing] = useState(false);
  const [outcome, setOutcome] = useState<PptCompressOutcome | null>(null);

  const imageEntries = report.mediaEntries.filter((m) => m.kind === 'image');

  const handleCompress = async () => {
    if (compressing) return;
    setCompressing(true);
    onCompressingChange?.(true);
    setOutcome(null);
    try {
      const res = await compressPptxPackage(sourceFile.bytes, sourceFile.name, level);
      setOutcome(res);
      onRecordHistory({
        toolId: 'ppt-studio',
        toolName: 'PPT 演示工坊',
        inputNames: [sourceFile.name],
        outputNames: [res.outputFile.name],
        beforeBytes: res.beforeBytes,
        afterBytes: res.afterBytes,
        summary: res.preventedInflation ? 'PPT 体检压缩（触发防膨胀保留原稿）' : `PPT 瘦身（优化 ${res.compressedImages} 张图片）`,
        status: 'success',
      });
      onToast(
        res.preventedInflation
          ? '该 PPT 图片已高度精简，已自动触发防膨胀保护保留原稿'
          : `PPT 瘦身完成！节省 ${formatFileSize(res.beforeBytes - res.afterBytes)}`,
        res.preventedInflation ? 'info' : 'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PPT 压缩失败', 'error');
    } finally {
      setCompressing(false);
      onCompressingChange?.(false);
    }
  };

  return (
    <div className="space-y-3">
      <SizeDiagnosisBar report={report} fileSize={sourceFile.size} />

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {(Object.keys(PPT_COMPRESS_PRESETS) as PptCompressLevel[]).map((id) => {
          const item = PPT_COMPRESS_PRESETS[id];
          const active = level === id;
          return (
            <button
              key={id}
              type="button"
              disabled={compressing}
              onClick={() => { setLevel(id); setOutcome(null); }}
              className={cn(
                'rounded-xl border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-55',
                active ? 'border-accent-ink/55 bg-accent-soft/60 shadow-sm' : 'border-line bg-surface hover:border-accent-ink/40'
              )}
            >
              <div className="text-xs font-bold text-ink">{item.label}</div>
              <div className={cn('mt-0.5 text-3xs', active ? 'text-ink-muted' : 'text-ink-subtle')}>{item.desc}</div>
            </button>
          );
        })}
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line bg-sidebar/40 px-4 py-2 text-xs">
          <span className="font-semibold text-ink">
            内嵌图片体积排行（共 {imageEntries.length} 张 · {report.slideCount} 页幻灯片）
          </span>
          <span className="font-mono text-2xs text-ink-subtle tabular-nums">原文件 {formatFileSize(sourceFile.size)}</span>
        </div>
        {imageEntries.length === 0 ? (
          <div className="px-4 py-5 text-center text-xs text-ink-subtle">该 PPT 未包含可压缩的位图图片</div>
        ) : (
          <>
            <div className="max-h-48 divide-y divide-line overflow-y-auto">
              {imageEntries.slice(0, 12).map((img) => (
                <div key={img.path} className="flex items-center justify-between gap-3 px-4 py-1.5 text-2xs">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {img.previewUrl && <img src={img.previewUrl} alt="" className="h-7 w-10 shrink-0 rounded border border-line object-cover" />}
                    <span className="truncate font-medium text-ink" title={img.name}>{img.name}</span>
                    <span className="rounded bg-sidebar px-1.5 py-0.5 font-mono text-3xs uppercase text-ink-subtle">{img.extension}</span>
                  </div>
                  <span className="shrink-0 font-mono font-semibold text-ink tabular-nums">{formatFileSize(img.size)}</span>
                </div>
              ))}
            </div>
            {imageEntries.length > 12 && (
              <div className="border-t border-line bg-sidebar/25 px-4 py-1.5 text-3xs text-ink-subtle">
                仅展示体积前 12 张，其余 {imageEntries.length - 12} 张内嵌图片亦会同步参与压缩。
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex justify-end">
        <button type="button" disabled={compressing} onClick={() => void handleCompress()} className="om-btn-primary px-5 py-2 text-xs">
          <Minimize2 className="h-3.5 w-3.5" />
          {compressing ? '正在深度瘦身打包...' : '一键压缩瘦身 PPTX'}
        </button>
      </div>

      {outcome && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-4 py-2 text-xs">
            <span className="font-medium text-ink">
              {outcome.preventedInflation
                ? '已触发防膨胀保护（保留原始最小体积）'
                : `优化图片 ${outcome.compressedImages} 张${outcome.convertedPngToJpg > 0 ? `（含 ${outcome.convertedPngToJpg} 张不透明 PNG 智能转 JPG）` : ''} · 保留原图 ${outcome.keptOriginalImages} 张`}
            </span>
          </div>
          <OutputActionBar
            outputs={[outcome.outputFile]}
            currentToolId="ppt-studio"
            beforeBytes={outcome.beforeBytes}
            onSaveToTray={onAddToTray}
            onRelayToTool={onRelayToTool}
            onSaved={(msg) => onToast(msg, 'success')}
          />
        </div>
      )}
    </div>
  );
};
