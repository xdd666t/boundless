import React, { useState } from 'react';
import { ArrowRightCircle, RotateCcw, Sparkles, X } from 'lucide-react';
import { formatBytes } from '../../shared/utils';
import { TOOL_META_MAP, type ImageAsset, type ToolId } from '../entities/imageAsset';

export interface WorkshopOutputHandoffBarProps {
  asset: ImageAsset | null;
  currentTool: ToolId;
  onAdoptAsSource?: (
    assetId: string,
    next: { bytes: Uint8Array; format: string; mimeType: string; width: number; height: number }
  ) => void;
  onClearOutput?: (assetId: string) => void;
  onPushToast?: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const WorkshopOutputHandoffBar: React.FC<WorkshopOutputHandoffBarProps> = ({
  asset,
  currentTool,
  onAdoptAsSource,
  onClearOutput,
  onPushToast,
}) => {
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const output = asset?.output;
  const handoffKey = asset && output ? `${asset.id}:${output.blobUrl}` : null;
  if (!asset || !output || output.toolId === currentTool || dismissedKey === handoffKey) {
    return null;
  }

  const toolLabel = TOOL_META_MAP[output.toolId]?.label ?? '上一工坊';
  const width = output.width || asset.width;
  const height = output.height || asset.height;
  const metaText =
    width > 0 && height > 0
      ? `${width}×${height} · ${formatBytes(output.size)}`
      : formatBytes(output.size);
  const fullSummary = `检测到来自「${toolLabel}」的最新产出（${metaText}），当前画布正编辑源图`;

  const handleAdopt = () => {
    if (!onAdoptAsSource) return;
    onAdoptAsSource(asset.id, {
      bytes: output.bytes,
      format: output.format,
      mimeType: output.mimeType,
      width,
      height,
    });
    onPushToast?.(
      `已将「${toolLabel}」结果提升为当前源图，可随时右键恢复最初原图`,
      'success'
    );
  };

  const handleClear = () => {
    if (!onClearOutput) return;
    onClearOutput(asset.id);
    onPushToast?.('已撤销该处理结果，恢复为未处理原图', 'info');
  };

  return (
    <div
      data-testid="workshop-output-handoff-bar"
      className="flex min-h-[32px] shrink-0 items-center justify-between gap-1.5 border-b border-accent/25 bg-accent-soft/55 px-2 py-1 text-2xs"
    >
      <div className="flex min-w-0 items-center gap-1 text-accent-ink">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
        <span className="truncate font-medium tracking-tight tabular-nums" title={fullSummary}>
          含「{toolLabel}」结果（{metaText}）· 当前编辑源图
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {onAdoptAsSource && (
          <button
            type="button"
            onClick={handleAdopt}
            className="inline-flex h-6 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-md bg-accent px-1.5 text-3xs font-semibold text-accent-contrast transition hover:bg-accent-hover"
          >
            <ArrowRightCircle className="h-3 w-3 shrink-0" />
            以此结果继续加工
          </button>
        )}
        {onClearOutput && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex h-6 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-md border border-line-strong/80 bg-surface/90 px-1.5 text-3xs font-medium text-ink-muted transition hover:border-accent/50 hover:text-ink"
          >
            <RotateCcw className="h-3 w-3 shrink-0" />
            撤销该结果
          </button>
        )}
        <button
          type="button"
          onClick={() => setDismissedKey(handoffKey)}
          aria-label="暂时隐藏此提示"
          title="暂时隐藏此提示（不会删除处理结果）"
          className="inline-flex h-6 w-5 shrink-0 items-center justify-center rounded-md text-accent-ink/75 transition hover:bg-accent-soft hover:text-accent-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
