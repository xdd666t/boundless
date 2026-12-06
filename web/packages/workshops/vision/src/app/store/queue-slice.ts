import type { StateCreator } from '@boundless/workshop-sdk';
import {
  pictureEventBus,
  syncFileNameExtension,
  type ImageAsset,
  type ImageAssetStatus,
  type PristineSourceSnapshot,
  type ProcessedOutput,
} from '../../business';
import type { ImportedImageFile } from '../../shared/platform';
import { reorderIdList } from '../../shared/utils';
import {
  buildImportedFileFromSvg,
  createSafeObjectUrl,
  decodeDataUrlToImportedFile,
  formatSupportsAlpha,
  ingestImageAsset,
  revokeAssetUrls,
  revokeSafeObjectUrl,
} from './image-ingest';
import type {
  ImportBatchResult,
  PictureStoreState,
  QueueSlice,
  QueueSortBy,
  RejectedImportItem,
  ReplaceAssetSourceInput,
  SetAssetOutputOptions,
} from './store-types';
import {
  flushPendingRemovedAsset,
  stagePendingRemovedAsset,
  UNDO_REMOVE_TTL_MS,
} from './undo-remove-slot';
import { generateThumbnailBlobUrl, generateThumbnailFromDisplayUrl } from './thumbnailGenerator';

type SetState = Parameters<StateCreator<PictureStoreState, [], [], QueueSlice>>[0];
type GetState = Parameters<StateCreator<PictureStoreState, [], [], QueueSlice>>[1];

function compareAssets(a: ImageAsset, b: ImageAsset, by: QueueSortBy): number {
  if (by === 'name') return a.name.localeCompare(b.name, 'zh-CN');
  if (by === 'size') return b.originalSize - a.originalSize;
  if (by === 'resolution') return b.width * b.height - a.width * a.height;
  return a.addedAt - b.addedAt;
}

async function readBrowserFileToImported(file: File): Promise<ImportedImageFile> {
  const buf = await file.arrayBuffer();
  return {
    fileName: file.name || `image-${Date.now()}.png`,
    mimeType: file.type || 'application/octet-stream',
    bytes: new Uint8Array(buf),
  };
}

function revokeOutputUrlSafely(asset: ImageAsset): void {
  const url = asset.output?.blobUrl;
  if (url && url !== asset.originalUrl && url !== asset.pristineOriginal?.objectUrl) {
    revokeSafeObjectUrl(url);
  }
  const thumb = asset.output?.thumbUrl;
  if (thumb && thumb !== asset.thumbUrl && thumb !== asset.pristineOriginal?.thumbUrl) {
    revokeSafeObjectUrl(thumb);
  }
}

function scheduleOutputThumbnail(
  set: SetState,
  get: GetState,
  assetId: string,
  output: ProcessedOutput
): void {
  if (output.thumbUrl) return;
  const expectedBlobUrl = output.blobUrl;
  void generateThumbnailBlobUrl(output.bytes, output.mimeType)
    .then((thumb) => thumb ?? (output.format !== 'svg' ? generateThumbnailFromDisplayUrl(expectedBlobUrl) : undefined))
    .then((thumbUrl) => {
    if (!thumbUrl) return;
    const latest = get().assets.find((a) => a.id === assetId);
    if (!latest?.output || latest.output.blobUrl !== expectedBlobUrl) {
      revokeSafeObjectUrl(thumbUrl);
      return;
    }
    set((s) => ({
      assets: s.assets.map((a) =>
        a.id === assetId && a.output && a.output.blobUrl === expectedBlobUrl
          ? { ...a, output: { ...a.output, thumbUrl } }
          : a
      ),
    }));
  });
}

function createImportActions(set: SetState, get: GetState) {
  return {
    importFiles: async (files: ImportedImageFile[]): Promise<ImportBatchResult> => {
      if (!files?.length) return { added: [], rejected: [] };
      const added: ImageAsset[] = [];
      const rejected: RejectedImportItem[] = [];
      for (const file of files) {
        const outcome = await ingestImageAsset(file);
        if (outcome.ok) added.push(outcome.asset);
        else rejected.push({ fileName: file.fileName || '未命名文件', reason: outcome.reason });
      }
      if (added.length > 0) {
        const prevActiveId = get().activeAssetId;
        const nextActiveId = added.length === 1 ? added[0].id : (prevActiveId ?? added[0].id);
        set((s) => ({ assets: [...s.assets, ...added], activeAssetId: nextActiveId }));
        pictureEventBus.emit('queue:imported', { count: added.length, assetIds: added.map((a) => a.id) });
        if (nextActiveId !== prevActiveId) {
          pictureEventBus.emit('queue:selected', { assetId: nextActiveId });
        }
      }
      return { added, rejected };
    },
    importBrowserFiles: async (files: FileList | File[]): Promise<ImportBatchResult> => {
      const list = Array.from(files ?? []);
      if (list.length === 0) return { added: [], rejected: [] };
      const imported = await Promise.all(list.map(readBrowserFileToImported));
      return get().importFiles(imported);
    },
    importDataUrl: async (dataUrl: string, fileName?: string) => {
      const parsed = decodeDataUrlToImportedFile(dataUrl, fileName);
      if (!parsed) return null;
      const res = await get().importFiles([parsed]);
      return res.added[0] ?? null;
    },
    importSvgCode: async (svgText: string, fileName?: string) => {
      const parsed = buildImportedFileFromSvg(svgText, fileName);
      if (!parsed) return null;
      const res = await get().importFiles([parsed]);
      return res.added[0] ?? null;
    },
  };
}

function createSelectionActions(set: SetState, get: GetState) {
  return {
    selectAsset: (id: string | null) => {
      set({ activeAssetId: id });
      pictureEventBus.emit('queue:selected', { assetId: id });
    },
    selectAdjacentAsset: (delta: -1 | 1) => {
      const { assets, activeAssetId } = get();
      if (assets.length === 0) return;
      const idx = assets.findIndex((a) => a.id === activeAssetId);
      const nextId = assets[idx === -1 ? 0 : (idx + delta + assets.length) % assets.length]?.id ?? null;
      set({ activeAssetId: nextId });
      pictureEventBus.emit('queue:selected', { assetId: nextId });
    },
    toggleAssetSelection: (id: string) =>
      set((s) => ({
        selectedAssetIds: s.selectedAssetIds.includes(id)
          ? s.selectedAssetIds.filter((x) => x !== id)
          : [...s.selectedAssetIds, id],
      })),
    setSelectedAssetIds: (ids: string[]) => set({ selectedAssetIds: [...ids] }),
    selectAllAssets: () => set((s) => ({ selectedAssetIds: s.assets.map((a) => a.id) })),
    clearAssetSelection: () => set({ selectedAssetIds: [] }),
  };
}

function omitExportedKey(
  map: Readonly<Record<string, number>>,
  id: string
): Record<string, number> {
  if (!(id in map)) return map as Record<string, number>;
  const next = { ...map };
  delete next[id];
  return next;
}

function commitAssetOutput(
  set: SetState,
  get: GetState,
  id: string,
  output: ProcessedOutput,
  options?: SetAssetOutputOptions
): void {
  const existing = get().assets.find((a) => a.id === id);
  if (!existing) return;
  if (existing.output?.blobUrl && existing.output.blobUrl !== output.blobUrl) {
    revokeOutputUrlSafely(existing);
  }
  set((s) => ({
    assets: s.assets.map((a) => (a.id === id ? { ...a, status: 'done', errorMessage: undefined, output } : a)),
    exportedOutputAtByAssetId: omitExportedKey(s.exportedOutputAtByAssetId, id),
  }));
  scheduleOutputThumbnail(set, get, id, output);
  pictureEventBus.emit('asset:processed', {
    assetId: id,
    toolId: output.toolId,
    savedBytes: Math.max(0, existing.originalSize - output.size),
  });
  if (options?.recordHistory === false) return;
  void get().recordProcessHistory({
    id: `hist_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    fileName: existing.name,
    toolId: output.toolId,
    sourceFormat: existing.format,
    targetFormat: output.format,
    originalSize: existing.originalSize,
    processedSize: output.size,
    width: output.width || existing.width,
    height: output.height || existing.height,
    durationMs: output.durationMs,
    createdAt: output.createdAt,
  });
}

function replaceSingleAssetSource(asset: ImageAsset, next: ReplaceAssetSourceInput): ImageAsset {
  const pristineOriginal: PristineSourceSnapshot = asset.pristineOriginal ?? {
    name: asset.name,
    format: asset.format,
    mimeType: asset.mimeType,
    width: asset.width,
    height: asset.height,
    size: asset.originalSize,
    bytes: asset.originalBytes,
    objectUrl: asset.originalUrl,
    thumbUrl: asset.thumbUrl,
    hasAlpha: asset.hasAlpha,
  };
  if (asset.pristineOriginal && asset.originalUrl !== asset.pristineOriginal.objectUrl) {
    revokeSafeObjectUrl(asset.originalUrl);
  }
  if (asset.pristineOriginal && asset.thumbUrl && asset.thumbUrl !== asset.pristineOriginal.thumbUrl) {
    revokeSafeObjectUrl(asset.thumbUrl);
  }
  const isSameOutputBytes = asset.output?.bytes === next.bytes;
  const reuseBlobUrl =
    isSameOutputBytes && asset.output?.blobUrl && asset.output.blobUrl !== asset.originalUrl
      ? asset.output.blobUrl
      : undefined;
  const reuseThumb =
    isSameOutputBytes && asset.output?.thumbUrl
      ? asset.output.thumbUrl
      : undefined;
  if (!reuseBlobUrl && !reuseThumb) {
    revokeOutputUrlSafely(asset);
  } else {
    if (!reuseBlobUrl && asset.output?.blobUrl && asset.output.blobUrl !== asset.originalUrl && asset.output.blobUrl !== asset.pristineOriginal?.objectUrl) {
      revokeSafeObjectUrl(asset.output.blobUrl);
    }
    if (!reuseThumb && asset.output?.thumbUrl && asset.output.thumbUrl !== asset.thumbUrl && asset.output.thumbUrl !== asset.pristineOriginal?.thumbUrl) {
      revokeSafeObjectUrl(asset.output.thumbUrl);
    }
  }
  const nextUrl = reuseBlobUrl ?? createSafeObjectUrl(next.bytes, next.mimeType);
  return {
    ...asset,
    name: next.fileName ?? syncFileNameExtension(asset.name, next.format),
    format: next.format,
    mimeType: next.mimeType,
    originalBytes: next.bytes,
    originalSize: next.bytes.byteLength,
    originalUrl: nextUrl,
    thumbUrl: reuseThumb,
    width: next.width,
    height: next.height,
    hasAlpha: formatSupportsAlpha(next.format),
    status: 'idle',
    errorMessage: undefined,
    output: null,
    pristineOriginal,
  };
}

function restoreSinglePristineSource(asset: ImageAsset): ImageAsset {
  const pristine = asset.pristineOriginal;
  if (!pristine) return asset;
  if (asset.originalUrl !== pristine.objectUrl) {
    revokeSafeObjectUrl(asset.originalUrl);
  }
  if (asset.thumbUrl && asset.thumbUrl !== pristine.thumbUrl) {
    revokeSafeObjectUrl(asset.thumbUrl);
  }
  revokeOutputUrlSafely(asset);
  return {
    ...asset,
    name: pristine.name,
    format: pristine.format,
    mimeType: pristine.mimeType,
    originalBytes: pristine.bytes,
    originalSize: pristine.size,
    originalUrl: pristine.objectUrl,
    thumbUrl: pristine.thumbUrl,
    width: pristine.width,
    height: pristine.height,
    hasAlpha: pristine.hasAlpha,
    status: 'idle',
    errorMessage: undefined,
    output: null,
    pristineOriginal: undefined,
  };
}

function clearSingleAssetOutput(asset: ImageAsset): ImageAsset {
  if (!asset.output && asset.status !== 'error') return asset;
  revokeOutputUrlSafely(asset);
  return { ...asset, status: 'idle', errorMessage: undefined, output: null };
}

function removeSelectedFromState(s: PictureStoreState) {
  const selected = new Set(s.selectedAssetIds);
  if (selected.size === 0) return s;
  for (const asset of s.assets) {
    if (selected.has(asset.id)) revokeAssetUrls(asset);
  }
  const nextAssets = s.assets.filter((a) => !selected.has(a.id));
  const nextExported: Record<string, number> = {};
  for (const [k, v] of Object.entries(s.exportedOutputAtByAssetId)) {
    if (!selected.has(k)) nextExported[k] = v;
  }
  const keepActive = Boolean(s.activeAssetId && !selected.has(s.activeAssetId));
  return {
    assets: nextAssets,
    activeAssetId: keepActive ? s.activeAssetId : (nextAssets[0]?.id ?? null),
    selectedAssetIds: [],
    exportedOutputAtByAssetId: nextExported,
  };
}

function removeSingleAssetWithUndo(set: SetState, get: GetState, id: string): void {
  const cur = get();
  const idx = cur.assets.findIndex((a) => a.id === id);
  if (idx === -1) return;
  const target = cur.assets[idx];
  const wasSelected = cur.selectedAssetIds.includes(id);

  const nextAssets = cur.assets.filter((a) => a.id !== id);
  set({
    assets: nextAssets,
    activeAssetId: cur.activeAssetId === id ? (nextAssets[Math.min(idx, nextAssets.length - 1)]?.id ?? null) : cur.activeAssetId,
    selectedAssetIds: cur.selectedAssetIds.filter((x) => x !== id),
  });

  const { restore, bindToastId } = stagePendingRemovedAsset({
    asset: target,
    index: idx,
    wasSelected,
    dismissToast: get().dismissToast,
    onRestore: (asset, origIdx, restoreSelected) => {
      set((s) => {
        if (s.assets.some((a) => a.id === asset.id)) return { activeAssetId: asset.id };
        const clamped = Math.max(0, Math.min(origIdx, s.assets.length));
        const restored = [...s.assets.slice(0, clamped), asset, ...s.assets.slice(clamped)];
        const nextSel = restoreSelected && !s.selectedAssetIds.includes(asset.id)
          ? [...s.selectedAssetIds, asset.id]
          : s.selectedAssetIds;
        return { assets: restored, activeAssetId: asset.id, selectedAssetIds: nextSel };
      });
      pictureEventBus.emit('queue:selected', { assetId: asset.id });
    },
  });

  const toastId = get().pushToast(`已移出「${target.name}」`, 'info', {
    durationMs: UNDO_REMOVE_TTL_MS,
    action: { label: '撤销', onClick: () => void restore() },
  });
  bindToastId(toastId);
}

function markAssetsExportedInState(
  s: PictureStoreState,
  assetIds: readonly string[]
): Partial<PictureStoreState> | PictureStoreState {
  if (assetIds.length === 0) return s;
  const next = { ...s.exportedOutputAtByAssetId };
  let changed = false;
  for (const id of assetIds) {
    const asset = s.assets.find((a) => a.id === id);
    if (asset?.output) {
      next[id] = asset.output.createdAt;
      changed = true;
    }
  }
  return changed ? { exportedOutputAtByAssetId: next } : s;
}

function clearQueueState(s: PictureStoreState): Partial<PictureStoreState> {
  for (const asset of s.assets) revokeAssetUrls(asset);
  return { assets: [], activeAssetId: null, selectedAssetIds: [], queueFilter: 'all', exportedOutputAtByAssetId: {} };
}

function createMutationActions(set: SetState, get: GetState) {
  return {
    removeAsset: (id: string) => removeSingleAssetWithUndo(set, get, id),
    removeSelectedAssets: () => { flushPendingRemovedAsset(get().dismissToast); set(removeSelectedFromState); },
    clearQueue: () => { flushPendingRemovedAsset(get().dismissToast); set(clearQueueState); },
    reorderAssets: (draggedId: string, targetId: string, position: 'before' | 'after') =>
      set((s) => {
        const nextIds = reorderIdList(s.assets.map((a) => a.id), draggedId, targetId, position);
        const map = new Map(s.assets.map((a) => [a.id, a]));
        return { assets: nextIds.map((id) => map.get(id)!).filter(Boolean) };
      }),
    sortAssets: (by: QueueSortBy) => set((s) => ({ assets: [...s.assets].sort((a, b) => compareAssets(a, b, by)) })),
    setAssetStatus: (id: string, status: ImageAssetStatus, errorMessage?: string) =>
      set((s) => ({ assets: s.assets.map((a) => (a.id === id ? { ...a, status, errorMessage } : a)) })),
    setAssetOutput: (id: string, output: ProcessedOutput, options?: SetAssetOutputOptions) =>
      commitAssetOutput(set, get, id, output, options),
    markAssetsExported: (assetIds: readonly string[]) => set((s) => markAssetsExportedInState(s, assetIds)),
    clearAssetOutput: (id: string) =>
      set((s) => ({
        assets: s.assets.map((a) => (a.id === id ? clearSingleAssetOutput(a) : a)),
        exportedOutputAtByAssetId: omitExportedKey(s.exportedOutputAtByAssetId, id),
      })),
    clearAllOutputs: () => set((s) => ({ assets: s.assets.map(clearSingleAssetOutput), exportedOutputAtByAssetId: {} })),
    replaceAssetSource: (id: string, next: ReplaceAssetSourceInput) =>
      set((s) => ({
        assets: s.assets.map((a) => (a.id === id ? replaceSingleAssetSource(a, next) : a)),
        exportedOutputAtByAssetId: omitExportedKey(s.exportedOutputAtByAssetId, id),
      })),
    restorePristineSource: (id: string) =>
      set((s) => ({
        assets: s.assets.map((a) => (a.id === id ? restoreSinglePristineSource(a) : a)),
        exportedOutputAtByAssetId: omitExportedKey(s.exportedOutputAtByAssetId, id),
      })),
  };
}

export const createQueueSlice: StateCreator<PictureStoreState, [], [], QueueSlice> = (set, get) => ({
  assets: [],
  activeAssetId: null,
  selectedAssetIds: [],
  queueFilter: 'all',
  exportedOutputAtByAssetId: {},
  setQueueFilter: (queueFilter) => set({ queueFilter }),
  ...createImportActions(set, get),
  ...createSelectionActions(set, get),
  ...createMutationActions(set, get),
});
