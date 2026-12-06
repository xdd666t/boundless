import React from 'react';
import { ClipboardPaste, FolderOpen, Globe, ImagePlus, Sparkles } from 'lucide-react';
import { cn } from '../utils/cn';

export interface EmptyDropStateProps {
  title?: string;
  description?: string;
  onImportFiles: () => void;
  onPasteClipboard?: () => void;
  onOpenOnlineSearch?: () => void;
  onLoadDemoSample?: () => void;
  className?: string;
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export const EmptyDropState: React.FC<EmptyDropStateProps> = ({
  title = '拖入图片、粘贴剪贴板或选择本地文件',
  description = '支持主流及专业图片格式 · 本地 8 大工坊全程离线处理，原图绝不上传云端',
  onImportFiles,
  onPasteClipboard,
  onOpenOnlineSearch,
  onLoadDemoSample,
  className,
}) => {
  const isMac = isMacPlatform();
  const kbdCls =
    'rounded border border-line/80 bg-surface/75 px-1 py-0.5 font-mono text-[10px] font-medium text-ink-muted';

  return (
    <div
      className={cn(
        'flex h-full w-full flex-col items-center justify-center p-6 text-center',
        className
      )}
    >
      <div className="flex max-w-lg flex-col items-center rounded-2xl border border-dashed border-line bg-sidebar/55 px-8 py-9 transition-colors hover:border-accent/55">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink shadow-soft">
          <ImagePlus className="h-6 w-6" strokeWidth={1.85} />
        </div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-ink-subtle">{description}</p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={onImportFiles} className="upm-btn-primary">
            <FolderOpen className="h-3.5 w-3.5" />
            选择本地图片
          </button>
          {onPasteClipboard && (
            <button type="button" onClick={onPasteClipboard} className="upm-btn-secondary">
              <ClipboardPaste className="h-3.5 w-3.5" />
              粘贴剪贴板 (Ctrl+V)
            </button>
          )}
          {onOpenOnlineSearch && (
            <button
              type="button"
              onClick={onOpenOnlineSearch}
              className="upm-btn-secondary border-accent/30 text-accent-ink hover:border-accent/60"
            >
              <Globe className="h-3.5 w-3.5 text-accent-ink" />
              全网搜图找素材
            </button>
          )}
        </div>
        {onLoadDemoSample && (
          <button
            type="button"
            data-testid="empty-load-demo-sample"
            onClick={onLoadDemoSample}
            className="mt-4 inline-flex items-center gap-1 text-2xs font-medium text-ink-subtle underline decoration-line-strong underline-offset-4 transition hover:text-accent-ink hover:decoration-accent"
          >
            <Sparkles className="h-3 w-3 text-accent-ink" />
            手头没图？加载 1 张体验样图试试
          </button>
        )}
        <div
          data-testid="empty-shortcut-hints"
          className="mt-3.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-ink-subtle/75"
        >
          <span>
            <kbd className={kbdCls}>{isMac ? '⌘V' : 'Ctrl+V'}</kbd> 粘贴
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <kbd className={kbdCls}>{isMac ? '⌘K' : 'Ctrl+K'}</kbd> 命令
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <kbd className={kbdCls}>9</kbd> 搜图
          </span>
        </div>
      </div>
    </div>
  );
};
