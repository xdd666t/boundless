import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownAZ, ArrowUpDown, GripVertical, Presentation, Trash2 } from 'lucide-react';
import {
  createOfficeFileFromNativeFile,
  FileDropZone,
  formatRejectedFilesNotice,
  OutputActionBar,
  type OfficeFileItem,
  type ToolId,
} from '../../../business';
import { getDropIndicatorClass, isEditableEventTarget, useListDragReorder, useTwoStepConfirm } from '../../../shared/hooks';
import { ToggleSwitch } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import { buildPptxFromImages } from '../services/pptCompressAndBuild';
import type { PptStudioPersistedPrefs } from '../services/pptPrefs';
import type { PptImageFitMode, PptLayoutPreset, StagedPptImage } from '../types';

const BG_PRESETS = [
  { label: '纯净纯白', short: '纯白', value: '#ffffff' },
  { label: '纸感浅灰', short: '浅灰', value: '#f8fafc' },
  { label: '深黑影院', short: '深黑', value: '#0f172a' },
  { label: '高级深灰', short: '深灰', value: '#334155' },
];

export interface PptImagesToPptTabProps {
  images: readonly StagedPptImage[];
  trayFiles: readonly OfficeFileItem[];
  isActiveTab: boolean;
  persistedPrefs?: PptStudioPersistedPrefs;
  onPatchPrefs?: (patch: Partial<PptStudioPersistedPrefs>) => void;
  onAddImages: (files: readonly OfficeFileItem[]) => void;
  onReorderImages: (fromIdx: number, toIdx: number) => void;
  onSortImagesNaturally: () => void;
  onReverseImages: () => void;
  onRemoveImage: (uid: string) => void;
  onClearImages: () => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory: (entry: { toolId: ToolId; toolName: string; inputNames: string[]; outputNames: string[]; summary: string; status: 'success' | 'error' }) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

function useClipboardImagePaste(params: {
  enabled: boolean;
  onPasted: (files: OfficeFileItem[]) => void;
  onToast: PptImagesToPptTabProps['onToast'];
}) {
  const { enabled, onPasted, onToast } = params;
  useEffect(() => {
    if (!enabled) return;
    const onPaste = (e: ClipboardEvent) => {
      if (isEditableEventTarget(e.target) || document.querySelector('[role="dialog"]')) return;
      const pasted: File[] = [];
      for (const item of Array.from(e.clipboardData?.items ?? [])) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) pasted.push(f);
        }
      }
      if (pasted.length === 0) return;
      e.preventDefault();
      void Promise.all(
        pasted.map((f, idx) =>
          createOfficeFileFromNativeFile(
            new File([f], f.name || `截图_${Date.now()}_${idx + 1}.png`, { type: f.type || 'image/png' }),
            'local'
          )
        )
      ).then((created) => {
        onPasted(created);
        onToast(`已从剪贴板粘贴 ${created.length} 张图片`, 'success');
      });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [enabled, onPasted, onToast]);
}

export const PptImagesToPptTab: React.FC<PptImagesToPptTabProps> = ({
  images,
  trayFiles,
  isActiveTab,
  persistedPrefs,
  onPatchPrefs,
  onAddImages,
  onReorderImages,
  onSortImagesNaturally,
  onReverseImages,
  onRemoveImage,
  onClearImages,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [localLayout, setLocalLayout] = useState<PptLayoutPreset>('16x9');
  const [localFitMode, setLocalFitMode] = useState<PptImageFitMode>('contain');
  const [localBgColor, setLocalBgColor] = useState('#ffffff');
  const [deckTitle, setDeckTitle] = useState('');
  const [localCover, setLocalCover] = useState(false);
  const [localPageNum, setLocalPageNum] = useState(false);
  const [localCaption, setLocalCaption] = useState(false);

  const layout = persistedPrefs?.imgAspect ?? localLayout;
  const setLayout = (v: PptLayoutPreset) => (onPatchPrefs ? onPatchPrefs({ imgAspect: v }) : setLocalLayout(v));
  const fitMode = persistedPrefs?.imgFitMode ?? localFitMode;
  const setFitMode = (v: PptImageFitMode) => (onPatchPrefs ? onPatchPrefs({ imgFitMode: v }) : setLocalFitMode(v));
  const bgColor = persistedPrefs?.imgBgColor ?? localBgColor;
  const setBgColor = (v: string) => (onPatchPrefs ? onPatchPrefs({ imgBgColor: v }) : setLocalBgColor(v));
  const generateCover = persistedPrefs?.imgIncludeCover ?? localCover;
  const setGenerateCover = (v: boolean) => (onPatchPrefs ? onPatchPrefs({ imgIncludeCover: v }) : setLocalCover(v));
  const showPageNumber = persistedPrefs?.imgIncludePageNum ?? localPageNum;
  const setShowPageNumber = (v: boolean) => (onPatchPrefs ? onPatchPrefs({ imgIncludePageNum: v }) : setLocalPageNum(v));
  const showCaption = persistedPrefs?.imgShowCaption ?? localCaption;
  const setShowCaption = (v: boolean) => (onPatchPrefs ? onPatchPrefs({ imgShowCaption: v }) : setLocalCaption(v));
  const [building, setBuilding] = useState(false);
  const [outputFile, setOutputFile] = useState<OfficeFileItem | null>(null);
  const clearConfirm = useTwoStepConfirm(images.length);

  const handlePastedImages = useCallback(
    (created: OfficeFileItem[]) => {
      onAddImages(created);
      setOutputFile(null);
    },
    [onAddImages]
  );

  useClipboardImagePaste({
    enabled: isActiveTab && !building,
    onPasted: handlePastedImages,
    onToast,
  });

  const dnd = useListDragReorder({
    itemCount: images.length,
    axis: 'horizontal',
    disabled: building,
    mimeType: 'application/x-om-ppt-img-idx',
    onReorder: (from, to) => { onReorderImages(from, to); setOutputFile(null); },
  });

  const handleBuild = async () => {
    if (images.length === 0 || building) return;
    setBuilding(true);
    setOutputFile(null);
    try {
      const out = await buildPptxFromImages({
        files: images.map((i) => i.file),
        layout,
        fitMode,
        backgroundColor: bgColor,
        showFileNameCaption: showCaption,
        title: deckTitle,
        generateCover,
        showPageNumber,
      });
      setOutputFile(out);
      onRecordHistory({
        toolId: 'ppt-studio',
        toolName: 'PPT 演示工坊',
        inputNames: images.map((i) => i.file.name),
        outputNames: [out.name],
        summary: `${images.length} 张图片生成 ${layout} 演示文稿${generateCover ? '（含封面）' : ''}`,
        status: 'success',
      });
      onToast(`已生成 ${out.name}`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '生成 PPT 失败', 'error');
    } finally {
      setBuilding(false);
    }
  };

  return (
    <div className="space-y-3">
      <FileDropZone
        compact={images.length > 0}
        acceptedExtensions={['png', 'jpg', 'jpeg', 'webp']}
        multiple
        trayFiles={trayFiles}
        onFilesSelected={(incoming) => { if (!building) { onAddImages(incoming); setOutputFile(null); } }}
        onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('PNG/JPG/WebP 图片', names), 'warning')}
        title="批量拖入图片或按 Ctrl+V 粘贴截图，极速排版生成演示文稿 (.pptx)"
        subtitle="所见即所得卡片预览 · 支持拖拽/自然排序 · 可选封面页、右下角页码与文件名标注"
      />

      <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <span className="block text-2xs font-semibold text-ink">幻灯片比例</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(['16x9', '4x3'] as const).map((l) => (
                <button key={l} type="button" disabled={building} onClick={() => { setLayout(l); setOutputFile(null); }} className={cn('whitespace-nowrap rounded-lg border py-1.5 text-2xs font-semibold disabled:opacity-50', layout === l ? 'border-accent bg-accent text-accent-contrast' : 'border-line bg-sidebar/40 text-ink-muted')}>
                  {l === '16x9' ? '16:9 宽屏' : '4:3 标准'}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <span className="block text-2xs font-semibold text-ink">图片填充方式</span>
            <div className="grid grid-cols-2 gap-1.5">
              {([{ id: 'contain', label: '完整居中' }, { id: 'cover', label: '铺满裁切' }] as const).map((f) => (
                <button key={f.id} type="button" disabled={building} onClick={() => { setFitMode(f.id); setOutputFile(null); }} className={cn('whitespace-nowrap rounded-lg border py-1.5 text-2xs font-semibold disabled:opacity-50', fitMode === f.id ? 'border-accent bg-accent text-accent-contrast' : 'border-line bg-sidebar/40 text-ink-muted')}>
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <span className="block text-2xs font-semibold text-ink">画布背景色</span>
            <div className="grid grid-cols-4 gap-1">
              {BG_PRESETS.map((bg) => (
                <button key={bg.value} type="button" disabled={building} title={bg.label} onClick={() => { setBgColor(bg.value); setOutputFile(null); }} className={cn('flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border py-1.5 text-3xs font-medium disabled:opacity-50', bgColor === bg.value ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-muted')}>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-line-strong" style={{ backgroundColor: bg.value }} />
                  {bg.short}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line/70 pt-2.5">
          <input
            type="text"
            aria-label="演示文稿标题"
            disabled={building}
            value={deckTitle}
            onChange={(e) => { setDeckTitle(e.target.value); setOutputFile(null); }}
            placeholder="演示标题 / 输出文件名（可选，如 Q3 产品汇报）"
            className="om-input max-w-xs py-1 text-xs"
          />
          <ToggleSwitch checked={generateCover} disabled={building} onChange={(v) => { setGenerateCover(v); setOutputFile(null); }} label="自动生成封面页" className="border-0 bg-transparent px-1 py-0" />
          <ToggleSwitch checked={showPageNumber} disabled={building} onChange={(v) => { setShowPageNumber(v); setOutputFile(null); }} label="右下角页码 (1/N)" className="border-0 bg-transparent px-1 py-0" />
          <ToggleSwitch checked={showCaption} disabled={building} onChange={(v) => { setShowCaption(v); setOutputFile(null); }} label="底部文件名" className="border-0 bg-transparent px-1 py-0" />
        </div>
      </div>

      {images.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-line bg-surface p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-ink">已选图片顺序（{images.length} 张 · 拖拽卡片调序）</span>
            <div className="flex items-center gap-1.5">
              <button type="button" disabled={building || images.length <= 1} onClick={() => { onSortImagesNaturally(); setOutputFile(null); }} className="om-btn-secondary px-2 py-1 text-3xs">
                <ArrowDownAZ className="h-3 w-3 text-accent-ink" />
                自然排序
              </button>
              <button type="button" disabled={building || images.length <= 1} onClick={() => { onReverseImages(); setOutputFile(null); }} className="om-btn-secondary px-2 py-1 text-3xs">
                <ArrowUpDown className="h-3 w-3 text-accent-ink" />
                倒序
              </button>
              <button
                type="button"
                disabled={building}
                onClick={() => clearConfirm.trigger(() => { onClearImages(); setOutputFile(null); })}
                className={cn('rounded-md px-2 py-1 text-2xs font-medium transition disabled:opacity-45', clearConfirm.confirming ? 'bg-danger text-white' : 'text-ink-subtle hover:text-rose-500')}
              >
                {clearConfirm.confirming ? '确认清空?' : '清空'}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-2.5">
            {images.map((item, idx) => (
              <div
                key={item.uid}
                tabIndex={0}
                title="拖拽调整幻灯片顺序，或聚焦后按 Alt+←/→ 微调"
                {...dnd.getItemProps(idx)}
                className={cn(
                  'relative overflow-hidden rounded-xl border border-line bg-sidebar/30 transition-colors hover:border-accent/45 focus:outline-none focus-visible:border-accent',
                  images.length > 1 && !building && 'cursor-grab active:cursor-grabbing',
                  dnd.draggingIndex === idx && 'opacity-45',
                  getDropIndicatorClass('horizontal', dnd.getDropPosition(idx))
                )}
              >
                <div
                  className={cn('relative w-full overflow-hidden p-1.5', layout === '4x3' ? 'aspect-[4/3]' : 'aspect-video')}
                  style={{ backgroundColor: bgColor }}
                >
                  <img
                    src={item.previewUrl}
                    alt={item.file.name}
                    className={cn('h-full w-full', fitMode === 'cover' ? 'object-cover' : 'object-contain')}
                  />
                  <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-3xs text-white">
                    <GripVertical className="h-2.5 w-2.5 opacity-80" aria-hidden="true" />
                    P{idx + 1}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 px-2 py-1">
                  <span className="truncate text-3xs text-ink" title={item.file.name}>{item.file.name}</span>
                  <button
                    type="button"
                    disabled={building}
                    onClick={() => { onRemoveImage(item.uid); setOutputFile(null); }}
                    className="om-icon-btn h-5 w-5 shrink-0 text-ink-subtle hover:text-rose-500 disabled:opacity-40"
                    aria-label={`移除 ${item.file.name}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <button type="button" disabled={images.length === 0 || building} onClick={() => void handleBuild()} className="om-btn-primary px-5 py-2 text-xs">
          <Presentation className="h-3.5 w-3.5" />
          {building ? '正在合成 PPTX...' : `生成演示文稿（${images.length + (generateCover ? 1 : 0)} 页）`}
        </button>
      </div>

      {outputFile && (
        <OutputActionBar outputs={[outputFile]} currentToolId="ppt-studio" onSaveToTray={onAddToTray} onRelayToTool={onRelayToTool} onSaved={(msg) => onToast(msg, 'success')} />
      )}
    </div>
  );
};
