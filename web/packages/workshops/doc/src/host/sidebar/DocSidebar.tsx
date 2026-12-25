import React, { useMemo, useRef, useState } from "react";
import type { DocEngineAvailability, ToolId } from "../../office/business";
import { useThrottledCallback } from "../../office/shared/hooks";
import { cn } from "../../office/shared/utils";
import {
  BRAND_COMPACT_THRESHOLD_PX,
  COMPACT_SIDEBAR_THRESHOLD_PX,
  DEFAULT_DOC_SIDEBAR_WIDTH,
  filterDocToolIdsBySpace,
  MAX_DOC_SIDEBAR_WIDTH,
  MIN_DOC_SIDEBAR_WIDTH,
  ULTRA_COMPACT_BRAND_THRESHOLD_PX,
  type DocSidebarSpaceKey,
} from "./docSidebarConstants";
import { DocSidebarBrandHeader } from "./DocSidebarBrandHeader";
import { DocSidebarFooterDock } from "./DocSidebarFooterDock";
import { DocSidebarNavOverflowMenu, DocSidebarToolNav } from "./DocSidebarToolNav";
import { useDocSidebarNavDnd } from "./useDocSidebarNavDnd";
import {
  hasVisibleDocFloatingOverlay,
  useDocEdgePeek,
  useDocEscapeCloseDrawer,
  useDocSidebarWidthResize,
} from "./useDocSidebarOverlay";

export interface DocSidebarProps {
  isNarrow: boolean;
  narrowDrawerOpen: boolean;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  activeSpace: DocSidebarSpaceKey;
  navCollapsed: boolean;
  activeToolId: ToolId;
  orderedToolIds: readonly ToolId[];
  isCustomNavOrder: boolean;
  keptToolIds: readonly ToolId[];
  toolQueueCounts: Partial<Record<ToolId, number>>;
  availability: Readonly<DocEngineAvailability>;
  onCloseNarrowDrawer: () => void;
  onCommitWidth: (width: number) => void;
  onChangeSpace: (space: DocSidebarSpaceKey) => void;
  onToggleNavOpen: () => void;
  onSelectTool: (toolId: ToolId) => void;
  onUpdateNavOrder: (nextOrder: ToolId[]) => void;
  onResetNavOrder: () => void;
  onImportFiles: () => void;
  onDropFilesToTool: (files: readonly File[], toolId: ToolId) => void;
  onOpenCatalog: () => void;
  onOpenCommandPalette: () => void;
  onOpenEngines: () => void;
  canOpenSettings?: boolean;
  onOpenSettings: () => void;
}

const DocSidebarEdgePeekZone: React.FC<{
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onOpenImmediate: () => void;
}> = ({ onMouseEnter, onMouseLeave, onOpenImmediate }) => (
  <div
    data-testid="doc-sidebar-edge-peek-zone"
    aria-label="左侧边缘唤出文档侧栏"
    onMouseEnter={onMouseEnter}
    onMouseLeave={onMouseLeave}
    onDragEnter={onOpenImmediate}
    onDragOver={(e) => {
      e.preventDefault();
      onOpenImmediate();
    }}
    className="group absolute bottom-0 left-0 top-[50px] z-30 flex w-2.5 items-center"
  >
    <span
      aria-hidden="true"
      className="h-24 w-[3px] rounded-r-full bg-accent/0 transition-all duration-200 group-hover:bg-accent/55"
    />
  </div>
);

const DocSidebarResizeHandle: React.FC<{
  sidebarWidth: number;
  isResizing: boolean;
  onResizeStart: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeReset: () => void;
}> = ({ sidebarWidth, isResizing, onResizeStart, onResizeReset }) => (
  <div
    role="separator"
    aria-orientation="vertical"
    aria-label="调整文档侧栏宽度"
    aria-valuemin={MIN_DOC_SIDEBAR_WIDTH}
    aria-valuemax={MAX_DOC_SIDEBAR_WIDTH}
    aria-valuenow={sidebarWidth}
    onPointerDown={onResizeStart}
    onDoubleClick={onResizeReset}
    title={`拖拽调整侧栏宽度，双击重置 ${DEFAULT_DOC_SIDEBAR_WIDTH}px`}
    className="group absolute bottom-0 right-0 top-0 z-20 flex w-[6px] cursor-col-resize justify-end"
  >
    <span
      className={cn(
        "h-full w-[2px] transition-colors",
        isResizing ? "bg-accent" : "bg-transparent group-hover:bg-accent/55",
      )}
    />
  </div>
);

export const DocSidebar: React.FC<DocSidebarProps> = (p) => {
  const navMoreBtnRef = useRef<HTMLButtonElement | null>(null);
  const [navMenuOpen, setNavMenuOpen] = useState(false);

  const edgePeek = useDocEdgePeek(!p.isNarrow && p.sidebarCollapsed);
  const backdropClose = useThrottledCallback(() => {
    if (p.isNarrow && p.narrowDrawerOpen) p.onCloseNarrowDrawer();
  });
  useDocEscapeCloseDrawer(p.isNarrow && p.narrowDrawerOpen, p.onCloseNarrowDrawer);

  const visibleToolIds = useMemo(
    () => filterDocToolIdsBySpace(p.orderedToolIds, p.activeSpace),
    [p.orderedToolIds, p.activeSpace],
  );

  const resize = useDocSidebarWidthResize(p.sidebarWidth, p.onCommitWidth);
  const navDnd = useDocSidebarNavDnd(p.orderedToolIds, visibleToolIds, p.onUpdateNavOrder);

  if (p.isNarrow && !p.narrowDrawerOpen) {
    return null;
  }

  if (!p.isNarrow && p.sidebarCollapsed && !edgePeek.peekOpen) {
    return (
      <DocSidebarEdgePeekZone
        onMouseEnter={edgePeek.scheduleOpen}
        onMouseLeave={edgePeek.closePeek}
        onOpenImmediate={edgePeek.openImmediately}
      />
    );
  }

  const isOverlayMode = p.isNarrow || p.sidebarCollapsed;
  const compact = resize.width < COMPACT_SIDEBAR_THRESHOLD_PX;
  const brandCompact = resize.width < BRAND_COMPACT_THRESHOLD_PX;
  const brandUltraCompact = resize.width <= ULTRA_COMPACT_BRAND_THRESHOLD_PX;
  const navOpen = !p.navCollapsed;

  const dismissOverlayIfNeeded = () => {
    if (p.isNarrow) p.onCloseNarrowDrawer();
    else if (p.sidebarCollapsed) edgePeek.closePeek();
  };

  const handleAsideMouseLeave = () => {
    if (p.isNarrow || !p.sidebarCollapsed || !edgePeek.peekOpen) return;
    if (resize.isResizing || navMenuOpen || navDnd.draggingToolId) return;
    if (hasVisibleDocFloatingOverlay(false)) return;
    edgePeek.scheduleClose();
  };

  return (
    <>
      {p.isNarrow && p.narrowDrawerOpen && (
        <div
          aria-hidden="true"
          data-testid="doc-sidebar-drawer-backdrop"
          onClick={backdropClose}
          className="om-animate-fade absolute inset-0 z-30 bg-slate-950/30"
        />
      )}

      <aside
        aria-label="文档工坊侧栏"
        data-testid="doc-sidebar"
        data-overlay-mode={isOverlayMode ? "true" : "false"}
        style={{ width: resize.width }}
        onMouseEnter={edgePeek.cancelClose}
        onMouseLeave={handleAsideMouseLeave}
        className={cn(
          "relative flex h-full shrink-0 flex-col border-r border-line bg-sidebar select-none",
          isOverlayMode && "om-animate-drawer-left absolute inset-y-0 left-0 z-40 shadow-modal",
        )}
      >
        <DocSidebarBrandHeader
          compact={brandCompact}
          ultraCompact={brandUltraCompact}
          onImportFiles={() => {
            dismissOverlayIfNeeded();
            p.onImportFiles();
          }}
        />

        <DocSidebarToolNav
          compact={compact}
          navOpen={navOpen}
          activeSpace={p.activeSpace}
          activeToolId={p.activeToolId}
          visibleToolIds={visibleToolIds}
          keptToolIds={p.keptToolIds}
          toolQueueCounts={p.toolQueueCounts}
          navMenuOpen={navMenuOpen}
          navMoreBtnRef={navMoreBtnRef}
          draggingToolId={navDnd.draggingToolId}
          navReorderDropTarget={navDnd.navReorderDropTarget}
          onChangeSpace={p.onChangeSpace}
          onToggleNavOpen={p.onToggleNavOpen}
          onToggleNavMoreMenu={(e) => {
            e.stopPropagation();
            setNavMenuOpen((v) => !v);
          }}
          onSelectTool={(toolId) => {
            p.onSelectTool(toolId);
            dismissOverlayIfNeeded();
          }}
          onDropFilesToTool={(files, toolId) => {
            p.onDropFilesToTool(files, toolId);
            dismissOverlayIfNeeded();
          }}
          onNavItemDragStart={navDnd.handleNavItemDragStart}
          onNavItemDragOver={navDnd.handleNavItemDragOver}
          onNavItemDrop={navDnd.handleNavItemDrop}
          onNavItemDragEnd={navDnd.handleNavItemDragEnd}
          onNavItemKeyDown={navDnd.handleNavItemKeyDown}
          onNavContainerDragOver={navDnd.handleNavContainerDragOver}
          onNavContainerDragLeave={navDnd.handleNavContainerDragLeave}
          onNavContainerDrop={navDnd.handleNavContainerDrop}
        />

        <DocSidebarFooterDock
          availability={p.availability}
          isOverlayMode={isOverlayMode}
          onOpenCatalog={() => {
            dismissOverlayIfNeeded();
            p.onOpenCatalog();
          }}
          onOpenCommandPalette={() => {
            dismissOverlayIfNeeded();
            p.onOpenCommandPalette();
          }}
          onOpenEngines={() => {
            dismissOverlayIfNeeded();
            p.onOpenEngines();
          }}
          canOpenSettings={p.canOpenSettings}
          onOpenSettings={() => {
            dismissOverlayIfNeeded();
            p.onOpenSettings();
          }}
        />

        <DocSidebarResizeHandle
          sidebarWidth={resize.width}
          isResizing={resize.isResizing}
          onResizeStart={resize.handleResizeStart}
          onResizeReset={resize.handleResizeReset}
        />

        <DocSidebarNavOverflowMenu
          open={navMenuOpen}
          isCustomNavOrder={p.isCustomNavOrder}
          triggerRef={navMoreBtnRef}
          onClose={() => setNavMenuOpen(false)}
          onOpenCatalog={() => {
            dismissOverlayIfNeeded();
            p.onOpenCatalog();
          }}
          onOpenCommandPalette={() => {
            dismissOverlayIfNeeded();
            p.onOpenCommandPalette();
          }}
          onResetNavOrder={p.onResetNavOrder}
        />
      </aside>
    </>
  );
};
