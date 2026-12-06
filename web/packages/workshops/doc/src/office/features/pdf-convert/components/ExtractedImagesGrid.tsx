import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  ImageOff,
  X,
} from 'lucide-react';
import {
  applyExportNamingRule,
  OutputActionBar,
  useWorkflowRuntime,
  type OfficeFileItem,
  type ToolId,
} from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { MoteLightbox } from '@boundless/workshop-sdk';
import { ToggleSwitch } from '../../../shared/ui';
import { cn, formatFileSize } from '../../../shared/utils';
import type { ExtractedImageItem } from '../types';

const TINY_ICON_THRESHOLD = 80;

export function isTinyDecorativeImage(item: Pick<ExtractedImageItem, 'width' | 'height'>): boolean {
  return item.width < TINY_ICON_THRESHOLD && item.height < TINY_ICON_THRESHOLD;
}

const ExtractedImageLightbox: React.FC<{
  images: readonly ExtractedImageItem[];
  activeIndex: number | null;
  isWorkspaceActive: boolean;
  copiedId: string | null;
  namingMode: 'suffix' | 'timestamp' | 'original';
  onChangeIndex: (next: number | null) => void;
  onCopyImage: (item: ExtractedImageItem) => void;
  onSaveSingle: (item: ExtractedImageItem) => void;
}> = ({ images, activeIndex, isWorkspaceActive, copiedId, namingMode, onChangeIndex, onCopyImage, onSaveSingle }) => {
  const item = activeIndex !== null ? images[activeIndex] ?? null : null;
  const exportName = item ? applyExportNamingRule(item.file.name, namingMode) : '';

  useEffect(() => {
    if (!isWorkspaceActive || activeIndex === null || images.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onChangeIndex((activeIndex - 1 + images.length) % images.length);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onChangeIndex((activeIndex + 1) % images.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isWorkspaceActive, activeIndex, images.length, onChangeIndex]);

  return (
    <MoteLightbox
      open={Boolean(item)}
      onClose={() => onChangeIndex(null)}
      ariaLabel={exportName || '原图预览'}
    >
      {item && activeIndex !== null && (
        <div className="relative flex max-h-[90vh] w-full max-w-[92vw] flex-col items-center gap-3">
          <div className="flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900/[0.92] px-4 py-2 text-xs text-white">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 rounded bg-white/15 px-1.5 py-0.5 font-mono text-2xs tabular-nums">
                {activeIndex + 1} / {images.length}
              </span>
              <span className="truncate font-semibold" title={exportName}>
                {exportName} ({item.width}×{item.height})
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onCopyImage(item)}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-2xs font-medium text-white hover:bg-white/20"
              >
                {copiedId === item.id ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === item.id ? '已复制' : '复制图片'}
              </button>
              <button type="button" onClick={() => onSaveSingle(item)} className="om-btn-primary px-2.5 py-1 text-2xs">
                <Download className="h-3.5 w-3.5" />
                保存原图
              </button>
              <button
                type="button"
                onClick={() => onChangeIndex(null)}
                className="rounded-lg p-1 text-white/80 hover:bg-white/10 hover:text-white"
                aria-label="关闭预览"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative flex w-full max-w-4xl items-center justify-center">
            {images.length > 1 && (
              <button
                type="button"
                onClick={() => onChangeIndex((activeIndex - 1 + images.length) % images.length)}
                aria-label="上一张"
                className="absolute left-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/75 text-white shadow hover:bg-slate-900"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            <div className="flex max-h-[76vh] items-center justify-center overflow-hidden rounded-xl bg-white p-3 shadow-2xl">
              <img src={item.previewUrl} alt={exportName} className="max-h-[72vh] max-w-[82vw] object-contain" />
            </div>
            {images.length > 1 && (
              <button
                type="button"
                onClick={() => onChangeIndex((activeIndex + 1) % images.length)}
                aria-label="下一张"
                className="absolute right-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/75 text-white shadow hover:bg-slate-900"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      )}
    </MoteLightbox>
  );
};

export interface ExtractedImagesGridProps {
  images: readonly ExtractedImageItem[];
  sourceFile: OfficeFileItem | null;
  hasScanned: boolean;
  hideTinyIcons?: boolean;
  onChangeHideTinyIcons?: (next: boolean) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const ExtractedImagesGrid: React.FC<ExtractedImagesGridProps> = ({
  images,
  sourceFile,
  hasScanned,
  hideTinyIcons: controlledHideTiny,
  onChangeHideTinyIcons,
  onAddToTray,
  onRelayToTool,
  onToast,
}) => {
  const bridge = usePlatform();
  const { workflowPrefs, isWorkspaceActive = true } = useWorkflowRuntime();
  const namingMode = workflowPrefs?.defaultExportNaming ?? 'suffix';
  const [localHideTiny, setLocalHideTiny] = useState(false);
  const hideTinyIcons = controlledHideTiny ?? localHideTiny;
  const setHideTinyIcons = onChangeHideTinyIcons ?? setLocalHideTiny;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(images.map((i) => i.id)));
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!isWorkspaceActive) setLightboxIndex(null);
  }, [isWorkspaceActive]);

  useEffect(() => {
    setSelectedIds(new Set(images.map((i) => i.id)));
    setLightboxIndex(null);
  }, [images]);

  const tinyCount = useMemo(() => images.filter(isTinyDecorativeImage).length, [images]);
  const visibleImages = useMemo(
    () => (hideTinyIcons ? images.filter((i) => !isTinyDecorativeImage(i)) : images),
    [images, hideTinyIcons]
  );
  const selectedVisibleImages = useMemo(
    () => visibleImages.filter((i) => selectedIds.has(i.id)),
    [visibleImages, selectedIds]
  );

  useEffect(() => {
    setLightboxIndex((prev) => (prev !== null && prev >= visibleImages.length ? null : prev));
  }, [visibleImages.length]);

  if (!hasScanned) return null;

  if (images.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-line-strong bg-sidebar/40 px-6 py-8 text-center">
        <ImageOff className="h-8 w-8 text-ink-subtle" />
        <div className="text-xs font-semibold text-ink">未在此 PDF 中检测到独立内嵌位图资源</div>
        <p className="max-w-md text-2xs text-ink-muted">
          该文档可能由纯矢量文字/路径构成，如果您希望把整页 PDF 渲染成高清图片或长图，可一键直送至「PDF 转图片」工坊。
        </p>
        {sourceFile && (
          <button type="button" onClick={() => onRelayToTool('pdf-to-image', [sourceFile])} className="om-btn-primary mt-1 px-4 py-1.5 text-xs">
            前往「PDF 转图片」整页渲染
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  }

  const allVisibleSelected = visibleImages.length > 0 && selectedVisibleImages.length === visibleImages.length;

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visibleImages.forEach((i) => next.delete(i.id));
      else visibleImages.forEach((i) => next.add(i.id));
      return next;
    });
  };

  const handleCopyImage = async (item: ExtractedImageItem) => {
    const ok = await bridge.copyImage(item.file.bytes, 'image/png');
    if (ok) {
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1600);
      onToast('已复制图片，可直接 Ctrl+V 粘贴到 PPT / 微信', 'success');
    } else {
      onToast('当前环境不支持直接写入图片剪贴板，请点击保存原图', 'warning');
    }
  };

  const handleSaveSingle = async (item: ExtractedImageItem) => {
    const exportName = applyExportNamingRule(item.file.name, namingMode);
    const saved = await bridge.saveFileDialog({
      title: `保存 ${exportName}`,
      defaultFileName: exportName,
      filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      content: item.file.bytes,
    });
    if (saved) onToast(`已保存 ${exportName}`, 'success');
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2 text-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <ToggleSwitch
            checked={hideTinyIcons}
            onChange={setHideTinyIcons}
            label={`隐藏微小图标 (< ${TINY_ICON_THRESHOLD}px)`}
            className="border-0 bg-transparent px-0 py-0"
          />
          {hideTinyIcons && tinyCount > 0 && (
            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-3xs font-semibold text-amber-800 dark:text-amber-200">
              已过滤 {tinyCount} 张
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-ink-muted tabular-nums">
            已勾选 {selectedVisibleImages.length}/{visibleImages.length} 张
          </span>
          <button
            type="button"
            disabled={visibleImages.length === 0}
            onClick={toggleSelectAllVisible}
            className="om-btn-secondary px-2.5 py-1 text-3xs"
          >
            {allVisibleSelected ? '取消全选' : '全选可见图'}
          </button>
        </div>
      </div>

      {visibleImages.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-sidebar/35 px-4 py-6 text-center text-xs text-ink-muted">
          所有 {images.length} 张提取图均小于 {TINY_ICON_THRESHOLD}px，关闭「隐藏微小图标」即可查看。
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-3">
          {visibleImages.map((item, idx) => {
            const checked = selectedIds.has(item.id);
            return (
              <div
                key={item.id}
                className={cn(
                  'group relative overflow-hidden rounded-xl border bg-surface transition',
                  checked ? 'border-accent/60 shadow-soft' : 'border-line opacity-75'
                )}
              >
                <label className="absolute left-1.5 top-1.5 z-10 flex h-5 w-5 cursor-pointer items-center justify-center rounded bg-surface/90 shadow-sm">
                  <input
                    type="checkbox"
                    checked={checked}
                    aria-label={`勾选 ${item.file.name}`}
                    onChange={() => toggleSelectId(item.id)}
                    className="h-3.5 w-3.5 cursor-pointer rounded accent-accent"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setLightboxIndex(idx)}
                  className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-sidebar/60 p-2"
                >
                  <img src={item.previewUrl} alt={item.file.name} className="max-h-full max-w-full object-contain" />
                  <span className="absolute right-1.5 top-1.5 rounded bg-black/65 px-1.5 py-0.5 font-mono text-3xs text-white">
                    {item.width}×{item.height}
                  </span>
                  <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100">
                    <Eye className="h-5 w-5 text-white" />
                  </span>
                </button>
                <div className="flex items-center justify-between gap-1 px-2.5 py-1.5">
                  <div className="min-w-0">
                    <div className="truncate text-3xs font-medium text-ink">第 {item.pageNum} 页</div>
                    <div className="font-mono text-3xs text-ink-subtle tabular-nums">{formatFileSize(item.file.size)}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyImage(item)}
                      className="om-icon-btn h-6 w-6"
                      title="一键复制图片（直贴 PPT / 微信）"
                      aria-label={`复制 ${item.file.name}`}
                    >
                      {copiedId === item.id ? (
                        <Check className="h-3.5 w-3.5 text-success" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveSingle(item)}
                      className="om-icon-btn h-6 w-6"
                      title="单独保存此原图"
                      aria-label={`保存 ${item.file.name}`}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedVisibleImages.length > 0 ? (
        <OutputActionBar
          outputs={selectedVisibleImages.map((i) => i.file)}
          currentToolId="pdf-convert"
          zipFileName="pdf-extracted-images.zip"
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, 'success')}
        />
      ) : (
        <div className="rounded-xl border border-line bg-sidebar/35 px-3.5 py-2 text-center text-2xs text-ink-subtle">
          请至少勾选 1 张原图以执行批量保存或打包 ZIP
        </div>
      )}

      <ExtractedImageLightbox
        images={visibleImages}
        activeIndex={lightboxIndex}
        isWorkspaceActive={isWorkspaceActive}
        copiedId={copiedId}
        namingMode={namingMode}
        onChangeIndex={setLightboxIndex}
        onCopyImage={(item) => void handleCopyImage(item)}
        onSaveSingle={(item) => void handleSaveSingle(item)}
      />
    </div>
  );
};
