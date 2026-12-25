import React, { useRef, useState } from 'react';
import {
  Check,
  Crop,
  Eye,
  Loader2,
  Minimize2,
  Plus,
  Repeat,
  ScanSearch,
  Sliders,
  Stamp,
  Zap,
} from 'lucide-react';
import {
  ONLINE_IMAGE_DND_MIME,
  serializeOnlineImageDragPayload,
  type ToolId,
} from '../../../business';
import { MoteAnchoredSurface } from '@boundless/workshop-sdk';
import { cn, formatBytes } from '../../../shared/utils';
import { PROVIDER_LABEL_MAP, type OnlineImageItem } from '../types';

const QUICK_WORKSHOPS: ReadonlyArray<{
  id: ToolId;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: 'compress', label: '压 · 智能压缩', icon: <Minimize2 className="h-3.5 w-3.5" /> },
  { id: 'crop', label: '裁 · 裁剪缩放', icon: <Crop className="h-3.5 w-3.5" /> },
  { id: 'color', label: '调 · 专业调色', icon: <Sliders className="h-3.5 w-3.5" /> },
  { id: 'markup', label: '标 · 水印标注', icon: <Stamp className="h-3.5 w-3.5" /> },
  { id: 'format', label: '转 · 格式转换', icon: <Repeat className="h-3.5 w-3.5" /> },
];

export interface SearchImageCardProps {
  item: OnlineImageItem;
  index: number;
  width: number;
  height: number;
  transparentMode: boolean;
  selected: boolean;
  hasAnySelection: boolean;
  enqueued: boolean;
  busy: boolean;
  focused: boolean;
  onFocusCard: (index: number) => void;
  onToggleSelect: (index: number, shiftKey: boolean) => void;
  onEnqueue: (item: OnlineImageItem) => void;
  onSendToTool: (item: OnlineImageItem, toolId: ToolId) => void;
  onOpenLightbox: (index: number) => void;
  onSearchSimilar?: (item: OnlineImageItem) => void;
  onOpenContextMenu?: (index: number, x: number, y: number) => void;
  onMarkBroken: (id: string) => void;
}

export const SearchImageCard: React.FC<SearchImageCardProps> = (p) => {
  const { item } = p;
  const zapBtnRef = useRef<HTMLButtonElement | null>(null);
  const [zapMenuOpen, setZapMenuOpen] = useState(false);

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    const payload = serializeOnlineImageDragPayload({
      id: item.id,
      title: item.title,
      assetToken: item.assetToken,
      origUrl: item.origUrl,
      thumbUrl: item.thumbUrl,
      provider: item.provider,
      format: item.format,
      width: item.width,
      height: item.height,
    });
    e.dataTransfer.setData(ONLINE_IMAGE_DND_MIME, payload);
    e.dataTransfer.setData('text/plain', item.title || item.origUrl);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const badgeTag = item.isGif
    ? 'GIF'
    : item.isSvg
      ? 'SVG'
      : item.isCcLicense
        ? 'CC'
        : item.isHd
          ? 'HD'
          : '';

  return (
    <div
      draggable
      data-search-card-idx={p.index}
      data-testid={`online-card-${p.index}`}
      onDragStart={handleDragStart}
      onContextMenu={
        p.onOpenContextMenu
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              p.onFocusCard(p.index);
              p.onOpenContextMenu?.(p.index, e.clientX, e.clientY);
            }
          : undefined
      }
      onClick={() => {
        p.onFocusCard(p.index);
        p.onOpenLightbox(p.index);
      }}
      style={{ width: p.width, height: p.height }}
      className={cn(
        'group relative shrink-0 cursor-pointer overflow-hidden rounded-xl border transition-all duration-150',
        p.transparentMode ? 'upm-checkerboard-sm' : 'bg-surface-muted/70',
        p.selected
          ? 'border-accent ring-2 ring-accent/70'
          : p.focused
            ? 'border-accent ring-2 ring-accent/50'
            : 'border-line/80 hover:border-accent/55'
      )}
    >
      <img
        src={item.thumbUrl}
        alt={item.title || `${PROVIDER_LABEL_MAP[item.provider]} 素材`}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => p.onMarkBroken(item.id)}
        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
      />

      {/* Top-left selection checkbox & enqueued badge */}
      <div className="pointer-events-none absolute left-1.5 top-1.5 z-10 flex items-center gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            p.onToggleSelect(p.index, e.shiftKey);
          }}
          aria-label={p.selected ? '取消选中此图' : '选中此图'}
          aria-pressed={p.selected}
          className={cn(
            'pointer-events-auto flex h-5 w-5 items-center justify-center rounded-md border transition',
            p.selected
              ? 'border-accent bg-accent text-accent-contrast shadow-soft opacity-100'
              : cn(
                  'border-white/75 bg-slate-900/55 text-white hover:bg-slate-900/80',
                  p.hasAnySelection ? 'opacity-95' : 'opacity-0 group-hover:opacity-100'
                )
          )}
        >
          {p.selected && <Check className="h-3 w-3" strokeWidth={2.6} />}
        </button>

        {p.enqueued ? (
          <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-soft">
            <Check className="h-2.5 w-2.5" strokeWidth={2.6} />
            已入队
          </span>
        ) : item.reverseBadge && !p.selected && !p.hasAnySelection ? (
          <span
            className={cn(
              'rounded-md px-1.5 py-0.5 text-[10px] font-semibold shadow-soft transition-opacity group-hover:opacity-0',
              item.reverseBadge === 'hd-original'
                ? 'bg-accent/90 text-accent-contrast'
                : 'bg-emerald-600/90 text-white'
            )}
          >
            {item.reverseBadge === 'hd-original' ? '高清原图' : '原图'}
          </span>
        ) : null}
      </div>

      {/* Top-right hover action bar */}
      <div
        className={cn(
          'absolute right-1.5 top-1.5 z-10 flex items-center gap-0.5 rounded-lg bg-slate-950/65 p-0.5 backdrop-blur-sm transition-opacity',
          zapMenuOpen || p.busy ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          disabled={p.busy}
          onClick={() => p.onEnqueue(item)}
          title={p.enqueued ? '已在处理队列中' : '一键下载原图入队（留在当前页）'}
          aria-label="一键加入队列"
          className={cn(
            'flex h-6 w-6 items-center justify-center rounded-md text-white transition hover:bg-white/20',
            p.enqueued && 'text-emerald-400'
          )}
        >
          {p.busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : p.enqueued ? (
            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
          ) : (
            <Plus className="h-3.5 w-3.5" strokeWidth={2.3} />
          )}
        </button>

        {p.onSearchSimilar && (
          <button
            type="button"
            disabled={p.busy}
            onClick={() => p.onSearchSimilar?.(item)}
            title="搜索相似图片与高清原图 (S)"
            aria-label="搜相似图片"
            className="flex h-6 w-6 items-center justify-center rounded-md text-sky-300 transition hover:bg-white/20"
          >
            <ScanSearch className="h-3.5 w-3.5" strokeWidth={2.1} />
          </button>
        )}

        <button
          ref={zapBtnRef}
          type="button"
          disabled={p.busy}
          onClick={() => setZapMenuOpen((v) => !v)}
          title="闪电直达工坊"
          aria-label="闪电直达工坊"
          aria-expanded={zapMenuOpen}
          className="flex h-6 w-6 items-center justify-center rounded-md text-amber-300 transition hover:bg-white/20"
        >
          <Zap className="h-3.5 w-3.5" strokeWidth={2.1} />
        </button>

        <button
          type="button"
          onClick={() => p.onOpenLightbox(p.index)}
          title="高清原图预览与透明底预览 (Space)"
          aria-label="高清预览"
          className="flex h-6 w-6 items-center justify-center rounded-md text-white transition hover:bg-white/20"
        >
          <Eye className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>

      {/* Bottom-left metadata micro badge */}
      <div className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1">
        <div
          title={
            item.fileSize && item.fileSize > 0
              ? `原图体积 ${formatBytes(item.fileSize)}${item.width > 0 && item.height > 0 ? ` · ${item.width}×${item.height}` : ''}`
              : item.width > 0 && item.height > 0
                ? `${item.width}×${item.height}`
                : PROVIDER_LABEL_MAP[item.provider]
          }
          className="inline-flex max-w-full items-center gap-1 rounded-md bg-slate-950/65 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white/95 backdrop-blur-sm"
        >
          <span className="truncate tabular-nums">
            {item.width > 0 && item.height > 0
              ? item.fileSize && item.fileSize > 0
                ? `${item.width}×${item.height} · ${formatBytes(item.fileSize)}`
                : `${item.width}×${item.height}`
              : item.fileSize && item.fileSize > 0
                ? `原图 ${formatBytes(item.fileSize)}`
                : PROVIDER_LABEL_MAP[item.provider]}
          </span>
          {badgeTag && (
            <span
              className={cn(
                'shrink-0 rounded px-1 py-[0.5px] text-[9px] font-bold',
                badgeTag === 'CC'
                  ? 'bg-emerald-500/85 text-white'
                  : badgeTag === 'GIF'
                    ? 'bg-amber-500/90 text-slate-950'
                    : badgeTag === 'SVG'
                      ? 'bg-sky-500/90 text-white'
                      : 'bg-accent/90 text-accent-contrast'
              )}
            >
              {badgeTag}
            </span>
          )}
        </div>
      </div>

      <MoteAnchoredSurface
        open={zapMenuOpen}
        anchor={zapBtnRef.current}
        ignoreOutsideRefs={[zapBtnRef]}
        onClose={() => setZapMenuOpen(false)}
        side="bottom"
        align="end"
        sideOffset={4}
        role="menu"
        ariaLabel="直达图像处理工坊"
        className="nm-animate-menu w-[144px] rounded-xl border border-line bg-surface p-1 shadow-popover"
      >
        {QUICK_WORKSHOPS.map((w) => (
          <button
            key={w.id}
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation();
              setZapMenuOpen(false);
              p.onSendToTool(item, w.id);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
          >
            <span className="text-accent-ink">{w.icon}</span>
            <span className="truncate">{w.label}</span>
          </button>
        ))}
      </MoteAnchoredSurface>
    </div>
  );
};
