import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Droplets,
  FileSignature,
  Hash,
  Layers,
  Lock,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  createOfficeFileFromBytes,
  FileDropZone,
  formatRejectedFilesNotice,
  OutputActionBar,
  useConsumePendingFiles,
  useToolPreferences,
  type OfficeFileItem,
} from '../../../business';
import { useDeferredUnmount } from '../../../shared/hooks';
import { cn } from '../../../shared/utils';
import type { PdfWatermarkStampWorkspaceProps } from '../contracts';
import { evaluateLayersForExport, officeImageToDataUrl } from '../services/layerValidation';
import { formatWatermarkPdfError, resolveActiveStampDataUrl } from '../services/stampGeometry';
import {
  buildLayersMapFromPrefs,
  DEFAULT_WATERMARK_STAMP_PREFS,
  extractHeaderFooterPatch,
  extractStampPatch,
  extractWatermarkPatch,
  sanitizeWatermarkStampPrefs,
  type WatermarkStampPersistedPrefs,
} from '../services/watermarkPrefs';
import {
  applyCompositeLayersToPdf,
  buildCompositeOutputName,
  processStampPreviewUrl,
  renderPdfPreviewPage,
} from '../services/watermarkStampEngine';
import {
  DEFAULT_HEADER_FOOTER_CONFIG,
  DEFAULT_STAMP_CONFIG,
  DEFAULT_WATERMARK_CONFIG,
  type EnabledLayersMap,
  type HeaderFooterConfig,
  type PdfPreviewSnapshot,
  type StampConfig,
  type StampTabMode,
  type WatermarkConfig,
} from '../types';
import { HeaderFooterTabPanel } from './HeaderFooterTabPanel';
import { LivePdfPreviewStage } from './LivePdfPreviewStage';
import { StampTabPanel } from './StampTabPanel';
import { WatermarkTabPanel } from './WatermarkTabPanel';

const TABS: Array<{ id: StampTabMode; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'watermark', label: '水印', icon: Droplets },
  { id: 'header-footer', label: '页眉页码', icon: Hash },
  { id: 'stamp', label: '签章骑缝', icon: FileSignature },
];

const ACCEPTED_EXTS = ['pdf', 'png', 'jpg', 'jpeg', 'webp'] as const;
const IMAGE_EXT_SET = new Set(['png', 'jpg', 'jpeg', 'webp']);

const PdfLoadErrorCard: React.FC<{
  sourceFile: OfficeFileItem;
  error: { message: string; isEncrypted: boolean };
  onRelayToSecurity: () => void;
}> = ({ sourceFile, error, onRelayToSecurity }) => (
  <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger/35 bg-danger/10 px-4 py-3.5 text-xs">
    <div className="flex min-w-0 items-start gap-2.5">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
      <div className="min-w-0 space-y-0.5">
        <div className="truncate font-bold text-ink" title={sourceFile.name}>无法预览「{sourceFile.name}」</div>
        <p className="text-2xs text-ink-muted">{error.message}</p>
      </div>
    </div>
    {error.isEncrypted && (
      <button type="button" onClick={onRelayToSecurity} className="om-btn-primary shrink-0 px-3 py-1.5 text-2xs">
        <Lock className="h-3.5 w-3.5" />
        一键送往「PDF 安全锁」解密
      </button>
    )}
  </div>
);

const LayerControlsBar: React.FC<{
  activeTab: StampTabMode;
  enabledLayers: EnabledLayersMap;
  onSelectTab: (tab: StampTabMode) => void;
  onToggleLayer: (tab: StampTabMode) => void;
}> = ({ activeTab, enabledLayers, onSelectTab, onToggleLayer }) => (
  <div className="space-y-2">
    <div role="tablist" aria-label="PDF 水印与签章模式" className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-sidebar/60 p-1">
      {TABS.map((t) => {
        const Icon = t.icon;
        const active = activeTab === t.id;
        const enabled = enabledLayers[t.id];
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelectTab(t.id)}
            className={cn(
              'relative flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-2xs font-semibold transition',
              active ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
            )}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t.label}</span>
            {enabled && (
              <span
                aria-label={`${t.label}图层已启用`}
                className={cn('h-1.5 w-1.5 shrink-0 rounded-full', active ? 'bg-accent-contrast' : 'bg-emerald-500')}
              />
            )}
          </button>
        );
      })}
    </div>

    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/70 bg-sidebar/35 px-2.5 py-1.5 text-3xs">
      <span className="text-ink-muted">同屏合成图层（可多选一次性合成）：</span>
      <div className="flex items-center gap-2">
        {TABS.map((t) => (
          <label key={t.id} className="inline-flex cursor-pointer items-center gap-1 text-ink">
            <input
              type="checkbox"
              checked={enabledLayers[t.id]}
              onChange={() => onToggleLayer(t.id)}
              className="h-3.5 w-3.5 rounded accent-accent"
            />
            <span>{t.label}</span>
          </label>
        ))}
      </div>
    </div>
  </div>
);

const WorkspaceOutputSection: React.FC<{
  outputFile: OfficeFileItem | null;
  onUseAsDraft: () => void;
  onAddToTray: PdfWatermarkStampWorkspaceProps['onAddToTray'];
  onRelayToTool: PdfWatermarkStampWorkspaceProps['onRelayToTool'];
  onToast: PdfWatermarkStampWorkspaceProps['onToast'];
}> = ({ outputFile, onUseAsDraft, onAddToTray, onRelayToTool, onToast }) => {
  if (!outputFile) return null;
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/35 bg-accent-soft/45 px-3.5 py-2">
        <span className="text-2xs font-medium text-ink">
          想在刚才的成果上继续叠加其他元素？（已自动防重影保护）
        </span>
        <button type="button" onClick={onUseAsDraft} className="om-btn-primary px-3 py-1 text-2xs">
          <Layers className="h-3.5 w-3.5" />
          作为当前底稿继续叠加
        </button>
      </div>
      <OutputActionBar
        outputs={[outputFile]}
        currentToolId="pdf-watermark-stamp"
        recommendedToolIds={['pdf-security', 'pdf-compress', 'privacy-scrub']}
        onSaveToTray={onAddToTray}
        onRelayToTool={onRelayToTool}
        onSaved={(msg) => onToast(msg, 'success')}
      />
    </div>
  );
};

function useProcessedStampPreview(stamp: StampConfig): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const activeUrl = resolveActiveStampDataUrl(stamp);

  useDeferredUnmount(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  });

  useEffect(() => {
    if (!activeUrl) { setUrl(null); return; }
    if (stamp.sourceKind === 'draw') { setUrl(activeUrl); return; }
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void processStampPreviewUrl(activeUrl, stamp.removeWhiteBg, stamp.whiteThreshold, controller.signal)
        .then((res) => {
          if (cancelled) {
            if (res.isObjectUrl) URL.revokeObjectURL(res.url);
            return;
          }
          if (objectUrlRef.current && objectUrlRef.current !== res.url) {
            URL.revokeObjectURL(objectUrlRef.current);
          }
          objectUrlRef.current = res.isObjectUrl ? res.url : null;
          setUrl(res.url);
        })
        .catch(() => {
          if (!cancelled) setUrl(activeUrl);
        });
    }, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeUrl, stamp.sourceKind, stamp.removeWhiteBg, stamp.whiteThreshold]);

  return url;
}

function usePdfPreviewController(
  setStamp: React.Dispatch<React.SetStateAction<StampConfig>>,
  setHeaderFooter: React.Dispatch<React.SetStateAction<HeaderFooterConfig>>
) {
  const [preview, setPreview] = useState<PdfPreviewSnapshot | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; isEncrypted: boolean } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const previewUrlRef = useRef<string | null>(null);

  useDeferredUnmount(() => {
    if (previewUrlRef.current) { URL.revokeObjectURL(previewUrlRef.current); previewUrlRef.current = null; }
  });

  const loadPagePreview = useCallback(async (file: OfficeFileItem, pageNum: number) => {
    setLoadingPreview(true);
    setLoadError(null);
    try {
      const snap = await renderPdfPreviewPage(file.bytes, pageNum);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = snap.imageUrl;
      setPreview(snap);
      setStamp((prev) => ({
        ...prev,
        straddleStartPage: Math.min(prev.straddleStartPage, Math.max(1, snap.totalPages - 1)),
        straddleEndPage: Math.max(Math.min(2, snap.totalPages), Math.min(snap.totalPages, prev.straddleEndPage === 2 ? snap.totalPages : prev.straddleEndPage)),
      }));
      if (snap.totalPages <= 1) setHeaderFooter((prev) => ({ ...prev, skipPages: 0 }));
    } catch (err) {
      if (previewUrlRef.current) { URL.revokeObjectURL(previewUrlRef.current); previewUrlRef.current = null; }
      setPreview(null);
      setLoadError(formatWatermarkPdfError(err));
    } finally {
      setLoadingPreview(false);
    }
  }, [setHeaderFooter, setStamp]);

  return { preview, loadError, loadingPreview, loadPagePreview };
}

function buildInitialLayerConfigs(prefs: WatermarkStampPersistedPrefs) {
  return {
    watermark: {
      ...DEFAULT_WATERMARK_CONFIG,
      text: prefs.wmText,
      layout: prefs.wmLayout,
      fontSize: prefs.wmFontSize,
      color: prefs.wmColor,
      opacity: prefs.wmOpacity,
      angleDeg: prefs.wmAngleDeg,
      gapPx: prefs.wmGapPx,
      scope: prefs.wmScope,
    } satisfies WatermarkConfig,
    headerFooter: {
      ...DEFAULT_HEADER_FOOTER_CONFIG,
      position: prefs.hfPosition,
      template: prefs.hfTemplate,
      startNumber: prefs.hfStartNumber,
      skipPages: prefs.hfSkipPages,
      fontSize: prefs.hfFontSize,
      color: prefs.hfColor,
      marginPt: prefs.hfMarginPt,
    } satisfies HeaderFooterConfig,
    stamp: {
      ...DEFAULT_STAMP_CONFIG,
      scope: prefs.stampScope,
      opacity: prefs.stampOpacity,
      placementMode: prefs.stampPlacementMode,
      widthPt: prefs.stampWidthPt,
      removeWhiteBg: prefs.stampRemoveWhiteBg,
      whiteThreshold: prefs.stampWhiteThreshold,
    } satisfies StampConfig,
  };
}

function useWatermarkWorkspacePrefs() {
  const [prefs, updatePrefs] = useToolPreferences(
    'pdf-watermark-stamp',
    DEFAULT_WATERMARK_STAMP_PREFS,
    sanitizeWatermarkStampPrefs
  );
  const initial = useMemo(() => buildInitialLayerConfigs(prefs), []);
  const [watermark, setWatermark] = useState<WatermarkConfig>(initial.watermark);
  const [headerFooter, setHeaderFooter] = useState<HeaderFooterConfig>(initial.headerFooter);
  const [stamp, setStamp] = useState<StampConfig>(initial.stamp);
  const enabledLayers = useMemo(() => buildLayersMapFromPrefs(prefs), [prefs]);
  const [multiCustomized, setMultiCustomized] = useState(
    () => [prefs.layerWatermark, prefs.layerHeaderFooter, prefs.layerStamp].filter(Boolean).length > 1
  );
  const setActiveTab = useCallback((next: StampTabMode) => updatePrefs({ activeTab: next }), [updatePrefs]);
  const setEnabledLayers = useCallback(
    (nextOrFn: EnabledLayersMap | ((prev: EnabledLayersMap) => EnabledLayersMap)) => {
      updatePrefs((prev) => {
        const next = typeof nextOrFn === 'function' ? nextOrFn(buildLayersMapFromPrefs(prev)) : nextOrFn;
        return { layerWatermark: next.watermark, layerHeaderFooter: next['header-footer'], layerStamp: next.stamp };
      });
    },
    [updatePrefs]
  );
  return {
    activeTab: prefs.activeTab,
    setActiveTab,
    enabledLayers,
    setEnabledLayers,
    multiCustomized,
    setMultiCustomized,
    watermark,
    setWatermark,
    headerFooter,
    setHeaderFooter,
    stamp,
    setStamp,
    updatePrefs,
  };
}

const LayeredDraftRestoreBanner: React.FC<{ onRestore: () => void }> = ({ onRestore }) => (
  <div className="flex items-center justify-between rounded-xl border border-line bg-sidebar/45 px-3 py-1.5 text-2xs">
    <span className="text-ink-muted">当前正在叠加后的底稿上继续编辑</span>
    <button
      type="button"
      onClick={onRestore}
      className="inline-flex items-center gap-1 font-semibold text-accent-ink hover:underline"
    >
      <RotateCcw className="h-3 w-3" />
      还原初始原稿
    </button>
  </div>
);

export const PdfWatermarkStampWorkspace: React.FC<PdfWatermarkStampWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const wm = useWatermarkWorkspacePrefs();
  const { activeTab, enabledLayers, watermark, headerFooter, stamp, updatePrefs } = wm;
  const [originalFile, setOriginalFile] = useState<OfficeFileItem | null>(null);
  const [sourceFile, setSourceFile] = useState<OfficeFileItem | null>(null);
  const [processing, setProcessing] = useState(false);
  const [outputFile, setOutputFile] = useState<OfficeFileItem | null>(null);

  const { preview, loadError, loadingPreview, loadPagePreview } = usePdfPreviewController(wm.setStamp, wm.setHeaderFooter);
  const processedStampUrl = useProcessedStampPreview(stamp);

  const handleIncomingFiles = useCallback(
    (files: readonly OfficeFileItem[]) => {
      const pdf = files.find((f) => f.extension === 'pdf');
      const img = files.find((f) => IMAGE_EXT_SET.has(f.extension));
      if (pdf) {
        setOriginalFile(pdf);
        setSourceFile(pdf);
        setOutputFile(null);
        void loadPagePreview(pdf, 1);
      }
      if (img) {
        if (!pdf && !sourceFile) {
          onToast('请先载入需要加工的目标 PDF，再拖入 Logo 或印章图片', 'info');
          return;
        }
        const dataUrl = officeImageToDataUrl(img);
        setOutputFile(null);
        if (activeTab === 'watermark') {
          wm.setWatermark((prev) => ({ ...prev, kind: 'image', imageDataUrl: dataUrl }));
          wm.setEnabledLayers((prev) => ({ ...prev, watermark: true }));
          onToast(`已将「${img.name}」设为图片水印 Logo`, 'success');
        } else {
          wm.setActiveTab('stamp');
          wm.setStamp((prev) => ({ ...prev, sourceKind: 'upload', uploadedDataUrl: dataUrl, removeWhiteBg: true }));
          wm.setEnabledLayers((prev) => ({ ...prev, stamp: true }));
          onToast(`已将「${img.name}」载入为上传印章并开启白底抠透明`, 'success');
        }
      }
    },
    [activeTab, loadPagePreview, onToast, sourceFile, wm.setActiveTab, wm.setEnabledLayers, wm.setStamp, wm.setWatermark]
  );

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, handleIncomingFiles);

  const exportCheck = useMemo(
    () =>
      evaluateLayersForExport({
        hasValidPreview: Boolean(preview && !loadError),
        totalPages: preview?.totalPages ?? 1,
        enabledLayers,
        watermark,
        headerFooter,
        stamp,
      }),
    [preview, loadError, enabledLayers, watermark, headerFooter, stamp]
  );

  const handleSelectTab = (nextTab: StampTabMode) => {
    wm.setActiveTab(nextTab);
    setOutputFile(null);
    if (!wm.multiCustomized) {
      wm.setEnabledLayers({ watermark: nextTab === 'watermark', 'header-footer': nextTab === 'header-footer', stamp: nextTab === 'stamp' });
    }
  };

  const handleToggleLayer = (target: StampTabMode) => {
    wm.setMultiCustomized(true);
    setOutputFile(null);
    wm.setEnabledLayers((prev) => ({ ...prev, [target]: !prev[target] }));
  };

  const handleApply = async () => {
    if (!sourceFile || processing || !exportCheck.canSubmit) return;
    setProcessing(true);
    try {
      const { bytes, appliedLabels } = await applyCompositeLayersToPdf({
        bytes: sourceFile.bytes,
        enabledLayers,
        watermark,
        headerFooter,
        stamp,
        currentPageNum: preview?.pageNum ?? 1,
      });
      const outName = buildCompositeOutputName(sourceFile.name, enabledLayers, stamp);
      const nextOut = createOfficeFileFromBytes({ name: outName, bytes, sourceLabel: '水印与骑缝章' });
      setOutputFile(nextOut);
      onRecordHistory({
        toolId: 'pdf-watermark-stamp',
        toolName: 'PDF 水印与骑缝章',
        inputNames: [sourceFile.name],
        outputNames: [nextOut.name],
        summary: `已合成 ${appliedLabels.join(' + ')} 并生成新 PDF`,
        status: 'success',
      });
      onToast(`已完成${appliedLabels.join(' + ')}处理，可直接保存或继续叠加`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PDF 处理失败', 'error');
    } finally {
      setProcessing(false);
    }
  };

  const isLayeredDraft = Boolean(originalFile && sourceFile && originalFile.id !== sourceFile.id);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <FileDropZone
          acceptedExtensions={ACCEPTED_EXTS}
          trayFiles={trayFiles}
          onFilesSelected={handleIncomingFiles}
          onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('PDF 或 PNG/JPG/WebP 图片', names), 'warning')}
          title={sourceFile ? `当前底稿：${sourceFile.name}` : '拖入需要添加水印、页码或骑缝章的 PDF'}
          subtitle="实时所见即所得预览 · 支持多图层一键合成 · 已载入 PDF 时可直接拖入 PNG/JPG 作 Logo 或印章"
          compact={Boolean(sourceFile)}
        />
        {isLayeredDraft && originalFile && (
          <LayeredDraftRestoreBanner
            onRestore={() => {
              setSourceFile(originalFile);
              setOutputFile(null);
              void loadPagePreview(originalFile, 1);
              onToast('已还原至初始原稿 PDF', 'info');
            }}
          />
        )}
      </div>

      {sourceFile && loadError && (
        <PdfLoadErrorCard
          sourceFile={sourceFile}
          error={loadError}
          onRelayToSecurity={() => onRelayToTool('pdf-security', [sourceFile])}
        />
      )}

      {sourceFile && !loadError && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <LivePdfPreviewStage
              preview={preview}
              loading={loadingPreview}
              activeTab={activeTab}
              enabledLayers={enabledLayers}
              watermark={watermark}
              headerFooter={headerFooter}
              stamp={stamp}
              processedStampUrl={processedStampUrl}
              onChangePage={(p) => void loadPagePreview(sourceFile, p)}
              onMoveStamp={(posXRatio, posYRatio) => { wm.setStamp((s) => ({ ...s, posXRatio, posYRatio })); setOutputFile(null); }}
              onMoveStraddleTop={(straddleTopRatio) => { wm.setStamp((s) => ({ ...s, straddleTopRatio })); setOutputFile(null); }}
            />
          </div>

          <div className="space-y-3 rounded-2xl border border-line bg-surface p-4 lg:col-span-6">
            <LayerControlsBar
              activeTab={activeTab}
              enabledLayers={enabledLayers}
              onSelectTab={handleSelectTab}
              onToggleLayer={handleToggleLayer}
            />

            {activeTab === 'watermark' && (
              <WatermarkTabPanel
                config={watermark}
                totalPages={preview?.totalPages ?? 1}
                onChange={(next) => {
                  wm.setWatermark(next);
                  updatePrefs(extractWatermarkPatch(next), { immediate: false });
                  setOutputFile(null);
                }}
                onToast={onToast}
              />
            )}
            {activeTab === 'header-footer' && (
              <HeaderFooterTabPanel
                config={headerFooter}
                totalPages={preview?.totalPages ?? 1}
                onChange={(next) => {
                  wm.setHeaderFooter(next);
                  updatePrefs(extractHeaderFooterPatch(next), { immediate: false });
                  setOutputFile(null);
                }}
              />
            )}
            {activeTab === 'stamp' && (
              <StampTabPanel
                config={stamp}
                totalPages={preview?.totalPages ?? 1}
                currentPageNum={preview?.pageNum ?? 1}
                processedStampUrl={processedStampUrl}
                onChange={(next) => {
                  wm.setStamp(next);
                  updatePrefs(extractStampPatch(next), { immediate: false });
                  setOutputFile(null);
                }}
                onJumpPage={(p) => void loadPagePreview(sourceFile, p)}
                onToast={onToast}
              />
            )}

            <button
              type="button"
              disabled={processing || !exportCheck.canSubmit}
              title={exportCheck.blockingReason ?? undefined}
              onClick={() => void handleApply()}
              className="om-btn-primary w-full justify-center py-2.5 text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {processing ? '正在合成高清 PDF...' : exportCheck.buttonLabel}
            </button>
          </div>
        </div>
      )}

      <WorkspaceOutputSection
        outputFile={outputFile}
        onUseAsDraft={() => {
          if (!outputFile) return;
          const nextBase = outputFile;
          setSourceFile(nextBase);
          setOutputFile(null);
          wm.setEnabledLayers((prev) => ({ ...prev, stamp: false }));
          wm.setMultiCustomized(true);
          void loadPagePreview(nextBase, preview?.pageNum ?? 1);
          onToast('已载入为当前底稿并自动关闭签章层防重影', 'info');
        }}
        onAddToTray={onAddToTray}
        onRelayToTool={onRelayToTool}
        onToast={onToast}
      />
    </div>
  );
};
