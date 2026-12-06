import React from 'react';
import { RefreshCw } from 'lucide-react';
import { WorkspaceFooter } from '../../../business';
import { cn } from '../../../shared/utils';
import type { ReverseSearchStatus } from '../hooks/useReverseImageSearch';
import type { SourceHealthItem } from '../types';

export interface SearchStatusFooterProps {
  query: string;
  totalCount: number;
  loading: boolean;
  healthList: readonly SourceHealthItem[];
  onRetry: () => void;
  reverseState?: {
    active: boolean;
    status: ReverseSearchStatus;
    webPreviewLimited: boolean;
  };
}

export const SearchStatusFooter: React.FC<SearchStatusFooterProps> = ({
  query,
  totalCount,
  loading,
  healthList,
  onRetry,
  reverseState,
}) => {
  const isReverse = Boolean(reverseState?.active);
  const hasQuery = query.length > 0;
  const okCount = healthList.filter((h) => h.status === 'ok').length;
  const healthSummaryTitle = healthList
    .map((h) =>
      h.error
        ? `${h.label}: ${h.error}`
        : `${h.label}: ${h.itemCount} 张 · ${h.status === 'ok' ? `${h.latencyMs}ms` : h.status === 'timeout' ? '超时' : h.status === 'empty' ? '0 张' : '异常'}`
    )
    .join(' | ');

  return (
    <WorkspaceFooter data-testid="online-search-footer">
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        {isReverse ? (
          <span className="truncate font-medium text-ink-muted">
            {reverseState?.status === 'searching'
              ? '正在上传图片至 Bing 视觉搜索匹配原图与相似图…'
              : reverseState?.status === 'error'
                ? '以图搜图失败 · 可点击重试或按 Esc 退出'
                : reverseState?.webPreviewLimited
                  ? '以图搜图 · 纯静态预览受限（请在 Mote 桌面端中使用）'
                  : `以图搜图命中 ${totalCount} 张（由 Bing 视觉搜索提供）`}
          </span>
        ) : hasQuery ? (
          <>
            <span
              title={healthSummaryTitle || undefined}
              className="shrink-0 whitespace-nowrap font-medium text-ink-muted"
            >
              {loading
                ? `正在检索「${query}」…`
                : `已聚合 ${totalCount} 张（${okCount}/${Math.max(okCount, healthList.length)} 源）`}
            </span>
            {healthList.length > 0 && (
              <>
                <div
                  title={healthSummaryTitle}
                  className="flex shrink-0 items-center gap-1 lg:hidden"
                  aria-label="各图源健康状态"
                >
                  {healthList.map((h) => (
                    <span
                      key={h.provider}
                      title={h.error || `${h.label}: ${h.itemCount} 张 · ${h.latencyMs}ms`}
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        h.status === 'ok'
                          ? 'bg-emerald-500'
                          : h.status === 'timeout'
                            ? 'bg-amber-500'
                            : 'bg-ink-subtle/45'
                      )}
                    />
                  ))}
                </div>
                <div className="hidden min-w-0 items-center gap-1.5 overflow-hidden lg:flex">
                  {healthList.map((h) => (
                    <span
                      key={h.provider}
                      title={h.error || `${h.label}: ${h.itemCount} 张 · ${h.latencyMs}ms`}
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1 py-0.5 font-mono text-3xs text-ink-subtle"
                    >
                      <span
                        className={cn(
                          'h-1.5 w-1.5 shrink-0 rounded-full',
                          h.status === 'ok'
                            ? 'bg-emerald-500'
                            : h.status === 'timeout'
                              ? 'bg-amber-500'
                              : 'bg-ink-subtle/45'
                        )}
                        aria-hidden="true"
                      />
                      <span>{h.label}</span>
                      <span className="tabular-nums opacity-85">
                        {h.status === 'ok'
                          ? `${h.latencyMs}ms`
                          : h.status === 'timeout'
                            ? '超时'
                            : h.status === 'empty'
                              ? '0'
                              : '异常'}
                      </span>
                    </span>
                  ))}
                </div>
              </>
            )}
            <button
              type="button"
              onClick={onRetry}
              disabled={loading}
              title="重新多源竞速刷新"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-3xs text-ink-muted transition hover:bg-surface-hover hover:text-ink disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3 w-3', loading && 'animate-spin')} />
              <span>刷新</span>
            </button>
          </>
        ) : (
          <span className="truncate text-ink-subtle">
            支持多源聚合、知识共享 CC 检索与透明体检；检索图片版权归原站所有，商用请核实授权
          </span>
        )}
      </div>

      <div className="hidden shrink-0 items-center gap-2 whitespace-nowrap text-3xs text-ink-subtle md:inline-flex">
        {isReverse ? (
          <>
            <span>
              <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[9.5px] text-ink">
                Esc
              </kbd>{' '}
              退出图搜
            </span>
            <span>
              <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[9.5px] text-ink">
                Ctrl+V
              </kbd>{' '}
              换图重搜
            </span>
            <span>
              <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[9.5px] text-ink">
                S
              </kbd>{' '}
              续搜相似
            </span>
          </>
        ) : (
          <>
            <span>
              <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[9.5px] text-ink">
                /
              </kbd>{' '}
              聚焦
            </span>
            <span>
              <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[9.5px] text-ink">
                ↑↓←→
              </kbd>{' '}
              选图
            </span>
            <span>
              <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[9.5px] text-ink">
                Space
              </kbd>{' '}
              体检
            </span>
            <span>
              <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[9.5px] text-ink">
                Enter
              </kbd>{' '}
              入队
            </span>
          </>
        )}
      </div>
    </WorkspaceFooter>
  );
};
