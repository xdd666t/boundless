import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_TOOL_NAV_ORDER,
  normalizeNavItemOrder,
  pictureEventBus,
  TOOL_META_MAP,
  type ToolId,
} from '../../../business';
import { usePictureStoreApi, usePictureStoreShallow } from '../../store/usePictureStore';
import { useBackdropDismiss } from '@boundless/workshop-sdk';
import { DEFAULT_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH } from '../../../shared/appearance';
import { cn } from '../../../shared/utils';
import { SidebarBrandHeader } from './SidebarBrandHeader';
import { SidebarFooterDock } from './SidebarFooterDock';
import { SidebarImageQueue } from './SidebarImageQueue';
import { SidebarSearchEntry } from './SidebarSearchEntry';
import { SidebarSubPageView } from './SidebarSubPageView';
import { SidebarNavOverflowMenu, SidebarToolNav } from './SidebarToolNav';
import { useOnlineDropToTool } from './useOnlineDropToTool';
import { useSidebarNavDnd } from './useSidebarNavDnd';
import {
  hasVisibleFloatingOverlay,
  useEdgePeek,
  useEscapeCloseDrawer,
  useNarrowViewport,
} from './useSidebarOverlay';
import { useSidebarQueueActions } from './useSidebarQueueActions';
import { useSidebarResize } from './useSidebarResize';

const ULTRA_COMPACT_BRAND_THRESHOLD_PX = 180;
const COMPACT_SIDEBAR_THRESHOLD_PX = 184;
const BRAND_COMPACT_THRESHOLD_PX = 204;

export interface SidebarProps {
  onImportFiles: () => void;
}

const SidebarEdgePeekZone: React.FC<{
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onOpenImmediate: () => void;
}> = ({ onMouseEnter, onMouseLeave, onOpenImmediate }) => (
  <div
    data-testid="sidebar-edge-peek-zone"
    aria-label="左侧边缘唤出侧边栏"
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

const SidebarResizeHandle: React.FC<{
  sidebarWidth: number;
  isResizing: boolean;
  onResizeStart: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeReset: () => void;
}> = ({ sidebarWidth, isResizing, onResizeStart, onResizeReset }) => (
  <div
    role="separator"
    aria-orientation="vertical"
    aria-label="调整侧边栏宽度"
    aria-valuemin={MIN_SIDEBAR_WIDTH}
    aria-valuemax={MAX_SIDEBAR_WIDTH}
    aria-valuenow={sidebarWidth}
    onPointerDown={onResizeStart}
    onDoubleClick={onResizeReset}
    title={`拖拽调整侧边栏宽度，双击重置 ${DEFAULT_SIDEBAR_WIDTH}px`}
    className="group absolute bottom-0 -right-[3px] top-0 z-20 flex w-[6px] cursor-col-resize justify-center"
  >
    <span
      className={cn(
        'h-full w-[2px] transition-colors',
        isResizing ? 'bg-accent' : 'bg-transparent group-hover:bg-accent/55'
      )}
    />
  </div>
);

const SidebarMainPane: React.FC<{
  animateBack: boolean;
  compact: boolean;
  navOpen: boolean;
  isSearchActive: boolean;
  orderedToolIds: ToolId[];
  navMenuOpen: boolean;
  navMoreBtnRef: React.RefObject<HTMLButtonElement | null>;
  draggingQueueAssetId: string | null;
  navDnd: ReturnType<typeof useSidebarNavDnd>;
  onToggleNavMoreMenu: (e: React.MouseEvent) => void;
  onSelectTool: (tool: ToolId) => void;
  onDropAssetToTool: (assetId: string, toolId: ToolId) => void;
  onDropOnlineImageToTool: (payload: Parameters<ReturnType<typeof useOnlineDropToTool>>[0], toolId: ToolId) => void;
  onImportFiles: () => void;
  onQueueDragStateChange: (id: string | null) => void;
}> = (p) => {
  const pictureStore = usePictureStoreApi();
  const { activeTool, assets, activeAssetId, selectedAssetIds, queueFilter } =
    usePictureStoreShallow((s) => ({
      activeTool: s.activeTool,
      assets: s.assets,
      activeAssetId: s.activeAssetId,
      selectedAssetIds: s.selectedAssetIds,
      queueFilter: s.queueFilter,
    }));
  const queueActions = useSidebarQueueActions();
  const storeActions = useMemo(() => {
    const get = pictureStore.getState;
    return {
      updateNavCollapsed: (collapsed: boolean) => void get().updatePreferences({ navCollapsed: collapsed }),
      setQueueFilter: (f: Parameters<ReturnType<typeof get>['setQueueFilter']>[0]) => get().setQueueFilter(f),
      selectAsset: (id: string) => get().selectAsset(id),
      toggleAssetSelection: (id: string) => get().toggleAssetSelection(id),
      selectAllAssets: () => get().selectAllAssets(),
      clearAssetSelection: () => get().clearAssetSelection(),
      removeAsset: (id: string) => get().removeAsset(id),
      removeSelected: () => {
        const s = get();
        const count = s.selectedAssetIds.length;
        if (count === 0) return;
        s.removeSelectedAssets();
        s.pushToast(`已移出 ${count} 张已选图片`, 'info');
      },
      clearAllOutputs: () => {
        const s = get();
        s.clearAllOutputs();
        s.pushToast('已重置全部处理结果', 'info');
      },
      clearQueue: () => {
        const s = get();
        s.clearQueue();
        s.pushToast('已清空图片队列', 'info');
      },
      sortAssets: (by: Parameters<ReturnType<typeof get>['sortAssets']>[0]) => get().sortAssets(by),
      reorderAssets: (...args: Parameters<ReturnType<typeof get>['reorderAssets']>) => get().reorderAssets(...args),
    };
  }, [pictureStore]);

  return (
    <div
      key="sidebar-main"
      className={cn(p.animateBack && 'nm-animate-page-back', 'flex min-h-0 flex-1 flex-col')}
    >
      <SidebarToolNav
        compact={p.compact}
        navOpen={p.navOpen}
        activeTool={activeTool}
        isSearchActive={p.isSearchActive}
        orderedToolIds={p.orderedToolIds}
        navMenuOpen={p.navMenuOpen}
        navMoreBtnRef={p.navMoreBtnRef}
        draggingToolId={p.navDnd.draggingToolId}
        draggingQueueAssetId={p.draggingQueueAssetId}
        navReorderDropTarget={p.navDnd.navReorderDropTarget}
        onToggleNavOpen={() => storeActions.updateNavCollapsed(p.navOpen)}
        onToggleNavMoreMenu={p.onToggleNavMoreMenu}
        onSelectTool={p.onSelectTool}
        onDropAssetToTool={p.onDropAssetToTool}
        onDropOnlineImageToTool={p.onDropOnlineImageToTool}
        onNavItemDragStart={p.navDnd.handleNavItemDragStart}
        onNavItemDragOver={p.navDnd.handleNavItemDragOver}
        onNavItemDrop={p.navDnd.handleNavItemDrop}
        onNavItemDragEnd={p.navDnd.handleNavItemDragEnd}
        onNavItemKeyDown={p.navDnd.handleNavItemKeyDown}
        onNavContainerDragOver={p.navDnd.handleNavContainerDragOver}
        onNavContainerDragLeave={p.navDnd.handleNavContainerDragLeave}
        onNavContainerDrop={p.navDnd.handleNavContainerDrop}
      />
      <SidebarImageQueue
        compact={p.compact}
        assets={assets}
        activeAssetId={activeAssetId}
        selectedAssetIds={selectedAssetIds}
        queueFilter={queueFilter}
        onChangeQueueFilter={storeActions.setQueueFilter}
        onImportFiles={p.onImportFiles}
        onSelectAsset={storeActions.selectAsset}
        onToggleSelect={storeActions.toggleAssetSelection}
        onSelectAll={storeActions.selectAllAssets}
        onClearSelection={storeActions.clearAssetSelection}
        onRemoveAsset={storeActions.removeAsset}
        onRemoveSelected={storeActions.removeSelected}
        onClearAllOutputs={storeActions.clearAllOutputs}
        onClearQueue={storeActions.clearQueue}
        onSortQueue={storeActions.sortAssets}
        onReorderAssets={storeActions.reorderAssets}
        onCopyAssetResult={queueActions.onCopyAssetResult}
        onCopyAssetOriginal={queueActions.onCopyAssetOriginal}
        onSaveAsset={queueActions.onSaveAsset}
        onSearchSimilarAsset={queueActions.onSearchSimilarAsset}
        onPromoteAssetOutput={queueActions.onPromoteAssetOutput}
        onClearAssetOutput={queueActions.onClearAssetOutput}
        onRestorePristineSource={queueActions.onRestorePristineSource}
        onPinToFileTray={queueActions.onPinToFileTray}
        onRelayToDocPdf={queueActions.onRelayToDocPdf}
        onRelayToDocOcr={queueActions.onRelayToDocOcr}
        onShowInFolder={queueActions.onShowInFolder}
        onQueueDragStateChange={p.onQueueDragStateChange}
      />
    </div>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({ onImportFiles }) => {
  const pictureStore = usePictureStoreApi();
  const {
    activeView,
    sidebarSubPage,
    narrowDrawerOpen,
    sidebarCollapsed,
    sidebarWidth,
    navCollapsed,
    navItemOrder,
    history,
    recipes,
    colorPresets,
  } = usePictureStoreShallow((s) => ({
    activeView: s.activeView,
    sidebarSubPage: s.sidebarSubPage,
    narrowDrawerOpen: s.narrowDrawerOpen,
    sidebarCollapsed: s.preferences.sidebarCollapsed,
    sidebarWidth: s.preferences.sidebarWidth,
    navCollapsed: s.preferences.navCollapsed,
    navItemOrder: s.preferences.navItemOrder,
    history: s.history,
    recipes: s.recipes,
    colorPresets: s.colorPresets,
  }));
  const store = pictureStore.getState();

  const navMoreBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevSubPageRef = useRef(sidebarSubPage);
  const animateMainBack = prevSubPageRef.current !== 'main' && sidebarSubPage === 'main';
  useEffect(() => {
    prevSubPageRef.current = sidebarSubPage;
  }, [sidebarSubPage]);
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const [draggingQueueAssetId, setDraggingQueueAssetId] = useState<string | null>(null);

  const isNarrow = useNarrowViewport();
  const wideCollapsed = sidebarCollapsed;
  const edgePeek = useEdgePeek(!isNarrow && wideCollapsed);
  const handleDropOnlineImageToTool = useOnlineDropToTool(() => {
    if (!isNarrow && wideCollapsed) edgePeek.closePeek();
  });

  useEscapeCloseDrawer(isNarrow && narrowDrawerOpen, () => store.setNarrowDrawerOpen(false));
  const drawerBackdrop = useBackdropDismiss(
    isNarrow && narrowDrawerOpen,
    () => store.setNarrowDrawerOpen(false)
  );

  const orderedToolIds = useMemo(() => normalizeNavItemOrder(navItemOrder), [navItemOrder]);
  const isCustomNavOrder = useMemo(
    () => orderedToolIds.some((k, i) => k !== DEFAULT_TOOL_NAV_ORDER[i]),
    [orderedToolIds]
  );

  const resize = useSidebarResize(sidebarWidth, (w) => {
    void store.updatePreferences({ sidebarWidth: w });
  });
  const navDnd = useSidebarNavDnd(orderedToolIds, (next) => {
    void store.updatePreferences({ navItemOrder: next });
  });

  if (isNarrow && !narrowDrawerOpen) {
    return null;
  }

  if (!isNarrow && wideCollapsed && !edgePeek.peekOpen) {
    return (
      <SidebarEdgePeekZone
        onMouseEnter={edgePeek.scheduleOpen}
        onMouseLeave={edgePeek.closePeek}
        onOpenImmediate={edgePeek.openImmediately}
      />
    );
  }

  const isOverlayMode = isNarrow || wideCollapsed;
  const compact = resize.sidebarWidth < COMPACT_SIDEBAR_THRESHOLD_PX;
  const brandCompact = resize.sidebarWidth < BRAND_COMPACT_THRESHOLD_PX;
  const brandUltraCompact = resize.sidebarWidth <= ULTRA_COMPACT_BRAND_THRESHOLD_PX;
  const navOpen = !navCollapsed;
  const isSearchActive = activeView === 'search';

  const handleAsideMouseLeave = () => {
    if (isNarrow || !wideCollapsed || !edgePeek.peekOpen) return;
    if (resize.isResizing || navMenuOpen || draggingQueueAssetId) return;
    if (hasVisibleFloatingOverlay(false)) {
      return;
    }
    edgePeek.scheduleClose();
  };

  const handleDropAssetToTool = (assetId: string, toolId: ToolId) => {
    setDraggingQueueAssetId(null);
    store.selectAsset(assetId);
    store.setActiveTool(toolId);
    store.pushToast(`已将图片送入「${TOOL_META_MAP[toolId].label}」工坊`, 'info');
  };

  return (
    <>
      {isNarrow && narrowDrawerOpen && (
        <div
          aria-hidden="true"
          data-testid="sidebar-drawer-backdrop"
          onClick={(e) => drawerBackdrop.trigger(e)}
          className="nm-animate-fade absolute inset-0 z-30 bg-slate-950/30"
        />
      )}

      <aside
        aria-label="主侧边栏"
        data-overlay-mode={isOverlayMode ? 'true' : 'false'}
        style={{ width: resize.sidebarWidth }}
        onMouseEnter={edgePeek.cancelClose}
        onMouseLeave={handleAsideMouseLeave}
        className={cn(
          'relative flex h-full shrink-0 flex-col border-r border-line bg-sidebar select-none',
          isOverlayMode && 'nm-animate-drawer absolute inset-y-0 left-0 z-40 shadow-modal'
        )}
      >
        <SidebarBrandHeader
          compact={brandCompact}
          ultraCompact={brandUltraCompact}
          onImportFiles={onImportFiles}
        />

        <SidebarSearchEntry
          compact={compact}
          active={isSearchActive}
          onClick={() => {
            store.openOnlineSearch();
            if (!isNarrow && wideCollapsed) edgePeek.closePeek();
          }}
        />

        {sidebarSubPage === 'main' ? (
          <SidebarMainPane
            animateBack={animateMainBack}
            compact={compact}
            navOpen={navOpen}
            isSearchActive={isSearchActive}
            orderedToolIds={orderedToolIds}
            navMenuOpen={navMenuOpen}
            navMoreBtnRef={navMoreBtnRef}
            draggingQueueAssetId={draggingQueueAssetId}
            navDnd={navDnd}
            onToggleNavMoreMenu={(e) => {
              e.stopPropagation();
              setNavMenuOpen((prev) => !prev);
            }}
            onSelectTool={(tool) => {
              store.setActiveTool(tool);
              if (!isNarrow && wideCollapsed) edgePeek.closePeek();
            }}
            onDropAssetToTool={handleDropAssetToTool}
            onDropOnlineImageToTool={(payload, toolId) =>
              void handleDropOnlineImageToTool(payload, toolId)
            }
            onImportFiles={onImportFiles}
            onQueueDragStateChange={setDraggingQueueAssetId}
          />
        ) : (
          <SidebarSubPageView
            page={sidebarSubPage}
            history={history}
            recipes={recipes}
            colorPresets={colorPresets}
            onBackMain={() => store.setSidebarSubPage('main')}
            onClearHistory={() => {
              void store.clearHistory();
              store.pushToast('已清空处理历史', 'info');
            }}
            onSelectHistoryEntry={(entry) => {
              store.setActiveTool(entry.toolId);
              if (isNarrow) store.setNarrowDrawerOpen(false);
              else if (wideCollapsed) edgePeek.closePeek();
            }}
            onSelectRecipe={(recipe) => {
              store.setActiveTool('pipeline');
              pictureEventBus.emit('recipe:apply', { recipeId: recipe.id });
              if (isNarrow) store.setNarrowDrawerOpen(false);
              else if (wideCollapsed) edgePeek.closePeek();
            }}
            onSelectColorPreset={(preset) => {
              store.setActiveTool('color');
              pictureEventBus.emit('preset:apply', { presetId: preset.id });
              store.pushToast(`已选择调色预设「${preset.name}」`, 'info');
              if (isNarrow) store.setNarrowDrawerOpen(false);
              else if (wideCollapsed) edgePeek.closePeek();
            }}
          />
        )}

        <SidebarFooterDock />

        <SidebarResizeHandle
          sidebarWidth={resize.sidebarWidth}
          isResizing={resize.isResizing}
          onResizeStart={resize.handleResizeStart}
          onResizeReset={resize.handleResizeReset}
        />

        <SidebarNavOverflowMenu
          open={navMenuOpen}
          historyCount={history.length}
          presetsCount={recipes.length + colorPresets.length}
          isCustomNavOrder={isCustomNavOrder}
          triggerRef={navMoreBtnRef}
          onClose={() => setNavMenuOpen(false)}
          onOpenSubPage={(page) => store.setSidebarSubPage(page)}
          onResetNavOrder={() => {
            void store.updatePreferences({ navItemOrder: [...DEFAULT_TOOL_NAV_ORDER] });
            store.pushToast('已恢复默认工坊排序', 'info');
          }}
        />
      </aside>
    </>
  );
};
