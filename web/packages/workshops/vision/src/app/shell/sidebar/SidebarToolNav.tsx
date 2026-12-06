import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Clock,
  Crop,
  GripVertical,
  Minimize2,
  MoreHorizontal,
  Repeat,
  RotateCcw,
  Sliders,
  Sparkles,
  Stamp,
  Workflow,
  Wrench,
} from 'lucide-react';
import {
  ONLINE_IMAGE_DND_MIME,
  parseOnlineImageDragPayload,
  TOOL_META_MAP,
  type OnlineImageDragPayload,
  type ToolId,
} from '../../../business';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { cn } from '../../../shared/utils';
import { QUEUE_DND_MIME } from './SidebarImageQueue';
import type { NavDropTarget } from './useSidebarNavDnd';

const TOOL_ICONS: Record<ToolId, React.ReactNode> = {
  compress: <Minimize2 className="h-[15px] w-[15px]" strokeWidth={1.85} />,
  format: <Repeat className="h-[15px] w-[15px]" strokeWidth={1.85} />,
  crop: <Crop className="h-[15px] w-[15px]" strokeWidth={1.85} />,
  color: <Sliders className="h-[15px] w-[15px]" strokeWidth={1.85} />,
  markup: <Stamp className="h-[15px] w-[15px]" strokeWidth={1.85} />,
  toolbox: <Wrench className="h-[15px] w-[15px]" strokeWidth={1.85} />,
  pipeline: <Workflow className="h-[15px] w-[15px]" strokeWidth={1.85} />,
  upscale: <Sparkles className="h-[15px] w-[15px]" strokeWidth={1.85} />,
};

function isQueueAssetDrag(e: React.DragEvent, draggingQueueAssetId: string | null): boolean {
  if (draggingQueueAssetId) return true;
  return Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes(QUEUE_DND_MIME));
}

function isOnlineImageDrag(e: React.DragEvent): boolean {
  return Boolean(
    e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes(ONLINE_IMAGE_DND_MIME)
  );
}

export interface SidebarToolNavProps {
  compact?: boolean;
  navOpen: boolean;
  activeTool: ToolId;
  isSearchActive?: boolean;
  orderedToolIds: ToolId[];
  navMenuOpen: boolean;
  navMoreBtnRef: React.RefObject<HTMLButtonElement | null>;
  draggingToolId: ToolId | null;
  draggingQueueAssetId: string | null;
  navReorderDropTarget: NavDropTarget | null;
  onToggleNavOpen: () => void;
  onToggleNavMoreMenu: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onSelectTool: (tool: ToolId) => void;
  onDropAssetToTool: (assetId: string, tool: ToolId) => void;
  onDropOnlineImageToTool?: (payload: OnlineImageDragPayload, tool: ToolId) => void;
  onNavItemDragStart: (e: React.DragEvent<HTMLButtonElement>, key: ToolId) => void;
  onNavItemDragOver: (e: React.DragEvent<HTMLButtonElement>, key: ToolId) => void;
  onNavItemDrop: (e: React.DragEvent<HTMLButtonElement>, key: ToolId) => void;
  onNavItemDragEnd: () => void;
  onNavItemKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>, key: ToolId) => void;
  onNavContainerDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
  onNavContainerDragLeave: (e: React.DragEvent<HTMLDivElement>) => void;
  onNavContainerDrop: (e: React.DragEvent<HTMLDivElement>) => void;
}

export const SidebarToolNav: React.FC<SidebarToolNavProps> = (p) => {
  const [queueDropToolId, setQueueDropToolId] = useState<ToolId | null>(null);

  useEffect(() => {
    if (!p.draggingQueueAssetId) setQueueDropToolId(null);
  }, [p.draggingQueueAssetId]);

  return (
    <div className="px-2 py-[5px]">
      <div className="flex h-[28px] items-center justify-between gap-1">
        <button
          type="button"
          onClick={p.onToggleNavOpen}
          aria-expanded={p.navOpen}
          className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[8px] pl-1 pr-1 text-[12.5px] font-semibold text-ink transition hover:bg-surface-hover/65"
        >
          {p.navOpen ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" strokeWidth={2} />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" strokeWidth={2} />
          )}
          <span className="truncate">工作台</span>
        </button>

        <button
          ref={p.navMoreBtnRef}
          type="button"
          onClick={p.onToggleNavMoreMenu}
          className={cn(
            'flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md text-ink-muted transition hover:bg-surface-hover hover:text-ink active:scale-95',
            p.navMenuOpen && 'bg-surface-hover text-ink'
          )}
          title="更多视图（历史记录 / 配方与预设）"
          aria-label="更多工作台视图"
          aria-expanded={p.navMenuOpen}
        >
          <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>

      {p.navOpen && (
        <div
          aria-label="工坊导航"
          onDragOver={p.onNavContainerDragOver}
          onDragLeave={(e) => {
            p.onNavContainerDragLeave(e);
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setQueueDropToolId(null);
            }
          }}
          onDrop={p.onNavContainerDrop}
          className="mt-0.5 space-y-0.5"
        >
          {p.orderedToolIds.map((toolId, idx) => {
            const meta = TOOL_META_MAP[toolId];
            const isActive = !p.isSearchActive && p.activeTool === toolId;
            const isDragging = p.draggingToolId === toolId;
            const isQueueDrop = queueDropToolId === toolId;
            const dropPosition =
              p.navReorderDropTarget?.key === toolId ? p.navReorderDropTarget.position : null;
            const shortcutNum = String(idx + 1);

            return (
              <button
                key={toolId}
                type="button"
                draggable
                data-nav-item={toolId}
                data-queue-drop-active={isQueueDrop ? 'true' : undefined}
                onClick={() => p.onSelectTool(toolId)}
                onDragStart={(e) => p.onNavItemDragStart(e, toolId)}
                onDragOver={(e) => {
                  if (isQueueAssetDrag(e, p.draggingQueueAssetId) || isOnlineImageDrag(e)) {
                    e.preventDefault();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                    setQueueDropToolId(toolId);
                    return;
                  }
                  p.onNavItemDragOver(e, toolId);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null) && queueDropToolId === toolId) {
                    setQueueDropToolId(null);
                  }
                }}
                onDrop={(e) => {
                  if (isOnlineImageDrag(e)) {
                    e.preventDefault();
                    e.stopPropagation();
                    setQueueDropToolId(null);
                    const payload = parseOnlineImageDragPayload(
                      e.dataTransfer?.getData(ONLINE_IMAGE_DND_MIME)
                    );
                    if (payload) p.onDropOnlineImageToTool?.(payload, toolId);
                    return;
                  }
                  if (isQueueAssetDrag(e, p.draggingQueueAssetId)) {
                    e.preventDefault();
                    e.stopPropagation();
                    const assetId = e.dataTransfer?.getData(QUEUE_DND_MIME) || p.draggingQueueAssetId;
                    setQueueDropToolId(null);
                    if (assetId) p.onDropAssetToTool(assetId, toolId);
                    return;
                  }
                  p.onNavItemDrop(e, toolId);
                }}
                onDragEnd={p.onNavItemDragEnd}
                onKeyDown={(e) => p.onNavItemKeyDown(e, toolId)}
                aria-current={isActive ? 'page' : undefined}
                title={`${meta.label}（快捷键 ${shortcutNum} · 拖动或 Alt+↑/↓ 调整排序）`}
                className={cn(
                  'group relative flex h-[30px] w-full items-center gap-2 rounded-[8px] pl-2 pr-1.5 text-[13px] transition-colors',
                  isQueueDrop
                    ? 'bg-accent-soft font-semibold text-accent-ink ring-1 ring-accent'
                    : isActive
                      ? 'bg-accent-soft font-semibold text-accent-ink'
                      : 'text-ink/90 hover:bg-surface-hover/85 hover:text-ink',
                  isDragging && 'opacity-45'
                )}
              >
                {dropPosition === 'before' && (
                  <span aria-hidden="true" className="pointer-events-none absolute inset-x-2 -top-[1px] z-20 h-[2px] rounded-full bg-accent" />
                )}
                {dropPosition === 'after' && (
                  <span aria-hidden="true" className="pointer-events-none absolute inset-x-2 -bottom-[1px] z-20 h-[2px] rounded-full bg-accent" />
                )}
                <span
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute left-0 flex items-center justify-center transition-opacity',
                    isDragging ? 'text-accent-ink opacity-85' : 'text-ink-subtle/70 opacity-0 group-hover:opacity-90'
                  )}
                >
                  <GripVertical className="h-3 w-2.5" strokeWidth={1.8} />
                </span>
                <span className={cn('shrink-0 transition-colors', isActive || isQueueDrop ? 'text-accent-ink' : 'text-ink-muted group-hover:text-ink')}>
                  {TOOL_ICONS[toolId]}
                </span>
                <span className={cn('min-w-0 flex-1 truncate text-left', isActive ? 'font-semibold' : 'font-normal')}>
                  {p.compact ? meta.shortLabel : meta.label}
                </span>
                {isQueueDrop ? (
                  <span className="shrink-0 rounded bg-accent px-1 py-[0.5px] text-[9.5px] font-semibold text-accent-contrast">
                    送入
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export interface SidebarNavOverflowMenuProps {
  open: boolean;
  historyCount: number;
  presetsCount: number;
  isCustomNavOrder: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onOpenSubPage: (page: 'history' | 'presets') => void;
  onResetNavOrder: () => void;
}

export const SidebarNavOverflowMenu: React.FC<SidebarNavOverflowMenuProps> = ({
  open,
  historyCount,
  presetsCount,
  isCustomNavOrder,
  triggerRef,
  onClose,
  onOpenSubPage,
  onResetNavOrder,
}) => (
  <MoteAnchoredSurface
    open={open}
    anchor={triggerRef.current}
    ignoreOutsideRefs={[triggerRef]}
    onClose={onClose}
    side="bottom"
    align="end"
    sideOffset={6}
    collisionPadding={6}
    role="menu"
    ariaLabel="更多工作台视图"
    className="nm-animate-menu w-[176px] rounded-xl border border-line bg-surface p-1.5 shadow-popover"
  >
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        onClose();
        onOpenSubPage('history');
      }}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
    >
      <Clock className="h-[14px] w-[14px] shrink-0 text-ink-muted" strokeWidth={1.8} />
      <span className="flex-1 truncate font-medium">最近处理历史</span>
      <span className="text-[11px] tabular-nums text-ink-subtle">{historyCount}</span>
    </button>
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        onClose();
        onOpenSubPage('presets');
      }}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
    >
      <Bookmark className="h-[14px] w-[14px] shrink-0 text-ink-muted" strokeWidth={1.8} />
      <span className="flex-1 truncate font-medium">收藏配方与预设</span>
      <span className="text-[11px] tabular-nums text-ink-subtle">{presetsCount}</span>
    </button>
    {isCustomNavOrder && (
      <>
        <div className="my-1 border-t border-line/75" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onResetNavOrder();
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink-muted transition hover:bg-surface-hover hover:text-ink"
        >
          <RotateCcw className="h-[13.5px] w-[13.5px] shrink-0" strokeWidth={1.8} />
          <span className="flex-1 truncate font-medium">恢复默认排序</span>
        </button>
      </>
    )}
  </MoteAnchoredSurface>
);
