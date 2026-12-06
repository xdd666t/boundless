import { useCallback, useEffect, useRef, useState } from 'react';
import type { CropperRef } from 'react-advanced-cropper';
import { pictureEventBus, type ImageAsset } from '../../../business';
import { extractErrorMessage, formatBytes } from '../../../shared/utils';
import type { BatchProgress } from '../../../shared/wasm';
import type { CropDefaultsPatch, CropResizeHostPort } from '../contracts';
import {
  buildMultiScaleSlicesZip,
  makeCropBlobUrl,
  runBatchLanczosResize,
  type BatchResizeEntry,
} from '../services/cropResizeService';
import type {
  CropControlState,
  CropCoordsState,
  CropPreviewMode,
  CropResizeActiveOp,
  CropResizeRunResult,
  CropResizeTab,
  CropTemplatePreset,
  ResizeControlState,
  ResizeSubTab,
} from '../types';

export const INITIAL_CROP_STATE: CropControlState = {
  presetId: 'free',
  straightenAngle: 0,
  showGrid: true,
  maskShape: 'none',
  maskRadiusPercent: 14,
};

export function createInitialCropState(defaults?: CropDefaultsPatch): CropControlState {
  return {
    ...INITIAL_CROP_STATE,
    showGrid: defaults?.showGrid ?? INITIAL_CROP_STATE.showGrid,
    maskShape: defaults?.maskShape ?? INITIAL_CROP_STATE.maskShape,
    maskRadiusPercent: defaults?.maskRadiusPercent ?? INITIAL_CROP_STATE.maskRadiusPercent,
  };
}

export function createInitialResizeState(
  w: number,
  h: number,
  defaults?: CropDefaultsPatch
): ResizeControlState {
  const sw = Math.max(1, w || 1000);
  const sh = Math.max(1, h || 1000);
  return {
    width: sw,
    height: sh,
    lockAspect: defaults?.lockAspect ?? true,
    percent: 100,
    longEdge: Math.max(sw, sh),
    method: defaults?.method ?? 'lanczos3',
    linearRGB: defaults?.linearRGB ?? true,
    trimTolerance: defaults?.trimTolerance ?? 14,
    trimPadding: defaults?.trimPadding ?? 0,
    trimMode: defaults?.trimMode ?? 'auto',
    padRatio: defaults?.padRatio ?? '1:1',
    padWidth: Math.max(sw, sh),
    padHeight: Math.max(sw, sh),
    padBackground: defaults?.padBackground ?? 'transparent',
  };
}

function revokeCropResultUrl(res: CropResizeRunResult | null): void {
  if (res?.blobUrl?.startsWith('blob:')) URL.revokeObjectURL(res.blobUrl);
}

function cloneCropOutputForStore(res: CropResizeRunResult) {
  return {
    bytes: res.bytes,
    blobUrl: makeCropBlobUrl(res.bytes, res.mimeType),
    mimeType: res.mimeType,
    format: res.format,
    width: res.width,
    height: res.height,
    size: res.bytes.byteLength,
    durationMs: res.durationMs,
    toolId: 'crop' as const,
    summary: res.summary,
    createdAt: Date.now(),
  };
}

function useCropSubTabBridge(
  setTab: (t: CropResizeTab) => void,
  setResizeSubTab: (s: ResizeSubTab) => void,
  setCropPreviewMode: (m: CropPreviewMode) => void,
  onRememberSubTab?: (patch: { crop?: CropResizeTab; cropResize?: ResizeSubTab }) => void
) {
  const rememberRef = useRef(onRememberSubTab);
  rememberRef.current = onRememberSubTab;
  useEffect(() => {
    const applySubTab = (p: { toolId: string; subTab: string }) => {
      if (p.toolId !== 'crop') return;
      if (p.subTab === 'crop') {
        setTab('crop');
        setCropPreviewMode('edit');
        rememberRef.current?.({ crop: 'crop' });
      } else if (p.subTab === 'resize' || p.subTab === 'scale') {
        setTab('resize');
        setResizeSubTab('scale');
        rememberRef.current?.({ crop: 'resize', cropResize: 'scale' });
      } else if (p.subTab === 'trim') {
        setTab('resize');
        setResizeSubTab('trim');
        rememberRef.current?.({ crop: 'resize', cropResize: 'trim' });
      } else if (p.subTab === 'pad') {
        setTab('resize');
        setResizeSubTab('pad');
        rememberRef.current?.({ crop: 'resize', cropResize: 'pad' });
      }
    };
    const pending = pictureEventBus.consumeSticky('tool:navigate-subtab');
    if (pending) applySubTab(pending);
    return pictureEventBus.on('tool:navigate-subtab', applySubTab);
  }, [setTab, setResizeSubTab, setCropPreviewMode]);
}

function useCropStageResizeObserver(
  enabled: boolean,
  cropStageRef: React.RefObject<HTMLDivElement | null>,
  cropperRef: React.RefObject<CropperRef | null>,
  assetId: string | undefined
) {
  useEffect(() => {
    if (!enabled || !assetId || typeof ResizeObserver === 'undefined') return;
    const el = cropStageRef.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new ResizeObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; cropperRef.current?.refresh(); }, 60);
    });
    observer.observe(el);
    return () => { observer.disconnect(); if (timer) clearTimeout(timer); };
  }, [enabled, cropStageRef, cropperRef, assetId]);
}

function buildBatchResizeToast(ok: number, failed: number, total: number, cancelled: boolean) {
  if (cancelled) {
    return { text: `已取消批量缩放（已完成 ${ok} 张${failed > 0 ? `，失败 ${failed} 张` : ''}）`, type: 'info' as const };
  }
  if (failed === 0 && ok > 0) return { text: `批量缩放完成：全部 ${ok} 张成功`, type: 'success' as const };
  if (ok > 0 && failed > 0) return { text: `批量缩放完成：成功 ${ok} 张，失败 ${failed} 张`, type: 'warning' as const };
  return { text: `批量缩放失败（${failed || total} 张出错）`, type: 'error' as const };
}

function applyBatchResizeEntries(params: {
  settled: readonly BatchResizeEntry[];
  port: CropResizeHostPort;
  activeId: string | null;
  seqValid: boolean;
  replaceLastResultSafe: (next: CropResizeRunResult | null) => void;
}) {
  let ok = 0;
  let failed = 0;
  for (const entry of params.settled) {
    if (entry.cancelled) continue;
    if (entry.result) {
      ok += 1;
      params.port.onApplyOutput(entry.item.id, cloneCropOutputForStore(entry.result));
      if (entry.item.id === params.activeId && params.seqValid) params.replaceLastResultSafe(entry.result);
      else revokeCropResultUrl(entry.result);
    } else if (entry.error) {
      failed += 1;
      params.port.onSetAssetStatus?.(entry.item.id, 'error', entry.error.message);
    }
  }
  return { ok, failed };
}

interface ActionDeps {
  port: CropResizeHostPort;
  activeOp: CropResizeActiveOp;
  resizeState: ResizeControlState;
  batchTargets: readonly ImageAsset[];
  requestSeqRef: React.MutableRefObject<number>;
  activeAssetIdRef: React.MutableRefObject<string | null>;
  batchAbortRef: React.MutableRefObject<AbortController | null>;
  setActiveOp: (op: CropResizeActiveOp) => void;
  setBatchProgress: (p: BatchProgress | null) => void;
  setCropPreviewMode: (m: CropPreviewMode) => void;
  replaceLastResultSafe: (next: CropResizeRunResult | null) => void;
}

function useSingleCropOp(deps: ActionDeps) {
  return useCallback(
    async (op: Exclude<CropResizeActiveOp, null | 'slices' | 'batch'>, fn: () => Promise<CropResizeRunResult>) => {
      const asset = deps.port.activeAsset;
      if (!asset || deps.activeOp !== null) return;
      const seq = ++deps.requestSeqRef.current;
      deps.setActiveOp(op);
      deps.port.onSetAssetStatus?.(asset.id, 'processing');
      try {
        const res = await fn();
        if (seq !== deps.requestSeqRef.current || deps.activeAssetIdRef.current !== asset.id) {
          revokeCropResultUrl(res);
          return;
        }
        deps.replaceLastResultSafe(res);
        deps.port.onApplyOutput(asset.id, cloneCropOutputForStore(res));
        if (op === 'crop') deps.setCropPreviewMode('result');
        deps.port.onPushToast(`${res.summary} (${formatBytes(res.bytes.byteLength)})`, 'success');
      } catch (err) {
        if (seq === deps.requestSeqRef.current && deps.activeAssetIdRef.current === asset.id) {
          const msg = extractErrorMessage(err, '处理失败');
          deps.port.onSetAssetStatus?.(asset.id, 'error', msg);
          deps.port.onPushToast(msg, 'error');
        }
      } finally { deps.setActiveOp(null); }
    },
    [deps]
  );
}

function useSlicesZipOp(deps: ActionDeps) {
  return useCallback(async () => {
    const asset = deps.port.activeAsset;
    if (!asset || deps.activeOp !== null) return;
    const seq = ++deps.requestSeqRef.current;
    deps.setActiveOp('slices');
    try {
      const pkg = await buildMultiScaleSlicesZip(
        asset, deps.resizeState.width, deps.resizeState.height, deps.resizeState.method, deps.resizeState.linearRGB
      );
      if (seq !== deps.requestSeqRef.current) return;
      await deps.port.onSaveBytes(pkg.zipBytes, pkg.fileName, 'zip', {
        successToast: '已导出 @1x / @2x / @3x 切图 ZIP',
      });
    } catch (err) {
      deps.port.onPushToast(extractErrorMessage(err, '导出切图失败'), 'error');
    } finally { deps.setActiveOp(null); }
  }, [deps]);
}

function useBatchResizeOp(deps: ActionDeps) {
  return useCallback(async () => {
    if (deps.batchTargets.length === 0 || deps.activeOp !== null) return;
    const seq = ++deps.requestSeqRef.current;
    const controller = new AbortController();
    deps.batchAbortRef.current = controller;
    deps.setActiveOp('batch');
    deps.setBatchProgress({ completed: 0, total: deps.batchTargets.length, failed: 0 });
    try {
      const settled = await runBatchLanczosResize(deps.batchTargets, deps.resizeState, {
        onProgress: deps.setBatchProgress, signal: controller.signal,
      });
      const { ok, failed } = applyBatchResizeEntries({
        settled, port: deps.port, activeId: deps.activeAssetIdRef.current,
        seqValid: seq === deps.requestSeqRef.current, replaceLastResultSafe: deps.replaceLastResultSafe,
      });
      const toast = buildBatchResizeToast(ok, failed, deps.batchTargets.length, controller.signal.aborted);
      deps.port.onPushToast(toast.text, toast.type);
    } finally {
      deps.batchAbortRef.current = null;
      deps.setActiveOp(null);
      deps.setBatchProgress(null);
    }
  }, [deps]);
}

function applyCropDefaultsToResize(prev: ResizeControlState, d: CropDefaultsPatch): ResizeControlState {
  return {
    ...prev,
    ...(d.lockAspect !== undefined ? { lockAspect: d.lockAspect } : {}),
    ...(d.method !== undefined ? { method: d.method } : {}),
    ...(d.trimMode !== undefined ? { trimMode: d.trimMode } : {}),
    ...(d.linearRGB !== undefined ? { linearRGB: d.linearRGB } : {}),
    ...(d.trimTolerance !== undefined ? { trimTolerance: d.trimTolerance } : {}),
    ...(d.trimPadding !== undefined ? { trimPadding: d.trimPadding } : {}),
    ...(d.padRatio !== undefined ? { padRatio: d.padRatio } : {}),
    ...(d.padBackground !== undefined ? { padBackground: d.padBackground } : {}),
  };
}

function useHydrateCropPrefs(params: {
  port: CropResizeHostPort;
  touchedRef: React.RefObject<{ tab: boolean; resizeSub: boolean; defaults: boolean; cropOpts: boolean }>;
  setTabRaw: React.Dispatch<React.SetStateAction<CropResizeTab>>;
  setResizeSubTabRaw: React.Dispatch<React.SetStateAction<ResizeSubTab>>;
  setResizeState: React.Dispatch<React.SetStateAction<ResizeControlState>>;
  setCropState: React.Dispatch<React.SetStateAction<CropControlState>>;
}) {
  const { port, touchedRef, setTabRaw, setResizeSubTabRaw, setResizeState, setCropState } = params;
  const d = port.initialCropDefaults;

  useEffect(() => {
    if (!touchedRef.current.tab && port.initialSubTab) setTabRaw(port.initialSubTab);
  }, [port.initialSubTab, touchedRef, setTabRaw]);

  useEffect(() => {
    if (!touchedRef.current.resizeSub && port.initialResizeSubTab) setResizeSubTabRaw(port.initialResizeSubTab);
  }, [port.initialResizeSubTab, touchedRef, setResizeSubTabRaw]);

  useEffect(() => {
    if (touchedRef.current.defaults || !d) return;
    setResizeState((prev) => applyCropDefaultsToResize(prev, d));
  }, [d?.lockAspect, d?.method, d?.trimMode, d?.linearRGB, d?.trimTolerance, d?.trimPadding, d?.padRatio, d?.padBackground, touchedRef, setResizeState]);

  useEffect(() => {
    if (touchedRef.current.cropOpts || !d) return;
    setCropState((prev) => ({
      ...prev,
      ...(d.showGrid !== undefined ? { showGrid: d.showGrid } : {}),
      ...(d.maskShape !== undefined ? { maskShape: d.maskShape } : {}),
      ...(d.maskRadiusPercent !== undefined ? { maskRadiusPercent: d.maskRadiusPercent } : {}),
    }));
  }, [d?.showGrid, d?.maskShape, d?.maskRadiusPercent, touchedRef, setCropState]);
}

function extractResizeRememberPatch(patch: Partial<ResizeControlState>): CropDefaultsPatch {
  const mem: CropDefaultsPatch = {};
  if (patch.lockAspect !== undefined) mem.lockAspect = patch.lockAspect;
  if (patch.method !== undefined) mem.method = patch.method;
  if (patch.trimMode !== undefined) mem.trimMode = patch.trimMode;
  if (patch.linearRGB !== undefined) mem.linearRGB = patch.linearRGB;
  if (patch.trimTolerance !== undefined) mem.trimTolerance = patch.trimTolerance;
  if (patch.trimPadding !== undefined) mem.trimPadding = patch.trimPadding;
  if (patch.padRatio !== undefined) mem.padRatio = patch.padRatio;
  if (patch.padBackground !== undefined) mem.padBackground = patch.padBackground;
  return mem;
}

function useDebouncedCropRemember(rememberDefRef: React.MutableRefObject<CropResizeHostPort['onRememberCropDefaults']>) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<CropDefaultsPatch>({});

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (Object.keys(pendingRef.current).length > 0) {
      const payload = pendingRef.current;
      pendingRef.current = {};
      rememberDefRef.current?.(payload);
    }
  }, [rememberDefRef]);

  useEffect(() => {
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, [flush]);

  return useCallback((patch: CropDefaultsPatch) => {
    if (!rememberDefRef.current) return;
    Object.assign(pendingRef.current, patch);
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flush, 260);
  }, [flush, rememberDefRef]);
}

function useCropTabCallbacks(params: {
  touchedRef: React.MutableRefObject<{ tab: boolean; resizeSub: boolean; defaults: boolean; cropOpts: boolean }>;
  rememberSubRef: React.MutableRefObject<CropResizeHostPort['onRememberSubTab']>;
  setTabRaw: React.Dispatch<React.SetStateAction<CropResizeTab>>;
  setResizeSubTabRaw: React.Dispatch<React.SetStateAction<ResizeSubTab>>;
}) {
  const { touchedRef, rememberSubRef, setTabRaw, setResizeSubTabRaw } = params;
  const setTab = useCallback((next: CropResizeTab) => {
    touchedRef.current.tab = true;
    setTabRaw(next);
    rememberSubRef.current?.({ crop: next });
  }, [rememberSubRef, setTabRaw, touchedRef]);
  const setResizeSubTab = useCallback((next: ResizeSubTab) => {
    touchedRef.current.resizeSub = true;
    setResizeSubTabRaw(next);
    rememberSubRef.current?.({ cropResize: next });
  }, [rememberSubRef, setResizeSubTabRaw, touchedRef]);
  return { setTab, setResizeSubTab };
}

function useCropPrefCallbacks(params: {
  touchedRef: React.MutableRefObject<{ tab: boolean; resizeSub: boolean; defaults: boolean; cropOpts: boolean }>;
  rememberDefRef: React.MutableRefObject<CropResizeHostPort['onRememberCropDefaults']>;
  setResizeState: React.Dispatch<React.SetStateAction<ResizeControlState>>;
  setCropState: React.Dispatch<React.SetStateAction<CropControlState>>;
  setCropPreviewMode: React.Dispatch<React.SetStateAction<CropPreviewMode>>;
}) {
  const { touchedRef, rememberDefRef, setResizeState, setCropState, setCropPreviewMode } = params;
  const scheduleDefaults = useDebouncedCropRemember(rememberDefRef);

  const patchResizeState = useCallback((patch: Partial<ResizeControlState>) => {
    setResizeState((prev) => ({ ...prev, ...patch }));
    const mem = extractResizeRememberPatch(patch);
    if (Object.keys(mem).length > 0) {
      touchedRef.current.defaults = true;
      scheduleDefaults(mem);
    }
  }, [scheduleDefaults, setResizeState, touchedRef]);

  const handleToggleGrid = useCallback(() => {
    touchedRef.current.cropOpts = true;
    setCropState((prev) => {
      const next = !prev.showGrid;
      scheduleDefaults({ showGrid: next });
      return { ...prev, showGrid: next };
    });
  }, [scheduleDefaults, setCropState, touchedRef]);

  const handleChangeMask = useCallback((maskShape: CropControlState['maskShape'], radius?: number) => {
    touchedRef.current.cropOpts = true;
    setCropPreviewMode('edit');
    setCropState((prev) => {
      const nextRadius = radius ?? prev.maskRadiusPercent;
      scheduleDefaults({ maskShape, ...(radius !== undefined ? { maskRadiusPercent: nextRadius } : {}) });
      return { ...prev, maskShape, maskRadiusPercent: nextRadius };
    });
  }, [scheduleDefaults, setCropPreviewMode, setCropState, touchedRef]);

  return { patchResizeState, handleToggleGrid, handleChangeMask };
}

function useCropControllerState(port: CropResizeHostPort) {
  const { activeAsset } = port;
  const [tab, setTabRaw] = useState<CropResizeTab>(() => port.initialSubTab ?? 'crop');
  const [resizeSubTab, setResizeSubTabRaw] = useState<ResizeSubTab>(() => port.initialResizeSubTab ?? 'scale');
  const [cropPreviewMode, setCropPreviewMode] = useState<CropPreviewMode>('edit');
  const [activeOp, setActiveOp] = useState<CropResizeActiveOp>(null);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const [cropState, setCropState] = useState<CropControlState>(() => createInitialCropState(port.initialCropDefaults));
  const [coords, setCoords] = useState<CropCoordsState>({ left: 0, top: 0, width: 0, height: 0 });
  const [resizeState, setResizeState] = useState<ResizeControlState>(() =>
    createInitialResizeState(activeAsset?.width ?? 0, activeAsset?.height ?? 0, port.initialCropDefaults)
  );
  const [lastResult, setLastResult] = useState<CropResizeRunResult | null>(null);
  const touchedRef = useRef({ tab: false, resizeSub: false, defaults: false, cropOpts: false });
  const rememberSubRef = useRef(port.onRememberSubTab);
  rememberSubRef.current = port.onRememberSubTab;
  const rememberDefRef = useRef(port.onRememberCropDefaults);
  rememberDefRef.current = port.onRememberCropDefaults;

  useHydrateCropPrefs({ port, touchedRef, setTabRaw, setResizeSubTabRaw, setResizeState, setCropState });
  const tabCbs = useCropTabCallbacks({ touchedRef, rememberSubRef, setTabRaw, setResizeSubTabRaw });
  const optCbs = useCropPrefCallbacks({ touchedRef, rememberDefRef, setResizeState, setCropState, setCropPreviewMode });

  return {
    tab, setTabRaw, resizeSubTab, setResizeSubTabRaw, cropPreviewMode, setCropPreviewMode,
    activeOp, setActiveOp, batchProgress, setBatchProgress, cropState, setCropState,
    coords, setCoords, resizeState, setResizeState, lastResult, setLastResult, ...tabCbs, ...optCbs,
  };
}

function useCropAssetReset(params: {
  activeAsset: ImageAsset | null;
  requestSeqRef: React.MutableRefObject<number>;
  lastStraightenRef: React.MutableRefObject<number>;
  replaceLastResultSafe: (next: CropResizeRunResult | null) => void;
  st: ReturnType<typeof useCropControllerState>;
}) {
  const { activeAsset, requestSeqRef, lastStraightenRef, replaceLastResultSafe, st } = params;
  useEffect(() => {
    requestSeqRef.current += 1;
    st.setResizeState((prev) =>
      createInitialResizeState(activeAsset?.width ?? 0, activeAsset?.height ?? 0, {
        lockAspect: prev.lockAspect,
        method: prev.method,
        trimMode: prev.trimMode,
        linearRGB: prev.linearRGB,
        trimTolerance: prev.trimTolerance,
        trimPadding: prev.trimPadding,
        padRatio: prev.padRatio,
        padBackground: prev.padBackground,
      })
    );
    st.setCropState((prev) =>
      createInitialCropState({
        showGrid: prev.showGrid,
        maskShape: prev.maskShape,
        maskRadiusPercent: prev.maskRadiusPercent,
      })
    );
    st.setCropPreviewMode('edit');
    lastStraightenRef.current = 0;
    replaceLastResultSafe(null);
  }, [
    activeAsset?.id, activeAsset?.width, activeAsset?.height, activeAsset?.originalUrl,
    requestSeqRef, lastStraightenRef, replaceLastResultSafe, st.setResizeState, st.setCropState, st.setCropPreviewMode,
  ]);
}

function useCropControllerRefs(activeAssetId: string | null) {
  const cropperRef = useRef<CropperRef>(null);
  const cropStageRef = useRef<HTMLDivElement | null>(null);
  const lastStraightenRef = useRef(0);
  const requestSeqRef = useRef(0);
  const activeAssetIdRef = useRef<string | null>(activeAssetId);
  const lastResultRef = useRef<CropResizeRunResult | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  activeAssetIdRef.current = activeAssetId;
  useEffect(() => () => {
    requestSeqRef.current += 1;
    batchAbortRef.current?.abort();
    revokeCropResultUrl(lastResultRef.current);
  }, []);
  return { cropperRef, cropStageRef, lastStraightenRef, requestSeqRef, activeAssetIdRef, lastResultRef, batchAbortRef };
}

export function useCropResizeController(port: CropResizeHostPort) {
  const { activeAsset, assets } = port;
  const st = useCropControllerState(port);
  const refs = useCropControllerRefs(activeAsset?.id ?? null);

  const replaceLastResultSafe = useCallback((next: CropResizeRunResult | null) => {
    if (refs.lastResultRef.current && refs.lastResultRef.current !== next) revokeCropResultUrl(refs.lastResultRef.current);
    refs.lastResultRef.current = next;
    st.setLastResult(next);
  }, [refs.lastResultRef, st.setLastResult]);

  useCropSubTabBridge(st.setTabRaw, st.setResizeSubTabRaw, st.setCropPreviewMode, port.onRememberSubTab);
  useCropStageResizeObserver(st.tab === 'crop' && st.cropPreviewMode === 'edit', refs.cropStageRef, refs.cropperRef, activeAsset?.id);
  useCropAssetReset({ activeAsset, requestSeqRef: refs.requestSeqRef, lastStraightenRef: refs.lastStraightenRef, replaceLastResultSafe, st });

  const selectedIds = port.selectedAssetIds ?? [];
  const hasSelection = selectedIds.length > 0;
  const batchTargets = hasSelection ? assets.filter((a) => selectedIds.includes(a.id)) : assets;
  const deps: ActionDeps = {
    port, activeOp: st.activeOp, resizeState: st.resizeState, batchTargets,
    requestSeqRef: refs.requestSeqRef, activeAssetIdRef: refs.activeAssetIdRef, batchAbortRef: refs.batchAbortRef,
    setActiveOp: st.setActiveOp, setBatchProgress: st.setBatchProgress,
    setCropPreviewMode: st.setCropPreviewMode, replaceLastResultSafe,
  };

  return {
    ...st, cropperRef: refs.cropperRef, cropStageRef: refs.cropStageRef, lastStraightenRef: refs.lastStraightenRef,
    hasSelection, batchCount: batchTargets.length, runAsyncOp: useSingleCropOp(deps),
    handleExportSlicesZip: useSlicesZipOp(deps), handleRunBatchResize: useBatchResizeOp(deps),
    handleCancelBatchResize: useCallback(() => { refs.batchAbortRef.current?.abort(); }, [refs.batchAbortRef]),
    handleSelectPreset: (p: CropTemplatePreset) => {
      st.setCropPreviewMode('edit');
      st.setCropState((s) => ({ ...s, presetId: p.id, aspectRatio: p.aspectRatio, targetWidth: p.targetWidth, targetHeight: p.targetHeight }));
    },
    handleStraighten: (angle: number) => {
      st.setCropPreviewMode('edit');
      const delta = angle - refs.lastStraightenRef.current;
      refs.lastStraightenRef.current = angle;
      st.setCropState((s) => ({ ...s, straightenAngle: angle }));
      if (Math.abs(delta) > 0.001) refs.cropperRef.current?.rotateImage(delta);
    },
  };
}
