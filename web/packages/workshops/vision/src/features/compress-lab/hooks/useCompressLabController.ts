import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ImageAsset } from '../../../business';
import type { BatchProgress } from '../../../shared/wasm';
import type { CompressDefaultsPatch, CompressLabHostPort } from '../contracts';
import {
  canAutoLivePreview,
  detectMatchingPreset,
  normalizeFormatKey,
  resolveEffectiveEngine,
  revokeCompressResultUrls,
  validateTargetKb,
} from '../services/compressFormatHelpers';
import {
  COMPRESS_PRESETS,
  DEFAULT_COMPRESS_PARAMS,
  type ArenaCandidateResult,
  type CompressEngineMode,
  type CompressParams,
  type CompressPresetId,
  type CompressRunResult,
  type EffectiveCompressEngine,
} from '../types';

const VALID_COMPRESS_ENGINES = new Set<CompressEngineMode>([
  'auto',
  'mozjpeg',
  'png-lossy',
  'png-lossless',
  'webp',
  'avif',
  'svgo',
]);

function clampIntRange(raw: number | undefined, min: number, max: number, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw)
    ? Math.max(min, Math.min(max, Math.round(raw)))
    : fallback;
}

function buildInitialCompressParams(defaults?: CompressDefaultsPatch): CompressParams {
  const engine =
    defaults?.engine && VALID_COMPRESS_ENGINES.has(defaults.engine as CompressEngineMode)
      ? (defaults.engine as CompressEngineMode)
      : DEFAULT_COMPRESS_PARAMS.engine;
  const quality = clampIntRange(defaults?.quality, 10, 100, DEFAULT_COMPRESS_PARAMS.quality);
  const pngColors = clampIntRange(defaults?.pngColors, 16, 256, DEFAULT_COMPRESS_PARAMS.pngColors);
  const pngDither =
    typeof defaults?.pngDither === 'number' && Number.isFinite(defaults.pngDither)
      ? Math.max(0, Math.min(1, Math.round(defaults.pngDither * 100) / 100))
      : DEFAULT_COMPRESS_PARAMS.pngDither;
  const oxipngLevel = clampIntRange(defaults?.oxipngLevel, 1, 6, DEFAULT_COMPRESS_PARAMS.oxipngLevel);
  const losslessLevel = clampIntRange(defaults?.losslessLevel, 1, 6, DEFAULT_COMPRESS_PARAMS.losslessLevel);
  const progressive = typeof defaults?.progressive === 'boolean' ? defaults.progressive : DEFAULT_COMPRESS_PARAMS.progressive;
  return { ...DEFAULT_COMPRESS_PARAMS, engine, quality, pngColors, pngDither, oxipngLevel, losslessLevel, progressive };
}

function resolveInitialTargetKb(defaults?: CompressDefaultsPatch): string {
  if (typeof defaults?.targetKb !== 'number' || !Number.isFinite(defaults.targetKb)) return '200';
  const clamped = clampIntRange(defaults.targetKb, 5, 10240, 200);
  return String(clamped);
}

function areCompressParamsEqual(a: CompressParams, b: CompressParams): boolean {
  return (
    a.engine === b.engine &&
    a.quality === b.quality &&
    a.pngColors === b.pngColors &&
    a.pngDither === b.pngDither &&
    a.oxipngLevel === b.oxipngLevel &&
    a.losslessLevel === b.losslessLevel &&
    a.progressive === b.progressive
  );
}
import { isResultInArena, revokeArenaList } from './compressLabHelpers';
import { useCompressActions } from './useCompressActions';

function useLivePreviewDebounce(opts: {
  enabled: boolean;
  isProcessing: boolean;
  activeAsset: ImageAsset | null;
  params: CompressParams;
  effectiveEngine: EffectiveCompressEngine;
  paramVersion: number;
  runLivePreview: (asset: ImageAsset, params: CompressParams) => Promise<void>;
}): void {
  const runRef = useRef(opts.runLivePreview);
  runRef.current = opts.runLivePreview;
  const lastConsumedVersionRef = useRef(0);
  const lastAssetKeyRef = useRef<string | null>(null);

  const assetKey = opts.activeAsset ? `${opts.activeAsset.id}:${opts.activeAsset.originalUrl}` : null;
  if (assetKey !== lastAssetKeyRef.current) {
    lastAssetKeyRef.current = assetKey;
    lastConsumedVersionRef.current = 0;
  }
  if (opts.isProcessing) {
    // Formal compress / target-size / arena / batch consumes the current parameter state;
    // do not let fastPreview overwrite the formal high-quality result once processing ends.
    lastConsumedVersionRef.current = opts.paramVersion;
  }

  useEffect(() => {
    if (!opts.enabled || opts.isProcessing || !opts.activeAsset || opts.paramVersion === 0) return;
    if (opts.paramVersion <= lastConsumedVersionRef.current) return;
    const oxiLevel = opts.effectiveEngine === 'png-lossless' ? opts.params.losslessLevel : opts.params.oxipngLevel;
    if (!canAutoLivePreview(opts.activeAsset, opts.effectiveEngine, oxiLevel)) return;
    const asset = opts.activeAsset;
    const curParams = opts.params;
    const ver = opts.paramVersion;
    const timer = window.setTimeout(() => {
      lastConsumedVersionRef.current = ver;
      void runRef.current(asset, curParams);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [opts.enabled, opts.isProcessing, opts.activeAsset, opts.params, opts.effectiveEngine, opts.paramVersion]);
}

function useDecodedImageCache(activeAssetIdRef: React.MutableRefObject<string | null>) {
  const cacheRef = useRef<{ key: string; imageData: ImageData } | null>(null);
  const clearCache = useCallback(() => { cacheRef.current = null; }, []);
  const ensureDecoded = useCallback(async (asset: ImageAsset, signal?: AbortSignal): Promise<ImageData | null> => {
    if (normalizeFormatKey(asset.format) === 'svg') return null;
    const key = `${asset.id}:${asset.originalUrl}`;
    if (cacheRef.current?.key === key) return cacheRef.current.imageData;
    const { decodeImageToImageData } = await import('../../../shared/wasm');
    const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType, 1, signal);
    if (activeAssetIdRef.current === asset.id) cacheRef.current = { key, imageData: decoded.imageData };
    return decoded.imageData;
  }, [activeAssetIdRef]);
  return { clearCache, ensureDecoded };
}

function disposePreviewAndArenaRefs(
  previewRef: React.MutableRefObject<CompressRunResult | null>,
  arenaRef: React.MutableRefObject<ArenaCandidateResult[]>
) {
  if (previewRef.current && !isResultInArena(previewRef.current, arenaRef.current)) {
    revokeCompressResultUrls(previewRef.current);
  }
  revokeArenaList(arenaRef.current);
  previewRef.current = null;
  arenaRef.current = [];
}

function useCompressResourcePool(
  assetSourceKey: string | null,
  activeAssetIdRef: React.MutableRefObject<string | null>,
  requestSeqRef: React.MutableRefObject<number>,
  batchAbortRef: React.MutableRefObject<AbortController | null>,
  arenaAbortRef: React.MutableRefObject<AbortController | null>,
  liveAbortRef: React.MutableRefObject<AbortController | null>,
  metricsAbortRef: React.MutableRefObject<AbortController | null>
) {
  const [preview, setPreview] = useState<CompressRunResult | null>(null);
  const [arenaResults, setArenaResults] = useState<ArenaCandidateResult[]>([]);
  const [activeArenaEngine, setActiveArenaEngine] = useState<ArenaCandidateResult['engine'] | null>(null);
  const [paramVersion, setParamVersion] = useState(0);
  const previewRef = useRef<CompressRunResult | null>(preview);
  const arenaRef = useRef<ArenaCandidateResult[]>(arenaResults);
  previewRef.current = preview;
  arenaRef.current = arenaResults;
  const { clearCache, ensureDecoded } = useDecodedImageCache(activeAssetIdRef);

  const replacePreviewSafe = useCallback((next: CompressRunResult | null) => {
    if (previewRef.current && previewRef.current !== next && !isResultInArena(previewRef.current, arenaRef.current)) {
      revokeCompressResultUrls(previewRef.current);
    }
    previewRef.current = next;
    setPreview(next);
  }, []);

  const patchPreviewSafe = useCallback((target: CompressRunResult, patch: Partial<CompressRunResult>) => {
    if (previewRef.current !== target) {
      if (patch.heatmapUrl?.startsWith('blob:')) URL.revokeObjectURL(patch.heatmapUrl);
      return;
    }
    const merged: CompressRunResult = { ...target, ...patch };
    previewRef.current = merged;
    setPreview(merged);
  }, []);

  const replaceArenaSafe = useCallback((next: ArenaCandidateResult[]) => {
    for (const item of arenaRef.current) {
      if (item.result && item.result !== previewRef.current) revokeCompressResultUrls(item.result);
    }
    arenaRef.current = next;
    setArenaResults(next);
  }, []);

  const clearAllLocalState = useCallback(() => {
    requestSeqRef.current += 1;
    arenaAbortRef.current?.abort();
    arenaAbortRef.current = null;
    liveAbortRef.current?.abort();
    liveAbortRef.current = null;
    metricsAbortRef.current?.abort();
    metricsAbortRef.current = null;
    clearCache();
    disposePreviewAndArenaRefs(previewRef, arenaRef);
    setPreview(null);
    setArenaResults([]);
    setActiveArenaEngine(null);
    setParamVersion(0);
  }, [arenaAbortRef, clearCache, liveAbortRef, metricsAbortRef, requestSeqRef]);

  useEffect(() => { clearAllLocalState(); }, [assetSourceKey, clearAllLocalState]);
  useEffect(() => () => { batchAbortRef.current?.abort(); arenaAbortRef.current?.abort(); clearAllLocalState(); }, [arenaAbortRef, batchAbortRef, clearAllLocalState]);
  return {
    preview, previewRef, arenaResults, activeArenaEngine, setActiveArenaEngine,
    paramVersion, setParamVersion, replacePreviewSafe, patchPreviewSafe, replaceArenaSafe,
    clearAllLocalState, ensureDecoded,
  };
}

function mergeCompressRememberPatch(target: CompressDefaultsPatch, patch: CompressDefaultsPatch): void {
  if (patch.engine !== undefined) target.engine = patch.engine;
  if (patch.quality !== undefined) target.quality = patch.quality;
  if (patch.livePreview !== undefined) target.livePreview = patch.livePreview;
  if (patch.pngColors !== undefined) target.pngColors = patch.pngColors;
  if (patch.pngDither !== undefined) target.pngDither = patch.pngDither;
  if (patch.oxipngLevel !== undefined) target.oxipngLevel = patch.oxipngLevel;
  if (patch.losslessLevel !== undefined) target.losslessLevel = patch.losslessLevel;
  if (patch.progressive !== undefined) target.progressive = patch.progressive;
  if (patch.targetKb !== undefined) target.targetKb = patch.targetKb;
}

function useDebouncedCompressRemember(
  onRemember?: (patch: CompressDefaultsPatch) => void
) {
  const rememberRef = useRef(onRemember);
  rememberRef.current = onRemember;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<CompressDefaultsPatch>({});

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (Object.keys(pendingRef.current).length > 0) {
      const payload = pendingRef.current;
      pendingRef.current = {};
      rememberRef.current?.(payload);
    }
  }, []);

  useEffect(() => {
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      flush();
    };
  }, [flush]);

  return useCallback((patch: CompressDefaultsPatch) => {
    if (!rememberRef.current) return;
    mergeCompressRememberPatch(pendingRef.current, patch);
    if (Object.keys(pendingRef.current).length === 0) return;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flush, 300);
  }, [flush]);
}

function useHydrateAndGuardCompressParams(deps: {
  port: CompressLabHostPort;
  paramsEngine: CompressEngineMode;
  userTouchedRef: React.RefObject<boolean>;
  liveTouchedRef: React.RefObject<boolean>;
  targetTouchedRef: React.RefObject<boolean>;
  setParams: React.Dispatch<React.SetStateAction<CompressParams>>;
  setActivePreset: React.Dispatch<React.SetStateAction<CompressPresetId | null>>;
  setLivePreview: React.Dispatch<React.SetStateAction<boolean>>;
  setTargetKbState: React.Dispatch<React.SetStateAction<string>>;
}) {
  const { port, paramsEngine, userTouchedRef, liveTouchedRef, targetTouchedRef, setParams, setActivePreset, setLivePreview, setTargetKbState } = deps;
  const d = port.initialCompressDefaults;
  const pushToastRef = useRef(port.onPushToast);
  pushToastRef.current = port.onPushToast;
  const activeFormat = port.activeAsset?.format;

  useEffect(() => {
    if (userTouchedRef.current || !d) return;
    const hydrated = buildInitialCompressParams(d);
    setParams((prev) => (areCompressParamsEqual(prev, hydrated) ? prev : hydrated));
    setActivePreset(detectMatchingPreset(hydrated));
  }, [
    d?.engine, d?.quality, d?.pngColors, d?.pngDither, d?.oxipngLevel, d?.losslessLevel, d?.progressive,
    userTouchedRef, setParams, setActivePreset,
  ]);

  useEffect(() => {
    if (liveTouchedRef.current || typeof d?.livePreview !== 'boolean') return;
    setLivePreview(d.livePreview);
  }, [d?.livePreview, liveTouchedRef, setLivePreview]);

  useEffect(() => {
    if (targetTouchedRef.current || typeof d?.targetKb !== 'number') return;
    setTargetKbState(resolveInitialTargetKb(d));
  }, [d?.targetKb, targetTouchedRef, setTargetKbState]);

  useEffect(() => {
    if (!activeFormat || paramsEngine !== 'svgo') return;
    if (normalizeFormatKey(activeFormat) !== 'svg') {
      setParams((p) => ({ ...p, engine: 'auto' }));
      pushToastRef.current('非 SVG 图片，已自动切换为智能保持模式', 'info');
    }
  }, [activeFormat, paramsEngine, setParams]);
}

function extractRememberedParamPatch(patch: Partial<CompressParams>): CompressDefaultsPatch {
  const mem: CompressDefaultsPatch = {};
  if (patch.engine !== undefined) mem.engine = patch.engine;
  if (patch.quality !== undefined) mem.quality = patch.quality;
  if (patch.pngColors !== undefined) mem.pngColors = patch.pngColors;
  if (patch.pngDither !== undefined) mem.pngDither = patch.pngDither;
  if (patch.oxipngLevel !== undefined) mem.oxipngLevel = patch.oxipngLevel;
  if (patch.losslessLevel !== undefined) mem.losslessLevel = patch.losslessLevel;
  if (patch.progressive !== undefined) mem.progressive = patch.progressive;
  return mem;
}

function useCompressParamHandlers(deps: {
  userTouchedRef: React.MutableRefObject<boolean>;
  scheduleRemember: (patch: CompressDefaultsPatch) => void;
  setParams: React.Dispatch<React.SetStateAction<CompressParams>>;
  setActivePreset: React.Dispatch<React.SetStateAction<CompressPresetId | null>>;
  setActiveArenaEngine: React.Dispatch<React.SetStateAction<ArenaCandidateResult['engine'] | null>>;
  setParamVersion: React.Dispatch<React.SetStateAction<number>>;
}) {
  const { userTouchedRef, scheduleRemember, setParams, setActivePreset, setActiveArenaEngine, setParamVersion } = deps;

  const handleChangeParams = useCallback((patch: Partial<CompressParams>) => {
    userTouchedRef.current = true;
    setParams((prev) => {
      const next = { ...prev, ...patch };
      if (patch.quality !== undefined || patch.pngColors !== undefined || patch.oxipngLevel !== undefined) setActivePreset(detectMatchingPreset(next));
      return next;
    });
    const mem = extractRememberedParamPatch(patch);
    if (Object.keys(mem).length > 0) scheduleRemember(mem);
    setActiveArenaEngine(null);
    setParamVersion((v) => v + 1);
  }, [scheduleRemember, setActiveArenaEngine, setActivePreset, setParamVersion, setParams, userTouchedRef]);

  const handleApplyPreset = useCallback((presetId: CompressPresetId) => {
    const preset = COMPRESS_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    userTouchedRef.current = true;
    setActivePreset(presetId);
    setActiveArenaEngine(null);
    setParams((prev) => ({ ...prev, quality: preset.quality, pngColors: preset.pngColors, oxipngLevel: preset.oxipngLevel }));
    scheduleRemember({ quality: preset.quality, pngColors: preset.pngColors, oxipngLevel: preset.oxipngLevel });
    setParamVersion((v) => v + 1);
  }, [scheduleRemember, setActiveArenaEngine, setActivePreset, setParamVersion, setParams, userTouchedRef]);

  return { handleChangeParams, handleApplyPreset };
}

function useCompressParamsState(
  port: CompressLabHostPort,
  setActiveArenaEngine: React.Dispatch<React.SetStateAction<ArenaCandidateResult['engine'] | null>>,
  setParamVersion: React.Dispatch<React.SetStateAction<number>>
) {
  const [params, setParams] = useState<CompressParams>(() => buildInitialCompressParams(port.initialCompressDefaults));
  const [activePreset, setActivePreset] = useState<CompressPresetId | null>(() =>
    detectMatchingPreset(buildInitialCompressParams(port.initialCompressDefaults))
  );
  const [livePreview, setLivePreview] = useState<boolean>(() => port.initialCompressDefaults?.livePreview ?? true);
  const [targetKb, setTargetKbState] = useState<string>(() => resolveInitialTargetKb(port.initialCompressDefaults));
  const userTouchedRef = useRef(false);
  const liveTouchedRef = useRef(false);
  const targetTouchedRef = useRef(false);
  const scheduleRemember = useDebouncedCompressRemember(port.onRememberCompressDefaults);

  useHydrateAndGuardCompressParams({
    port, paramsEngine: params.engine, userTouchedRef, liveTouchedRef, targetTouchedRef,
    setParams, setActivePreset, setLivePreview, setTargetKbState,
  });
  const handlers = useCompressParamHandlers({
    userTouchedRef, scheduleRemember, setParams, setActivePreset, setActiveArenaEngine, setParamVersion,
  });
  const handleToggleLivePreview = useCallback(() => {
    liveTouchedRef.current = true;
    setLivePreview((prev) => { const next = !prev; port.onRememberCompressDefaults?.({ livePreview: next }); return next; });
  }, [port.onRememberCompressDefaults]);
  const handleChangeTargetKb = useCallback((val: string) => {
    targetTouchedRef.current = true;
    setTargetKbState(val);
    const parsed = validateTargetKb(val);
    if (parsed.valid && parsed.value !== null) scheduleRemember({ targetKb: parsed.value });
  }, [scheduleRemember]);

  return { params, setParams, activePreset, setActivePreset, livePreview, setLivePreview, targetKb, handleToggleLivePreview, setTargetKb: handleChangeTargetKb, ...handlers };
}

function useReplaceSourceAction(
  port: CompressLabHostPort,
  preview: CompressRunResult | null,
  clearAllLocalState: () => void
) {
  return useCallback(() => {
    const asset = port.activeAsset;
    if (!asset || !port.onReplaceSource) return;
    const out = preview && !preview.keptOriginal ? preview : asset.output;
    if (!out) return;
    port.onReplaceSource(asset.id, {
      bytes: out.bytes, format: out.format, mimeType: out.mimeType,
      width: out.width || asset.width, height: out.height || asset.height,
    });
    clearAllLocalState();
    port.onPushToast('已用压缩结果覆盖原图', 'success');
  }, [port, preview, clearAllLocalState]);
}

export function useCompressLabController(port: CompressLabHostPort) {
  const { activeAsset, assets, selectedAssetIds } = port;
  const [busy, setBusy] = useState(false);
  const [arenaBusy, setArenaBusy] = useState(false);
  const [livePreviewBusy, setLivePreviewBusy] = useState(false);
  const [heatmapBusy, setHeatmapBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const [arenaRunSeq, setArenaRunSeq] = useState(0);

  const requestSeqRef = useRef(0);
  const activeAssetIdRef = useRef<string | null>(activeAsset?.id ?? null);
  activeAssetIdRef.current = activeAsset?.id ?? null;
  const batchAbortRef = useRef<AbortController | null>(null);
  const arenaAbortRef = useRef<AbortController | null>(null);
  const liveAbortRef = useRef<AbortController | null>(null);
  const metricsAbortRef = useRef<AbortController | null>(null);

  const pool = useCompressResourcePool(
    activeAsset ? `${activeAsset.id}:${activeAsset.originalUrl}` : null,
    activeAssetIdRef,
    requestSeqRef,
    batchAbortRef,
    arenaAbortRef,
    liveAbortRef,
    metricsAbortRef
  );
  const refs = useMemo(
    () => ({
      requestSeqRef,
      activeAssetIdRef,
      batchAbortRef,
      arenaAbortRef,
      liveAbortRef,
      metricsAbortRef,
      previewRef: pool.previewRef,
    }),
    [pool.previewRef]
  );
  const paramState = useCompressParamsState(port, pool.setActiveArenaEngine, pool.setParamVersion);
  const isProcessing = busy || arenaBusy;
  const effectiveEngine = useMemo<EffectiveCompressEngine>(
    () => (activeAsset ? resolveEffectiveEngine(activeAsset, paramState.params.engine) : paramState.params.engine === 'auto' ? 'png-lossy' : paramState.params.engine),
    [activeAsset, paramState.params.engine]
  );
  const autoPreviewEligible = useMemo(() => {
    const oxiLevel = effectiveEngine === 'png-lossless' ? paramState.params.losslessLevel : paramState.params.oxipngLevel;
    return activeAsset ? canAutoLivePreview(activeAsset, effectiveEngine, oxiLevel) : true;
  }, [activeAsset, effectiveEngine, paramState.params.losslessLevel, paramState.params.oxipngLevel]);
  const batchTargets = useMemo(() => (selectedAssetIds.length > 0 ? assets.filter((a) => selectedAssetIds.includes(a.id)) : assets), [assets, selectedAssetIds]);

  const actions = useCompressActions({
    port, params: paramState.params, effectiveEngine, isProcessing, batchTargets, refs,
    ensureDecoded: pool.ensureDecoded, replacePreviewSafe: pool.replacePreviewSafe,
    patchPreviewSafe: pool.patchPreviewSafe, replaceArenaSafe: pool.replaceArenaSafe,
    setBusy, setArenaBusy, setLivePreviewBusy, setHeatmapBusy, setBatchProgress, setParams: paramState.setParams,
    setActivePreset: paramState.setActivePreset, setArenaRunSeq, setActiveArenaEngine: pool.setActiveArenaEngine,
  });

  useLivePreviewDebounce({ enabled: paramState.livePreview, isProcessing, activeAsset, params: paramState.params, effectiveEngine, paramVersion: pool.paramVersion, runLivePreview: actions.runLivePreview });
  const handleReplaceSource = useReplaceSourceAction(port, pool.preview, pool.clearAllLocalState);

  return {
    ...paramState, ...actions, autoPreviewEligible, effectiveEngine, busy, arenaBusy, livePreviewBusy, heatmapBusy, isProcessing,
    batchProgress, batchTargetsCount: batchTargets.length, isPartialBatch: selectedAssetIds.length > 0,
    preview: pool.preview, arenaResults: pool.arenaResults, arenaRunSeq, activeArenaEngine: pool.activeArenaEngine, handleReplaceSource,
  };
}
