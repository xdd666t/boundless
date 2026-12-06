import React, { useRef, useState } from 'react';
import { ClipboardPaste, ImagePlus, ScanSearch } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { cn } from '../../../shared/utils';

export interface ReverseImageTriggerProps {
  active?: boolean;
  activeAsset?: ImageAsset | null;
  onSearchActiveAsset?: () => void;
  onSearchClipboard?: () => void;
  onPickLocal?: () => void;
  onSelectLocalFile?: (file: File) => void;
}

export const ReverseImageTrigger: React.FC<ReverseImageTriggerProps> = ({
  active = false,
  activeAsset,
  onSearchActiveAsset,
  onSearchClipboard,
  onPickLocal,
  onSelectLocalFile,
}) => {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onSelectLocalFile?.(file);
        }}
      />
      <button
        ref={btnRef}
        type="button"
        data-testid="reverse-image-trigger"
        onClick={() => setOpen((v) => !v)}
        title="以图搜图 / 找原图与相似图（支持 Ctrl+V 贴图或拖入图片）"
        aria-label="以图搜图"
        aria-expanded={open}
        className={cn(
          'ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors',
          active || open
            ? 'bg-accent-soft text-accent-ink'
            : 'text-ink-subtle hover:bg-surface-hover hover:text-ink'
        )}
      >
        <ScanSearch className="h-3.5 w-3.5" />
      </button>

      <MoteAnchoredSurface
        open={open}
        anchor={btnRef.current}
        ignoreOutsideRefs={[btnRef]}
        onClose={() => setOpen(false)}
        side="bottom"
        align="end"
        sideOffset={6}
        role="menu"
        ariaLabel="以图搜图方式"
        className="nm-animate-menu w-[220px] rounded-xl border border-line bg-surface p-1.5 shadow-popover"
      >
        {activeAsset && onSearchActiveAsset ? (
          <>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSearchActiveAsset();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
            >
              <span className="upm-checkerboard-sm h-4 w-4 shrink-0 overflow-hidden rounded border border-line/80">
                {activeAsset.thumbUrl || activeAsset.originalUrl ? (
                  <img
                    src={activeAsset.thumbUrl || activeAsset.originalUrl}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <ScanSearch className="h-3.5 w-3.5 text-accent-ink" />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate">搜当前图相似 · {activeAsset.name}</span>
            </button>
            <div className="my-1 border-t border-line/70" />
          </>
        ) : null}

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpen(false);
            onSearchClipboard?.();
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
        >
          <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
          <span>贴入剪贴板图片</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpen(false);
            if (onPickLocal) onPickLocal();
            else fileInputRef.current?.click();
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
        >
          <ImagePlus className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <span>选择本地图片…</span>
        </button>

        <div className="mt-1 border-t border-line/60 px-2 pt-1 text-[10px] leading-snug text-ink-subtle">
          搜索时将压缩图片并上传至 Bing 视觉搜索匹配原图与相似图
        </div>
      </MoteAnchoredSurface>
    </>
  );
};
