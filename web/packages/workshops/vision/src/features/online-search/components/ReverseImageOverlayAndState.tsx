import React, { useEffect, useState } from 'react';
import { RefreshCw, ScanSearch, Upload, WifiOff, X } from 'lucide-react';
import { ONLINE_IMAGE_DND_MIME } from '../../../business';
import type { ReverseSearchStatus } from '../hooks/useReverseImageSearch';

const QUEUE_DND_MIME = 'application/x-upm-queue-asset';

function isExternalImageDrag(e: React.DragEvent): boolean {
  const types = Array.from(e.dataTransfer?.types ?? []);
  return (
    types.includes('Files') &&
    !types.includes(ONLINE_IMAGE_DND_MIME) &&
    !types.includes(QUEUE_DND_MIME)
  );
}

function isOtherEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.dataset?.testid === 'online-search-input') return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

function extractClipboardImageFile(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.type && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  for (const file of Array.from(data.files ?? [])) {
    if (file.type && file.type.startsWith('image/')) {
      return file;
    }
  }
  return null;
}

function useReverseWindowListeners(
  active: boolean,
  onImageFile: (file: File) => void,
  onExit: () => void,
  onEmptyPasteClipboardFallback?: () => void
) {
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isOtherEditableElement(e.target)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const imageFile = extractClipboardImageFile(e.clipboardData);
      if (imageFile) {
        e.preventDefault();
        onImageFile(imageFile);
        return;
      }
      const hasText = Boolean(e.clipboardData?.getData('text/plain')?.trim());
      if (!hasText && onEmptyPasteClipboardFallback) {
        onEmptyPasteClipboardFallback();
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [onImageFile, onEmptyPasteClipboardFallback]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      onExit();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, onExit]);
}

export function useReverseImageWorkspaceGestures(params: {
  active: boolean;
  onImageFile: (file: File) => void;
  onExit: () => void;
  onEmptyPasteClipboardFallback?: () => void;
}) {
  const { active, onImageFile, onExit, onEmptyPasteClipboardFallback } = params;
  const [draggingExternalFile, setDraggingExternalFile] = useState(false);
  useReverseWindowListeners(active, onImageFile, onExit, onEmptyPasteClipboardFallback);

  const handleDragOver = (e: React.DragEvent) => {
    if (!isExternalImageDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (!draggingExternalFile) setDraggingExternalFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDraggingExternalFile(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!isExternalImageDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setDraggingExternalFile(false);
    const file = Array.from(e.dataTransfer?.files ?? []).find((f) =>
      f.type.startsWith('image/')
    );
    if (file) onImageFile(file);
  };

  return { draggingExternalFile, handleDragOver, handleDragLeave, handleDrop };
}

export const ReverseImageDropOverlay: React.FC = () => (
  <div
    data-testid="reverse-image-drop-overlay"
    className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-accent bg-accent-soft/85 text-accent-ink backdrop-blur-[2px]"
  >
    <Upload className="h-6 w-6" />
    <span className="text-[13px] font-semibold">松手即以图搜原图与相似图</span>
    <span className="text-[11px] opacity-85">
      支持 PNG、JPG、GIF、WebP · 将压缩并上传至 Bing 视觉搜索
    </span>
  </div>
);

export const ReverseImageEmptyOrErrorState: React.FC<{
  status: ReverseSearchStatus;
  errorMsg: string | null;
  webPreviewLimited: boolean;
  hasActiveFilter: boolean;
  onRetry: () => void;
  onResetFilters: () => void;
  onExit: () => void;
}> = ({ status, errorMsg, webPreviewLimited, hasActiveFilter, onRetry, onResetFilters, onExit }) => (
  <div
    data-testid="reverse-image-empty-state"
    className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 p-6 text-center text-xs text-ink-subtle"
  >
    {status === 'error' ? (
      <WifiOff className="h-8 w-8 text-warning/80" />
    ) : (
      <ScanSearch className="h-8 w-8 text-accent/75" />
    )}
    <p className="max-w-md font-medium text-ink-muted">
      {status === 'error'
        ? errorMsg || '以图搜图暂不可用，请重试或改用关键词搜索'
        : webPreviewLimited
          ? '纯静态浏览器预览不支持跨域以图搜图，请在 Mote 桌面端内使用完整以图搜图'
          : hasActiveFilter
            ? '当前筛选条件下暂无匹配的以图搜图结果'
            : 'Bing 视觉搜索未匹配到原图或相似图片，可尝试点击上方猜词或换一张更清晰的图片'}
    </p>
    <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
      {hasActiveFilter && status !== 'error' ? (
        <button type="button" onClick={onResetFilters} className="upm-btn-primary h-7 px-3 text-2xs">
          重置筛选条件
        </button>
      ) : (
        <button type="button" onClick={onRetry} className="upm-btn-primary h-7 px-3 text-2xs">
          <RefreshCw className="h-3.5 w-3.5" />
          <span>重试</span>
        </button>
      )}
      <button type="button" onClick={onExit} className="upm-btn-secondary h-7 px-3 text-2xs">
        <X className="h-3.5 w-3.5" />
        <span>退出图搜</span>
      </button>
    </div>
  </div>
);
