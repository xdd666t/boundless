import React, { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  GripVertical,
  LayoutGrid,
  MoreHorizontal,
  RotateCcw,
  Search,
} from "lucide-react";
import { getToolById, type ToolId } from "../../office/business";
import { MoteAnchoredSurface } from "@boundless/workshop-sdk";
import { CategoryIconGlyph } from "../../office/shared/ui";
import { cn } from "../../office/shared/utils";
import {
  DOC_SIDEBAR_SPACES,
  type DocSidebarSpaceKey,
} from "./docSidebarConstants";
import type { DocNavDropTarget } from "./useDocSidebarNavDnd";

function isExternalFileDrag(e: React.DragEvent): boolean {
  return Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files"));
}

export interface DocSidebarToolNavProps {
  compact?: boolean;
  navOpen: boolean;
  activeSpace: DocSidebarSpaceKey;
  activeToolId: ToolId;
  visibleToolIds: readonly ToolId[];
  keptToolIds: readonly ToolId[];
  toolQueueCounts: Partial<Record<ToolId, number>>;
  navMenuOpen: boolean;
  navMoreBtnRef: React.RefObject<HTMLButtonElement | null>;
  draggingToolId: ToolId | null;
  navReorderDropTarget: DocNavDropTarget | null;
  onChangeSpace: (space: DocSidebarSpaceKey) => void;
  onToggleNavOpen: () => void;
  onToggleNavMoreMenu: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onSelectTool: (toolId: ToolId) => void;
  onDropFilesToTool: (files: readonly File[], toolId: ToolId) => void;
  onNavItemDragStart: (e: React.DragEvent<HTMLButtonElement>, key: ToolId) => void;
  onNavItemDragOver: (e: React.DragEvent<HTMLButtonElement>, key: ToolId) => void;
  onNavItemDrop: (e: React.DragEvent<HTMLButtonElement>, key: ToolId) => void;
  onNavItemDragEnd: () => void;
  onNavItemKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>, key: ToolId) => void;
  onNavContainerDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
  onNavContainerDragLeave: (e: React.DragEvent<HTMLDivElement>) => void;
  onNavContainerDrop: (e: React.DragEvent<HTMLDivElement>) => void;
}

export const DocSidebarToolNav: React.FC<DocSidebarToolNavProps> = (p) => {
  const [fileDropToolId, setFileDropToolId] = useState<ToolId | null>(null);

  useEffect(() => {
    const clearDrop = () => setFileDropToolId(null);
    window.addEventListener("drop", clearDrop);
    window.addEventListener("dragend", clearDrop);
    return () => {
      window.removeEventListener("drop", clearDrop);
      window.removeEventListener("dragend", clearDrop);
    };
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-line/75 px-2 py-1.5">
        <div
          data-testid="doc-sidebar-space-filter"
          role="tablist"
          aria-label="文档工坊分类"
          className="grid grid-cols-4 gap-0.5 rounded-lg bg-surface-muted/80 p-0.5"
        >
          {DOC_SIDEBAR_SPACES.map((space) => {
            const active = p.activeSpace === space.key;
            return (
              <button
                key={space.key}
                type="button"
                role="tab"
                data-testid={`doc-sidebar-space-${space.key}`}
                aria-selected={active}
                title={space.title}
                onClick={() => p.onChangeSpace(space.key)}
                className={cn(
                  "cursor-pointer truncate whitespace-nowrap rounded-md px-1 py-1 text-[11px] font-medium transition",
                  active
                    ? "bg-surface font-semibold text-accent-ink shadow-sm"
                    : "text-ink-muted hover:text-ink",
                )}
              >
                {p.compact ? space.compactLabel : space.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col px-2 py-[5px]">
        <div className="flex h-[28px] shrink-0 items-center justify-between gap-1">
          <button
            type="button"
            onClick={p.onToggleNavOpen}
            aria-expanded={p.navOpen}
            className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-[8px] pl-1 pr-1 text-[12.5px] font-semibold text-ink transition hover:bg-surface-hover/65"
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
            data-testid="doc-sidebar-nav-more"
            onClick={p.onToggleNavMoreMenu}
            className={cn(
              "flex h-[22px] w-[22px] shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted transition hover:bg-surface-hover hover:text-ink active:scale-95",
              p.navMenuOpen && "bg-surface-hover text-ink",
            )}
            title="工作台更多操作"
            aria-label="更多工作台操作"
            aria-expanded={p.navMenuOpen}
          >
            <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        {p.navOpen && (
          <div
            aria-label="文档工坊导航"
            onDragOver={p.onNavContainerDragOver}
            onDragLeave={(e) => {
              p.onNavContainerDragLeave(e);
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setFileDropToolId(null);
              }
            }}
            onDrop={p.onNavContainerDrop}
            className="om-scroll-stable mt-0.5 min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-0.5"
          >
            {p.visibleToolIds.map((toolId) => {
              const tool = getToolById(toolId);
              const isActive = p.activeToolId === toolId;
              const isDragging = p.draggingToolId === toolId;
              const isFileDrop = fileDropToolId === toolId;
              const queueCount = p.toolQueueCounts[toolId] ?? 0;
              const dropPosition =
                p.navReorderDropTarget?.key === toolId ? p.navReorderDropTarget.position : null;

              return (
                <button
                  key={toolId}
                  type="button"
                  draggable
                  data-testid={`doc-sidebar-tool-${toolId}`}
                  data-nav-item={toolId}
                  data-file-drop-active={isFileDrop ? "true" : undefined}
                  onClick={() => p.onSelectTool(toolId)}
                  onDragStart={(e) => p.onNavItemDragStart(e, toolId)}
                  onDragOver={(e) => {
                    if (isExternalFileDrag(e)) {
                      e.preventDefault();
                      e.stopPropagation();
                      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
                      if (fileDropToolId !== toolId) setFileDropToolId(toolId);
                      return;
                    }
                    p.onNavItemDragOver(e, toolId);
                  }}
                  onDragLeave={(e) => {
                    if (
                      !e.currentTarget.contains(e.relatedTarget as Node | null) &&
                      fileDropToolId === toolId
                    ) {
                      setFileDropToolId(null);
                    }
                  }}
                  onDrop={(e) => {
                    if (isExternalFileDrag(e)) {
                      e.preventDefault();
                      e.stopPropagation();
                      setFileDropToolId(null);
                      const dropped = Array.from(e.dataTransfer?.files ?? []);
                      if (dropped.length > 0) p.onDropFilesToTool(dropped, toolId);
                      return;
                    }
                    p.onNavItemDrop(e, toolId);
                  }}
                  onDragEnd={p.onNavItemDragEnd}
                  onKeyDown={(e) => p.onNavItemKeyDown(e, toolId)}
                  aria-current={isActive ? "page" : undefined}
                  title={`${tool.name}（拖动或 Alt+↑/↓ 调整排序，可直接拖入文件）`}
                  className={cn(
                    "group relative flex h-[30px] w-full cursor-pointer items-center gap-2 rounded-[8px] pl-2 pr-1.5 text-[13px] transition-colors",
                    isFileDrop
                      ? "bg-accent-soft font-semibold text-accent-ink ring-1 ring-accent"
                      : isActive
                        ? "bg-accent-soft font-semibold text-accent-ink"
                        : "text-ink/90 hover:bg-surface-hover/85 hover:text-ink",
                    isDragging && "opacity-45",
                  )}
                >
                  {dropPosition === "before" && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-2 -top-[1px] z-20 h-[2px] rounded-full bg-accent"
                    />
                  )}
                  {dropPosition === "after" && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-2 -bottom-[1px] z-20 h-[2px] rounded-full bg-accent"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute left-0 flex items-center justify-center transition-opacity",
                      isDragging
                        ? "text-accent-ink opacity-85"
                        : "text-ink-subtle/70 opacity-0 group-hover:opacity-90",
                    )}
                  >
                    <GripVertical className="h-3 w-2.5" strokeWidth={1.8} />
                  </span>
                  <span
                    className={cn(
                      "shrink-0 transition-colors",
                      isActive || isFileDrop ? "text-accent-ink" : "text-ink-muted group-hover:text-ink",
                    )}
                  >
                    <CategoryIconGlyph icon={tool.icon} className="h-[15px] w-[15px]" />
                  </span>
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate text-left",
                      isActive ? "font-semibold" : "font-normal",
                    )}
                  >
                    {tool.shortName}
                  </span>
                  {isFileDrop ? (
                    <span className="shrink-0 rounded bg-accent px-1 py-[0.5px] text-[9.5px] font-semibold text-accent-contrast">
                      送入
                    </span>
                  ) : queueCount > 0 ? (
                    <span className="shrink-0 rounded-full bg-accent/15 px-1.5 py-[0.5px] font-mono text-[10px] font-semibold tabular-nums text-accent-ink">
                      {queueCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export interface DocSidebarNavOverflowMenuProps {
  open: boolean;
  isCustomNavOrder: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onOpenCatalog: () => void;
  onOpenCommandPalette: () => void;
  onResetNavOrder: () => void;
}

export const DocSidebarNavOverflowMenu: React.FC<DocSidebarNavOverflowMenuProps> = ({
  open,
  isCustomNavOrder,
  triggerRef,
  onClose,
  onOpenCatalog,
  onOpenCommandPalette,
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
    ariaLabel="工作台导航菜单"
    className="om-animate-menu w-[184px] rounded-xl border border-line bg-surface p-1.5 shadow-popover"
  >
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        onClose();
        onOpenCatalog();
      }}
      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
    >
      <LayoutGrid className="h-[14px] w-[14px] shrink-0 text-ink-muted" strokeWidth={1.8} />
      <span className="flex-1 truncate font-medium">全部工坊全景</span>
      <span className="text-[11px] tabular-nums text-ink-subtle">15</span>
    </button>
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        onClose();
        onOpenCommandPalette();
      }}
      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
    >
      <Search className="h-[14px] w-[14px] shrink-0 text-ink-muted" strokeWidth={1.8} />
      <span className="flex-1 truncate font-medium">拼音快搜工坊</span>
      <kbd className="rounded border border-line bg-sidebar px-1 font-mono text-[10px] text-ink-subtle">
        Ctrl+K
      </kbd>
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
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink-muted transition hover:bg-surface-hover hover:text-ink"
        >
          <RotateCcw className="h-[13.5px] w-[13.5px] shrink-0" strokeWidth={1.8} />
          <span className="flex-1 truncate font-medium">恢复默认排序</span>
        </button>
      </>
    )}
  </MoteAnchoredSurface>
);
