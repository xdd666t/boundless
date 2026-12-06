import React from 'react';
import { Clock, Globe, Ratio, ScanSearch, Sparkles } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import type {
  OnlineSearchAspectFilter,
  OnlineSearchSceneFilter,
} from '../../../shared/platform';
import {
  COLD_START_PROMPTS,
  inferAspectFromDimensions,
} from '../types';

export interface ColdStartInspirationProps {
  activeAsset: ImageAsset | null;
  aspectFilter: OnlineSearchAspectFilter;
  history: readonly string[];
  onApplyPrompt: (prompt: {
    query: string;
    scene?: OnlineSearchSceneFilter;
    aspect?: OnlineSearchAspectFilter;
    resetUnspecifiedAspect?: boolean;
  }) => void;
  onMatchQueueAspect: (aspect: OnlineSearchAspectFilter) => void;
  onSearchSimilarActiveAsset?: () => void;
}

const ASPECT_NAME: Record<OnlineSearchAspectFilter, string> = {
  all: '不限',
  wide: '横屏',
  tall: '竖屏',
  square: '方图',
};

export const ColdStartInspiration: React.FC<ColdStartInspirationProps> = ({
  activeAsset,
  aspectFilter,
  history,
  onApplyPrompt,
  onMatchQueueAspect,
  onSearchSimilarActiveAsset,
}) => {
  const queueAspect =
    activeAsset && activeAsset.width > 0 && activeAsset.height > 0
      ? inferAspectFromDimensions(activeAsset.width, activeAsset.height)
      : 'all';
  const showMatchAspect = Boolean(activeAsset && aspectFilter === 'all' && queueAspect !== 'all');
  const showQueueSimilar = Boolean(activeAsset && onSearchSimilarActiveAsset);

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-8">
      <div className="flex w-full max-w-2xl flex-col items-center text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink shadow-soft">
          <Globe className="h-6 w-6" strokeWidth={1.8} />
        </div>
        <h2 className="text-base font-bold tracking-tight text-ink">全网搜图 · 找图即处理</h2>
        <p className="mt-1 text-xs text-ink-subtle">
          多源并行竞速聚合高清配图、透明免扣、GIF 与 CC 开源素材，支持以图搜相似与一键入队处理
        </p>

        {(showMatchAspect || showQueueSimilar) && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {showQueueSimilar && (
              <button
                type="button"
                data-testid="cold-start-search-similar"
                title="将压缩上传至 Bing 视觉搜索以匹配原图与相似图"
                onClick={onSearchSimilarActiveAsset}
                className="inline-flex items-center gap-1.5 rounded-full border border-accent/45 bg-accent-soft/85 px-3 py-1 text-2xs font-semibold text-accent-ink transition hover:border-accent hover:bg-accent-soft"
              >
                <ScanSearch className="h-3.5 w-3.5 shrink-0" />
                <span>用当前队列图搜相似</span>
              </button>
            )}
            {showMatchAspect && (
              <button
                type="button"
                onClick={() => onMatchQueueAspect(queueAspect)}
                className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft/75 px-3 py-1 text-2xs font-semibold text-accent-ink transition hover:border-accent hover:bg-accent-soft"
              >
                <Ratio className="h-3.5 w-3.5 shrink-0" />
                <span>按当前队列画幅找图（{ASPECT_NAME[queueAspect]}）</span>
              </button>
            )}
          </div>
        )}

        <div className="mt-6 w-full space-y-2.5">
          <div className="inline-flex items-center gap-1 text-2xs font-semibold text-ink-muted">
            <Sparkles className="h-3.5 w-3.5 text-accent-ink" />
            <span>热门专业场景词</span>
          </div>
          <div className="mx-auto grid max-w-xl grid-cols-2 gap-2 sm:grid-cols-4">
            {COLD_START_PROMPTS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() =>
                  onApplyPrompt({
                    query: item.query,
                    scene: item.scene ?? 'all',
                    aspect: item.aspect,
                    resetUnspecifiedAspect: true,
                  })
                }
                className="truncate whitespace-nowrap rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent/55 hover:bg-accent-soft/60 hover:text-accent-ink active:scale-[0.98]"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {history.length > 0 && (
          <div className="mt-6 w-full space-y-2">
            <div className="inline-flex items-center gap-1 text-2xs font-semibold text-ink-subtle">
              <Clock className="h-3 w-3" />
              <span>最近搜索</span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {history.slice(0, 8).map((word) => (
                <button
                  key={word}
                  type="button"
                  onClick={() => onApplyPrompt({ query: word })}
                  className="rounded-lg border border-line/80 bg-sidebar px-2.5 py-1 text-2xs text-ink-muted transition hover:border-accent/45 hover:text-ink"
                >
                  {word}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-7 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-3xs text-ink-subtle">
          {[
            { key: '/', label: '聚焦搜索' },
            { key: '↑↓←→', label: '网格选图' },
            { key: 'Space', label: '原图体检' },
            { key: 'Enter', label: '一键入队' },
            { key: '1–8', label: '直送工坊' },
          ].map((hint) => (
            <span key={hint.key} className="inline-flex items-center gap-1">
              <kbd className="rounded border border-line-strong/80 bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-ink shadow-soft">
                {hint.key}
              </kbd>
              <span>{hint.label}</span>
            </span>
          ))}
        </div>

        <p className="mt-4 text-3xs text-ink-subtle/85">
          检索图片版权归原站点或原作者所有，商用请优先筛选 CC 源并核实授权协议
        </p>
      </div>
    </div>
  );
};
