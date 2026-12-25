import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckSquare,
  ChevronRight,
  Copy,
  Crop,
  Download,
  Eye,
  Filter,
  Link2,
  Minimize2,
  Plus,
  Repeat,
  ScanSearch,
  Sliders,
  Sparkles,
  Square,
  Stamp,
  Workflow,
  Wrench,
  Zap,
} from 'lucide-react';
import { DEFAULT_TOOL_NAV_ORDER, TOOL_META_MAP, type ToolId } from '../../../business';
import type { OnlineSearchProviderId } from '../../../shared/platform';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { OVERLAY_Z } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import { PROVIDER_LABEL_MAP, type OnlineImageItem, type SearchSourceMode } from '../types';

export interface SearchCardContextMenuState {
  index: number;
  x: number;
  y: number;
}

export interface SearchImageContextMenuProps {
  item: OnlineImageItem | null;
  index: number;
  position: { x: number; y: number } | null;
  enqueued: boolean;
  selected: boolean;
  reverseActive: boolean;
  sourceMode: SearchSourceMode;
  orderedToolIds?: readonly ToolId[];
  onClose: () => void;
  onEnqueue: (item: OnlineImageItem) => void;
  onCopy: (item: OnlineImageItem) => void;
  onSave: (item: OnlineImageItem) => void;
  onSearchSimilar: (item: OnlineImageItem) => void;
  onOpenLightbox: (index: number) => void;
  onSendToTool: (item: OnlineImageItem, toolId: ToolId) => void;
  onToggleSelect: (index: number) => void;
  onFilterByProvider: (provider: OnlineSearchProviderId) => void;
  onCopyUrl: (url: string) => void;
}

const TOOL_ICON_MAP: Record<ToolId, React.ReactNode> = {
  compress: <Minimize2 className="h-3.5 w-3.5 shrink-0" />,
  format: <Repeat className="h-3.5 w-3.5 shrink-0" />,
  crop: <Crop className="h-3.5 w-3.5 shrink-0" />,
  color: <Sliders className="h-3.5 w-3.5 shrink-0" />,
  markup: <Stamp className="h-3.5 w-3.5 shrink-0" />,
  toolbox: <Wrench className="h-3.5 w-3.5 shrink-0" />,
  pipeline: <Workflow className="h-3.5 w-3.5 shrink-0" />,
  upscale: <Sparkles className="h-3.5 w-3.5 shrink-0" />,
};

const ITEM_CLS =
  'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none';

const SUBMENU_WIDTH = 136;
const VIEWPORT_MARGIN = 8;

const WorkshopSubmenuRow: React.FC<{
  orderedToolIds?: readonly ToolId[];
  onPickTool: (toolId: ToolId) => void;
}> = ({ orderedToolIds, onPickTool }) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const subRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [subOpen, setSubOpen] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);
  const tools = orderedToolIds && orderedToolIds.length > 0 ? orderedToolIds : DEFAULT_TOOL_NAV_ORDER;

  const cancelClose = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = setTimeout(() => setSubOpen(false), 160);
  };

  useEffect(() => () => cancelClose(), []);

  useLayoutEffect(() => {
    if (!subOpen || !triggerRef.current) {
      setCoords(null);
      return;
    }
    const triggerRect = triggerRef.current.getBoundingClientRect();
    const menuEl = triggerRef.current.closest('[data-testid="online-image-context-menu"]')?.parentElement;
    const menuRect = menuEl ? menuEl.getBoundingClientRect() : triggerRect;
    const subW = subRef.current?.offsetWidth || SUBMENU_WIDTH;
    const subH = subRef.current?.offsetHeight || tools.length * 30 + 14;
    const preferRight = menuRect.right + 4;
    const left =
      preferRight + subW <= window.innerWidth - VIEWPORT_MARGIN
        ? preferRight
        : Math.max(VIEWPORT_MARGIN, menuRect.left - subW - 4);
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - subH - VIEWPORT_MARGIN);
    const top = Math.max(VIEWPORT_MARGIN, Math.min(triggerRect.top - 6, maxTop));
    setCoords({ left, top });
  }, [subOpen, tools.length]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={subOpen}
        onMouseEnter={() => { cancelClose(); setSubOpen(true); }}
        onMouseLeave={scheduleClose}
        onClick={() => setSubOpen((v) => !v)}
        className={cn(ITEM_CLS, subOpen && 'bg-surface-hover')}
      >
        <Zap className="h-3.5 w-3.5 shrink-0 text-amber-500" />
        <span className="flex-1 truncate">送入工坊处理</span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
      </button>

      {subOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={subRef}
              role="menu"
              aria-label="选择目标图像处理工坊"
              data-search-submenu="true"
              onMouseEnter={cancelClose}
              onMouseLeave={scheduleClose}
              onContextMenu={(e) => e.preventDefault()}
              style={{
                left: coords?.left ?? -9999,
                top: coords?.top ?? -9999,
                visibility: coords ? 'visible' : 'hidden',
              }}
              className={`nm-animate-menu fixed ${OVERLAY_Z.popoverNested} w-[136px] rounded-xl border border-line bg-surface p-1.5 shadow-popover`}
            >
              {tools.map((toolId) => (
                <button
                  key={toolId}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSubOpen(false);
                    onPickTool(toolId);
                  }}
                  className={ITEM_CLS}
                >
                  <span className="text-accent-ink">{TOOL_ICON_MAP[toolId]}</span>
                  <span className="flex-1 truncate">{TOOL_META_MAP[toolId].label}</span>
                </button>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  );
};

export const SearchImageContextMenu: React.FC<SearchImageContextMenuProps> = (p) => {
  const open = Boolean(p.item && p.position);
  const closeRef = useRef(p.onClose);
  closeRef.current = p.onClose;

  useEffect(() => {
    if (!open) return;
    const onScroll = () => closeRef.current();
    const onBlur = () => closeRef.current();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [open]);

  if (!p.item || !p.position) return null;

  const item = p.item;
  const runAndClose = (fn: () => void) => {
    p.onClose();
    fn();
  };
  const showFilterProvider = !p.reverseActive && p.sourceMode !== item.provider;
  const providerLabel = PROVIDER_LABEL_MAP[item.provider] ?? item.provider;

  return (
    <MoteAnchoredSurface
      open={open}
      anchor={p.position}
      onClose={p.onClose}
      side="bottom"
      align="start"
      sideOffset={2}
      collisionPadding={8}
      ignoreOutsideSelector="[data-search-submenu='true']"
      role="menu"
      ariaLabel="搜索图片快捷操作菜单"
      className={cn(OVERLAY_Z.popover, 'w-[208px] rounded-xl border border-line bg-surface p-1.5 shadow-popover')}
    >
      <div
        data-testid="online-image-context-menu"
        onContextMenu={(e) => e.preventDefault()}
      >
        <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onEnqueue(item))} className={ITEM_CLS}>
          {p.enqueued ? (
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : (
            <Plus className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
          )}
          <span className="flex-1 truncate">{p.enqueued ? '已在处理队列' : '加入处理队列'}</span>
          <kbd className="font-mono text-3xs text-ink-subtle">↵</kbd>
        </button>

        <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onCopy(item))} className={ITEM_CLS}>
          <Copy className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span className="flex-1 truncate">复制原图</span>
          <kbd className="font-mono text-3xs text-ink-subtle">⇧↵</kbd>
        </button>

        <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onSave(item))} className={ITEM_CLS}>
          <Download className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span className="flex-1 truncate">另存原图…</span>
        </button>

        <div className="my-1 border-t border-line/75" />

        <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onSearchSimilar(item))} className={ITEM_CLS}>
          <ScanSearch className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
          <span className="flex-1 truncate">以图搜相似 / 找原图</span>
          <kbd className="font-mono text-3xs text-ink-subtle">S</kbd>
        </button>

        <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onOpenLightbox(p.index))} className={ITEM_CLS}>
          <Eye className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span className="flex-1 truncate">高清预览与透明底预览</span>
          <kbd className="font-mono text-3xs text-ink-subtle">Space</kbd>
        </button>

        <div className="my-1 border-t border-line/75" />

        <WorkshopSubmenuRow
          orderedToolIds={p.orderedToolIds}
          onPickTool={(toolId) => runAndClose(() => p.onSendToTool(item, toolId))}
        />

        <div className="my-1 border-t border-line/75" />

        <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onToggleSelect(p.index))} className={ITEM_CLS}>
          {p.selected ? (
            <Square className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          ) : (
            <CheckSquare className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          )}
          <span className="flex-1 truncate">{p.selected ? '取消选中此图' : '选中此图（批量操作）'}</span>
        </button>

        {showFilterProvider && (
          <button
            type="button"
            role="menuitem"
            onClick={() => runAndClose(() => p.onFilterByProvider(item.provider))}
            className={ITEM_CLS}
          >
            <Filter className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <span className="flex-1 truncate">只看「{providerLabel}」图源</span>
          </button>
        )}

        {item.origUrl && (
          <button
            type="button"
            role="menuitem"
            onClick={() => runAndClose(() => p.onCopyUrl(item.origUrl))}
            className={ITEM_CLS}
          >
            <Link2 className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <span className="flex-1 truncate">复制图片链接</span>
          </button>
        )}
      </div>
    </MoteAnchoredSurface>
  );
};
