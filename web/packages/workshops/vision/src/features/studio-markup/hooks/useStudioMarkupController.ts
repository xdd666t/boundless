import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pictureEventBus, type ImageAsset } from '../../../business';
import { extractErrorMessage } from '../../../shared/utils';
import type { MarkupDefaultsPatch, StudioMarkupHostPort } from '../contracts';
import {
  extractAdaptiveMockupPalette,
  sampleImageToSmallImageData,
  type AdaptiveMockupPalette,
} from '../services/adaptiveMockupPalette';
import {
  loadImageElement,
  runBatchMarkupSync,
  runSingleMarkupExport,
} from '../services/markupBatchService';
import {
  commitMarkupScene,
  computeAdaptiveMarkupScale,
  createMarkupHistory,
  deleteMarkupElementById,
  duplicateMarkupElementById,
  nudgeMarkupElementById,
  redoMarkupHistory,
  renumberBadges,
  revokeMarkupBlobUrl,
  snapPositionNineGrid,
  undoMarkupHistory,
  type CommitMarkupOptions,
  type MarkupHistoryState,
} from '../services/markupHistory';
import {
  ADAPTIVE_BG_ID,
  DEFAULT_MARKUP_SCENE,
  type AnnotateToolKind,
  type AnnotationItem,
  type FloatingWatermarkItem,
  type InlineEditTarget,
  type MarkupMode,
  type MarkupScene,
  type MockupConfig,
  type PrivacyKind,
  type PrivacyRegion,
  type TiledWatermarkConfig,
} from '../types';
import { useMarkupHotkeys } from './useMarkupHotkeys';

interface AssetLocalMarkupDraft {
  privacies: PrivacyRegion[];
  annotations: AnnotationItem[];
  watermarks: FloatingWatermarkItem[];
}

interface GlobalSceneRefState {
  tiled: TiledWatermarkConfig;
  mockup: MockupConfig;
}

function buildInitialMarkupScene(defaults?: MarkupDefaultsPatch): MarkupScene {
  const trimmed =
    typeof defaults?.tiledWatermarkText === 'string'
      ? defaults.tiledWatermarkText.trim().slice(0, 60)
      : '';
  const frameTheme =
    defaults?.mockupTheme === 'auto' ||
    defaults?.mockupTheme === 'light' ||
    defaults?.mockupTheme === 'dark'
      ? defaults.mockupTheme
      : DEFAULT_MARKUP_SCENE.mockup.frameTheme;
  const backgroundId =
    typeof defaults?.mockupBg === 'string' && defaults.mockupBg.trim()
      ? defaults.mockupBg.trim()
      : DEFAULT_MARKUP_SCENE.mockup.backgroundId;
  return {
    ...DEFAULT_MARKUP_SCENE,
    tiled: trimmed ? { ...DEFAULT_MARKUP_SCENE.tiled, text: trimmed } : DEFAULT_MARKUP_SCENE.tiled,
    mockup: { ...DEFAULT_MARKUP_SCENE.mockup, frameTheme, backgroundId },
  };
}

function useMarkupSubtabBus(setMode: (m: MarkupMode) => void) {
  useEffect(() => {
    const applySub = (p: { toolId: string; subTab: string }) => {
      if (
        p.toolId === 'markup' &&
        (p.subTab === 'watermark' || p.subTab === 'privacy' || p.subTab === 'annotate' || p.subTab === 'mockup')
      ) {
        setMode(p.subTab);
      }
    };
    const pending = pictureEventBus.consumeSticky('tool:navigate-subtab');
    if (pending) applySub(pending);
    return pictureEventBus.on('tool:navigate-subtab', applySub);
  }, [setMode]);
}

function notifyMarkupBatchOutcome(
  outcome: { succeeded: number; failed: number; cancelled: boolean },
  total: number,
  pushToast: StudioMarkupHostPort['onPushToast']
) {
  const msg = outcome.cancelled
    ? `已取消同步（已完成 ${outcome.succeeded}/${total} 张）`
    : outcome.failed > 0
      ? `已同步 ${outcome.succeeded} 张，${outcome.failed} 张失败`
      : `已同步水印/套壳至 ${outcome.succeeded} 张图片`;
  pushToast(msg, outcome.cancelled ? 'info' : outcome.failed > 0 ? 'warning' : 'success');
}

function useMarkupExporter(params: {
  port: StudioMarkupHostPort;
  sourceImg: HTMLImageElement | null;
  scene: MarkupScene;
  recommendedTheme: 'light' | 'dark';
  activeAssetIdRef: React.RefObject<string | null>;
  batchTargets: readonly ImageAsset[];
  onReplaced: (id: string) => void;
}) {
  const { port, sourceImg, scene, recommendedTheme, activeAssetIdRef, batchTargets, onReplaced } = params;
  const [busy, setBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const exportSeqRef = useRef(0);
  const batchAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => batchAbortRef.current?.abort(), []);

  const runExport = async (action: 'apply' | 'replace' | 'copy' | 'save') => {
    if (!port.activeAsset || !sourceImg || busy) return;
    const targetId = port.activeAsset.id;
    const seq = ++exportSeqRef.current;
    setBusy(true);
    try {
      await runSingleMarkupExport({
        action, asset: port.activeAsset, sourceImg, scene, recommendedTheme, port,
        isStale: () => exportSeqRef.current !== seq || activeAssetIdRef.current !== targetId, onReplaced,
      });
    } catch (err) { port.onPushToast(extractErrorMessage(err, '合成导出失败'), 'error'); }
    finally { if (exportSeqRef.current === seq) setBusy(false); }
  };

  const runBatchSync = async () => {
    if (busy || batchTargets.length <= 1) return;
    const controller = new AbortController();
    batchAbortRef.current = controller;
    setBusy(true);
    setBatchProgress({ done: 0, total: batchTargets.length });
    try {
      const outcome = await runBatchMarkupSync({ targets: batchTargets, templateScene: scene, signal: controller.signal, port, onProgress: (done, total) => setBatchProgress({ done, total }) });
      notifyMarkupBatchOutcome(outcome, batchTargets.length, port.onPushToast);
    } finally { batchAbortRef.current = null; setBatchProgress(null); setBusy(false); }
  };

  return { busy, batchProgress, cancelBatch: () => batchAbortRef.current?.abort(), runExport, runBatchSync };
}

function useMarkupToolSelectionBindings(params: {
  scene: MarkupScene;
  selectedId: string | null;
  commit: (next: MarkupScene, opts?: CommitMarkupOptions) => void;
}) {
  const { scene, selectedId, commit } = params;
  const [privacyKind, setPrivacyKind] = useState<PrivacyKind>('mosaic');
  const [privacyStrength, setPrivacyStrength] = useState(16);
  const [annotateTool, setAnnotateTool] = useState<AnnotateToolKind>('rect');
  const [annotateColor, setAnnotateColor] = useState('#ef4444');
  const [annotateStroke, setAnnotateStroke] = useState(4);
  const [annotateFontSize, setAnnotateFontSize] = useState(22);
  const [annotateText, setAnnotateText] = useState('重点标注');

  const selectedPrivacy = scene.privacies.find((p) => p.id === selectedId) ?? null;
  const selectedAnnotation = scene.annotations.find((a) => a.id === selectedId) ?? null;
  const selectedWatermark = scene.watermarks.find((w) => w.id === selectedId) ?? null;

  const patchPrivacy = (patch: Partial<PrivacyRegion>, key?: string) =>
    selectedPrivacy && commit({ ...scene, privacies: scene.privacies.map((p) => (p.id === selectedPrivacy.id ? { ...p, ...patch } : p)) }, { coalesceKey: key });
  const patchAnn = (patch: Partial<AnnotationItem>, key?: string) =>
    selectedAnnotation && commit({ ...scene, annotations: scene.annotations.map((a) => (a.id === selectedAnnotation.id ? { ...a, ...patch } : a)) }, { coalesceKey: key });

  return {
    selectedPrivacy, selectedAnnotation, selectedWatermark,
    privacyKind: selectedPrivacy?.kind ?? privacyKind,
    privacyStrength: selectedPrivacy?.strength ?? privacyStrength,
    annotateTool, setAnnotateTool,
    annotateColor: selectedAnnotation?.color ?? annotateColor,
    annotateStroke: selectedAnnotation?.strokeWidth ?? annotateStroke,
    annotateFontSize: selectedAnnotation?.fontSize ?? annotateFontSize,
    annotateText: selectedAnnotation?.kind === 'text' ? (selectedAnnotation.text ?? '') : annotateText,
    applyAdaptiveDefaults: (w: number, h: number) => {
      const s = computeAdaptiveMarkupScale(w, h);
      setAnnotateStroke(s.strokeWidth);
      setAnnotateFontSize(s.fontSize);
      setPrivacyStrength(s.privacyStrength);
    },
    onChangePrivacyKind: (k: PrivacyKind) => { setPrivacyKind(k); patchPrivacy({ kind: k }); },
    onChangePrivacyStrength: (v: number) => { setPrivacyStrength(v); patchPrivacy({ strength: v }, selectedPrivacy ? `prv-str-${selectedPrivacy.id}` : undefined); },
    onChangeAnnotateColor: (c: string) => { setAnnotateColor(c); patchAnn({ color: c }, selectedAnnotation ? `ann-col-${selectedAnnotation.id}` : undefined); },
    onChangeAnnotateStroke: (w: number) => { setAnnotateStroke(w); patchAnn({ strokeWidth: w }, selectedAnnotation ? `ann-str-${selectedAnnotation.id}` : undefined); },
    onChangeAnnotateFontSize: (s: number) => { setAnnotateFontSize(s); patchAnn({ fontSize: s }, selectedAnnotation ? `ann-fs-${selectedAnnotation.id}` : undefined); },
    onChangeAnnotateText: (t: string) => { setAnnotateText(t); if (selectedAnnotation?.kind === 'text') patchAnn({ text: t }, `ann-txt-${selectedAnnotation.id}`); },
  };
}

function buildNextAssetScene(params: {
  img: HTMLImageElement;
  palette: AdaptiveMockupPalette | null;
  savedLocal: AssetLocalMarkupDraft | undefined;
  globalScene: GlobalSceneRefState;
  userTouched: { tiled: boolean; mockup: boolean };
}): MarkupScene {
  const { img, palette, savedLocal, globalScene, userTouched } = params;
  const scale = computeAdaptiveMarkupScale(img.naturalWidth, img.naturalHeight);
  const baseTiled = userTouched.tiled
    ? globalScene.tiled
    : { ...globalScene.tiled, fontSize: scale.tiledFontSize, spacing: scale.tiledSpacing };
  let baseMockup = userTouched.mockup
    ? globalScene.mockup
    : { ...globalScene.mockup, padding: scale.mockupPadding };
  if (baseMockup.backgroundId === ADAPTIVE_BG_ID && palette) {
    baseMockup = {
      ...baseMockup,
      customGradient: baseMockup.adaptiveVariant === 1 ? palette.complementStops : palette.primaryStops,
    };
  }
  return {
    tiled: baseTiled,
    mockup: baseMockup,
    privacies: savedLocal?.privacies ?? [],
    annotations: savedLocal?.annotations ?? [],
    watermarks: savedLocal?.watermarks ?? [],
  };
}

function useMarkupAssetLoader(params: {
  activeAsset: ImageAsset | null;
  localDraftsRef: React.RefObject<Map<string, AssetLocalMarkupDraft>>;
  globalSceneRef: React.MutableRefObject<GlobalSceneRefState>;
  userTouchedRef: React.RefObject<{ tiled: boolean; mockup: boolean }>;
  applyAdaptiveRef: React.RefObject<(w: number, h: number) => void>;
  onResetScene: (next: MarkupScene) => void;
}) {
  const { activeAsset, localDraftsRef, globalSceneRef, userTouchedRef, applyAdaptiveRef, onResetScene } = params;
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [adaptivePalette, setAdaptivePalette] = useState<AdaptiveMockupPalette | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!activeAsset?.originalUrl) {
      setSourceImg(null);
      setAdaptivePalette(null);
      onResetScene(DEFAULT_MARKUP_SCENE);
      return;
    }
    void loadImageElement(activeAsset.originalUrl)
      .then((img) => {
        if (cancelled) return;
        setSourceImg(img);
        const small = sampleImageToSmallImageData(img, 32);
        const palette = small ? extractAdaptiveMockupPalette(small) : null;
        setAdaptivePalette(palette);
        applyAdaptiveRef.current(img.naturalWidth, img.naturalHeight);
        const nextScene = buildNextAssetScene({
          img, palette, savedLocal: localDraftsRef.current.get(activeAsset.id),
          globalScene: globalSceneRef.current, userTouched: userTouchedRef.current,
        });
        globalSceneRef.current = { tiled: nextScene.tiled, mockup: nextScene.mockup };
        onResetScene(nextScene);
      })
      .catch(() => { if (!cancelled) setSourceImg(null); });
    return () => { cancelled = true; };
  }, [activeAsset?.id, activeAsset?.originalUrl]);

  return { sourceImg, adaptivePalette };
}

function buildGlobalMockupActions(params: {
  scene: MarkupScene;
  imgW: number;
  imgH: number;
  adaptivePalette: AdaptiveMockupPalette | null;
  userTouchedRef: React.MutableRefObject<{ tiled: boolean; mockup: boolean }>;
  commit: (next: MarkupScene, opts?: CommitMarkupOptions) => void;
  pushToast: StudioMarkupHostPort['onPushToast'];
  onRememberDefaults?: (patch: MarkupDefaultsPatch, immediate?: boolean) => void;
}) {
  const { scene, imgW, imgH, adaptivePalette, userTouchedRef, commit, pushToast, onRememberDefaults } = params;
  return {
    onUpdateTiled: (patch: Partial<TiledWatermarkConfig>, coalesceKey?: string) => {
      userTouchedRef.current.tiled = true;
      commit({ ...scene, tiled: { ...scene.tiled, ...patch } }, { coalesceKey });
      if (typeof patch.text === 'string' && patch.text.trim()) {
        onRememberDefaults?.({ tiledWatermarkText: patch.text.trim().slice(0, 60) }, false);
      }
    },
    onUpdateMockup: (patch: Partial<MockupConfig>, coalesceKey?: string) => {
      userTouchedRef.current.mockup = true;
      commit({ ...scene, mockup: { ...scene.mockup, ...patch } }, { coalesceKey });
      const mem: MarkupDefaultsPatch = {};
      if (patch.frameTheme !== undefined) mem.mockupTheme = patch.frameTheme;
      if (patch.backgroundId !== undefined) mem.mockupBg = patch.backgroundId;
      if (Object.keys(mem).length > 0) onRememberDefaults?.(mem, true);
    },
    onOneClickSmartMockup: () => {
      userTouchedRef.current.mockup = true;
      const scale = computeAdaptiveMarkupScale(imgW, imgH);
      const stops = adaptivePalette?.primaryStops ?? (['#6366f1', '#06b6d4'] as const);
      commit({ ...scene, mockup: { ...scene.mockup, enabled: true, backgroundId: ADAPTIVE_BG_ID, customGradient: stops, adaptiveVariant: 0, frameTheme: 'auto', padding: scale.mockupPadding, borderRadius: 14, shadowBlur: 36 } });
      onRememberDefaults?.({ mockupTheme: 'auto', mockupBg: ADAPTIVE_BG_ID }, true);
      pushToast('已根据画面自动匹配智能渐变与自适应窗体', 'success');
    },
    onSelectAdaptiveBackground: () => {
      userTouchedRef.current.mockup = true;
      const active = scene.mockup.enabled && scene.mockup.backgroundId === ADAPTIVE_BG_ID;
      const nextVariant: 0 | 1 = active ? (scene.mockup.adaptiveVariant === 0 ? 1 : 0) : 0;
      const stops = nextVariant === 1 ? (adaptivePalette?.complementStops ?? (['#ec4899', '#f59e0b'] as const)) : (adaptivePalette?.primaryStops ?? (['#6366f1', '#06b6d4'] as const));
      commit({ ...scene, mockup: { ...scene.mockup, enabled: true, backgroundId: ADAPTIVE_BG_ID, customGradient: stops, adaptiveVariant: nextVariant } });
      onRememberDefaults?.({ mockupBg: ADAPTIVE_BG_ID }, true);
    },
  };
}

function buildWatermarkAndTextActions(params: {
  scene: MarkupScene;
  imgW: number;
  imgH: number;
  selectedWatermark: FloatingWatermarkItem | null;
  logoUrlsRef: React.MutableRefObject<Set<string>>;
  commit: (next: MarkupScene, opts?: CommitMarkupOptions) => void;
  setSelectedId: (id: string | null) => void;
  setInlineEdit: (t: InlineEditTarget | null) => void;
}) {
  const { scene, imgW, imgH, selectedWatermark, logoUrlsRef, commit, setSelectedId, setInlineEdit } = params;
  return {
    onAddTextWatermark: (text: string, color: string) => {
      const id = `wm_${Date.now().toString(36)}`;
      const scale = computeAdaptiveMarkupScale(imgW, imgH);
      const w = Math.max(220, Math.round(scale.fontSize * 9));
      const h = Math.max(44, Math.round(scale.fontSize * 1.8));
      const pos = snapPositionNineGrid(2, 2, imgW, imgH, w, h);
      commit({ ...scene, watermarks: [...scene.watermarks, { id, kind: 'text', x: pos.x, y: pos.y, width: w, height: h, rotation: 0, opacity: 0.85, text, fontSize: scale.fontSize, color }] });
      setSelectedId(id);
    },
    onAddImageWatermark: (imageUrl: string, width: number, height: number) => {
      logoUrlsRef.current.add(imageUrl);
      const id = `wm_${Date.now().toString(36)}`;
      const pos = snapPositionNineGrid(2, 2, imgW, imgH, width, height);
      commit({ ...scene, watermarks: [...scene.watermarks, { id, kind: 'image', x: pos.x, y: pos.y, width, height, rotation: 0, opacity: 0.9, imageUrl }] });
      setSelectedId(id);
    },
    onSnapNineGrid: (r: 0 | 1 | 2, c: 0 | 1 | 2) => {
      if (!selectedWatermark) return;
      const pos = snapPositionNineGrid(r, c, imgW, imgH, selectedWatermark.width, selectedWatermark.height);
      commit({ ...scene, watermarks: scene.watermarks.map((w) => (w.id === selectedWatermark.id ? { ...w, x: pos.x, y: pos.y } : w)) });
    },
    onUpdateSelectedWatermark: (patch: Partial<FloatingWatermarkItem>, coalesceKey?: string) => {
      if (!selectedWatermark) return;
      commit({ ...scene, watermarks: scene.watermarks.map((w) => (w.id === selectedWatermark.id ? { ...w, ...patch } : w)) }, { coalesceKey });
    },
    onCommitInlineEdit: (target: InlineEditTarget, nextText: string) => {
      const next = target.kind === 'annotation'
        ? { ...scene, annotations: scene.annotations.map((a) => (a.id === target.id ? { ...a, text: nextText } : a)) }
        : { ...scene, watermarks: scene.watermarks.map((w) => (w.id === target.id ? { ...w, text: nextText } : w)) };
      commit(next);
      setInlineEdit(null);
    },
    onRenumberBadges: () => commit(renumberBadges(scene)),
  };
}

function useMarkupSelectionActions(params: {
  scene: MarkupScene;
  mode: MarkupMode;
  selectedId: string | null;
  inlineEdit: InlineEditTarget | null;
  annotateTool: AnnotateToolKind;
  commit: (next: MarkupScene, opts?: CommitMarkupOptions) => void;
  setMode: (m: MarkupMode) => void;
  setSelectedId: (id: string | null) => void;
  setHistory: React.Dispatch<React.SetStateAction<MarkupHistoryState>>;
  setAnnotateTool: (t: AnnotateToolKind) => void;
}) {
  const { scene, mode, selectedId, inlineEdit, annotateTool, commit, setMode, setSelectedId, setHistory, setAnnotateTool } = params;

  const handleSelectId = useCallback((id: string | null) => {
    setSelectedId(id);
    if (!id) return;
    if (scene.watermarks.some((w) => w.id === id)) setMode('watermark');
    else if (scene.privacies.some((p) => p.id === id)) setMode('privacy');
    else if (scene.annotations.some((a) => a.id === id)) setMode('annotate');
  }, [scene.watermarks, scene.privacies, scene.annotations, setMode, setSelectedId]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedId) return;
    commit(deleteMarkupElementById(scene, selectedId));
    setSelectedId(null);
  }, [selectedId, scene, commit, setSelectedId]);

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedId) return;
    const res = duplicateMarkupElementById(scene, selectedId, 20);
    if (res) { commit(res.scene); setSelectedId(res.duplicatedId); }
  }, [selectedId, scene, commit, setSelectedId]);

  const handleUndo = useCallback(() => setHistory((h) => undoMarkupHistory(h)), [setHistory]);
  const handleRedo = useCallback(() => setHistory((h) => redoMarkupHistory(h)), [setHistory]);

  useMarkupHotkeys({
    mode, selectedId, inlineEdit, annotateTool, onUndo: handleUndo, onRedo: handleRedo,
    onDeleteSelected: handleDeleteSelected, onClearSelection: () => setSelectedId(null),
    onChangeTool: setAnnotateTool,
    onNudgeSelected: (dx, dy) => { if (selectedId) commit(nudgeMarkupElementById(scene, selectedId, dx, dy), { coalesceKey: `nudge-${selectedId}` }); },
  });

  return { handleSelectId, handleDeleteSelected, handleDuplicateSelected, handleUndo, handleRedo };
}

function useDebouncedMarkupRemember(onRememberDefaults?: (patch: MarkupDefaultsPatch) => void) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<MarkupDefaultsPatch>({});
  const cbRef = useRef(onRememberDefaults);
  cbRef.current = onRememberDefaults;

  useEffect(() => () => {
    if (timerRef.current !== null) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (Object.keys(pendingRef.current).length > 0) {
      const payload = pendingRef.current;
      pendingRef.current = {};
      cbRef.current?.(payload);
    }
  }, []);

  return useCallback((patch: MarkupDefaultsPatch, immediate = false) => {
    if (!cbRef.current) return;
    if (patch.tiledWatermarkText !== undefined) pendingRef.current.tiledWatermarkText = patch.tiledWatermarkText;
    if (patch.mockupTheme !== undefined) pendingRef.current.mockupTheme = patch.mockupTheme;
    if (patch.mockupBg !== undefined) pendingRef.current.mockupBg = patch.mockupBg;
    if (Object.keys(pendingRef.current).length === 0) return;
    if (timerRef.current !== null) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (immediate) {
      const payload = pendingRef.current;
      pendingRef.current = {};
      cbRef.current(payload);
      return;
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const payload = pendingRef.current;
      pendingRef.current = {};
      cbRef.current?.(payload);
    }, 350);
  }, []);
}

function useMarkupDraftLifecycle(
  assets: readonly ImageAsset[],
  initialDefaults?: MarkupDefaultsPatch,
  onRememberDefaults?: (patch: MarkupDefaultsPatch) => void
) {
  const initScene = buildInitialMarkupScene(initialDefaults);
  const localDraftsRef = useRef<Map<string, AssetLocalMarkupDraft>>(new Map());
  const logoUrlsRef = useRef<Set<string>>(new Set());
  const globalSceneRef = useRef<GlobalSceneRefState>({ tiled: initScene.tiled, mockup: initScene.mockup });
  const userTouchedRef = useRef({ tiled: false, mockup: false });
  const scheduleRememberDefaults = useDebouncedMarkupRemember(onRememberDefaults);

  useEffect(() => () => {
    for (const url of logoUrlsRef.current) revokeMarkupBlobUrl(url);
    logoUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    const alive = new Set(assets.map((a) => a.id));
    for (const id of localDraftsRef.current.keys()) {
      if (!alive.has(id)) localDraftsRef.current.delete(id);
    }
  }, [assets]);

  return { localDraftsRef, logoUrlsRef, globalSceneRef, userTouchedRef, scheduleRememberDefaults };
}

function useHydrateInitialMarkupDefaults(
  defaults: MarkupDefaultsPatch | undefined,
  globalSceneRef: React.MutableRefObject<GlobalSceneRefState>,
  userTouchedRef: React.RefObject<{ tiled: boolean; mockup: boolean }>,
  setHistory: React.Dispatch<React.SetStateAction<MarkupHistoryState>>
) {
  useEffect(() => {
    const trimmed = defaults?.tiledWatermarkText?.trim().slice(0, 60);
    if (!trimmed || userTouchedRef.current.tiled) return;
    globalSceneRef.current = { ...globalSceneRef.current, tiled: { ...globalSceneRef.current.tiled, text: trimmed } };
    setHistory((h) =>
      h.present.tiled.text === trimmed ? h : { ...h, present: { ...h.present, tiled: { ...h.present.tiled, text: trimmed } } }
    );
  }, [defaults?.tiledWatermarkText, globalSceneRef, userTouchedRef, setHistory]);

  useEffect(() => {
    if (userTouchedRef.current.mockup || (!defaults?.mockupTheme && !defaults?.mockupBg)) return;
    const nextMockup: MockupConfig = {
      ...globalSceneRef.current.mockup,
      ...(defaults.mockupTheme ? { frameTheme: defaults.mockupTheme } : {}),
      ...(defaults.mockupBg ? { backgroundId: defaults.mockupBg } : {}),
    };
    globalSceneRef.current = { ...globalSceneRef.current, mockup: nextMockup };
    setHistory((h) => ({ ...h, present: { ...h.present, mockup: nextMockup } }));
  }, [defaults?.mockupTheme, defaults?.mockupBg, globalSceneRef, userTouchedRef, setHistory]);
}

function useMarkupModeState(initialMode?: MarkupMode, onRememberMode?: (mode: MarkupMode) => void) {
  const [mode, setModeRaw] = useState<MarkupMode>(() => initialMode ?? 'watermark');
  const touchedRef = useRef(false);
  const rememberRef = useRef(onRememberMode);
  rememberRef.current = onRememberMode;
  const setMode = useCallback((next: MarkupMode) => {
    touchedRef.current = true;
    setModeRaw(next);
    rememberRef.current?.(next);
  }, []);
  useEffect(() => {
    if (!touchedRef.current && initialMode) setModeRaw(initialMode);
  }, [initialMode]);
  return { mode, setMode };
}

export function useStudioMarkupController(port: StudioMarkupHostPort) {
  const { activeAsset, assets, selectedAssetIds = [] } = port;
  const [history, setHistory] = useState<MarkupHistoryState>(() => createMarkupHistory(buildInitialMarkupScene(port.initialMarkupDefaults)));
  const { mode, setMode } = useMarkupModeState(port.initialMode, port.onRememberMode);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inlineEdit, setInlineEdit] = useState<InlineEditTarget | null>(null);
  const activeAssetIdRef = useRef<string | null>(activeAsset?.id ?? null);
  activeAssetIdRef.current = activeAsset?.id ?? null;
  const { localDraftsRef, logoUrlsRef, globalSceneRef, userTouchedRef, scheduleRememberDefaults } =
    useMarkupDraftLifecycle(assets, port.initialMarkupDefaults, port.onRememberMarkupDefaults);
  useHydrateInitialMarkupDefaults(port.initialMarkupDefaults, globalSceneRef, userTouchedRef, setHistory);
  useMarkupSubtabBus(setMode);
  const scene = history.present;
  const commit = useCallback((next: MarkupScene, opts?: CommitMarkupOptions) => {
    setHistory((h) => commitMarkupScene(h, next, opts));
    globalSceneRef.current = { tiled: next.tiled, mockup: next.mockup };
    if (activeAssetIdRef.current) localDraftsRef.current.set(activeAssetIdRef.current, { privacies: next.privacies, annotations: next.annotations, watermarks: next.watermarks });
  }, [globalSceneRef, localDraftsRef]);
  const bindings = useMarkupToolSelectionBindings({ scene, selectedId, commit });
  const applyAdaptiveRef = useRef(bindings.applyAdaptiveDefaults);
  applyAdaptiveRef.current = bindings.applyAdaptiveDefaults;
  const onResetScene = useCallback((next: MarkupScene) => { setSelectedId(null); setInlineEdit(null); setHistory(createMarkupHistory(next)); }, []);
  const { sourceImg, adaptivePalette } = useMarkupAssetLoader({ activeAsset, localDraftsRef, globalSceneRef, userTouchedRef, applyAdaptiveRef, onResetScene });
  const selection = useMarkupSelectionActions({ scene, mode, selectedId, inlineEdit, annotateTool: bindings.annotateTool, commit, setMode, setSelectedId, setHistory, setAnnotateTool: bindings.setAnnotateTool });
  const batchTargets = useMemo(() => {
    const chosen = assets.filter((a) => selectedAssetIds.includes(a.id));
    return chosen.length > 0 ? chosen : assets;
  }, [assets, selectedAssetIds]);
  const recommendedTheme = adaptivePalette?.recommendedFrameTheme ?? 'dark';
  const exporter = useMarkupExporter({
    port, sourceImg, scene, recommendedTheme, activeAssetIdRef, batchTargets,
    onReplaced: (id) => { localDraftsRef.current.delete(id); onResetScene({ ...DEFAULT_MARKUP_SCENE, tiled: globalSceneRef.current.tiled, mockup: globalSceneRef.current.mockup }); },
  });
  const [imgW, imgH] = [sourceImg?.naturalWidth ?? 800, sourceImg?.naturalHeight ?? 600];
  const globalActions = buildGlobalMockupActions({ scene, imgW, imgH, adaptivePalette, userTouchedRef, commit, pushToast: port.onPushToast, onRememberDefaults: scheduleRememberDefaults });
  const wmActions = buildWatermarkAndTextActions({ scene, imgW, imgH, selectedWatermark: bindings.selectedWatermark, logoUrlsRef, commit, setSelectedId, setInlineEdit });
  return {
    sourceImg, adaptivePalette, recommendedTheme, history, scene, mode, setMode, selectedId, inlineEdit, setInlineEdit, batchTargets, commit,
    canBatchSync: batchTargets.length > 1 && (scene.tiled.enabled || scene.watermarks.length > 0 || scene.mockup.enabled),
    hasPartialSelection: selectedAssetIds.length > 0 && batchTargets.length > 0 && batchTargets.length < assets.length,
    ...bindings, ...selection, ...exporter, ...globalActions, ...wmActions,
  };
}
