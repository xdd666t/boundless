import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SidebarToggleButton, type ToolId } from '../../../business';
import { useMoteVisionExtras, type OnlineImageBinaryResult } from '../../../shared/platform';
import type { OnlineSearchHostPort } from '../contracts';
import { useOnlineImageActions, type ResolvedOnlineImageMeta } from '../hooks/useOnlineImageActions';
import { useOnlineSearchController } from '../hooks/useOnlineSearchController';
import { useOnlineSearchKeyboard } from '../hooks/useOnlineSearchKeyboard';
import { useReverseImageSearch } from '../hooks/useReverseImageSearch';
import { buildJustifiedRows } from '../services/justifiedLayout';
import {
  computeRangeSelection,
  updateSearchSessionScrollTop,
} from '../services/searchSessionCache';
import type { OnlineImageItem } from '../types';
import { BatchActionFloatingBar } from './BatchActionFloatingBar';
import { ColdStartInspiration } from './ColdStartInspiration';
import { ImageLightboxModal } from './ImageLightboxModal';
import {
  ReverseImageDropOverlay,
  ReverseImageEmptyOrErrorState,
  useReverseImageWorkspaceGestures,
} from './ReverseImageOverlayAndState';
import { ReverseImageSummaryBar } from './ReverseImageSummaryBar';
import {
  SearchImageContextMenu,
  type SearchCardContextMenuState,
} from './SearchImageContextMenu';
import { SearchResultGrid } from './SearchResultGrid';
import { SearchStatusFooter } from './SearchStatusFooter';
import { SearchToolbar } from './SearchToolbar';

export interface OnlineSearchWorkspaceProps {
  port: OnlineSearchHostPort;
}

function enrichOnlineItems(
  items: readonly OnlineImageItem[],
  metaMap: Readonly<Record<string, ResolvedOnlineImageMeta>>
): OnlineImageItem[] {
  return items.map((item) => {
    const resolved = metaMap[item.id];
    if (!resolved) return item;
    const width = resolved.width > 0 ? resolved.width : item.width;
    const height = resolved.height > 0 ? resolved.height : item.height;
    const format = resolved.format || item.format;
    return {
      ...item,
      width,
      height,
      fileSize: resolved.size,
      format,
      isHd: Math.max(width, height) >= 1920,
      aspectRatio: width > 0 && height > 0 ? width / height : item.aspectRatio,
    };
  });
}

function useGridContainerWidth(
  ref: React.RefObject<HTMLDivElement | null>,
  rebindKey: string
): number {
  const [gridWidth, setGridWidth] = useState(760);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.max(320, el.clientWidth - 28);
      setGridWidth((prev) => (Math.abs(prev - next) >= 4 ? next : prev));
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(updateWidth);
    obs.observe(el);
    return () => obs.disconnect();
  }, [ref, rebindKey]);
  return gridWidth;
}

export const OnlineSearchWorkspace: React.FC<OnlineSearchWorkspaceProps> = ({ port }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const swapFileInputRef = useRef<HTMLInputElement | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [lightboxIndex, setLightboxIndex] = useState(-1);
  const [ctxMenu, setCtxMenu] = useState<SearchCardContextMenuState | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const lastSelectedIndexRef = useRef<number | null>(null);

  const extras = useMoteVisionExtras();
  const hasNativeDialogs = Boolean(port.bridge.isUtools || extras?.isDesktopNative);
  const ctrl = useOnlineSearchController(port);
  const reverse = useReverseImageSearch(port, ctrl.sceneFilter, ctrl.aspectFilter);
  const actions = useOnlineImageActions(port);
  const handleSilentClipboardFallback = useCallback(() => {
    if (hasNativeDialogs || typeof port.bridge.readClipboardImage === 'function') {
      void reverse.searchFromClipboard({ silent: true });
    }
  }, [hasNativeDialogs, port.bridge.readClipboardImage, reverse]);

  const gestures = useReverseImageWorkspaceGestures({
    active: reverse.active,
    onImageFile: reverse.searchFromFile,
    onExit: reverse.exitReverseSearch,
    onEmptyPasteClipboardFallback: handleSilentClipboardFallback,
  });

  const gridWidth = useGridContainerWidth(
    gridContainerRef,
    `${ctrl.activeQuery}|${reverse.active}|${reverse.status}`
  );

  useEffect(() => {
    if (reverse.active || port.pendingReverseImageSeed) return;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, [port.searchFocusNonce, reverse.active, port.pendingReverseImageSeed]);

  useEffect(() => {
    setFocusedIndex(-1);
    setLightboxIndex(-1);
    setCtxMenu(null);
    setSelectedIds(new Set());
    lastSelectedIndexRef.current = null;
  }, [ctrl.activeQuery, ctrl.sceneFilter, ctrl.aspectFilter, ctrl.sourceMode, reverse.active]);

  const activeRawItems = reverse.active ? reverse.visibleItems : ctrl.visibleItems;
  const enrichedItems = useMemo(
    () => enrichOnlineItems(activeRawItems, actions.resolvedMetaByItemId),
    [activeRawItems, actions.resolvedMetaByItemId]
  );
  const layout = useMemo(() => buildJustifiedRows(enrichedItems, gridWidth, 164), [enrichedItems, gridWidth]);

  const handleToggleSelect = useCallback(
    (index: number, shiftKey: boolean) => {
      if (!enrichedItems[index]) return;
      const anchor = lastSelectedIndexRef.current;
      lastSelectedIndexRef.current = index;
      const visibleIds = enrichedItems.map((it) => it.id);
      setSelectedIds((prev) =>
        computeRangeSelection({ visibleIds, prevSelected: prev, index, anchor, shiftKey })
      );
    },
    [enrichedItems]
  );

  const selectedItems = useMemo(
    () => enrichedItems.filter((item) => selectedIds.has(item.id)),
    [enrichedItems, selectedIds]
  );

  const handleRunBatch = useCallback(
    async (mode: 'enqueue' | 'collage' | 'pipeline') => {
      const ok = await actions.runBatchAction(selectedItems, mode);
      if (ok) setSelectedIds(new Set());
    },
    [actions, selectedItems]
  );

  const handleSearchSimilarItem = useCallback(
    (item: OnlineImageItem, preloaded?: OnlineImageBinaryResult | null) => {
      setSelectedIds(new Set());
      reverse.searchFromOnlineItem(item, preloaded);
    },
    [reverse]
  );

  const handlePickKeywordFromReverse = useCallback(
    (keyword: string) => {
      reverse.exitReverseSearch();
      ctrl.setInputValue(keyword);
      ctrl.commitNow(keyword);
      requestAnimationFrame(() => inputRef.current?.focus());
    },
    [reverse, ctrl]
  );

  const handleSwapReverseImage = useCallback(() => {
    if (hasNativeDialogs) void reverse.searchFromLocalDialog();
    else swapFileInputRef.current?.click();
  }, [hasNativeDialogs, reverse]);

  const handleResetFilters = useCallback(() => {
    ctrl.setSceneFilter('all');
    ctrl.setAspectFilter('all');
    ctrl.setSourceMode('aggregate');
  }, [ctrl]);

  useOnlineSearchKeyboard({
    visibleItems: enrichedItems,
    layout,
    focusedIndex,
    orderedToolIds: port.orderedToolIds,
    inputRef,
    setFocusedIndex,
    onOpenLightbox: (idx) => setLightboxIndex(idx),
    onEnqueueItem: (item) => void actions.enqueueSingle(item),
    onCopyItem: (item) => void actions.copySingle(item),
    onSearchSimilarItem: handleSearchSimilarItem,
    onSendItemToTool: (item, toolId: ToolId) => void actions.sendSingleToTool(item, toolId),
    onSwitchToolOnly: (toolId: ToolId) => port.onSelectTool?.(toolId),
  });

  const isColdStart = !reverse.active && ctrl.activeQuery.length === 0;
  const allSourcesFailed =
    !reverse.active &&
    !ctrl.loading &&
    ctrl.visibleItems.length === 0 &&
    ctrl.healthList.length > 0 &&
    ctrl.healthList.every((h) => h.status === 'error' || h.status === 'timeout');
  const showReverseEmpty =
    reverse.active && reverse.status !== 'searching' && enrichedItems.length === 0;
  const hasActiveReverseFilter = ctrl.sceneFilter !== 'all' || ctrl.aspectFilter !== 'all';

  return (
    <main
      data-testid="online-search-workspace"
      onDragOver={gestures.handleDragOver}
      onDragLeave={gestures.handleDragLeave}
      onDrop={gestures.handleDrop}
      className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas"
    >
      <input
        ref={swapFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) reverse.searchFromFile(file);
        }}
      />

      <SidebarToggleButton collapsed={port.sidebarCollapsed} onToggle={port.onToggleSidebar} />

      <SearchToolbar
        port={port}
        inputRef={inputRef}
        inputValue={ctrl.inputValue}
        commitSeq={ctrl.commitSeq}
        sceneFilter={ctrl.sceneFilter}
        aspectFilter={ctrl.aspectFilter}
        sourceMode={ctrl.sourceMode}
        suggestions={ctrl.suggestions}
        history={ctrl.history}
        reverseImageActive={reverse.active}
        onInputChange={(val) => {
          if (reverse.active && val.trim()) reverse.exitReverseSearch();
          ctrl.setInputValue(val);
        }}
        onCompositionStart={() => ctrl.setIsComposing(true)}
        onCompositionEnd={(val) => {
          ctrl.setIsComposing(false);
          if (reverse.active && val.trim()) reverse.exitReverseSearch();
          ctrl.setInputValue(val);
        }}
        onCommitSearch={(val) => {
          if (reverse.active && val.trim()) reverse.exitReverseSearch();
          ctrl.commitNow(val);
        }}
        onEnterGridNavigation={() => {
          if (enrichedItems.length > 0) setFocusedIndex(0);
        }}
        onChangeScene={ctrl.setSceneFilter}
        onChangeAspect={ctrl.setAspectFilter}
        onChangeSourceMode={ctrl.setSourceMode}
        onClearHistory={ctrl.handleClearHistory}
        onSearchActiveAsset={
          port.activeAsset ? () => reverse.searchFromAsset(port.activeAsset!) : undefined
        }
        onSearchClipboardImage={() => void reverse.searchFromClipboard()}
        onPickLocalImage={
          hasNativeDialogs ? () => void reverse.searchFromLocalDialog() : undefined
        }
        onSelectLocalImageFile={reverse.searchFromFile}
      />

      {reverse.active && (
        <ReverseImageSummaryBar
          status={reverse.status}
          previewUrl={reverse.previewUrl}
          queryWidth={reverse.querySize.width}
          queryHeight={reverse.querySize.height}
          queryLabel={reverse.queryLabel}
          originalCount={reverse.originalCount}
          similarCount={reverse.similarCount}
          guessKeywords={reverse.guessKeywords}
          webPreviewLimited={reverse.webPreviewLimited}
          onPickKeyword={handlePickKeywordFromReverse}
          onSwapImage={handleSwapReverseImage}
          onExit={reverse.exitReverseSearch}
        />
      )}

      {isColdStart ? (
        <ColdStartInspiration
          activeAsset={port.activeAsset}
          aspectFilter={ctrl.aspectFilter}
          history={ctrl.history}
          onApplyPrompt={ctrl.handleApplyPrompt}
          onMatchQueueAspect={(aspect) => {
            ctrl.setAspectFilter(aspect);
            port.onPushToast('已同步当前队列图片画幅筛选，输入关键词即可开搜', 'info');
            inputRef.current?.focus();
          }}
          onSearchSimilarActiveAsset={
            port.activeAsset ? () => reverse.searchFromAsset(port.activeAsset!) : undefined
          }
        />
      ) : showReverseEmpty ? (
        <ReverseImageEmptyOrErrorState
          status={reverse.status}
          errorMsg={reverse.errorMsg}
          webPreviewLimited={reverse.webPreviewLimited}
          hasActiveFilter={hasActiveReverseFilter && reverse.rawCount > 0}
          onRetry={reverse.retryLastSearch}
          onResetFilters={handleResetFilters}
          onExit={reverse.exitReverseSearch}
        />
      ) : (
        <SearchResultGrid
          layout={layout}
          totalCount={enrichedItems.length}
          loading={reverse.active ? reverse.status === 'searching' : ctrl.loading}
          loadingMore={reverse.active ? false : ctrl.loadingMore}
          hasMore={reverse.active ? false : ctrl.hasMore}
          hideLoadMore={reverse.active}
          transparentMode={ctrl.sceneFilter === 'transparent'}
          selectedIds={selectedIds}
          enqueuedMap={actions.enqueuedMap}
          busyItemIds={actions.busyItemIds}
          focusedIndex={focusedIndex}
          initialScrollTop={reverse.active ? 0 : ctrl.initialScrollTop}
          containerRef={gridContainerRef}
          onScrollTopChange={reverse.active ? () => {} : updateSearchSessionScrollTop}
          onFocusCard={setFocusedIndex}
          onToggleSelect={handleToggleSelect}
          onEnqueue={(item) => void actions.enqueueSingle(item)}
          onSendToTool={(item, toolId) => void actions.sendSingleToTool(item, toolId)}
          onOpenLightbox={setLightboxIndex}
          onSearchSimilar={(item) => handleSearchSimilarItem(item)}
          onOpenContextMenu={(index, x, y) => setCtxMenu({ index, x, y })}
          onMarkBroken={reverse.active ? reverse.markBroken : ctrl.handleMarkBroken}
          onLoadMore={reverse.active ? () => {} : ctrl.handleLoadMore}
          allSourcesFailed={allSourcesFailed}
          onRetrySearch={reverse.active ? reverse.retryLastSearch : ctrl.retrySearch}
          onRetry={reverse.active ? reverse.retryLastSearch : ctrl.retrySearch}
          onResetFilters={handleResetFilters}
        />
      )}

      <SearchStatusFooter
        query={ctrl.activeQuery}
        totalCount={enrichedItems.length}
        loading={reverse.active ? reverse.status === 'searching' : ctrl.loading}
        healthList={ctrl.healthList}
        onRetry={reverse.active ? reverse.retryLastSearch : ctrl.retrySearch}
        reverseState={{
          active: reverse.active,
          status: reverse.status,
          webPreviewLimited: reverse.webPreviewLimited,
        }}
      />

      <BatchActionFloatingBar
        selectedCount={selectedItems.length}
        progress={actions.batchProgress}
        onSearchSimilarSelected={
          selectedItems.length === 1
            ? () => handleSearchSimilarItem(selectedItems[0])
            : undefined
        }
        onBatchEnqueue={() => void handleRunBatch('enqueue')}
        onBatchCollage={() => void handleRunBatch('collage')}
        onBatchPipeline={() => void handleRunBatch('pipeline')}
        onClearSelection={() => setSelectedIds(new Set())}
        onCancelBatch={actions.cancelBatch}
      />

      <ImageLightboxModal
        items={enrichedItems}
        activeIndex={lightboxIndex}
        bridge={port.bridge}
        enqueuedMap={actions.enqueuedMap}
        orderedToolIds={port.orderedToolIds}
        onClose={() => setLightboxIndex(-1)}
        onChangeIndex={setLightboxIndex}
        onResolvedOriginal={actions.recordResolvedMeta}
        onEnqueue={(item, pre) => void actions.enqueueSingle(item, pre)}
        onCopy={(item, pre) => void actions.copySingle(item, pre)}
        onSave={(item, pre) => void actions.saveSingle(item, pre)}
        onSearchSimilar={handleSearchSimilarItem}
        onSendToTool={(item, toolId, subTab, pre) =>
          void actions.sendSingleToTool(item, toolId, subTab, pre)
        }
      />

      <SearchImageContextMenu
        item={ctxMenu ? (enrichedItems[ctxMenu.index] ?? null) : null}
        index={ctxMenu?.index ?? -1}
        position={ctxMenu ? { x: ctxMenu.x, y: ctxMenu.y } : null}
        enqueued={Boolean(ctxMenu && enrichedItems[ctxMenu.index] && actions.enqueuedMap[enrichedItems[ctxMenu.index].id])}
        selected={Boolean(ctxMenu && enrichedItems[ctxMenu.index] && selectedIds.has(enrichedItems[ctxMenu.index].id))}
        reverseActive={reverse.active}
        sourceMode={ctrl.sourceMode}
        orderedToolIds={port.orderedToolIds}
        onClose={() => setCtxMenu(null)}
        onEnqueue={(item) => void actions.enqueueSingle(item)}
        onCopy={(item) => void actions.copySingle(item)}
        onSave={(item) => void actions.saveSingle(item)}
        onSearchSimilar={(item) => handleSearchSimilarItem(item)}
        onOpenLightbox={setLightboxIndex}
        onSendToTool={(item, toolId) => void actions.sendSingleToTool(item, toolId)}
        onToggleSelect={(idx) => handleToggleSelect(idx, false)}
        onFilterByProvider={(provider) => ctrl.setSourceMode(provider)}
        onCopyUrl={(url) => {
          void port.bridge.copyText(url).then(() => port.onPushToast('已复制图片链接', 'success'));
        }}
      />

      {gestures.draggingExternalFile ? <ReverseImageDropOverlay /> : null}
    </main>
  );
};
