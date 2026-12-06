import { useCallback, useMemo } from 'react';
import {
  normalizeNavItemOrder,
  pictureEventBus,
  type ImageAsset,
  type ProcessHistoryEntry,
  type ToolId,
} from '../../business';
import type { AiUpscaleHostPort } from '../../features/ai-upscale';
import type { ColorRetouchHostPort } from '../../features/color-retouch';
import type { CompressLabHostPort } from '../../features/compress-lab';
import type { ComposeToolboxHostPort } from '../../features/compose-toolbox';
import type { CropResizeHostPort } from '../../features/crop-resize';
import type { FormatFactoryHostPort } from '../../features/format-factory';
import type { OnlineSearchHostPort } from '../../features/online-search';
import type { PipelineBatchHostPort } from '../../features/pipeline-batch';
import type { StudioMarkupHostPort } from '../../features/studio-markup';
import { useNarrowViewport } from '../shell/sidebar/useSidebarOverlay';
import {
  usePictureStoreApi,
  usePictureStoreShallow,
  type PictureStore,
} from '../store/usePictureStore';
import {
  usePlatform,
  type BatchExportFileItem,
  type ImportedImageFile,
} from '../../shared/platform';
import { generateDemoSampleImage } from '../../shared/utils';
import { copyBytesWithToast, saveBytesWithToast } from './imageClipboardIo';

function createQuickHistoryEntry(
  asset: { name: string; format: string; size: number; width: number; height: number },
  toolId: ToolId,
  target?: { format: string; size: number; width: number; height: number }
): ProcessHistoryEntry {
  return {
    id: `hist_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    fileName: asset.name,
    toolId,
    sourceFormat: asset.format,
    targetFormat: target?.format ?? asset.format,
    originalSize: asset.size,
    processedSize: target?.size ?? asset.size,
    width: target?.width ?? asset.width,
    height: target?.height ?? asset.height,
    durationMs: 1,
    createdAt: Date.now(),
  };
}

function makeTrackedReplace(pictureStore: PictureStore, toolId: ToolId) {
  return (
    assetId: string,
    next: { bytes: Uint8Array; format: string; mimeType: string; width: number; height: number }
  ) => {
    const s = pictureStore.getState();
    const prev = s.assets.find((a) => a.id === assetId);
    s.replaceAssetSource(assetId, next);
    if (prev) {
      void s.recordProcessHistory(
        createQuickHistoryEntry(
          { name: prev.name, format: prev.format, size: prev.originalSize, width: prev.width, height: prev.height },
          toolId,
          { format: next.format, size: next.bytes.byteLength, width: next.width, height: next.height }
        )
      );
    }
  };
}

function buildCoreActions(pictureStore: PictureStore) {
  const get = pictureStore.getState;
  return {
    onApplyOutput: (...args: Parameters<ReturnType<typeof get>['setAssetOutput']>) => get().setAssetOutput(...args),
    onSetAssetStatus: (...args: Parameters<ReturnType<typeof get>['setAssetStatus']>) => get().setAssetStatus(...args),
    onPushToast: (...args: Parameters<ReturnType<typeof get>['pushToast']>) => get().pushToast(...args),
    onToggleInspector: () => get().toggleInspectorCollapsed(),
    onSelectTool: (tool: ToolId) => get().setActiveTool(tool),
    onOpenOnlineSearch: () => get().openOnlineSearch(),
    onSelectAsset: (id: string) => get().selectAsset(id),
    onSelectAdjacent: (delta: -1 | 1) => get().selectAdjacentAsset(delta),
    onRemoveAsset: (id: string) => get().removeAsset(id),
    onClearOutput: (id: string) => get().clearAssetOutput(id),
    onPromoteOutputToSource: (...args: Parameters<ReturnType<typeof get>['replaceAssetSource']>) => get().replaceAssetSource(...args),
    onOpenExport: () => get().setExportModalOpen(true),
    onImportDataUrl: (...args: Parameters<ReturnType<typeof get>['importDataUrl']>) => get().importDataUrl(...args),
    onImportSvgCode: (...args: Parameters<ReturnType<typeof get>['importSvgCode']>) => get().importSvgCode(...args),
    onReorderAssets: (...args: Parameters<ReturnType<typeof get>['reorderAssets']>) => get().reorderAssets(...args),
    onSaveColorPreset: (...args: Parameters<ReturnType<typeof get>['saveColorPreset']>) => get().saveColorPreset(...args),
    onDeleteColorPreset: (...args: Parameters<ReturnType<typeof get>['deleteColorPreset']>) => get().deleteColorPreset(...args),
    onSaveRecipe: (...args: Parameters<ReturnType<typeof get>['saveRecipe']>) => get().saveRecipe(...args),
    onDeleteRecipe: (...args: Parameters<ReturnType<typeof get>['deleteRecipe']>) => get().deleteRecipe(...args),
    onMarkAssetsExported: (...args: Parameters<ReturnType<typeof get>['markAssetsExported']>) => get().markAssetsExported(...args),
    onConsumePendingSearchQuery: () => get().consumePendingSearchQuery(),
    onConsumePendingReverseImageSeed: () => get().consumePendingReverseImageSeed(),
    onSelectAssetsForBatch: (ids: string[]) => get().setSelectedAssetIds(ids),
    onJumpToTool: (toolId: ToolId, subTab?: string) => {
      get().setActiveTool(toolId);
      if (subTab) pictureEventBus.emit('tool:navigate-subtab', { toolId, subTab });
    },
    replaceCompress: makeTrackedReplace(pictureStore, 'compress'),
    replaceFormat: makeTrackedReplace(pictureStore, 'format'),
    replaceCrop: makeTrackedReplace(pictureStore, 'crop'),
    replaceColor: makeTrackedReplace(pictureStore, 'color'),
    replaceMarkup: makeTrackedReplace(pictureStore, 'markup'),
    replaceUpscale: makeTrackedReplace(pictureStore, 'upscale'),
  };
}

function buildRememberActions(pictureStore: PictureStore) {
  const get = pictureStore.getState;
  return {
    onRememberCompressDefaults: (patch: NonNullable<CompressLabHostPort['initialCompressDefaults']>) =>
      void get().updatePreferences({
        lastToolDefaults: {
          ...(patch.engine !== undefined ? { compressEngine: patch.engine } : {}),
          ...(patch.quality !== undefined ? { compressQuality: patch.quality } : {}),
          ...(patch.livePreview !== undefined ? { compressLivePreview: patch.livePreview } : {}),
          ...(patch.pngColors !== undefined ? { compressPngColors: patch.pngColors } : {}),
          ...(patch.pngDither !== undefined ? { compressPngDither: patch.pngDither } : {}),
          ...(patch.oxipngLevel !== undefined ? { compressOxipngLevel: patch.oxipngLevel } : {}),
          ...(patch.losslessLevel !== undefined ? { compressLosslessLevel: patch.losslessLevel } : {}),
          ...(patch.progressive !== undefined ? { compressProgressive: patch.progressive } : {}),
          ...(patch.targetKb !== undefined ? { compressTargetKb: patch.targetKb } : {}),
        },
      }),
    onRememberFormatSubTab: (format: 'convert' | 'icons' | 'pdf-base64') =>
      void get().updatePreferences({ workshopSubTabs: { format } }),
    onRememberTargetFormat: (formatTarget: string) =>
      void get().updatePreferences({ lastToolDefaults: { formatTarget } }),
    onRememberFormatDefaults: (patch: { targetFormat?: string; quality?: number; lossless?: boolean; backgroundColor?: string; svgScale?: number }) =>
      void get().updatePreferences({
        lastToolDefaults: {
          ...(patch.targetFormat !== undefined ? { formatTarget: patch.targetFormat } : {}),
          ...(patch.quality !== undefined ? { formatQuality: patch.quality } : {}),
          ...(patch.lossless !== undefined ? { formatLossless: patch.lossless } : {}),
          ...(patch.backgroundColor !== undefined ? { formatBackgroundColor: patch.backgroundColor } : {}),
          ...(patch.svgScale !== undefined ? { formatSvgScale: patch.svgScale } : {}),
        },
      }),
    onRememberCropSubTab: (patch: { crop?: 'crop' | 'resize'; cropResize?: 'scale' | 'trim' | 'pad' }) =>
      void get().updatePreferences({ workshopSubTabs: patch }),
    onRememberCropDefaults: (patch: NonNullable<CropResizeHostPort['initialCropDefaults']>) =>
      void get().updatePreferences({
        lastToolDefaults: {
          ...(patch.lockAspect !== undefined ? { cropLockAspect: patch.lockAspect } : {}),
          ...(patch.method !== undefined ? { cropResizeMethod: patch.method } : {}),
          ...(patch.trimMode !== undefined ? { cropTrimMode: patch.trimMode } : {}),
          ...(patch.linearRGB !== undefined ? { cropLinearRgb: patch.linearRGB } : {}),
          ...(patch.trimTolerance !== undefined ? { cropTrimTolerance: patch.trimTolerance } : {}),
          ...(patch.trimPadding !== undefined ? { cropTrimPadding: patch.trimPadding } : {}),
          ...(patch.padRatio !== undefined ? { cropPadRatio: patch.padRatio } : {}),
          ...(patch.padBackground !== undefined ? { cropPadBg: patch.padBackground as 'transparent' | '#ffffff' | '#0f172a' } : {}),
          ...(patch.showGrid !== undefined ? { cropShowGrid: patch.showGrid } : {}),
          ...(patch.maskShape !== undefined ? { cropMaskShape: patch.maskShape } : {}),
          ...(patch.maskRadiusPercent !== undefined ? { cropMaskRadius: patch.maskRadiusPercent } : {}),
        },
      }),
    onRememberColorSubTab: (color: 'adjust' | 'presets') =>
      void get().updatePreferences({ workshopSubTabs: { color } }),
    onRememberColorHistCollapsed: (colorHistCollapsed: boolean) =>
      void get().updatePreferences({ workshopSubTabs: { colorHistCollapsed } }),
    onRememberMarkupMode: (markup: 'watermark' | 'privacy' | 'annotate' | 'mockup') =>
      void get().updatePreferences({ workshopSubTabs: { markup } }),
    onRememberTiledWatermarkText: (tiledWatermarkText: string) =>
      void get().updatePreferences({ lastToolDefaults: { tiledWatermarkText } }),
    onRememberMarkupDefaults: (patch: { tiledWatermarkText?: string; mockupTheme?: 'light' | 'dark' | 'auto'; mockupBg?: string }) =>
      void get().updatePreferences({
        lastToolDefaults: {
          ...(patch.tiledWatermarkText !== undefined ? { tiledWatermarkText: patch.tiledWatermarkText } : {}),
          ...(patch.mockupTheme !== undefined ? { markupMockupTheme: patch.mockupTheme } : {}),
          ...(patch.mockupBg !== undefined ? { markupMockupBg: patch.mockupBg } : {}),
        },
      }),
    onRememberToolboxSubTab: (patch: { toolbox?: 'collage' | 'slice' | 'gif' | 'exif' | 'palette-qr' | 'diff-placeholder'; toolboxPaletteQr?: 'palette' | 'qr'; toolboxDiff?: 'diff' | 'placeholder' }) =>
      void get().updatePreferences({ workshopSubTabs: patch }),
    onRememberToolboxDefaults: (patch: { collageMode?: 'vertical' | 'horizontal' | 'grid'; sliceSquare?: boolean; paletteFmt?: 'hex' | 'rgb' | 'hsl' }) =>
      void get().updatePreferences({
        lastToolDefaults: {
          ...(patch.collageMode !== undefined ? { toolboxCollageMode: patch.collageMode } : {}),
          ...(patch.sliceSquare !== undefined ? { toolboxSliceSquare: patch.sliceSquare } : {}),
          ...(patch.paletteFmt !== undefined ? { toolboxPaletteFmt: patch.paletteFmt } : {}),
        },
      }),
    onRememberPipelineSubTab: (pipeline: 'builder' | 'recipes') =>
      void get().updatePreferences({ workshopSubTabs: { pipeline } }),
    onRememberRecipeId: (pipelineRecipeId: string) =>
      void get().updatePreferences({ lastToolDefaults: { pipelineRecipeId } }),
    onRememberSourceMode: (onlineSourceMode: OnlineSearchHostPort['initialSourceMode']) =>
      onlineSourceMode ? void get().updatePreferences({ lastToolDefaults: { onlineSourceMode } }) : undefined,
    onRememberUpscaleDefaults: (patch: NonNullable<AiUpscaleHostPort['initialUpscaleDefaults']>) =>
      void get().updatePreferences({
        lastToolDefaults: {
          ...(patch.modelId !== undefined ? { upscaleModelId: patch.modelId } : {}),
          ...(patch.scale !== undefined ? { upscaleScale: patch.scale } : {}),
          ...(patch.doubleUpscale !== undefined ? { upscaleDouble: patch.doubleUpscale } : {}),
          ...(patch.ttaMode !== undefined ? { upscaleTta: patch.ttaMode } : {}),
          ...(patch.outputFormat !== undefined ? { upscaleFormat: patch.outputFormat } : {}),
          ...(patch.compression !== undefined ? { upscaleCompression: patch.compression } : {}),
          ...(patch.tileSize !== undefined ? { upscaleTileSize: patch.tileSize } : {}),
          ...(patch.gpuId !== undefined ? { upscaleGpuId: patch.gpuId } : {}),
          ...(patch.customModelsDir !== undefined ? { upscaleCustomModelsDir: patch.customModelsDir } : {}),
        },
      }),
  };
}

function useStableStoreActions(pictureStore: PictureStore) {
  return useMemo(
    () => ({ ...buildCoreActions(pictureStore), ...buildRememberActions(pictureStore) }),
    [pictureStore]
  );
}

function useBridgeIoCallbacks(pictureStore: PictureStore) {
  const bridge = usePlatform();

  return useMemo(() => {
    const pushToast = (...args: Parameters<ReturnType<PictureStore['getState']>['pushToast']>) =>
      pictureStore.getState().pushToast(...args);
    return {
      bridge,
      pushToast,
      onSaveBytes: (bytes: Uint8Array, fileName: string, ext: string, opts?: { successToast?: string }) =>
        saveBytesWithToast(bridge, pushToast, { bytes, fileName, ext, successToast: opts?.successToast }),
      onCopyBytes: async (bytes: Uint8Array, mimeType: string, opts?: { successToast?: string }) => {
        await copyBytesWithToast(bridge, pushToast, { bytes, mimeType, successToast: opts?.successToast });
      },
      onLoadDemoSample: async () => {
        try {
          const sample = await generateDemoSampleImage();
          const res = await pictureStore.getState().importFiles([sample]);
          if (res.added.length > 0) {
            pushToast('已载入体验样图 · 试试调参实时对比，或按 1–8 切换体验 8 大本地工坊', 'success');
          }
        } catch {
          pushToast('加载体验样图失败', 'error');
        }
      },
      onCopyText: (text: string) => bridge.copyText(text),
      onExportBatchToDirectory: (items: BatchExportFileItem[], title?: string) =>
        bridge.exportBatchToDirectory(items, title),
      onImportGeneratedBytes: async (bytes: Uint8Array, fileName: string, mimeType: string) => {
        const s = pictureStore.getState();
        const added = (await s.importFiles([{ fileName, bytes, mimeType }])).added[0] ?? null;
        if (added) {
          void s.recordProcessHistory(
            createQuickHistoryEntry(
              { name: added.name, format: added.format, size: added.originalSize, width: added.width, height: added.height },
              'toolbox'
            )
          );
        }
        return added;
      },
      onImportDownloadedFiles: async (files: ImportedImageFile[]) =>
        (await pictureStore.getState().importFiles(files)).added,
    };
  }, [bridge, pictureStore]);
}

function useWorkshopSlice() {
  return usePictureStoreShallow((s) => ({
    assets: s.assets,
    activeAssetId: s.activeAssetId,
    selectedAssetIds: s.selectedAssetIds,
    activeView: s.activeView,
    activeTool: s.activeTool,
    narrowDrawerOpen: s.narrowDrawerOpen,
    inspectorCollapsed: s.inspectorCollapsed,
    sidebarCollapsedPref: s.preferences.sidebarCollapsed,
    navItemOrder: s.preferences.navItemOrder,
    lastToolDefaults: s.preferences.lastToolDefaults,
    workshopSubTabs: s.preferences.workshopSubTabs,
    workerConcurrency: s.preferences.workerConcurrency,
    defaultRenamePattern: s.preferences.defaultRenamePattern,
    recipes: s.recipes,
    colorPresets: s.colorPresets,
    pendingSearchQuery: s.pendingSearchQuery,
    pendingReverseImageSeed: s.pendingReverseImageSeed,
    searchFocusNonce: s.searchFocusNonce,
  }));
}

type WorkshopSlice = ReturnType<typeof useWorkshopSlice>;
type StableActions = ReturnType<typeof useStableStoreActions>;
type BridgeIo = ReturnType<typeof useBridgeIoCallbacks>;

function usePrimaryWorkshopPorts(
  base: Omit<CompressLabHostPort, 'initialCompressDefaults' | 'onRememberCompressDefaults' | 'selectedAssetIds' | 'onReplaceSource' | 'onSetAssetStatus' | 'onCopyBytes'>,
  slice: WorkshopSlice,
  act: StableActions,
  io: BridgeIo
) {
  const d = slice.lastToolDefaults;
  const tabs = slice.workshopSubTabs;

  const compressPort = useMemo<CompressLabHostPort>(
    () => ({
      ...base,
      initialCompressDefaults: {
        engine: d?.compressEngine, quality: d?.compressQuality, livePreview: d?.compressLivePreview,
        pngColors: d?.compressPngColors, pngDither: d?.compressPngDither, oxipngLevel: d?.compressOxipngLevel,
        losslessLevel: d?.compressLosslessLevel, progressive: d?.compressProgressive, targetKb: d?.compressTargetKb,
      },
      onRememberCompressDefaults: act.onRememberCompressDefaults,
      selectedAssetIds: slice.selectedAssetIds,
      onReplaceSource: act.replaceCompress,
      onSetAssetStatus: act.onSetAssetStatus,
      onCopyBytes: io.onCopyBytes,
    }),
    [base, d, act, slice.selectedAssetIds, io.onCopyBytes]
  );

  const formatPort = useMemo<FormatFactoryHostPort>(
    () => ({
      ...base,
      initialSubTab: tabs?.format,
      onRememberSubTab: act.onRememberFormatSubTab,
      initialTargetFormat: d?.formatTarget,
      onRememberTargetFormat: act.onRememberTargetFormat,
      initialFormatDefaults: {
        targetFormat: d?.formatTarget, quality: d?.formatQuality, lossless: d?.formatLossless,
        backgroundColor: d?.formatBackgroundColor, svgScale: d?.formatSvgScale,
      },
      onRememberFormatDefaults: act.onRememberFormatDefaults,
      selectedAssetIds: slice.selectedAssetIds,
      onSetAssetStatus: act.onSetAssetStatus,
      onReplaceSource: act.replaceFormat,
      onImportDataUrl: act.onImportDataUrl,
      onImportSvgCode: act.onImportSvgCode,
      onReorderAssets: act.onReorderAssets,
      onCopyBytes: io.onCopyBytes,
      onCopyText: io.onCopyText,
    }),
    [base, tabs?.format, d, act, slice.selectedAssetIds, io.onCopyBytes, io.onCopyText]
  );

  const cropPort = useMemo<CropResizeHostPort>(
    () => ({
      ...base,
      initialSubTab: tabs?.crop,
      initialResizeSubTab: tabs?.cropResize,
      onRememberSubTab: act.onRememberCropSubTab,
      initialCropDefaults: {
        lockAspect: d?.cropLockAspect, method: d?.cropResizeMethod, trimMode: d?.cropTrimMode,
        linearRGB: d?.cropLinearRgb, trimTolerance: d?.cropTrimTolerance, trimPadding: d?.cropTrimPadding,
        padRatio: d?.cropPadRatio, padBackground: d?.cropPadBg, showGrid: d?.cropShowGrid,
        maskShape: d?.cropMaskShape, maskRadiusPercent: d?.cropMaskRadius,
      },
      onRememberCropDefaults: act.onRememberCropDefaults,
      selectedAssetIds: slice.selectedAssetIds,
      onSetAssetStatus: act.onSetAssetStatus,
      onReplaceSource: act.replaceCrop,
      onCopyBytes: io.onCopyBytes,
    }),
    [base, tabs?.crop, tabs?.cropResize, d, act, slice.selectedAssetIds, io.onCopyBytes]
  );

  const colorPort = useMemo<ColorRetouchHostPort>(
    () => ({
      ...base,
      initialSubTab: tabs?.color,
      onRememberSubTab: act.onRememberColorSubTab,
      initialHistCollapsed: tabs?.colorHistCollapsed,
      onRememberHistCollapsed: act.onRememberColorHistCollapsed,
      selectedAssetIds: slice.selectedAssetIds,
      colorPresets: slice.colorPresets,
      onReplaceSource: act.replaceColor,
      onSaveColorPreset: act.onSaveColorPreset,
      onDeleteColorPreset: act.onDeleteColorPreset,
      onCopyBytes: io.onCopyBytes,
    }),
    [base, tabs?.color, tabs?.colorHistCollapsed, act, slice.selectedAssetIds, slice.colorPresets, io.onCopyBytes]
  );

  return { compressPort, formatPort, cropPort, colorPort };
}

function useSecondaryWorkshopPorts(
  base: Omit<CompressLabHostPort, 'initialCompressDefaults' | 'onRememberCompressDefaults' | 'selectedAssetIds' | 'onReplaceSource' | 'onSetAssetStatus' | 'onCopyBytes'>,
  shared: Omit<typeof base, 'assets' | 'onApplyOutput' | 'onSaveBytes' | 'onPushToast'>,
  slice: WorkshopSlice,
  act: StableActions,
  io: BridgeIo
) {
  const d = slice.lastToolDefaults;
  const tabs = slice.workshopSubTabs;

  const markupPort = useMemo<StudioMarkupHostPort>(
    () => ({
      ...base,
      initialMode: tabs?.markup,
      onRememberMode: act.onRememberMarkupMode,
      initialTiledWatermarkText: d?.tiledWatermarkText,
      onRememberTiledWatermarkText: act.onRememberTiledWatermarkText,
      initialMarkupDefaults: {
        tiledWatermarkText: d?.tiledWatermarkText,
        mockupTheme: d?.markupMockupTheme,
        mockupBg: d?.markupMockupBg,
      },
      onRememberMarkupDefaults: act.onRememberMarkupDefaults,
      selectedAssetIds: slice.selectedAssetIds,
      onReplaceSource: act.replaceMarkup,
      onCopyBytes: io.onCopyBytes,
    }),
    [base, tabs?.markup, d?.tiledWatermarkText, d?.markupMockupTheme, d?.markupMockupBg, act, slice.selectedAssetIds, io.onCopyBytes]
  );

  const toolboxPort = useMemo<ComposeToolboxHostPort>(
    () => ({
      ...base,
      initialSubTab: tabs?.toolbox,
      initialPaletteQrTab: tabs?.toolboxPaletteQr,
      initialDiffTab: tabs?.toolboxDiff,
      onRememberSubTab: act.onRememberToolboxSubTab,
      initialToolboxDefaults: { collageMode: d?.toolboxCollageMode, sliceSquare: d?.toolboxSliceSquare, paletteFmt: d?.toolboxPaletteFmt },
      onRememberToolboxDefaults: act.onRememberToolboxDefaults,
      selectedAssetIds: slice.selectedAssetIds,
      onImportGeneratedBytes: io.onImportGeneratedBytes,
      onReplaceSource: act.onPromoteOutputToSource,
      onCopyBytes: io.onCopyBytes,
      onCopyText: io.onCopyText,
    }),
    [base, tabs?.toolbox, tabs?.toolboxPaletteQr, tabs?.toolboxDiff, d?.toolboxCollageMode, d?.toolboxSliceSquare, d?.toolboxPaletteFmt, act, slice.selectedAssetIds, io]
  );

  const pipelinePort = useMemo<PipelineBatchHostPort>(
    () => ({
      ...base,
      initialSubTab: tabs?.pipeline,
      onRememberSubTab: act.onRememberPipelineSubTab,
      initialRecipeId: d?.pipelineRecipeId,
      onRememberRecipeId: act.onRememberRecipeId,
      selectedAssetIds: slice.selectedAssetIds,
      recipes: slice.recipes,
      colorPresets: slice.colorPresets,
      workerConcurrency: slice.workerConcurrency,
      defaultRenamePattern: slice.defaultRenamePattern,
      onSaveRecipe: act.onSaveRecipe,
      onDeleteRecipe: act.onDeleteRecipe,
      onExportBatchToDirectory: io.onExportBatchToDirectory,
      onMarkAssetsExported: act.onMarkAssetsExported,
      onCopyBytes: io.onCopyBytes,
    }),
    [base, tabs?.pipeline, d?.pipelineRecipeId, slice.selectedAssetIds, slice.recipes, slice.colorPresets, slice.workerConcurrency, slice.defaultRenamePattern, act, io]
  );

  const onlineSearchPort = useMemo<OnlineSearchHostPort>(
    () => ({
      ...shared,
      initialSourceMode: d?.onlineSourceMode,
      onRememberSourceMode: act.onRememberSourceMode,
      isOnlineSearchActive: slice.activeView === 'search',
      bridge: io.bridge,
      assets: slice.assets,
      pendingSearchQuery: slice.pendingSearchQuery,
      pendingReverseImageSeed: slice.pendingReverseImageSeed,
      searchFocusNonce: slice.searchFocusNonce,
      onConsumePendingSearchQuery: act.onConsumePendingSearchQuery,
      onConsumePendingReverseImageSeed: act.onConsumePendingReverseImageSeed,
      onImportDownloadedFiles: io.onImportDownloadedFiles,
      onSelectAssetsForBatch: act.onSelectAssetsForBatch,
      onJumpToTool: act.onJumpToTool,
      onSaveBytes: io.onSaveBytes,
      onCopyBytes: io.onCopyBytes,
      onPushToast: act.onPushToast,
    }),
    [shared, d?.onlineSourceMode, act, slice.activeView, slice.assets, slice.pendingSearchQuery, slice.pendingReverseImageSeed, slice.searchFocusNonce, io]
  );

  const upscalePort = useMemo<AiUpscaleHostPort>(
    () => ({
      ...base,
      selectedAssetIds: slice.selectedAssetIds,
      initialUpscaleDefaults: {
        modelId: d?.upscaleModelId,
        scale: d?.upscaleScale,
        doubleUpscale: d?.upscaleDouble,
        ttaMode: d?.upscaleTta,
        outputFormat: d?.upscaleFormat,
        compression: d?.upscaleCompression,
        tileSize: d?.upscaleTileSize,
        gpuId: d?.upscaleGpuId,
        customModelsDir: d?.upscaleCustomModelsDir,
      },
      onRememberUpscaleDefaults: act.onRememberUpscaleDefaults,
      onSetAssetStatus: act.onSetAssetStatus,
      onReplaceSource: act.replaceUpscale,
      onCopyBytes: io.onCopyBytes,
    }),
    [base, slice.selectedAssetIds, d, act, io.onCopyBytes]
  );

  return { markupPort, toolboxPort, pipelinePort, upscalePort, onlineSearchPort };
}

export function useWorkshopPorts(onImportFiles: () => void, onPasteClipboard: () => void) {
  const pictureStore = usePictureStoreApi();
  const io = useBridgeIoCallbacks(pictureStore);
  const act = useStableStoreActions(pictureStore);
  const isNarrow = useNarrowViewport();
  const slice = useWorkshopSlice();

  const activeAsset = useMemo<ImageAsset | null>(
    () => slice.assets.find((a) => a.id === slice.activeAssetId) ?? slice.assets[0] ?? null,
    [slice.assets, slice.activeAssetId]
  );
  const orderedToolIds = useMemo(() => normalizeNavItemOrder(slice.navItemOrder), [slice.navItemOrder]);
  const sidebarCollapsed = isNarrow ? !slice.narrowDrawerOpen : slice.sidebarCollapsedPref;
  const onToggleSidebar = useCallback(() => {
    const s = pictureStore.getState();
    if (isNarrow) s.toggleNarrowDrawer();
    else void s.updatePreferences({ sidebarCollapsed: !s.preferences.sidebarCollapsed });
  }, [isNarrow, pictureStore]);

  const shared = useMemo(
    () => ({
      activeAsset,
      activeTool: slice.activeTool,
      orderedToolIds,
      sidebarCollapsed,
      inspectorCollapsed: slice.inspectorCollapsed,
      onToggleSidebar,
      onToggleInspector: act.onToggleInspector,
      onSelectTool: act.onSelectTool,
      onOpenOnlineSearch: act.onOpenOnlineSearch,
      onSelectAsset: act.onSelectAsset,
      onSelectAdjacent: act.onSelectAdjacent,
      onRemoveAsset: act.onRemoveAsset,
      onClearOutput: act.onClearOutput,
      onPromoteOutputToSource: act.onPromoteOutputToSource,
      onLoadDemoSample: () => void io.onLoadDemoSample(),
      onOpenExport: act.onOpenExport,
      onImportFiles,
      onPasteClipboard,
    }),
    [
      activeAsset, slice.activeTool, orderedToolIds, sidebarCollapsed, slice.inspectorCollapsed,
      onToggleSidebar, act, io, onImportFiles, onPasteClipboard,
    ]
  );

  const base = useMemo(
    () => ({
      assets: slice.assets,
      ...shared,
      onApplyOutput: act.onApplyOutput,
      onSaveBytes: io.onSaveBytes,
      onPushToast: act.onPushToast,
    }),
    [slice.assets, shared, act, io]
  );

  const primary = usePrimaryWorkshopPorts(base, slice, act, io);
  const secondary = useSecondaryWorkshopPorts(base, shared, slice, act, io);
  return { ...primary, ...secondary };
}
