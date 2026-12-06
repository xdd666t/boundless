import React, { useState } from 'react';
import {
  ArrowDownAZ,
  ArrowUpDown,
  Eye,
  GripVertical,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  getDropIndicatorClass,
  useListDragReorder,
  useTwoStepConfirm,
} from '../../../shared/hooks';
import { MoteLightbox } from '@boundless/workshop-sdk';
import { cn, formatFileSize } from '../../../shared/utils';
import type {
  MarginPreset,
  PageOrientation,
  PageSizePreset,
  StagedImageItem,
} from '../types';

export interface GeneralImageGridProps {
  images: readonly StagedImageItem[];
  pageSize: PageSizePreset;
  orientation: PageOrientation;
  margin: MarginPreset;
  onChangePageSize: (v: PageSizePreset) => void;
  onChangeOrientation: (v: PageOrientation) => void;
  onChangeMargin: (v: MarginPreset) => void;
  onReorder: (fromIdx: number, toIdx: number) => void;
  onNaturalSort: () => void;
  onReverseOrder: () => void;
  onRotateAll: () => void;
  onRotate: (id: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}

const PageLayoutSettingsRow: React.FC<{
  pageSize: PageSizePreset;
  orientation: PageOrientation;
  margin: MarginPreset;
  onChangePageSize: (v: PageSizePreset) => void;
  onChangeOrientation: (v: PageOrientation) => void;
  onChangeMargin: (v: MarginPreset) => void;
}> = (p) => (
  <section className="grid grid-cols-1 gap-3 rounded-2xl border border-line bg-surface p-4 shadow-soft sm:grid-cols-3">
    <div className="space-y-1.5">
      <span className="text-2xs font-semibold text-ink-muted">纸张规格</span>
      <div className="flex gap-1">
        {([
          { v: 'a4', label: 'A4' },
          { v: 'a3', label: 'A3' },
          { v: 'fit', label: '自适应原图' },
        ] as const).map((opt) => (
          <button
            key={opt.v}
            type="button"
            onClick={() => p.onChangePageSize(opt.v)}
            className={cn(
              'whitespace-nowrap rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors',
              opt.v === 'fit' ? 'flex-[1.35]' : 'flex-1',
              p.pageSize === opt.v
                ? 'border-accent-ink/55 bg-accent-soft text-accent-ink'
                : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>

    <div className="space-y-1.5">
      <span className="text-2xs font-semibold text-ink-muted">页面方向</span>
      <div className="flex gap-1">
        {([
          { v: 'auto', label: '自动' },
          { v: 'portrait', label: '纵向' },
          { v: 'landscape', label: '横向' },
        ] as const).map((opt) => (
          <button
            key={opt.v}
            type="button"
            disabled={p.pageSize === 'fit'}
            onClick={() => p.onChangeOrientation(opt.v)}
            className={cn(
              'flex-1 whitespace-nowrap rounded-lg border px-1.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-45',
              p.orientation === opt.v
                ? 'border-accent-ink/55 bg-accent-soft text-accent-ink'
                : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>

    <div className="space-y-1.5">
      <span className="text-2xs font-semibold text-ink-muted">页边距</span>
      <div className="flex gap-1">
        {([
          { v: 'none', label: '无边距' },
          { v: 'narrow', label: '窄边距' },
          { v: 'standard', label: '标准' },
        ] as const).map((opt) => (
          <button
            key={opt.v}
            type="button"
            disabled={p.pageSize === 'fit'}
            onClick={() => p.onChangeMargin(opt.v)}
            className={cn(
              'flex-1 whitespace-nowrap rounded-lg border px-1.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-45',
              p.margin === opt.v
                ? 'border-accent-ink/55 bg-accent-soft text-accent-ink'
                : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  </section>
);

export const GeneralImageGrid: React.FC<GeneralImageGridProps> = (p) => {
  const [lightboxItem, setLightboxItem] = useState<StagedImageItem | null>(null);
  const clearConfirm = useTwoStepConfirm(p.images.length === 0);
  const dnd = useListDragReorder({
    itemCount: p.images.length,
    axis: 'horizontal',
    mimeType: 'application/x-om-general-img-idx',
    onReorder: p.onReorder,
  });

  return (
    <div className="space-y-4">
      <PageLayoutSettingsRow
        pageSize={p.pageSize}
        orientation={p.orientation}
        margin={p.margin}
        onChangePageSize={p.onChangePageSize}
        onChangeOrientation={p.onChangeOrientation}
        onChangeMargin={p.onChangeMargin}
      />

      {p.images.length > 0 && (
        <section className="space-y-2.5 rounded-2xl border border-line bg-surface p-4 shadow-soft">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-ink">
              已添加 {p.images.length} 张图片（拖拽卡片调整顺序 · 支持 Alt+←/→ 微调）
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {p.images.length >= 2 && (
                <>
                  <button
                    type="button"
                    onClick={p.onNaturalSort}
                    className="om-btn-secondary px-2 py-1 text-2xs"
                    title="按文件名数字自然顺序排列 (1→2→10)"
                  >
                    <ArrowDownAZ className="h-3 w-3 text-accent-ink" />
                    自然排序 (1→10)
                  </button>
                  <button
                    type="button"
                    onClick={p.onReverseOrder}
                    className="om-btn-secondary px-2 py-1 text-2xs"
                    title="反转当前图片顺序"
                  >
                    <ArrowUpDown className="h-3 w-3 text-accent-ink" />
                    倒序
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={p.onRotateAll}
                className="om-btn-secondary px-2 py-1 text-2xs"
                title="全部图片顺时针旋转 90°"
              >
                <RotateCw className="h-3 w-3 text-accent-ink" />
                全部右旋
              </button>
              <button
                type="button"
                onClick={() => clearConfirm.trigger(p.onClear)}
                className={cn(
                  'rounded-md px-2 py-1 text-2xs font-medium transition-colors',
                  clearConfirm.confirming
                    ? 'bg-danger text-white'
                    : 'text-ink-muted hover:bg-danger/10 hover:text-danger'
                )}
              >
                {clearConfirm.confirming ? '再次点击确认清空' : '全部清空'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-3">
            {p.images.map((item, idx) => {
              const isQuarterTurn = item.rotation === 90 || item.rotation === 270;
              const metaText =
                item.width && item.height
                  ? `${item.width}×${item.height} · ${formatFileSize(item.file.size)}`
                  : formatFileSize(item.file.size);
              return (
                <div
                  key={item.id}
                  tabIndex={0}
                  title="拖拽调整页面顺序，或聚焦后按 Alt+←/→ 微调"
                  {...dnd.getItemProps(idx)}
                  className={cn(
                    'group relative flex flex-col rounded-xl border border-line bg-sidebar/45 p-2 transition-colors hover:border-accent/45 focus:outline-none focus-visible:border-accent',
                    p.images.length > 1 && 'cursor-grab active:cursor-grabbing',
                    dnd.draggingIndex === idx && 'opacity-45',
                    getDropIndicatorClass('horizontal', dnd.getDropPosition(idx))
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setLightboxItem(item)}
                    aria-label={`大图预览 ${item.file.name}`}
                    className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg bg-white"
                  >
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      style={{
                        transform: `rotate(${item.rotation}deg)`,
                        maxWidth: isQuarterTurn ? '74%' : '100%',
                        maxHeight: '100%',
                      }}
                      className="object-contain transition-transform duration-150"
                    />
                    <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded bg-slate-900/75 px-1.5 py-0.5 font-mono text-3xs font-semibold text-white">
                      <GripVertical className="h-2.5 w-2.5 opacity-80" aria-hidden="true" />
                      #{idx + 1}
                    </span>
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/30 opacity-0 transition-opacity group-hover:opacity-100">
                      <span className="inline-flex items-center gap-1 rounded-md bg-surface/95 px-2 py-0.5 text-3xs font-semibold text-ink shadow">
                        <Eye className="h-3 w-3 text-accent-ink" />
                        预览
                      </span>
                    </span>
                  </button>

                  <div className="mt-1.5 truncate text-2xs font-semibold text-ink" title={item.file.name}>
                    {item.file.name}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-1">
                    <span className="truncate font-mono text-3xs text-ink-subtle tabular-nums" title={metaText}>
                      {metaText}
                    </span>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => p.onRotate(item.id)}
                        className="om-icon-btn h-6 w-6"
                        title="顺时针旋转 90°"
                        aria-label={`旋转 ${item.file.name}`}
                      >
                        <RotateCw className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => p.onRemove(item.id)}
                        className="om-icon-btn h-6 w-6 hover:text-danger"
                        title="删除"
                        aria-label={`删除 ${item.file.name}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <MoteLightbox
        open={Boolean(lightboxItem)}
        onClose={() => setLightboxItem(null)}
        ariaLabel={lightboxItem?.file.name ?? '图片放大预览'}
      >
        {lightboxItem && (
          <div className="flex max-h-[90vh] max-w-[92vw] flex-col items-center gap-3">
            <div className="flex w-full items-center justify-between gap-4 rounded-xl bg-slate-900/90 px-4 py-2 text-xs text-white">
              <span className="truncate font-semibold">
                {lightboxItem.file.name}
                {lightboxItem.width && lightboxItem.height
                  ? ` (${lightboxItem.width}×${lightboxItem.height})`
                  : ''}
              </span>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                className="rounded-lg p-1 text-white/80 hover:bg-white/10 hover:text-white"
                aria-label="关闭预览"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex max-h-[78vh] max-w-full items-center justify-center overflow-hidden rounded-xl bg-white p-3 shadow-2xl">
              <img
                src={lightboxItem.previewUrl}
                alt={lightboxItem.file.name}
                style={{ transform: `rotate(${lightboxItem.rotation}deg)` }}
                className="max-h-[72vh] max-w-[82vw] object-contain"
              />
            </div>
          </div>
        )}
      </MoteLightbox>
    </div>
  );
};
