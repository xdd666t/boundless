import React from 'react';
import { Award, Copy, RefreshCw, Save } from 'lucide-react';
import { buildOutputFileName, WorkspaceFooter, type ImageAsset } from '../../../business';
import { cn, formatBytes, formatDurationMs, formatPercentDelta } from '../../../shared/utils';
import { getSsimQualityRating } from '../services/compressFormatHelpers';
import type { CompressRunResult, SsimRatingTone } from '../types';

const RATING_TONE_CLASS: Record<SsimRatingTone, string> = {
  emerald: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  sky: 'border-sky-500/30 bg-sky-500/12 text-sky-700 dark:text-sky-300',
  amber: 'border-amber-500/30 bg-amber-500/[0.12] text-amber-700 dark:text-amber-300',
  rose: 'border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-300',
};

export interface CompressFooterBarProps {
  activeAsset: ImageAsset | null;
  assetsCount: number;
  preview: CompressRunResult | null;
  isProcessing: boolean;
  canReplaceSource: boolean;
  onRunArena: () => void;
  onCopy: (bytes: Uint8Array, mime: string) => void;
  onReplaceSource: () => void;
  onSave: (bytes: Uint8Array, name: string, ext: string) => void;
}

function buildSsimTooltip(preview: CompressRunResult): string {
  const parts: string[] = [];
  if (preview.ssim !== undefined) parts.push(`SSIM ${preview.ssim.toFixed(4)}`);
  if (preview.psnr !== undefined) parts.push(`PSNR ${preview.psnr.toFixed(1)}dB`);
  if (preview.diffRatio !== undefined) parts.push(`像素差异 ${(preview.diffRatio * 100).toFixed(2)}%`);
  parts.push(`耗时 ${formatDurationMs(preview.durationMs)}`);
  return parts.join(' · ');
}

export const CompressFooterBar: React.FC<CompressFooterBarProps> = React.memo(({
  activeAsset,
  assetsCount,
  preview,
  isProcessing,
  canReplaceSource,
  onRunArena,
  onCopy,
  onReplaceSource,
  onSave,
}) => {
  const isKeptOriginal = Boolean(preview?.keptOriginal);
  const out = isKeptOriginal ? null : (preview ?? activeAsset?.output ?? null);
  const outSize = out?.size ?? null;
  const outBytes = out?.bytes ?? null;
  const outFormat = out?.format ?? activeAsset?.format ?? 'png';
  const outMime = out?.mimeType ?? 'image/png';
  const rating = !isKeptOriginal && preview?.ssim !== undefined ? getSsimQualityRating(preview.ssim) : null;
  const isCrossFormatPngBloat = Boolean(
    activeAsset &&
      outSize !== null &&
      outSize > activeAsset.originalSize &&
      outFormat === 'png' &&
      activeAsset.format.toLowerCase() !== 'png'
  );

  return (
    <WorkspaceFooter data-testid="compress-footer-bar">
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden font-mono tabular-nums">
        {activeAsset && isKeptOriginal ? (
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-sans text-2xs font-medium text-warning">
              已达当前格式极限（重编码{' '}
              {formatPercentDelta(activeAsset.originalSize, preview?.rawEncodedSize ?? activeAsset.originalSize)}
              ），已保留原图
            </span>
            <button
              type="button"
              disabled={isProcessing}
              onClick={onRunArena}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-amber-500/40 bg-amber-500/[0.12] px-2 py-0.5 font-sans text-3xs font-semibold text-amber-700 transition hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
            >
              <Award className="h-3 w-3 shrink-0" />
              试试 6 格式竞技
            </button>
          </div>
        ) : activeAsset && outSize !== null ? (
          <>
            <span className="text-ink">
              {formatBytes(activeAsset.originalSize)} → {formatBytes(outSize)}
            </span>
            <span
              data-testid="compress-delta-badge"
              className={cn(
                'font-semibold',
                outSize < activeAsset.originalSize
                  ? 'text-success'
                  : outSize > activeAsset.originalSize
                    ? 'text-warning'
                    : 'text-ink-subtle'
              )}
            >
              ({formatPercentDelta(activeAsset.originalSize, outSize)})
            </span>
            {rating && preview && (
              <span
                data-testid="compress-ssim-rating"
                title={buildSsimTooltip(preview)}
                className={cn(
                  'inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 font-sans text-[10.5px] font-semibold leading-none',
                  RATING_TONE_CLASS[rating.tone]
                )}
              >
                {rating.label}
              </span>
            )}
            {isCrossFormatPngBloat && (
              <span
                title="PNG 为无损/调色板编码，将照片类 JPG/WebP/AVIF 转为 PNG 体积通常会显著增大；建议改用智能保持、JPG、WebP 或 AVIF"
                className="hidden shrink-0 rounded-full border border-amber-500/35 bg-amber-500/[0.12] px-2 py-0.5 font-sans text-[10.5px] font-medium leading-none text-amber-700 dark:text-amber-300 md:inline-flex"
              >
                转 PNG 易膨胀
              </span>
            )}
            {preview?.durationMs !== undefined && (
              <span className="hidden shrink-0 whitespace-nowrap text-ink-subtle min-[760px]:inline">
                · {formatDurationMs(preview.durationMs)}
              </span>
            )}
          </>
        ) : (
          <span className="font-sans">调整预设或画质即可实时预览，或点击「立即压缩」对比体积与画质</span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {activeAsset && outBytes && (
          <>
            {canReplaceSource && (
              <button
                type="button"
                onClick={onReplaceSource}
                title="将压缩结果覆盖队列源图，便于送入下一工坊继续处理"
                className="upm-btn-secondary h-7 whitespace-nowrap px-2 py-0 text-2xs"
              >
                <RefreshCw className="h-3 w-3" />
                覆盖源图
              </button>
            )}
            <button
              type="button"
              onClick={() => onCopy(outBytes, outMime)}
              className="upm-btn-secondary h-7 whitespace-nowrap px-2 py-0 text-2xs"
            >
              <Copy className="h-3 w-3" />
              复制
            </button>
            <button
              type="button"
              onClick={() =>
                onSave(
                  outBytes,
                  buildOutputFileName(activeAsset.name, outFormat, '{name}_opt', 1),
                  outFormat
                )
              }
              className="upm-btn-primary h-7 whitespace-nowrap px-2 py-0 text-2xs"
            >
              <Save className="h-3 w-3" />
              另存为
            </button>
          </>
        )}
        <span className="font-mono text-ink-subtle tabular-nums">队列 {assetsCount} 张</span>
      </div>
    </WorkspaceFooter>
  );
});
