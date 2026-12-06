import React from 'react';
import { ImagePlus, Loader2, ScanSearch, X } from 'lucide-react';
import type { ReverseSearchStatus } from '../hooks/useReverseImageSearch';

export interface ReverseImageSummaryBarProps {
  status: ReverseSearchStatus;
  previewUrl: string | null;
  queryWidth: number;
  queryHeight: number;
  queryLabel: string;
  originalCount: number;
  similarCount: number;
  guessKeywords: readonly string[];
  webPreviewLimited: boolean;
  onPickKeyword: (keyword: string) => void;
  onSwapImage: () => void;
  onExit: () => void;
}

function buildSummaryText(p: {
  status: ReverseSearchStatus;
  queryWidth: number;
  queryHeight: number;
  originalCount: number;
  similarCount: number;
  webPreviewLimited: boolean;
}): string {
  const dim = p.queryWidth > 0 && p.queryHeight > 0 ? `${p.queryWidth}×${p.queryHeight}` : '';
  if (p.status === 'searching') {
    return dim ? `${dim} · 正在上传图片至 Bing 视觉搜索…` : '正在上传图片至 Bing 视觉搜索…';
  }
  if (p.status === 'error') {
    return dim ? `${dim} · 以图搜图失败` : '以图搜图失败';
  }
  if (p.webPreviewLimited) {
    return dim ? `${dim} · 静态预览暂不支持以图搜图` : '静态预览暂不支持以图搜图';
  }
  const parts: string[] = [];
  if (dim) parts.push(dim);
  if (p.originalCount > 0) parts.push(`原图 ${p.originalCount}`);
  if (p.similarCount > 0) parts.push(`相似 ${p.similarCount}`);
  return parts.length > 0 ? parts.join(' · ') : '未命中原图或相似图';
}

export const ReverseImageSummaryBar: React.FC<ReverseImageSummaryBarProps> = ({
  status,
  previewUrl,
  queryWidth,
  queryHeight,
  queryLabel,
  originalCount,
  similarCount,
  guessKeywords,
  webPreviewLimited,
  onPickKeyword,
  onSwapImage,
  onExit,
}) => {
  const summary = buildSummaryText({
    status,
    queryWidth,
    queryHeight,
    originalCount,
    similarCount,
    webPreviewLimited,
  });

  return (
    <div
      role="region"
      aria-label="以图搜图摘要条"
      data-testid="reverse-image-summary-bar"
      className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-line/70 bg-sidebar/45 px-3"
    >
      <div className="flex shrink-0 items-center gap-2">
        {previewUrl ? (
          <img
            src={previewUrl}
            alt={queryLabel || '检索参考图'}
            className="h-6 w-6 shrink-0 rounded-md border border-line/80 bg-surface object-cover"
          />
        ) : (
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent-ink">
            {status === 'searching' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ScanSearch className="h-3.5 w-3.5" />
            )}
          </span>
        )}
        <span
          title="远端以图搜图由 Bing 视觉搜索提供"
          className="whitespace-nowrap text-2xs font-medium text-ink-muted tabular-nums"
        >
          {summary}
        </span>
      </div>

      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        {guessKeywords.slice(0, 4).map((kw) => (
          <button
            key={kw}
            type="button"
            onClick={() => onPickKeyword(kw)}
            title={`切换关键词搜索「${kw}」`}
            className="shrink-0 whitespace-nowrap rounded-full border border-line/85 bg-surface px-2 py-0.5 text-3xs font-medium text-ink-muted transition hover:border-accent/55 hover:bg-accent-soft/60 hover:text-accent-ink"
          >
            #{kw}
          </button>
        ))}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onSwapImage}
          title="更换图片重新以图搜图"
          className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md border border-line/85 bg-surface px-2 text-3xs font-medium text-ink-muted transition hover:border-accent/50 hover:text-ink"
        >
          <ImagePlus className="h-3 w-3" />
          <span>换图</span>
        </button>
        <button
          type="button"
          onClick={onExit}
          title="退出以图搜图 (Esc)"
          aria-label="退出以图搜图"
          className="upm-icon-btn h-6 w-6"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
