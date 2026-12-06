import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow,
  CheckSquare,
  ImagePlus,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import type { ImageAsset, QueueFilter } from '../../../business';
import type { QueueSortBy } from '../../store/usePictureStore';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { cn } from '../../../shared/utils';
import { QueueItemContextMenu, type QueueContextMenuState } from './QueueItemContextMenu';
import { QueueItemRow } from './QueueItemRow';

export const QUEUE_DND_MIME = 'application/x-upm-queue-asset';
const CLEAR_CONFIRM_RESET_MS = 3000;

export interface SidebarImageQueueProps {
  compact?: boolean;
  assets: ImageAsset[];
  activeAssetId: string | null;
  selectedAssetIds: string[];
  queueFilter: QueueFilter;
  onChangeQueueFilter: (filter: QueueFilter) => void;
  onImportFiles: () => void;
  onSelectAsset: (id: string) => void;
  onToggleSelect: (id: string) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onRemoveAsset: (id: string) => void;
  onRemoveSelected: () => void;
  onClearAllOutputs: () => void;
  onClearQueue: () => void;
  onSortQueue: (by: QueueSortBy) => void;
  onReorderAssets: (draggedId: string, targetId: string, position: 'before' | 'after') => void;
  onCopyAssetResult: (asset: ImageAsset) => void;
  onCopyAssetOriginal: (asset: ImageAsset) => void;
  onSaveAsset: (asset: ImageAsset) => void;
  onSearchSimilarAsset?: (asset: ImageAsset) => void;
  onPromoteAssetOutput: (asset: ImageAsset) => void;
  onClearAssetOutput: (id: string) => void;
  onRestorePristineSource: (id: string) => void;
  onPinToFileTray?: (asset: ImageAsset) => void;
  onRelayToDocPdf?: (asset: ImageAsset) => void;
  onRelayToDocOcr?: (asset: ImageAsset) => void;
  onShowInFolder?: (asset: ImageAsset) => void;
  onQueueDragStateChange?: (assetId: string | null) => void;
}

interface QueueDropTarget {
  id: string;
  position: 'before' | 'after';
}

const FILTER_OPTIONS: ReadonlyArray<{
  value: QueueFilter;
  label: string;
  compactLabel: string;
}> = [
  { value: 'all', label: '全部', compactLabel: '全' },
  { value: 'processed', label: '已处理', compactLabel: '已' },
  { value: 'pending', label: '待处理', compactLabel: '待' },
];

const QueueOverflowMenu: React.FC<{
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  assetCount: number;
  selectedCount: number;
  processedCount: number;
  allSelected: boolean;
  onClose: () => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onRemoveSelected: () => void;
  onClearAllOutputs: () => void;
  onSortQueue: (by: QueueSortBy) => void;
  onClearQueue: () => void;
}> = (p) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetConfirm = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setConfirmClear(false);
  };

  useEffect(() => {
    if (!p.open) resetConfirm();
    return resetConfirm;
  }, [p.open]);

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setConfirmClear(false);
      }, CLEAR_CONFIRM_RESET_MS);
      return;
    }
    resetConfirm();
    p.onClose();
    p.onClearQueue();
  };

  return (
    <MoteAnchoredSurface
      open={p.open}
      anchor={p.anchorRef.current}
      ignoreOutsideRefs={[p.anchorRef]}
      onClose={p.onClose}
      side="bottom"
      align="end"
      sideOffset={6}
      collisionPadding={6}
      role="menu"
      ariaLabel="队列操作菜单"
      className="nm-animate-menu w-[180px] rounded-xl border border-line bg-surface p-1.5 shadow-popover"
    >
      <button
        type="button"
        role="menuitem"
        disabled={p.assetCount === 0}
        onClick={() => {
          p.onClose();
          if (p.allSelected) p.onClearSelection();
          else p.onSelectAll();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover disabled:opacity-45"
      >
        {p.allSelected ? <Square className="h-3.5 w-3.5 text-ink-muted" /> : <CheckSquare className="h-3.5 w-3.5 text-ink-muted" />}
        <span>{p.allSelected ? '取消全选' : '全选队列'}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={p.selectedCount === 0}
        onClick={() => {
          p.onClose();
          p.onRemoveSelected();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover disabled:opacity-45"
      >
        <Trash2 className="h-3.5 w-3.5 text-ink-muted" />
        <span>移除已选 ({p.selectedCount})</span>
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={p.processedCount === 0}
        onClick={() => {
          p.onClose();
          p.onClearAllOutputs();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover disabled:opacity-45"
      >
        <RotateCcw className="h-3.5 w-3.5 text-ink-muted" />
        <span>重置全部处理结果</span>
      </button>
      <div className="my-1 border-t border-line/75" />
      {(
        [
          { key: 'name', label: '按名称排序' },
          { key: 'size', label: '按体积排序' },
          { key: 'resolution', label: '按分辨率排序' },
        ] as const
      ).map((opt) => (
        <button
          key={opt.key}
          type="button"
          role="menuitem"
          disabled={p.assetCount < 2}
          onClick={() => {
            p.onClose();
            p.onSortQueue(opt.key);
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover disabled:opacity-45"
        >
          <ArrowDownWideNarrow className="h-3.5 w-3.5 text-ink-muted" />
          <span>{opt.label}</span>
        </button>
      ))}
      <div className="my-1 border-t border-line/75" />
      <button
        type="button"
        role="menuitem"
        disabled={p.assetCount === 0}
        onClick={handleClearClick}
        className={cn(
          'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition disabled:opacity-45',
          confirmClear
            ? 'bg-danger font-semibold text-white hover:bg-danger/90'
            : 'text-danger hover:bg-danger/10'
        )}
      >
        <Trash2 className="h-3.5 w-3.5 shrink-0" />
        <span>{confirmClear ? '再次点击确认清空' : '清空队列'}</span>
      </button>
    </MoteAnchoredSurface>
  );
};

const QueueSelectionMicroBar: React.FC<{
  count: number;
  compact?: boolean;
  onRemoveSelected: () => void;
  onClearSelection: () => void;
}> = ({ count, compact, onRemoveSelected, onClearSelection }) => (
  <div
    data-testid="queue-selection-bar"
    className="mx-2 mb-1 flex h-[26px] shrink-0 items-center justify-between gap-1 rounded-lg border border-accent/30 bg-accent-soft/65 px-2 text-[10.5px]"
  >
    <span className="min-w-0 truncate font-semibold text-accent-ink tabular-nums">
      已选 {count} 张
    </span>
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={onRemoveSelected}
        className="whitespace-nowrap rounded px-1.5 py-[1px] font-medium text-danger transition hover:bg-danger/15"
      >
        移出
      </button>
      <button
        type="button"
        onClick={onClearSelection}
        className="whitespace-nowrap rounded px-1 py-[1px] font-medium text-ink-muted transition hover:bg-surface/80 hover:text-ink"
      >
        {compact ? '清空' : '清空选区'}
      </button>
    </div>
  </div>
);

const QueueFilterPillBar: React.FC<{
  value: QueueFilter;
  compact?: boolean;
  counts: { all: number; processed: number; pending: number };
  onChange: (filter: QueueFilter) => void;
}> = ({ value, compact, counts, onChange }) => (
  <div
    data-testid="queue-filter-bar"
    role="tablist"
    aria-label="队列状态筛选"
    className="mx-2 mb-1 grid shrink-0 grid-cols-3 gap-0.5 rounded-lg bg-surface-muted/80 p-0.5"
  >
    {FILTER_OPTIONS.map((opt) => {
      const active = value === opt.value;
      const num = opt.value === 'all' ? counts.all : opt.value === 'processed' ? counts.processed : counts.pending;
      return (
        <button
          key={opt.value}
          type="button"
          role="tab"
          aria-selected={active}
          title={`${opt.label} (${num})`}
          aria-label={`${opt.label} (${num})`}
          onClick={() => onChange(opt.value)}
          className={cn(
            'truncate whitespace-nowrap rounded-md px-1 py-0.5 text-[10.5px] font-medium transition',
            active ? 'bg-surface font-semibold text-accent-ink shadow-sm' : 'text-ink-muted hover:text-ink'
          )}
        >
          {compact ? opt.compactLabel : opt.label}
        </button>
      );
    })}
  </div>
);

export const SidebarImageQueue: React.FC<SidebarImageQueueProps> = (p) => {
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<QueueDropTarget | null>(null);
  const [ctxMenu, setCtxMenu] = useState<QueueContextMenuState | null>(null);

  const processedCount = useMemo(() => p.assets.filter((a) => Boolean(a.output)).length, [p.assets]);
  const pendingCount = p.assets.length - processedCount;
  const showFilterBar =
    p.queueFilter !== 'all' || (p.assets.length >= 4 && processedCount > 0 && pendingCount > 0);
  const visibleAssets = useMemo(() => {
    if (p.queueFilter === 'processed') return p.assets.filter((a) => Boolean(a.output));
    if (p.queueFilter === 'pending') return p.assets.filter((a) => !a.output);
    if (p.queueFilter === 'error') return p.assets.filter((a) => a.status === 'error');
    return p.assets;
  }, [p.assets, p.queueFilter]);

  const allSelected = p.assets.length > 0 && p.selectedAssetIds.length === p.assets.length;
  const hasAnySelection = p.selectedAssetIds.length > 0;
  const ctxAsset = useMemo(
    () => (ctxMenu ? p.assets.find((a) => a.id === ctxMenu.assetId) ?? null : null),
    [ctxMenu, p.assets]
  );

  const resetDrag = () => {
    draggingIdRef.current = null;
    setDraggingId(null);
    setDropTarget(null);
    p.onQueueDragStateChange?.(null);
  };

  const handleMoveRowStep = (assetId: string, delta: -1 | 1) => {
    const idx = visibleAssets.findIndex((a) => a.id === assetId);
    const target = visibleAssets[idx + delta];
    if (!target) return;
    p.onReorderAssets(assetId, target.id, delta < 0 ? 'before' : 'after');
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-queue-item="${assetId}"]`)?.focus();
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col border-t border-line/85">
      <div className={cn('flex shrink-0 items-center justify-between gap-1.5 pb-1 pt-2.5', p.compact ? 'px-2.5' : 'px-3')}>
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[12.5px] font-semibold text-ink">图片队列</span>
          <span data-testid="sidebar-queue-count" className="rounded-full bg-surface-muted px-1.5 py-[1px] text-[10.5px] font-medium tabular-nums text-ink-muted">
            {p.assets.length}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={p.onImportFiles} className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-surface-muted text-ink-muted transition hover:bg-surface-hover hover:text-ink active:scale-95" title="添加图片到队列" aria-label="添加图片到队列">
            <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
          <button
            ref={moreBtnRef}
            type="button"
            onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v); }}
            className={cn('flex h-[22px] w-[22px] items-center justify-center rounded-md text-ink-muted transition hover:bg-surface-hover hover:text-ink active:scale-95', menuOpen && 'bg-surface-hover text-ink')}
            title="队列操作菜单"
            aria-label="队列操作菜单"
            aria-expanded={menuOpen}
          >
            <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      </div>

      {hasAnySelection && (
        <QueueSelectionMicroBar
          count={p.selectedAssetIds.length}
          compact={p.compact}
          onRemoveSelected={p.onRemoveSelected}
          onClearSelection={p.onClearSelection}
        />
      )}

      {showFilterBar && (
        <QueueFilterPillBar
          value={p.queueFilter}
          compact={p.compact}
          counts={{ all: p.assets.length, processed: processedCount, pending: pendingCount }}
          onChange={p.onChangeQueueFilter}
        />
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 pt-0.5">
        {p.assets.length === 0 ? (
          <div className="pt-1.5">
            <button type="button" onClick={p.onImportFiles} title="拖入、点击导入或按 Ctrl+V 粘贴图片" className="group flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong/80 bg-surface/45 px-2.5 py-2.5 text-[11.5px] font-medium text-ink-muted transition hover:border-accent/60 hover:bg-surface-hover/60 hover:text-ink">
              <ImagePlus className="h-3.5 w-3.5 shrink-0 text-ink-subtle transition group-hover:text-accent-ink" strokeWidth={1.85} />
              <span className="truncate">拖入或点击加图</span>
            </button>
          </div>
        ) : visibleAssets.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 rounded-lg border border-dashed border-line px-2 py-4 text-center text-3xs text-ink-subtle">
            <span>当前筛选下暂无图片</span>
            <button type="button" onClick={() => p.onChangeQueueFilter('all')} className="rounded-md bg-surface-muted px-2 py-0.5 font-medium text-ink transition hover:bg-surface-hover">
              查看全部
            </button>
          </div>
        ) : (
          <div className="space-y-0.5">
            {visibleAssets.map((asset) => (
              <QueueItemRow
                key={asset.id}
                asset={asset}
                isActive={asset.id === p.activeAssetId}
                isSelected={p.selectedAssetIds.includes(asset.id)}
                hasAnySelection={hasAnySelection}
                isDragging={draggingId === asset.id}
                dropPosition={dropTarget?.id === asset.id ? dropTarget.position : null}
                onSelect={() => p.onSelectAsset(asset.id)}
                onToggleSelect={() => p.onToggleSelect(asset.id)}
                onRemove={() => p.onRemoveAsset(asset.id)}
                onMoveStep={(delta) => handleMoveRowStep(asset.id, delta)}
                onOpenContextMenu={(x, y) => setCtxMenu({ assetId: asset.id, x, y })}
                onDragStart={(e) => {
                  e.stopPropagation();
                  e.dataTransfer?.setData(QUEUE_DND_MIME, asset.id);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copyMove';
                  draggingIdRef.current = asset.id;
                  setDraggingId(asset.id);
                  p.onQueueDragStateChange?.(asset.id);
                }}
                onDragOver={(e) => {
                  const activeDrag = draggingIdRef.current ?? draggingId;
                  if (!activeDrag || activeDrag === asset.id) return;
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos = rect.height > 0 && e.clientY >= rect.top + rect.height / 2 ? 'after' : 'before';
                  setDropTarget((prev) => (prev?.id === asset.id && prev.position === pos ? prev : { id: asset.id, position: pos }));
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const dragged = e.dataTransfer?.getData(QUEUE_DND_MIME) || draggingIdRef.current || draggingId;
                  const pos = dropTarget?.id === asset.id ? dropTarget.position : 'after';
                  resetDrag();
                  if (dragged && dragged !== asset.id) p.onReorderAssets(dragged, asset.id, pos);
                }}
                onDragEnd={resetDrag}
              />
            ))}
          </div>
        )}
      </div>

      <QueueOverflowMenu
        open={menuOpen}
        anchorRef={moreBtnRef}
        assetCount={p.assets.length}
        selectedCount={p.selectedAssetIds.length}
        processedCount={processedCount}
        allSelected={allSelected}
        onClose={() => setMenuOpen(false)}
        onSelectAll={p.onSelectAll}
        onClearSelection={p.onClearSelection}
        onRemoveSelected={p.onRemoveSelected}
        onClearAllOutputs={p.onClearAllOutputs}
        onSortQueue={p.onSortQueue}
        onClearQueue={p.onClearQueue}
      />

      <QueueItemContextMenu
        asset={ctxAsset}
        position={ctxMenu ? { x: ctxMenu.x, y: ctxMenu.y } : null}
        onClose={() => setCtxMenu(null)}
        onCopyResult={p.onCopyAssetResult}
        onCopyOriginal={p.onCopyAssetOriginal}
        onSaveAsset={p.onSaveAsset}
        onSearchSimilar={p.onSearchSimilarAsset}
        onPromoteOutput={p.onPromoteAssetOutput}
        onClearOutput={p.onClearAssetOutput}
        onRestorePristine={p.onRestorePristineSource}
        onPinToFileTray={p.onPinToFileTray}
        onRelayToDocPdf={p.onRelayToDocPdf}
        onRelayToDocOcr={p.onRelayToDocOcr}
        onShowInFolder={p.onShowInFolder}
        onRemoveAsset={p.onRemoveAsset}
      />
    </div>
  );
};
