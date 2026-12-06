import React, { useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crop,
  Globe,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Repeat,
  Sliders,
  Sparkles,
  Stamp,
  Workflow,
  Wrench,
  X,
} from 'lucide-react';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { cn, formatBytes, formatDimensions, formatPercentDelta } from '../../shared/utils';
import {
  DEFAULT_TOOL_NAV_ORDER,
  TOOL_META_MAP,
  type ImageAsset,
  type ToolId,
} from '../entities/imageAsset';

const HEADER_TOOL_ICONS: Record<ToolId, React.ReactNode> = {
  compress: <Minimize2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />,
  format: <Repeat className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />,
  crop: <Crop className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />,
  color: <Sliders className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />,
  markup: <Stamp className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />,
  toolbox: <Wrench className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />,
  pipeline: <Workflow className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />,
  upscale: <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />,
};

export interface WorkspaceTitleProps {
  title: string;
  subtitle?: string;
  activeTool?: ToolId;
  orderedToolIds?: readonly ToolId[];
  showToolSwitcher?: boolean;
  isOnlineSearchActive?: boolean;
  onSelectTool?: (tool: ToolId) => void;
  onOpenOnlineSearch?: () => void;
}

export const WorkspaceTitle: React.FC<WorkspaceTitleProps> = ({
  title,
  subtitle,
  activeTool,
  orderedToolIds,
  showToolSwitcher = false,
  isOnlineSearchActive = false,
  onSelectTool,
  onOpenOnlineSearch,
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const canSwitch = Boolean(showToolSwitcher && (activeTool || isOnlineSearchActive) && onSelectTool);
  const toolOrder = orderedToolIds && orderedToolIds.length > 0 ? orderedToolIds : DEFAULT_TOOL_NAV_ORDER;

  return (
    <div className="flex min-w-0 items-center gap-2">
      {canSwitch ? (
        <>
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-label="切换工坊"
            aria-expanded={open}
            title="点击快速切换全网搜图或 8 大工坊"
            className={cn(
              'ml-0 inline-flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-1 transition-colors hover:bg-surface-hover',
              open && 'bg-surface-hover'
            )}
          >
            <h1 className="shrink-0 whitespace-nowrap text-[14px] font-bold text-ink">{title}</h1>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" strokeWidth={2} />
          </button>

          <MoteAnchoredSurface
            open={open}
            anchor={triggerRef.current}
            ignoreOutsideRefs={[triggerRef]}
            onClose={() => setOpen(false)}
            side="bottom"
            align="start"
            sideOffset={6}
            role="menu"
            ariaLabel="快速切换工坊"
            className="nm-animate-menu w-[148px] rounded-xl border border-line bg-surface p-1.5 shadow-popover"
          >
            {onOpenOnlineSearch && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onOpenOnlineSearch();
                  }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition',
                    isOnlineSearchActive
                      ? 'bg-accent-soft font-semibold text-accent-ink'
                      : 'text-ink hover:bg-surface-hover'
                  )}
                >
                  <Globe
                    className="h-3.5 w-3.5 shrink-0 text-accent-ink"
                    strokeWidth={1.85}
                  />
                  <span className="flex-1 truncate">全网搜图</span>
                  {isOnlineSearchActive && <Check className="h-3.5 w-3.5 shrink-0 text-accent-ink" />}
                </button>
                <div className="my-1 border-t border-line/75" />
              </>
            )}
            {toolOrder.map((toolId) => {
              const meta = TOOL_META_MAP[toolId];
              const isCurrent = !isOnlineSearchActive && toolId === activeTool;
              return (
                <button
                  key={toolId}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onSelectTool?.(toolId);
                  }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition',
                    isCurrent
                      ? 'bg-accent-soft font-semibold text-accent-ink'
                      : 'text-ink hover:bg-surface-hover'
                  )}
                >
                  <span className={isCurrent ? 'text-accent-ink' : 'text-ink-muted'}>
                    {HEADER_TOOL_ICONS[toolId]}
                  </span>
                  <span className="flex-1 truncate">{meta.label}</span>
                  {isCurrent && <Check className="h-3.5 w-3.5 shrink-0 text-accent-ink" />}
                </button>
              );
            })}
          </MoteAnchoredSurface>
        </>
      ) : (
        <h1 className="shrink-0 whitespace-nowrap text-[14px] font-bold text-ink">{title}</h1>
      )}

      {subtitle && (
        <span className="hidden truncate text-xs text-ink-subtle xl:inline">{subtitle}</span>
      )}
    </div>
  );
};

export interface WorkspaceAssetQuickSwitcherProps {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  onSelectAsset?: (id: string) => void;
  onSelectAdjacent?: (delta: -1 | 1) => void;
  onRemoveAsset?: (id: string) => void;
  onImportFiles?: () => void;
}

const QuickSwitcherAssetRow: React.FC<{
  asset: ImageAsset;
  isCurrent: boolean;
  onSelect: () => void;
  onRemove?: () => void;
}> = ({ asset, isCurrent, onSelect, onRemove }) => {
  const out = asset.output;
  const isSaved = Boolean(out && out.size < asset.originalSize);
  const isGrew = Boolean(out && out.size > asset.originalSize);

  return (
    <div
      className={cn(
        'group relative flex w-full items-center rounded-lg transition',
        isCurrent ? 'bg-accent-soft text-accent-ink' : 'text-ink hover:bg-surface-hover/85'
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-2 px-1.5 py-1 text-left"
      >
        <div className="upm-checkerboard-sm h-7 w-7 shrink-0 overflow-hidden rounded border border-line/80">
          {asset.originalUrl ? (
            <img
              src={out?.thumbUrl || asset.thumbUrl || out?.blobUrl || asset.originalUrl}
              alt={asset.name}
              decoding="async"
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[9px] font-semibold uppercase text-ink-subtle">
              {asset.format.slice(0, 3)}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-2xs font-medium">{asset.name}</div>
          <div
            className={cn(
              'flex items-center justify-between gap-1 text-[10px] tabular-nums',
              isCurrent ? 'text-ink/85' : 'text-ink-subtle'
            )}
          >
            <span className="truncate">
              {out
                ? `${formatBytes(asset.originalSize)} → ${formatBytes(out.size)}`
                : `${asset.width > 0 ? formatDimensions(asset.width, asset.height) : asset.format.toUpperCase()} · ${formatBytes(asset.originalSize)}`}
            </span>
            {out && (
              <span
                className={cn(
                  'shrink-0 rounded px-1 font-mono text-[9.5px] font-semibold',
                  isSaved
                    ? 'bg-success/15 text-success'
                    : isGrew
                      ? 'bg-warning/15 text-warning'
                      : 'bg-surface-muted text-ink-muted'
                )}
              >
                {formatPercentDelta(asset.originalSize, out.size)}
              </span>
            )}
          </div>
        </div>
      </button>

      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label={`移出队列 ${asset.name}`}
          title="从队列移出"
          className={cn(
            'upm-icon-btn absolute inset-y-0 right-1 z-10 my-auto h-5 w-5 rounded-full border border-line/75 opacity-0 shadow-soft transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:text-danger',
            isCurrent ? 'bg-accent-soft' : 'bg-surface'
          )}
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
};

export const WorkspaceAssetQuickSwitcher: React.FC<WorkspaceAssetQuickSwitcherProps> = ({
  assets,
  activeAsset,
  onSelectAsset,
  onSelectAdjacent,
  onRemoveAsset,
  onImportFiles,
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);

  if (assets.length === 0) return null;

  const activeIdx = Math.max(0, activeAsset ? assets.findIndex((a) => a.id === activeAsset.id) : 0);
  const current = activeAsset ?? assets[activeIdx] ?? null;

  return (
    <div
      data-testid="workspace-asset-pill"
      className="flex shrink-0 items-center gap-0.5 rounded-lg border border-line bg-sidebar/75 p-0.5"
    >
      <button
        type="button"
        disabled={assets.length <= 1 || !onSelectAdjacent}
        onClick={() => onSelectAdjacent?.(-1)}
        className="upm-icon-btn h-6 w-5 shrink-0 disabled:opacity-35"
        title="上一张图片 ([)"
        aria-label="上一张图片"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
      </button>

      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="展开队列速切"
        aria-expanded={open}
        title={current ? `${current.name}（点击展开队列速切）` : '展开队列速切'}
        className={cn(
          'flex h-6 items-center gap-1.5 rounded-md px-1.5 transition hover:bg-surface-hover',
          open && 'bg-surface-hover'
        )}
      >
        <span className="upm-checkerboard-sm relative h-[18px] w-[18px] shrink-0 overflow-hidden rounded-[4px] border border-line/80">
          {current?.originalUrl ? (
            <img
              src={current.output?.thumbUrl || current.thumbUrl || current.output?.blobUrl || current.originalUrl}
              alt=""
              decoding="async"
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-[8px] font-bold uppercase text-ink-subtle">
              {current?.format.slice(0, 2) ?? 'IM'}
            </span>
          )}
        </span>
        <span className="font-mono text-2xs font-medium tabular-nums text-ink">
          {activeIdx + 1}/{assets.length}
        </span>
        {current?.output && (
          <span
            aria-label="已处理"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-success"
          />
        )}
      </button>

      <button
        type="button"
        disabled={assets.length <= 1 || !onSelectAdjacent}
        onClick={() => onSelectAdjacent?.(1)}
        className="upm-icon-btn h-6 w-5 shrink-0 disabled:opacity-35"
        title="下一张图片 (])"
        aria-label="下一张图片"
      >
        <ChevronRight className="h-3.5 w-3.5" />
      </button>

      <MoteAnchoredSurface
        open={open}
        anchor={triggerRef.current}
        ignoreOutsideRefs={[triggerRef]}
        onClose={() => setOpen(false)}
        side="bottom"
        align="end"
        sideOffset={6}
        role="dialog"
        ariaLabel="图片队列速切浮层"
        className="nm-animate-menu w-[264px] rounded-xl border border-line bg-surface p-2 shadow-popover"
      >
        <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
          <span className="text-2xs font-semibold text-ink">当前队列 ({assets.length})</span>
          {onImportFiles && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onImportFiles();
              }}
              className="inline-flex items-center gap-0.5 rounded-md border border-line bg-sidebar px-1.5 py-0.5 text-3xs font-medium text-ink-muted transition hover:border-accent/50 hover:text-ink"
            >
              <Plus className="h-3 w-3" />
              导入图片
            </button>
          )}
        </div>
        <div className="max-h-[260px] space-y-0.5 overflow-y-auto pr-0.5">
          {assets.map((asset) => (
            <QuickSwitcherAssetRow
              key={asset.id}
              asset={asset}
              isCurrent={asset.id === current?.id}
              onSelect={() => {
                onSelectAsset?.(asset.id);
                setOpen(false);
              }}
              onRemove={onRemoveAsset ? () => onRemoveAsset(asset.id) : undefined}
            />
          ))}
        </div>
      </MoteAnchoredSurface>
    </div>
  );
};

export interface InspectorToggleButtonProps {
  collapsed: boolean;
  onToggle: () => void;
  className?: string;
}

export const InspectorToggleButton: React.FC<InspectorToggleButtonProps> = ({
  collapsed,
  onToggle,
  className,
}) => (
  <button
    type="button"
    onClick={onToggle}
    aria-label={collapsed ? '展开参数面板' : '收起参数面板'}
    aria-expanded={!collapsed}
    title="收起/展开参数面板 (Ctrl+I)"
    className={cn(
      'upm-icon-btn h-7 w-7 shrink-0 border border-line/80 bg-sidebar/60',
      !collapsed && 'text-ink',
      className
    )}
  >
    {collapsed ? (
      <PanelRightOpen className="h-4 w-4" strokeWidth={1.85} />
    ) : (
      <PanelRightClose className="h-4 w-4" strokeWidth={1.85} />
    )}
  </button>
);
