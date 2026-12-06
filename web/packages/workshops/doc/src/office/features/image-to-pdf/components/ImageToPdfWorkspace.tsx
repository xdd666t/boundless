import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Check, Copy, CreditCard, ImageDown, Images, Play } from 'lucide-react';
import {
  FileDropZone,
  formatRejectedFilesNotice,
  OutputActionBar,
  useConsumePendingFiles,
  useToolPreferences,
  useWorkflowRuntime,
  type OfficeFileItem,
} from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { ProgressBar } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import type { ImageToPdfWorkspaceProps } from '../contracts';
import {
  ACCEPTED_IMAGE_EXTS,
  isAcceptedImageFileName,
  nextImageRotation,
  probeImageUrlDimensions,
  sortStagedImagesNaturally,
  useImageClipboardPaste,
  useTrackedImageStaging,
} from '../hooks/useImageToPdfHelpers';
import {
  buildGeneralImagePdf,
  buildIdCardA4Pdf,
  buildIdCardA4Png,
} from '../services/imageToPdfEngine';
import {
  DEFAULT_ID_CARD_OPTIONS,
  DEFAULT_ID_WATERMARK,
  type IdCardOptions,
  type IdCardWatermarkConfig,
  type ImageToPdfMode,
  type MarginPreset,
  type PageOrientation,
  type PageSizePreset,
  type StagedImageItem,
} from '../types';
import { GeneralImageGrid } from './GeneralImageGrid';
import { IdCardModePanel } from './IdCardModePanel';

const PLACEHOLDER_XX_RE = /XX/i;

const ModeToolbar: React.FC<{
  mode: ImageToPdfMode;
  imageCount: number;
  canBuild: boolean;
  building: boolean;
  onChangeMode: (next: ImageToPdfMode) => void;
  onBuildPdf: () => void;
  onBuildPng: () => void;
}> = (p) => (
  <div className="flex flex-wrap items-center justify-between gap-2">
    <div role="tablist" aria-label="图片转 PDF 模式" className="inline-flex flex-nowrap rounded-xl border border-line bg-surface-muted p-0.5">
      <button
        type="button"
        role="tab"
        aria-selected={p.mode === 'general'}
        onClick={() => p.onChangeMode('general')}
        className={cn(
          'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
          p.mode === 'general' ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
        )}
      >
        <Images className="h-3.5 w-3.5 shrink-0" />
        多图合PDF
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={p.mode === 'id-card'}
        onClick={() => p.onChangeMode('id-card')}
        className={cn(
          'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
          p.mode === 'id-card' ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
        )}
      >
        <CreditCard className="h-3.5 w-3.5 shrink-0" />
        证件A4合拼
      </button>
    </div>

    <div className="flex flex-wrap items-center gap-1.5">
      {p.mode === 'id-card' && (
        <button
          type="button"
          disabled={!p.canBuild || p.building}
          onClick={p.onBuildPng}
          className="om-btn-secondary px-3 py-1.5 text-xs"
        >
          <ImageDown className="h-3.5 w-3.5 text-accent-ink" />
          导出高清 PNG
        </button>
      )}
      <button
        type="button"
        disabled={!p.canBuild || p.building}
        onClick={p.onBuildPdf}
        className="om-btn-primary px-4 py-1.5 text-xs"
      >
        <Play className="h-3.5 w-3.5" />
        {p.building ? '正在合成...' : p.mode === 'id-card' ? '生成 A4 证件 PDF' : `合成 PDF（${p.imageCount} 页）`}
      </button>
    </div>
  </div>
);

interface BuildOutputPayload {
  mode: ImageToPdfMode;
  exportFormat: 'pdf' | 'png';
  images: readonly StagedImageItem[];
  pageSize: PageSizePreset;
  orientation: PageOrientation;
  margin: MarginPreset;
  front: StagedImageItem | null;
  back: StagedImageItem | null;
  watermark: IdCardWatermarkConfig;
  idCardOptions: IdCardOptions;
  onProgress: (current: number, total: number) => void;
}

async function runImageToPdfBuild(p: BuildOutputPayload): Promise<OfficeFileItem> {
  if (p.mode === 'id-card') {
    return p.exportFormat === 'png'
      ? buildIdCardA4Png({ front: p.front, back: p.back, watermark: p.watermark, idCardOptions: p.idCardOptions })
      : buildIdCardA4Pdf({ front: p.front, back: p.back, watermark: p.watermark, idCardOptions: p.idCardOptions });
  }
  return buildGeneralImagePdf({
    images: p.images,
    options: { pageSize: p.pageSize, orientation: p.orientation, margin: p.margin },
    onProgress: p.onProgress,
  });
}

interface ImageToPdfPersistedPrefs extends Record<string, unknown> {
  mode: ImageToPdfMode;
  pageSize: PageSizePreset;
  orientation: PageOrientation;
  margin: MarginPreset;
  idSizeMode: IdCardOptions['sizeMode'];
  idGrayscaleCopy: boolean;
  idWatermarkEnabled: boolean;
  idWatermarkText: string;
  idWatermarkOpacity: number;
  idWatermarkAngle: number;
  idWatermarkFontSize: number;
}

const DEFAULT_IMAGE_TO_PDF_PREFS: ImageToPdfPersistedPrefs = {
  mode: 'general',
  pageSize: 'a4',
  orientation: 'auto',
  margin: 'narrow',
  idSizeMode: DEFAULT_ID_CARD_OPTIONS.sizeMode,
  idGrayscaleCopy: DEFAULT_ID_CARD_OPTIONS.grayscaleCopy,
  idWatermarkEnabled: DEFAULT_ID_WATERMARK.enabled,
  idWatermarkText: DEFAULT_ID_WATERMARK.text,
  idWatermarkOpacity: DEFAULT_ID_WATERMARK.opacity,
  idWatermarkAngle: DEFAULT_ID_WATERMARK.angleDeg,
  idWatermarkFontSize: DEFAULT_ID_WATERMARK.fontSize,
};

function clampNum(raw: unknown, min: number, max: number, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : fallback;
}

function sanitizeImageToPdfPrefs(
  raw: Record<string, unknown>,
  defaults: ImageToPdfPersistedPrefs
): ImageToPdfPersistedPrefs {
  const mode = raw.mode === 'general' || raw.mode === 'id-card' ? raw.mode : defaults.mode;
  const pageSize = raw.pageSize === 'a4' || raw.pageSize === 'a3' || raw.pageSize === 'fit' ? raw.pageSize : defaults.pageSize;
  const orientation = raw.orientation === 'auto' || raw.orientation === 'portrait' || raw.orientation === 'landscape' ? raw.orientation : defaults.orientation;
  const margin = raw.margin === 'none' || raw.margin === 'narrow' || raw.margin === 'standard' ? raw.margin : defaults.margin;
  const idSizeMode = raw.idSizeMode === 'standard-1to1' || raw.idSizeMode === 'enlarged-125' ? raw.idSizeMode : defaults.idSizeMode;
  const idWatermarkText = typeof raw.idWatermarkText === 'string' && raw.idWatermarkText.length <= 120 ? raw.idWatermarkText : defaults.idWatermarkText;
  return {
    mode,
    pageSize,
    orientation,
    margin,
    idSizeMode,
    idGrayscaleCopy: typeof raw.idGrayscaleCopy === 'boolean' ? raw.idGrayscaleCopy : defaults.idGrayscaleCopy,
    idWatermarkEnabled: typeof raw.idWatermarkEnabled === 'boolean' ? raw.idWatermarkEnabled : defaults.idWatermarkEnabled,
    idWatermarkText,
    idWatermarkOpacity: clampNum(raw.idWatermarkOpacity, 0.08, 0.5, defaults.idWatermarkOpacity),
    idWatermarkAngle: Math.round(clampNum(raw.idWatermarkAngle, -60, 60, defaults.idWatermarkAngle)),
    idWatermarkFontSize: Math.round(clampNum(raw.idWatermarkFontSize, 14, 36, defaults.idWatermarkFontSize)),
  };
}

export const ImageToPdfWorkspace: React.FC<ImageToPdfWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const bridge = usePlatform();
  const { isWorkspaceActive = true } = useWorkflowRuntime();
  const [prefs, updatePrefs] = useToolPreferences('image-to-pdf', DEFAULT_IMAGE_TO_PDF_PREFS, sanitizeImageToPdfPrefs);
  const { mode, pageSize, orientation, margin } = prefs;
  const idCardOptions = useMemo<IdCardOptions>(
    () => ({ sizeMode: prefs.idSizeMode, grayscaleCopy: prefs.idGrayscaleCopy }),
    [prefs.idSizeMode, prefs.idGrayscaleCopy]
  );
  const watermark = useMemo<IdCardWatermarkConfig>(
    () => ({
      enabled: prefs.idWatermarkEnabled,
      text: prefs.idWatermarkText,
      opacity: prefs.idWatermarkOpacity,
      angleDeg: prefs.idWatermarkAngle,
      fontSize: prefs.idWatermarkFontSize,
      color: DEFAULT_ID_WATERMARK.color,
    }),
    [prefs.idWatermarkEnabled, prefs.idWatermarkText, prefs.idWatermarkOpacity, prefs.idWatermarkAngle, prefs.idWatermarkFontSize]
  );
  const [images, setImages] = useState<StagedImageItem[]>([]);
  const [front, setFront] = useState<StagedImageItem | null>(null);
  const [back, setBack] = useState<StagedImageItem | null>(null);
  const [building, setBuilding] = useState(false);
  const [buildProgress, setBuildProgress] = useState<{ current: number; total: number } | null>(null);
  const [outputFiles, setOutputFiles] = useState<OfficeFileItem[]>([]);
  const [copiedPng, setCopiedPng] = useState(false);
  const warnedPlaceholderRef = useRef<string | null>(null);

  const { stageFile, revokeUrl } = useTrackedImageStaging();
  const trayImages = useMemo(() => trayFiles.filter((f) => isAcceptedImageFileName(f.name)), [trayFiles]);
  const clearOutput = useCallback(() => { setOutputFiles([]); setCopiedPng(false); }, []);

  const hydrateDims = useCallback((staged: StagedImageItem) => {
    if (staged.width && staged.height) return;
    void probeImageUrlDimensions(staged.previewUrl).then((dims) => {
      if (!dims) return;
      setImages((prev) => prev.map((it) => (it.id === staged.id ? { ...it, width: dims.width, height: dims.height } : it)));
    });
  }, []);

  const appendFiles = useCallback(
    (files: OfficeFileItem[]): boolean => {
      const valid = files.filter((f) => isAcceptedImageFileName(f.name));
      if (valid.length === 0) return false;
      if (mode === 'id-card') {
        if (front && back) {
          onToast('证件正反面均已填充，请先移除一面再粘贴替换', 'info');
          return false;
        }
        let hasFront = Boolean(front);
        let hasBack = Boolean(back);
        for (const f of valid) {
          if (!hasFront) { setFront(stageFile(f)); hasFront = true; }
          else if (!hasBack) { setBack(stageFile(f)); hasBack = true; }
        }
        clearOutput();
        return true;
      }
      const created: StagedImageItem[] = [];
      setImages((prev) => {
        const seen = new Set(prev.map((item) => item.file.id));
        const fresh = valid.filter((f) => !seen.has(f.id));
        if (fresh.length === 0) return prev;
        const staged = fresh.map(stageFile);
        created.push(...staged);
        return [...prev, ...staged];
      });
      created.forEach(hydrateDims);
      clearOutput();
      return true;
    },
    [mode, front, back, stageFile, clearOutput, hydrateDims, onToast]
  );

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, (files) => { appendFiles(files); });
  useImageClipboardPaste(appendFiles, onToast, isWorkspaceActive);

  const handleBuild = async (exportFormat: 'pdf' | 'png' = 'pdf') => {
    if (building) return;
    const trimmedWm = watermark.text.trim();
    if (mode === 'id-card' && watermark.enabled && trimmedWm && PLACEHOLDER_XX_RE.test(trimmedWm) && warnedPlaceholderRef.current !== trimmedWm) {
      warnedPlaceholderRef.current = trimmedWm;
      onToast('水印仍包含占位符 "XX"，请替换为具体用途后再导出，或再次点击强制导出', 'warning');
      return;
    }
    setBuilding(true);
    setBuildProgress(mode === 'general' ? { current: 0, total: images.length } : null);
    try {
      const output = await runImageToPdfBuild({
        mode, exportFormat, images, pageSize, orientation, margin, front, back, watermark, idCardOptions,
        onProgress: (current, total) => setBuildProgress({ current, total }),
      });
      setOutputFiles([output]);
      setCopiedPng(false);
      onRecordHistory({
        toolId: 'image-to-pdf',
        toolName: '图片转 PDF',
        inputNames: mode === 'id-card' ? [front?.file.name, back?.file.name].filter((n): n is string => Boolean(n)) : images.map((i) => i.file.name),
        outputNames: [output.name],
        summary: mode === 'id-card'
          ? `证件正反面 A4 合拼 ${exportFormat.toUpperCase()}${watermark.enabled && trimmedWm ? '（含防盗水印）' : ''}`
          : `合成 ${images.length} 张图片为 ${pageSize.toUpperCase()} PDF`,
        status: 'success',
      });
      onToast(`已生成 ${output.name}`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '生成失败', 'error');
    } finally {
      setBuilding(false);
      setBuildProgress(null);
    }
  };

  const handleCopyOutputPng = async () => {
    const png = outputFiles[0];
    if (!png || png.extension !== 'png') return;
    if (await bridge.copyImage(png.bytes, png.mimeType || 'image/png')) {
      setCopiedPng(true);
      onToast('已复制图片，可直接 Ctrl+V 发微信', 'success');
    } else {
      onToast('当前环境不支持直接写入图片剪贴板，请点击保存文件', 'warning');
    }
  };

  const handleWatermarkPatch = (patch: Partial<IdCardWatermarkConfig>) => {
    if (patch.text !== undefined) warnedPlaceholderRef.current = null;
    const prefPatch: Partial<ImageToPdfPersistedPrefs> = {};
    if (patch.enabled !== undefined) prefPatch.idWatermarkEnabled = patch.enabled;
    if (patch.text !== undefined) prefPatch.idWatermarkText = patch.text;
    if (patch.opacity !== undefined) prefPatch.idWatermarkOpacity = patch.opacity;
    if (patch.angleDeg !== undefined) prefPatch.idWatermarkAngle = patch.angleDeg;
    if (patch.fontSize !== undefined) prefPatch.idWatermarkFontSize = patch.fontSize;
    const isImmediate = patch.enabled !== undefined && Object.keys(patch).length === 1;
    updatePrefs(prefPatch, { immediate: isImmediate });
    clearOutput();
  };

  const canBuild = mode === 'id-card' ? Boolean(front || back) : images.length > 0;
  const singleOutputIsPng = outputFiles.length === 1 && outputFiles[0].extension === 'png';

  return (
    <div className="space-y-4">
      <ModeToolbar
        mode={mode}
        imageCount={images.length}
        canBuild={canBuild}
        building={building}
        onChangeMode={(next) => { updatePrefs({ mode: next }); clearOutput(); }}
        onBuildPdf={() => void handleBuild('pdf')}
        onBuildPng={() => void handleBuild('png')}
      />

      {buildProgress && (
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <ProgressBar
            value={buildProgress.total > 0 ? (buildProgress.current / buildProgress.total) * 100 : 0}
            label="正在转码并合成 PDF 页面..."
            detail={`${buildProgress.current} / ${buildProgress.total}`}
          />
        </div>
      )}

      {mode === 'general' ? (
        <>
          <FileDropZone
            compact={images.length > 0}
            acceptedExtensions={ACCEPTED_IMAGE_EXTS}
            multiple
            title="拖入多张图片、点击选择或按 Ctrl+V 直接粘贴截图"
            subtitle="支持 PNG / JPG / WebP / BMP · 自动无损转码 · 拖拽调整页序"
            trayFiles={trayFiles}
            onFilesSelected={(files) => { appendFiles(files); }}
            onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('PNG/JPG/WebP/BMP 图片', names), 'warning')}
          />
          <GeneralImageGrid
            images={images}
            pageSize={pageSize}
            orientation={orientation}
            margin={margin}
            onChangePageSize={(v) => { updatePrefs({ pageSize: v }); clearOutput(); }}
            onChangeOrientation={(v) => { updatePrefs({ orientation: v }); clearOutput(); }}
            onChangeMargin={(v) => { updatePrefs({ margin: v }); clearOutput(); }}
            onReorder={(from, to) => {
              setImages((prev) => { const next = [...prev]; const [m] = next.splice(from, 1); next.splice(to, 0, m); return next; });
              clearOutput();
            }}
            onNaturalSort={() => { setImages((prev) => sortStagedImagesNaturally(prev)); clearOutput(); }}
            onReverseOrder={() => { setImages((prev) => [...prev].reverse()); clearOutput(); }}
            onRotateAll={() => { setImages((prev) => prev.map((i) => ({ ...i, rotation: nextImageRotation(i.rotation) }))); clearOutput(); }}
            onRotate={(id) => { setImages((prev) => prev.map((i) => (i.id === id ? { ...i, rotation: nextImageRotation(i.rotation) } : i))); clearOutput(); }}
            onRemove={(id) => { setImages((prev) => { revokeUrl(prev.find((i) => i.id === id)?.previewUrl); return prev.filter((i) => i.id !== id); }); clearOutput(); }}
            onClear={() => { images.forEach((i) => revokeUrl(i.previewUrl)); setImages([]); clearOutput(); }}
          />
        </>
      ) : (
        <IdCardModePanel
          front={front}
          back={back}
          trayImages={trayImages}
          watermark={watermark}
          idCardOptions={idCardOptions}
          onSetSide={(side, file) => {
            if (side === 'front') { revokeUrl(front?.previewUrl); setFront(file ? stageFile(file) : null); }
            else { revokeUrl(back?.previewUrl); setBack(file ? stageFile(file) : null); }
            clearOutput();
          }}
          onSwapSides={() => { setFront(back); setBack(front); clearOutput(); }}
          onRotateSide={(side) => {
            if (side === 'front' && front) setFront({ ...front, rotation: nextImageRotation(front.rotation) });
            if (side === 'back' && back) setBack({ ...back, rotation: nextImageRotation(back.rotation) });
            clearOutput();
          }}
          onChangeWatermark={handleWatermarkPatch}
          onChangeOptions={(patch) => {
            updatePrefs({
              ...(patch.sizeMode !== undefined ? { idSizeMode: patch.sizeMode } : {}),
              ...(patch.grayscaleCopy !== undefined ? { idGrayscaleCopy: patch.grayscaleCopy } : {}),
            });
            clearOutput();
          }}
          onRejectFile={(name) => onToast(`仅支持 PNG/JPG/WebP/BMP 图片，已忽略：${name}`, 'warning')}
        />
      )}

      {outputFiles.length > 0 && (
        <div className="space-y-2">
          <OutputActionBar outputs={outputFiles} currentToolId="image-to-pdf" onSaveToTray={onAddToTray} onRelayToTool={onRelayToTool} onSaved={(msg) => onToast(msg, 'success')} />
          {singleOutputIsPng && (
            <div className="flex justify-end">
              <button type="button" onClick={() => void handleCopyOutputPng()} className="om-btn-secondary px-3 py-1.5 text-xs">
                {copiedPng ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5 text-accent-ink" />}
                {copiedPng ? '已复制图片，可 Ctrl+V 粘贴' : '复制 A4 高清图到剪贴板'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
