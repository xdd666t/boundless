import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  ImageOff,
  Info,
  Maximize2,
  MoveVertical,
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
import { cn, formatFileSize } from '../../../shared/utils';
import type { RenderedImageResult } from '../types';

export interface RenderedResultsGalleryProps {
  results: readonly RenderedImageResult[];
  autoSegmented: boolean;
  emptyExtract?: boolean;
  sourceName: string;
  onSwitchToPerPage?: () => void;
  onAddToTray: (files: OfficeFileItem[], silent?: boolean) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

const ResultsLightbox: React.FC<{
  results: readonly RenderedImageResult[];
  activeIndex: number | null;
  isWorkspaceActive: boolean;
  copiedId: string | null;
  namingMode: 'suffix' | 'timestamp' | 'original';
  onChangeIndex: (next: number | null) => void;
  onSaveSingle: (item: RenderedImageResult) => void;
  onCopyImage: (item: RenderedImageResult) => void;
}> = ({ results, activeIndex, isWorkspaceActive, copiedId, namingMode, onChangeIndex, onSaveSingle, onCopyImage }) => {
  const item = activeIndex !== null ? results[activeIndex] ?? null : null;
  const displayFileName = item ? applyExportNamingRule(item.file.name, namingMode) : '';
  const isTall = Boolean(item && item.width > 0 && item.height > item.width * 2.2);
  const [fitMode, setFitMode] = useState<'width' | 'contain'>(isTall ? 'width' : 'contain');

  useEffect(() => {
    setFitMode(isTall ? 'width' : 'contain');
  }, [activeIndex, isTall]);

  useEffect(() => {
    if (!isWorkspaceActive || activeIndex === null || results.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onChangeIndex((activeIndex - 1 + results.length) % results.length);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onChangeIndex((activeIndex + 1) % results.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isWorkspaceActive, activeIndex, results.length, onChangeIndex]);

  return (
    <MoteLightbox
      open={Boolean(item)}
      onClose={() => onChangeIndex(null)}
      ariaLabel={item?.label ?? '图片大图预览'}
    >
      {item && activeIndex !== null && (
        <div className="relative flex max-h-[92vh] w-full max-w-[94vw] flex-col items-center gap-3">
          <div className="flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900/[0.92] px-4 py-2 text-xs text-white">
            <div className="flex min-w-0 items-center gap-2">
              {results.length > 1 && (
                <span className="shrink-0 rounded bg-white/15 px-1.5 py-0.5 font-mono text-2xs tabular-nums">
                  {activeIndex + 1} / {results.length}
                </span>
              )}
              <span className="truncate font-semibold" title={displayFileName}>
                {displayFileName} ({item.width}×{item.height})
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFitMode((m) => (m === 'width' ? 'contain' : 'width'))}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-2xs font-medium text-white hover:bg-white/20"
              >
                {fitMode === 'width' ? (
                  <>
                    <Maximize2 className="h-3 w-3" />
                    适应整图
                  </>
                ) : (
                  <>
                    <MoveVertical className="h-3 w-3" />
                    适应宽度
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onCopyImage(item)}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-2xs font-medium text-white hover:bg-white/20"
              >
                {copiedId === item.file.id ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === item.file.id ? '已复制' : '复制图片'}
              </button>
              <button
                type="button"
                onClick={() => onSaveSingle(item)}
                className="om-btn-primary px-2.5 py-1 text-2xs"
              >
                <Download className="h-3.5 w-3.5" />
                保存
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
            {results.length > 1 && (
              <button
                type="button"
                onClick={() => onChangeIndex((activeIndex - 1 + results.length) % results.length)}
                aria-label="上一张"
                className="absolute left-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/75 text-white shadow hover:bg-slate-900"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}

            <div
              className={cn(
                'om-scroll-stable max-h-[78vh] rounded-xl bg-white shadow-2xl',
                fitMode === 'width'
                  ? 'w-full max-w-[780px] overflow-y-auto p-2'
                  : 'flex items-center justify-center overflow-hidden p-2'
              )}
            >
              <img
                src={item.previewUrl}
                alt={item.label}
                className={
                  fitMode === 'width'
                    ? 'block h-auto w-full rounded'
                    : 'max-h-[74vh] max-w-[82vw] object-contain'
                }
              />
            </div>

            {results.length > 1 && (
              <button
                type="button"
                onClick={() => onChangeIndex((activeIndex + 1) % results.length)}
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

export const RenderedResultsGallery: React.FC<RenderedResultsGalleryProps> = ({
  results,
  autoSegmented,
  emptyExtract = false,
  sourceName,
  onSwitchToPerPage,
  onAddToTray,
  onRelayToTool,
  onToast,
}) => {
  const bridge = usePlatform();
  const { workflowPrefs, isWorkspaceActive = true } = useWorkflowRuntime();
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!isWorkspaceActive) setLightboxIndex(null);
  }, [isWorkspaceActive]);

  if (results.length === 0) {
    if (!emptyExtract) return null;
    return (
      <section className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-sidebar/40 px-6 py-8 text-center">
        <ImageOff className="h-7 w-7 text-ink-subtle" />
        <p className="text-xs font-semibold text-ink">所选页面未检测到独立内嵌位图</p>
        <p className="max-w-md text-2xs text-ink-muted">
          该文档可能是纯矢量文字排版页，未嵌入独立光栅图片。可切回「逐页独立图片」将整页高清渲染为图片。
        </p>
        {onSwitchToPerPage && (
          <button
            type="button"
            onClick={onSwitchToPerPage}
            className="om-btn-secondary mt-1 px-3 py-1.5 text-xs"
          >
            切回逐页渲染导出
          </button>
        )}
      </section>
    );
  }

  const namingMode = workflowPrefs?.defaultExportNaming ?? 'suffix';

  const saveSingle = async (item: RenderedImageResult) => {
    const exportName = applyExportNamingRule(item.file.name, namingMode);
    const saved = await bridge.saveFileDialog({
      title: `保存 ${exportName}`,
      defaultFileName: exportName,
      filters: [{ name: '图片文件', extensions: [item.file.extension || 'png'] }],
      content: item.file.bytes,
    });
    if (saved) onToast(`已保存 ${exportName}`, 'success');
  };

  const copySingle = async (item: RenderedImageResult) => {
    const ok = await bridge.copyImage(item.file.bytes, item.file.mimeType || 'image/png');
    if (ok) {
      setCopiedId(item.file.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === item.file.id ? null : cur)), 1600);
      onToast('已复制图片，可直接 Ctrl+V 发微信', 'success');
    } else {
      onToast('当前环境不支持直接写入图片剪贴板，请点击保存图片', 'warning');
    }
  };

  const stem = sourceName.replace(/\.pdf$/i, '') || 'pdf-images';

  return (
    <section className="space-y-3">
      {autoSegmented && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            拼接总高度超出单张图片安全高度上限（16000px），已自动分段生成 {results.length} 张超长图以防黑图或截断。
          </span>
        </div>
      )}

      <OutputActionBar
        outputs={results.map((r) => r.file)}
        currentToolId="pdf-to-image"
        zipFileName={`${stem}_images.zip`}
        onSaveToTray={onAddToTray}
        onRelayToTool={onRelayToTool}
        onSaved={(msg) => onToast(msg, 'success')}
      />

      <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-3">
        {results.map((item, idx) => (
          <div
            key={item.file.id}
            className="group overflow-hidden rounded-xl border border-line bg-surface shadow-soft"
          >
            <button
              type="button"
              onClick={() => setLightboxIndex(idx)}
              className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-sidebar/70"
            >
              <img src={item.previewUrl} alt={item.label} className="h-full w-full object-contain" />
              <span className="absolute inset-0 flex items-center justify-center bg-slate-950/35 opacity-0 transition-opacity group-hover:opacity-100">
                <span className="inline-flex items-center gap-1 rounded-lg bg-surface/95 px-2.5 py-1 text-2xs font-semibold text-ink shadow">
                  <Eye className="h-3.5 w-3.5 text-accent-ink" />
                  大图预览
                </span>
              </span>
            </button>
            <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-ink">{item.label}</div>
                <div className="font-mono text-3xs text-ink-subtle tabular-nums">
                  {item.width}×{item.height} · {formatFileSize(item.file.size)}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => void copySingle(item)}
                  className="om-icon-btn h-7 w-7"
                  title="复制图片到剪贴板"
                  aria-label={`复制 ${item.label}`}
                >
                  {copiedId === item.file.id ? (
                    <Check className="h-3.5 w-3.5 text-success" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void saveSingle(item)}
                  className="om-icon-btn h-7 w-7"
                  title="单独保存此图"
                  aria-label={`保存 ${item.label}`}
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <ResultsLightbox
        results={results}
        activeIndex={lightboxIndex}
        isWorkspaceActive={isWorkspaceActive}
        copiedId={copiedId}
        namingMode={namingMode}
        onChangeIndex={setLightboxIndex}
        onSaveSingle={(item) => void saveSingle(item)}
        onCopyImage={(item) => void copySingle(item)}
      />
    </section>
  );
};
