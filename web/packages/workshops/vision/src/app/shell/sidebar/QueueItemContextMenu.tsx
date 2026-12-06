import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRightCircle,
  Copy,
  FileText,
  FolderOpen,
  History,
  Image as ImageIcon,
  Inbox,
  RotateCcw,
  Save,
  ScanSearch,
  ScanText,
  Trash2,
} from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { OVERLAY_Z } from '../../../shared/ui';

export interface QueueContextMenuState {
  assetId: string;
  x: number;
  y: number;
}

export interface QueueItemContextMenuProps {
  asset: ImageAsset | null;
  position: { x: number; y: number } | null;
  onClose: () => void;
  onCopyResult: (asset: ImageAsset) => void;
  onCopyOriginal: (asset: ImageAsset) => void;
  onSaveAsset: (asset: ImageAsset) => void;
  onSearchSimilar?: (asset: ImageAsset) => void;
  onPromoteOutput: (asset: ImageAsset) => void;
  onClearOutput: (id: string) => void;
  onRestorePristine: (id: string) => void;
  onPinToFileTray?: (asset: ImageAsset) => void;
  onRelayToDocPdf?: (asset: ImageAsset) => void;
  onRelayToDocOcr?: (asset: ImageAsset) => void;
  onShowInFolder?: (asset: ImageAsset) => void;
  onRemoveAsset: (id: string) => void;
}

const VIEWPORT_MARGIN = 8;

function useMenuDismissListeners(
  open: boolean,
  menuRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void
): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      closeRef.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      closeRef.current();
    };
    const onDismiss = () => closeRef.current();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onDismiss);
    window.addEventListener('scroll', onDismiss, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onDismiss);
      window.removeEventListener('scroll', onDismiss, true);
    };
  }, [open, menuRef]);
}

function useClampedMenuPosition(
  position: { x: number; y: number } | null,
  menuRef: React.RefObject<HTMLDivElement | null>
): { left: number; top: number } {
  const [coords, setCoords] = useState({ left: position?.x ?? 0, top: position?.y ?? 0 });

  useLayoutEffect(() => {
    if (!position) return;
    const el = menuRef.current;
    const width = el?.offsetWidth || 196;
    const height = el?.offsetHeight || 220;
    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
    setCoords({
      left: Math.max(VIEWPORT_MARGIN, Math.min(position.x, maxLeft)),
      top: Math.max(VIEWPORT_MARGIN, Math.min(position.y, maxTop)),
    });
  }, [position, menuRef]);

  return coords;
}

const ITEM_CLS =
  'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover';

export const QueueItemContextMenu: React.FC<QueueItemContextMenuProps> = (p) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const open = Boolean(p.asset && p.position);
  useMenuDismissListeners(open, menuRef, p.onClose);
  const coords = useClampedMenuPosition(p.position, menuRef);

  if (!p.asset || !p.position || typeof document === 'undefined') return null;

  const asset = p.asset;
  const hasOutput = Boolean(asset.output);
  const hasPristine = Boolean(asset.pristineOriginal);
  const runAndClose = (fn: () => void) => {
    p.onClose();
    fn();
  };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="图片右键操作菜单"
      data-upm-context-menu="true"
      data-testid="queue-item-context-menu"
      style={{ left: coords.left, top: coords.top }}
      onContextMenu={(e) => e.preventDefault()}
      className={`nm-animate-menu fixed ${OVERLAY_Z.popover} w-[196px] rounded-xl border border-line bg-surface p-1.5 shadow-popover`}
    >
      {hasOutput && (
        <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onCopyResult(asset))} className={ITEM_CLS}>
          <Copy className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
          <span>复制处理结果</span>
        </button>
      )}
      <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onCopyOriginal(asset))} className={ITEM_CLS}>
        <ImageIcon className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
        <span>复制原图</span>
      </button>
      <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onSaveAsset(asset))} className={ITEM_CLS}>
        <Save className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
        <span>{hasOutput ? '另存此图（结果）' : '另存此图（原图）'}</span>
      </button>
      {p.onSearchSimilar && (
        <button
          type="button"
          role="menuitem"
          title="将压缩上传至 Bing 视觉搜索以匹配原图与相似图"
          onClick={() => runAndClose(() => p.onSearchSimilar?.(asset))}
          className={ITEM_CLS}
        >
          <ScanSearch className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
          <span>以图搜相似</span>
        </button>
      )}

      {(hasOutput || hasPristine) && <div className="my-1 border-t border-line/75" />}

      {hasOutput && (
        <>
          <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onPromoteOutput(asset))} className={ITEM_CLS}>
            <ArrowRightCircle className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
            <span>以此结果继续加工</span>
          </button>
          <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onClearOutput(asset.id))} className={ITEM_CLS}>
            <RotateCcw className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <span>还原为未处理原图</span>
          </button>
        </>
      )}

      {hasPristine && (
        <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onRestorePristine(asset.id))} className={ITEM_CLS}>
          <History className="h-3.5 w-3.5 shrink-0 text-warning" />
          <span>恢复最初原图</span>
        </button>
      )}

      {(p.onPinToFileTray || p.onRelayToDocPdf || p.onRelayToDocOcr || (p.onShowInFolder && asset.sourcePath)) && (
        <>
          <div className="my-1 border-t border-line/75" />
          {p.onPinToFileTray && (
            <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onPinToFileTray?.(asset))} className={ITEM_CLS}>
              <Inbox className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
              <span>存入全局暂存箱</span>
            </button>
          )}
          {p.onRelayToDocPdf && (
            <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onRelayToDocPdf?.(asset))} className={ITEM_CLS}>
              <FileText className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
              <span>送往图片转 PDF</span>
            </button>
          )}
          {p.onRelayToDocOcr && (
            <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onRelayToDocOcr?.(asset))} className={ITEM_CLS}>
              <ScanText className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
              <span>送往离线 OCR 识字</span>
            </button>
          )}
          {p.onShowInFolder && asset.sourcePath && (
            <button type="button" role="menuitem" onClick={() => runAndClose(() => p.onShowInFolder?.(asset))} className={ITEM_CLS}>
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
              <span>在文件夹中显示</span>
            </button>
          )}
        </>
      )}

      <div className="my-1 border-t border-line/75" />
      <button
        type="button"
        role="menuitem"
        onClick={() => runAndClose(() => p.onRemoveAsset(asset.id))}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-danger transition hover:bg-danger/10"
      >
        <Trash2 className="h-3.5 w-3.5 shrink-0" />
        <span>移出队列</span>
      </button>
    </div>,
    document.body
  );
};
