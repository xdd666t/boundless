import React, { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Download, Eye, ImageOff, X } from 'lucide-react';
import {
  applyExportNamingRule,
  OutputActionBar,
  useWorkflowRuntime,
  type OfficeFileItem,
  type ToolId,
} from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { MoteLightbox } from '@boundless/workshop-sdk';
import { formatFileSize } from '../../../shared/utils';
import type { WordMediaAsset } from '../types';

const WordMediaLightbox: React.FC<{
  assets: readonly WordMediaAsset[];
  activeIndex: number | null;
  isWorkspaceActive: boolean;
  dims: Record<string, { w: number; h: number }>;
  copiedId: string | null;
  namingMode: 'suffix' | 'timestamp' | 'original';
  onChangeIndex: (next: number | null) => void;
  onCopyOne: (item: WordMediaAsset) => void;
  onSaveOne: (item: WordMediaAsset) => void;
}> = ({ assets, activeIndex, isWorkspaceActive, dims, copiedId, namingMode, onChangeIndex, onCopyOne, onSaveOne }) => {
  const item = activeIndex !== null ? assets[activeIndex] ?? null : null;
  const exportName = item ? applyExportNamingRule(item.file.name, namingMode) : '';
  const dim = item ? dims[item.id] : undefined;

  useEffect(() => {
    if (!isWorkspaceActive || activeIndex === null || assets.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onChangeIndex((activeIndex - 1 + assets.length) % assets.length);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onChangeIndex((activeIndex + 1) % assets.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isWorkspaceActive, activeIndex, assets.length, onChangeIndex]);

  return (
    <MoteLightbox open={Boolean(item)} onClose={() => onChangeIndex(null)} ariaLabel={exportName || '原图预览'}>
      {item && activeIndex !== null && (
        <div className="relative flex max-h-[90vh] w-full max-w-[92vw] flex-col items-center gap-3">
          <div className="flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900/[0.92] px-4 py-2 text-xs text-white">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 rounded bg-white/15 px-1.5 py-0.5 font-mono text-2xs tabular-nums">
                {activeIndex + 1} / {assets.length}
              </span>
              <span className="truncate font-semibold" title={exportName}>
                {exportName}{dim ? ` (${dim.w}×${dim.h})` : ''}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onCopyOne(item)}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-2xs font-medium text-white hover:bg-white/20"
              >
                {copiedId === item.id ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedId === item.id ? '已复制' : '复制图片'}
              </button>
              <button type="button" onClick={() => onSaveOne(item)} className="om-btn-primary px-2.5 py-1 text-2xs">
                <Download className="h-3.5 w-3.5" />
                保存此原图
              </button>
              <button type="button" onClick={() => onChangeIndex(null)} className="rounded-lg p-1 text-white/80 hover:bg-white/10 hover:text-white" aria-label="关闭预览">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="relative flex w-full max-w-4xl items-center justify-center">
            {assets.length > 1 && (
              <button type="button" onClick={() => onChangeIndex((activeIndex - 1 + assets.length) % assets.length)} aria-label="上一张" className="absolute left-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/75 text-white shadow hover:bg-slate-900">
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            <div className="flex max-h-[76vh] items-center justify-center overflow-hidden rounded-xl bg-white p-3 shadow-2xl">
              <img src={item.previewUrl} alt={exportName} className="max-h-[72vh] max-w-[82vw] object-contain" />
            </div>
            {assets.length > 1 && (
              <button type="button" onClick={() => onChangeIndex((activeIndex + 1) % assets.length)} aria-label="下一张" className="absolute right-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/75 text-white shadow hover:bg-slate-900">
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      )}
    </MoteLightbox>
  );
};

export interface WordMediaTabProps {
  assets: readonly WordMediaAsset[];
  scanned: boolean;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const WordMediaTab: React.FC<WordMediaTabProps> = ({
  assets,
  scanned,
  onAddToTray,
  onRelayToTool,
  onToast,
}) => {
  const bridge = usePlatform();
  const { workflowPrefs, isWorkspaceActive = true } = useWorkflowRuntime();
  const namingMode = workflowPrefs?.defaultExportNaming ?? 'suffix';
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [dims, setDims] = useState<Record<string, { w: number; h: number }>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!isWorkspaceActive) setLightboxIdx(null);
  }, [isWorkspaceActive]);

  useEffect(() => {
    setLightboxIdx(null);
    setDims({});
  }, [assets]);

  if (!scanned) return null;

  if (assets.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong bg-sidebar/40 py-10 text-center">
        <ImageOff className="h-8 w-8 text-ink-subtle" />
        <div className="text-xs font-semibold text-ink">该 Word 文档中未包含内嵌图片</div>
      </div>
    );
  }

  const copyOne = async (item: WordMediaAsset) => {
    const ok = await bridge.copyImage(item.file.bytes, item.file.mimeType || 'image/png');
    if (ok) {
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1600);
      onToast('已复制图片，可直接 Ctrl+V 粘贴到 PPT / 微信', 'success');
    } else {
      onToast('当前环境不支持直接写入图片剪贴板，请点击保存原图', 'warning');
    }
  };

  const saveOne = async (item: WordMediaAsset) => {
    const exportName = applyExportNamingRule(item.file.name, namingMode);
    const ok = await bridge.saveFileDialog({
      title: `保存 ${exportName}`,
      defaultFileName: exportName,
      filters: [{ name: `${item.extension.toUpperCase()} 图片`, extensions: [item.extension] }],
      content: item.file.bytes,
    });
    if (ok) onToast(`已保存 ${exportName}`, 'success');
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-3">
        {assets.map((item, idx) => {
          const dim = dims[item.id];
          return (
            <div key={item.id} className="group overflow-hidden rounded-xl border border-line bg-surface">
              <button
                type="button"
                onClick={() => setLightboxIdx(idx)}
                className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-sidebar/60 p-2"
              >
                <img
                  src={item.previewUrl}
                  alt={item.name}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setDims((prev) => ({ ...prev, [item.id]: { w: img.naturalWidth, h: img.naturalHeight } }));
                    }
                  }}
                  className="max-h-full max-w-full object-contain"
                />
                {dim && (
                  <span className="absolute right-1.5 top-1.5 rounded bg-black/65 px-1.5 py-0.5 font-mono text-3xs text-white tabular-nums">
                    {dim.w}×{dim.h}
                  </span>
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100">
                  <Eye className="h-5 w-5 text-white" />
                </span>
              </button>
              <div className="flex items-center justify-between gap-1 px-2.5 py-1.5">
                <div className="min-w-0">
                  <div className="truncate text-3xs font-medium text-ink" title={item.name}>{item.name}</div>
                  <div className="font-mono text-3xs text-ink-subtle tabular-nums">{formatFileSize(item.file.size)}</div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button type="button" onClick={() => void copyOne(item)} className="om-icon-btn h-6 w-6" title="复制图片" aria-label={`复制 ${item.name}`}>
                    {copiedId === item.id ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                  <button type="button" onClick={() => void saveOne(item)} className="om-icon-btn h-6 w-6" title="保存原图" aria-label={`保存 ${item.name}`}>
                    <Download className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <OutputActionBar
        outputs={assets.map((a) => a.file)}
        currentToolId="word-studio"
        zipFileName="word-media-images.zip"
        passivePreview
        onSaveToTray={onAddToTray}
        onRelayToTool={onRelayToTool}
        onSaved={(msg) => onToast(msg, 'success')}
      />

      <WordMediaLightbox
        assets={assets}
        activeIndex={lightboxIdx}
        isWorkspaceActive={isWorkspaceActive}
        dims={dims}
        copiedId={copiedId}
        namingMode={namingMode}
        onChangeIndex={setLightboxIdx}
        onCopyOne={(item) => void copyOne(item)}
        onSaveOne={(item) => void saveOne(item)}
      />
    </div>
  );
};
