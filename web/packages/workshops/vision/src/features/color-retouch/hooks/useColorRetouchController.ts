import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildOutputFileName,
  pictureEventBus,
  type ColorPreset,
  type ImageAsset,
} from '../../../business';
import { extractErrorMessage, formatBytes } from '../../../shared/utils';
import {
  DEFAULT_COLOR_ADJUSTMENTS,
  FILM_STYLE_PRESETS,
  isDefaultColorAdjustments,
  normalizeColorAdjustments,
  type ColorAdjustments,
  type FilmStylePreset,
} from '../../../shared/webgl';
import type { ColorRetouchHostPort } from '../contracts';
import { computeAutoEnhanceAdjustments, scaleColorAdjustments } from '../services/autoEnhanceService';
import {
  decodeAssetForRetouch,
  exportRetouchedImage,
  generatePresetThumbnailsAsync,
  revokeRetouchBlobUrl,
} from '../services/colorRetouchService';
import type { ColorRetouchTab } from '../types';

export interface AssetColorDraft {
  adjustments: ColorAdjustments;
  activePresetId: string | null;
  presetBase: ColorAdjustments | null;
  presetIntensity: number;
}

const EMPTY_DRAFT: AssetColorDraft = {
  adjustments: DEFAULT_COLOR_ADJUSTMENTS,
  activePresetId: null,
  presetBase: null,
  presetIntensity: 100,
};

type CommitDraftFn = (u: AssetColorDraft | ((prev: AssetColorDraft) => AssetColorDraft)) => void;

function isDuplicatePresetName(name: string, customPresets: readonly ColorPreset[]): boolean {
  const key = name.trim().toLowerCase();
  if (!key) return false;
  return (
    customPresets.some((p) => p.name.trim().toLowerCase() === key) ||
    FILM_STYLE_PRESETS.some((p) => p.name.trim().toLowerCase() === key)
  );
}

async function runSingleExport(params: {
  mode: 'apply' | 'replace' | 'copy' | 'save';
  asset: ImageAsset;
  fullData: ImageData;
  adjustments: ColorAdjustments;
  port: ColorRetouchHostPort;
  isStale: () => boolean;
  onReplaced: (assetId: string) => void;
}): Promise<void> {
  const { mode, asset, fullData, adjustments, port, isStale, onReplaced } = params;
  const res = await exportRetouchedImage(fullData, adjustments);
  if (isStale()) {
    revokeRetouchBlobUrl(res.blobUrl);
    return;
  }
  if (mode === 'apply') {
    port.onApplyOutput(asset.id, {
      bytes: res.bytes, blobUrl: res.blobUrl, mimeType: res.mimeType, format: res.format,
      width: res.width, height: res.height, size: res.bytes.byteLength, durationMs: res.durationMs,
      toolId: 'color', summary: `专业调色 (${res.durationMs}ms)`, createdAt: Date.now(),
    });
    port.onPushToast(`已应用调色结果 (${formatBytes(res.bytes.byteLength)})`, 'success');
    return;
  }
  try {
    if (mode === 'replace') {
      port.onReplaceSource(asset.id, { bytes: res.bytes, format: res.format, mimeType: res.mimeType, width: res.width, height: res.height });
      onReplaced(asset.id);
      port.onPushToast('已应用调色并覆盖当前源图', 'success');
    } else if (mode === 'copy') {
      await port.onCopyBytes(res.bytes, res.mimeType);
    } else {
      await port.onSaveBytes(res.bytes, buildOutputFileName(asset.name, 'png', '{name}_color', 1), 'png');
    }
  } finally {
    revokeRetouchBlobUrl(res.blobUrl);
  }
}

async function runBatchColorSync(params: {
  targets: readonly ImageAsset[];
  adjustments: ColorAdjustments;
  signal: AbortSignal;
  port: ColorRetouchHostPort;
  onProgress: (done: number, total: number) => void;
}): Promise<{ succeeded: number; failed: number; cancelled: boolean }> {
  const { targets, adjustments, signal, port, onProgress } = params;
  let succeeded = 0;
  let failed = 0;
  for (let i = 0; i < targets.length; i += 1) {
    if (signal.aborted) return { succeeded, failed, cancelled: true };
    const asset = targets[i];
    try {
      const { full } = await decodeAssetForRetouch(asset);
      if (signal.aborted) return { succeeded, failed, cancelled: true };
      const res = await exportRetouchedImage(full, adjustments);
      if (signal.aborted) {
        revokeRetouchBlobUrl(res.blobUrl);
        return { succeeded, failed, cancelled: true };
      }
      port.onApplyOutput(asset.id, {
        bytes: res.bytes, blobUrl: res.blobUrl, mimeType: res.mimeType, format: res.format,
        width: res.width, height: res.height, size: res.bytes.byteLength, durationMs: res.durationMs,
        toolId: 'color', summary: `批量调色 (${res.durationMs}ms)`, createdAt: Date.now(),
      });
      succeeded += 1;
    } catch {
      failed += 1;
    }
    onProgress(i + 1, targets.length);
  }
  return { succeeded, failed, cancelled: false };
}

function useAssetDecodeState(
  activeAsset: ImageAsset | null,
  needPresets: boolean,
  onError: (msg: string) => void
) {
  const [previewData, setPreviewData] = useState<ImageData | null>(null);
  const [thumbData, setThumbData] = useState<ImageData | null>(null);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const fullDataRef = useRef<ImageData | null>(null);
  const thumbsAssetKeyRef = useRef<string | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const assetKey = activeAsset ? `${activeAsset.id}:${activeAsset.originalUrl}` : null;

  useEffect(() => {
    let cancelled = false;
    fullDataRef.current = null;
    thumbsAssetKeyRef.current = null;
    setPreviewData(null);
    setThumbData(null);
    setThumbnails({});
    if (!activeAsset) return;
    void decodeAssetForRetouch(activeAsset)
      .then(({ full, preview, thumb }) => {
        if (cancelled) return;
        fullDataRef.current = full;
        setPreviewData(preview);
        setThumbData(thumb);
      })
      .catch((err) => {
        if (!cancelled) onErrorRef.current(extractErrorMessage(err, '读取图像失败'));
      });
    return () => { cancelled = true; };
  }, [activeAsset?.id, activeAsset?.originalUrl]);

  useEffect(() => {
    if (!needPresets || !thumbData || !assetKey || thumbsAssetKeyRef.current === assetKey) return;
    const controller = new AbortController();
    void generatePresetThumbnailsAsync(thumbData, FILM_STYLE_PRESETS, controller.signal)
      .then((map) => {
        if (controller.signal.aborted) return;
        thumbsAssetKeyRef.current = assetKey;
        setThumbnails(map);
      })
      .catch(() => { /* aborted or non-fatal */ });
    return () => controller.abort();
  }, [needPresets, thumbData, assetKey]);

  return { fullDataRef, previewData, thumbData, thumbnails };
}

function useColorBusSubscriptions(
  colorPresets: readonly ColorPreset[],
  commitDraft: CommitDraftFn,
  setTab: (t: ColorRetouchTab) => void
) {
  useEffect(() => {
    const applyPresetById = (presetId: string) => {
      const builtIn = FILM_STYLE_PRESETS.find((p) => p.id === presetId);
      if (builtIn) {
        const base = normalizeColorAdjustments(builtIn.adjustments);
        commitDraft({ adjustments: base, activePresetId: builtIn.id, presetBase: base, presetIntensity: 100 });
        setTab('presets');
        return;
      }
      const custom = colorPresets.find((p) => p.id === presetId);
      if (custom) {
        const base = normalizeColorAdjustments(custom.params);
        commitDraft({ adjustments: base, activePresetId: custom.id, presetBase: base, presetIntensity: 100 });
        setTab('presets');
      }
    };
    const pendingPreset = pictureEventBus.consumeSticky('preset:apply');
    if (pendingPreset) applyPresetById(pendingPreset.presetId);
    const pendingSub = pictureEventBus.consumeSticky('tool:navigate-subtab');
    if (pendingSub?.toolId === 'color' && (pendingSub.subTab === 'adjust' || pendingSub.subTab === 'presets')) {
      setTab(pendingSub.subTab);
    }
    const off1 = pictureEventBus.on('preset:apply', ({ presetId }) => applyPresetById(presetId));
    const off2 = pictureEventBus.on('tool:navigate-subtab', ({ toolId, subTab }) => {
      if (toolId === 'color' && (subTab === 'adjust' || subTab === 'presets')) setTab(subTab);
    });
    return () => { off1(); off2(); };
  }, [colorPresets, commitDraft, setTab]);
}

function notifyBatchSyncOutcome(
  outcome: { succeeded: number; failed: number; cancelled: boolean },
  total: number,
  onPushToast: ColorRetouchHostPort['onPushToast']
) {
  if (outcome.cancelled) {
    onPushToast(`已取消同步（已完成 ${outcome.succeeded}/${total} 张）`, 'info');
  } else if (outcome.failed > 0) {
    onPushToast(`已同步 ${outcome.succeeded} 张，${outcome.failed} 张失败`, 'warning');
  } else {
    onPushToast(`已同步当前调色至 ${outcome.succeeded} 张图片`, 'success');
  }
}

function useColorExportState(params: {
  port: ColorRetouchHostPort;
  adjustments: ColorAdjustments;
  fullDataRef: React.RefObject<ImageData | null>;
  activeAssetIdRef: React.RefObject<string | null>;
  batchTargets: readonly ImageAsset[];
  onReplaced: (id: string) => void;
}) {
  const { port, adjustments, fullDataRef, activeAssetIdRef, batchTargets, onReplaced } = params;
  const [busy, setBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const exportSeqRef = useRef(0);
  const batchAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => batchAbortRef.current?.abort(), []);

  const runExportAction = async (mode: 'apply' | 'replace' | 'copy' | 'save') => {
    if (!port.activeAsset || !fullDataRef.current || busy) return;
    const targetId = port.activeAsset.id;
    const seq = ++exportSeqRef.current;
    setBusy(true);
    try {
      await runSingleExport({
        mode, asset: port.activeAsset, fullData: fullDataRef.current, adjustments, port,
        isStale: () => exportSeqRef.current !== seq || activeAssetIdRef.current !== targetId, onReplaced,
      });
    } catch (err) { port.onPushToast(extractErrorMessage(err, '导出调色图像失败'), 'error'); }
    finally { if (exportSeqRef.current === seq) setBusy(false); }
  };

  const runBatchSync = async () => {
    if (busy || batchTargets.length <= 1) return;
    const controller = new AbortController();
    batchAbortRef.current = controller;
    setBusy(true);
    setBatchProgress({ done: 0, total: batchTargets.length });
    try {
      const outcome = await runBatchColorSync({ targets: batchTargets, adjustments, signal: controller.signal, port, onProgress: (done, total) => setBatchProgress({ done, total }) });
      notifyBatchSyncOutcome(outcome, batchTargets.length, port.onPushToast);
    } finally { batchAbortRef.current = null; setBatchProgress(null); setBusy(false); }
  };

  return { busy, batchProgress, cancelBatch: () => batchAbortRef.current?.abort(), runExportAction, runBatchSync };
}

function buildDraftMutators(commitDraft: CommitDraftFn) {
  return {
    handleChangeField: (k: keyof ColorAdjustments, v: number) =>
      commitDraft((prev) => ({ adjustments: { ...prev.adjustments, [k]: v }, activePresetId: null, presetBase: null, presetIntensity: 100 })),
    handleResetField: (k: keyof ColorAdjustments) =>
      commitDraft((prev) => ({ adjustments: { ...prev.adjustments, [k]: 0 }, activePresetId: null, presetBase: null, presetIntensity: 100 })),
    handleResetGroup: (keys: ReadonlyArray<keyof ColorAdjustments>) =>
      commitDraft((prev) => {
        const next = { ...prev.adjustments };
        for (const k of keys) next[k] = 0;
        return { adjustments: next, activePresetId: null, presetBase: null, presetIntensity: 100 };
      }),
    handleResetAll: () => commitDraft(EMPTY_DRAFT),
    handleApplyBuiltIn: (preset: FilmStylePreset) => {
      const base = normalizeColorAdjustments(preset.adjustments);
      commitDraft({ adjustments: base, activePresetId: preset.id, presetBase: base, presetIntensity: 100 });
    },
    handleApplyCustom: (preset: ColorPreset) => {
      const base = normalizeColorAdjustments(preset.params);
      commitDraft({ adjustments: base, activePresetId: preset.id, presetBase: base, presetIntensity: 100 });
    },
    handleChangePresetIntensity: (intensity: number) =>
      commitDraft((prev) => (prev.presetBase ? { ...prev, presetIntensity: intensity, adjustments: scaleColorAdjustments(prev.presetBase, intensity) } : prev)),
  };
}

function useAssetColorDraftStore(assets: readonly ImageAsset[], activeAssetId: string | null) {
  const [draft, setDraft] = useState<AssetColorDraft>(EMPTY_DRAFT);
  const draftByAssetIdRef = useRef<Map<string, AssetColorDraft>>(new Map());
  const activeAssetIdRef = useRef<string | null>(activeAssetId);
  activeAssetIdRef.current = activeAssetId;

  const commitDraft = useCallback<CommitDraftFn>((updater) => {
    setDraft((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (activeAssetIdRef.current) draftByAssetIdRef.current.set(activeAssetIdRef.current, next);
      return next;
    });
  }, []);

  useEffect(() => {
    setDraft(activeAssetId ? (draftByAssetIdRef.current.get(activeAssetId) ?? EMPTY_DRAFT) : EMPTY_DRAFT);
  }, [activeAssetId]);

  useEffect(() => {
    const aliveIds = new Set(assets.map((a) => a.id));
    for (const key of draftByAssetIdRef.current.keys()) {
      if (!aliveIds.has(key)) draftByAssetIdRef.current.delete(key);
    }
  }, [assets]);

  const clearDraftForAsset = useCallback((id: string) => {
    draftByAssetIdRef.current.delete(id);
    setDraft(EMPTY_DRAFT);
  }, []);

  return { draft, activeAssetIdRef, commitDraft, clearDraftForAsset };
}

function usePresetPersistence(params: {
  port: ColorRetouchHostPort;
  draft: AssetColorDraft;
  commitDraft: CommitDraftFn;
}) {
  const { port, draft, commitDraft } = params;
  const [savingPreset, setSavingPreset] = useState(false);

  const handleSavePreset = async (name: string): Promise<boolean> => {
    const trimmed = name.trim();
    if (!trimmed || savingPreset) return false;
    if (isDuplicatePresetName(trimmed, port.colorPresets)) {
      port.onPushToast(`已存在同名预设「${trimmed}」，请使用其他名称`, 'warning');
      return false;
    }
    setSavingPreset(true);
    try {
      const base = normalizeColorAdjustments(draft.adjustments);
      const preset: ColorPreset = {
        id: `custom-${Date.now().toString(36)}`, name: trimmed, category: 'custom',
        params: { ...base }, builtIn: false, createdAt: Date.now(),
      };
      await port.onSaveColorPreset(preset);
      commitDraft({ adjustments: base, activePresetId: preset.id, presetBase: base, presetIntensity: 100 });
      port.onPushToast(`已保存预设「${trimmed}」，可在侧边栏预设库复用`, 'success');
      return true;
    } finally {
      setSavingPreset(false);
    }
  };

  const handleDeleteCustomPreset = async (id: string) => {
    await port.onDeleteColorPreset(id);
    if (draft.activePresetId === id) {
      commitDraft((prev) => ({ ...prev, activePresetId: null, presetBase: null, presetIntensity: 100 }));
    }
    port.onPushToast('已删除自定义调色预设', 'info');
  };

  return { savingPreset, handleSavePreset, handleDeleteCustomPreset };
}

export function useColorRetouchController(port: ColorRetouchHostPort) {
  const { activeAsset, assets, colorPresets, selectedAssetIds = [] } = port;
  const [tab, setTabRaw] = useState<ColorRetouchTab>(() => port.initialSubTab ?? 'adjust');
  const [engineMode, setEngineMode] = useState<'webgl2' | 'canvas2d'>('webgl2');
  const tabTouchedRef = useRef(false);
  const rememberSubTabRef = useRef(port.onRememberSubTab);
  rememberSubTabRef.current = port.onRememberSubTab;

  const setTab = useCallback((next: ColorRetouchTab) => {
    tabTouchedRef.current = true;
    setTabRaw(next);
    rememberSubTabRef.current?.(next);
  }, []);

  useEffect(() => {
    if (!tabTouchedRef.current && port.initialSubTab) setTabRaw(port.initialSubTab);
  }, [port.initialSubTab]);

  const { draft, activeAssetIdRef, commitDraft, clearDraftForAsset } = useAssetColorDraftStore(assets, activeAsset?.id ?? null);
  const decoded = useAssetDecodeState(activeAsset, tab === 'presets', (msg) => port.onPushToast(msg, 'error'));
  useColorBusSubscriptions(colorPresets, commitDraft, setTab);

  const batchTargets = useMemo(() => {
    const selectedSet = new Set(selectedAssetIds);
    const chosen = assets.filter((a) => selectedSet.has(a.id));
    return chosen.length > 0 ? chosen : assets;
  }, [assets, selectedAssetIds]);

  const exporter = useColorExportState({
    port, adjustments: draft.adjustments, fullDataRef: decoded.fullDataRef,
    activeAssetIdRef, batchTargets, onReplaced: clearDraftForAsset,
  });
  const presets = usePresetPersistence({ port, draft, commitDraft });

  const handleAutoEnhance = () => {
    const source = decoded.thumbData ?? decoded.previewData;
    if (!source) return;
    const next = computeAutoEnhanceAdjustments(source);
    commitDraft({ adjustments: next, activePresetId: null, presetBase: null, presetIntensity: 100 });
    port.onPushToast('已根据画面光影与色偏生成自动校正参数', 'success');
  };

  return {
    tab, setTab, draft, engineMode, setEngineMode, batchTargets,
    hasPartialSelection: selectedAssetIds.length > 0 && batchTargets.length > 0 && batchTargets.length < assets.length,
    previewData: decoded.previewData, thumbData: decoded.thumbData, thumbnails: decoded.thumbnails,
    untouched: isDefaultColorAdjustments(draft.adjustments),
    ...exporter, ...presets, ...buildDraftMutators(commitDraft), handleAutoEnhance,
  };
}
