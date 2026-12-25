import type { StateCreator } from '@boundless/workshop-sdk';
import {
  createInitialPreferences,
  createInitialUsageStats,
  DEFAULT_COLOR_PRESETS,
  DEFAULT_PIPELINE_RECIPES,
  normalizePreferences,
  type ColorPreset,
  type PicturePreferences,
  type PipelineRecipe,
  type ProcessHistoryEntry,
  type UsageStats,
} from '../../business';
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_CUSTOM_ACCENT_COLOR,
  DEFAULT_UI_FONT_SIZE,
  DEFAULT_UI_SCALE,
  DEFAULT_WINDOW_HEIGHT,
} from '../../shared/appearance';
import { getPlatformBridge } from '../../shared/platform';
import type { PictureStoreState, PreferencesSlice } from './store-types';

const PREFS_DOC_ID = 'upm:prefs:v1';
const BOOT_PREFS_MIRROR_KEY = 'upm:boot-prefs:v1';
const HISTORY_DOC_ID = 'upm:history:v1';
const RECIPES_DOC_ID = 'upm:recipes:v1';
const PRESETS_DOC_ID = 'upm:presets:v1';
const STATS_DOC_ID = 'upm:stats:v1';
const MAX_HISTORY_ENTRIES = 100;

type SetState = Parameters<StateCreator<PictureStoreState, [], [], PreferencesSlice>>[0];
type GetState = Parameters<StateCreator<PictureStoreState, [], [], PreferencesSlice>>[1];

async function persistDoc(id: string, payload: Record<string, unknown>): Promise<void> {
  await getPlatformBridge().putSyncDocument({ _id: id, ...payload });
}

function mergeStatsWithEntry(stats: UsageStats, entry: ProcessHistoryEntry): UsageStats {
  const saved = Math.max(0, entry.originalSize - entry.processedSize);
  const fmt = (entry.targetFormat || 'png').toLowerCase();
  return {
    totalProcessedCount: stats.totalProcessedCount + 1,
    totalOriginalBytes: stats.totalOriginalBytes + Math.max(0, entry.originalSize),
    totalProcessedBytes: stats.totalProcessedBytes + Math.max(0, entry.processedSize),
    totalSavedBytes: stats.totalSavedBytes + saved,
    toolUsage: { ...stats.toolUsage, [entry.toolId]: (stats.toolUsage[entry.toolId] ?? 0) + 1 },
    formatUsage: { ...(stats.formatUsage ?? {}), [fmt]: (stats.formatUsage?.[fmt] ?? 0) + 1 },
    lastActiveAt: entry.createdAt,
  };
}

function omitUndefinedEntries<T extends object>(patch: Partial<T>): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

function readBootPrefsMirror(): PicturePreferences | null {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(BOOT_PREFS_MIRROR_KEY) : null;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? normalizePreferences(parsed) : null;
  } catch {
    return null;
  }
}

function writeBootPrefsMirror(prefs: PicturePreferences): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(BOOT_PREFS_MIRROR_KEY, JSON.stringify(prefs));
    }
  } catch {
    // ignore unavailable storage
  }
}

function hydratePreferencesSyncState(set: SetState, get: GetState): PicturePreferences | null {
  if (get().hydrated || get().prefsSyncHydrated) return get().preferences;
  const bridge = getPlatformBridge();
  const prefsDoc = bridge.readSyncDocumentSync?.(PREFS_DOC_ID) ?? null;
  const rawPrefs = prefsDoc?.preferences ?? (bridge.isUtools ? readBootPrefsMirror() : null);
  if (!rawPrefs) return null;
  const nextPrefs = normalizePreferences(rawPrefs);
  const skipActiveSelection = get().userNavigatedSinceBoot;
  set({
    prefsSyncHydrated: true,
    preferences: nextPrefs,
    ...(skipActiveSelection
      ? {}
      : {
          activeView: nextPrefs.lastActiveView,
          activeTool: nextPrefs.lastActiveTool,
        }),
    inspectorCollapsed: nextPrefs.inspectorCollapsed,
  });
  return nextPrefs;
}

async function hydratePlatformState(set: SetState, get: GetState): Promise<void> {
  if (get().hydrated) return;
  const bridge = getPlatformBridge();
  const [prefsDoc, histDoc, recipesDoc, presetsDoc, statsDoc] = await Promise.all([
    bridge.readSyncDocument(PREFS_DOC_ID),
    bridge.readSyncDocument(HISTORY_DOC_ID),
    bridge.readSyncDocument(RECIPES_DOC_ID),
    bridge.readSyncDocument(PRESETS_DOC_ID),
    bridge.readSyncDocument(STATS_DOC_ID),
  ]);
  const customRecipes = Array.isArray(recipesDoc?.items) ? (recipesDoc.items as PipelineRecipe[]) : [];
  const customPresets = Array.isArray(presetsDoc?.items) ? (presetsDoc.items as ColorPreset[]) : [];
  const hasSavedPrefs = Boolean(prefsDoc?.preferences);
  const asyncPrefs = hasSavedPrefs ? normalizePreferences(prefsDoc?.preferences) : null;
  if (bridge.isUtools && asyncPrefs) writeBootPrefsMirror(asyncPrefs);
  const shouldRestorePrefs = !get().prefsSyncHydrated && asyncPrefs !== null;
  const skipActiveSelection = get().userNavigatedSinceBoot;
  const nextPrefs = shouldRestorePrefs ? asyncPrefs : null;
  set({
    hydrated: true,
    ...(nextPrefs
      ? {
          preferences: nextPrefs,
          ...(skipActiveSelection
            ? {}
            : {
                activeView: nextPrefs.lastActiveView,
                activeTool: nextPrefs.lastActiveTool,
              }),
          inspectorCollapsed: nextPrefs.inspectorCollapsed,
        }
      : {}),
    history: Array.isArray(histDoc?.entries)
      ? (histDoc.entries as ProcessHistoryEntry[]).slice(0, MAX_HISTORY_ENTRIES)
      : get().history,
    recipes: [...DEFAULT_PIPELINE_RECIPES, ...customRecipes],
    colorPresets: [...DEFAULT_COLOR_PRESETS, ...customPresets],
    stats:
      statsDoc?.stats && typeof statsDoc.stats === 'object'
        ? {
            ...createInitialUsageStats(),
            ...(statsDoc.stats as Partial<UsageStats>),
            formatUsage: { ...((statsDoc.stats as Partial<UsageStats>).formatUsage ?? {}) },
          }
        : get().stats,
  });
}

function createCatalogActions(set: SetState, get: GetState) {
  return {
    saveRecipe: async (recipe: PipelineRecipe) => {
      const nextAll = [...get().recipes.filter((r) => r.id !== recipe.id), { ...recipe, builtIn: false }];
      set({ recipes: nextAll });
      await persistDoc(RECIPES_DOC_ID, { items: nextAll.filter((r) => !r.builtIn), updatedAt: Date.now() });
    },
    deleteRecipe: async (id: string) => {
      const nextAll = get().recipes.filter((r) => r.id !== id || r.builtIn);
      set({ recipes: nextAll });
      await persistDoc(RECIPES_DOC_ID, { items: nextAll.filter((r) => !r.builtIn), updatedAt: Date.now() });
    },
    saveColorPreset: async (preset: ColorPreset) => {
      const nextAll = [...get().colorPresets.filter((p) => p.id !== preset.id), { ...preset, builtIn: false }];
      set({ colorPresets: nextAll });
      await persistDoc(PRESETS_DOC_ID, { items: nextAll.filter((p) => !p.builtIn), updatedAt: Date.now() });
    },
    deleteColorPreset: async (id: string) => {
      const nextAll = get().colorPresets.filter((p) => p.id !== id || p.builtIn);
      set({ colorPresets: nextAll });
      await persistDoc(PRESETS_DOC_ID, { items: nextAll.filter((p) => !p.builtIn), updatedAt: Date.now() });
    },
  };
}

function createHistoryAndStatsActions(set: SetState, get: GetState) {
  return {
    recordProcessHistory: async (entry: ProcessHistoryEntry) => {
      const nextHistory = [entry, ...get().history].slice(0, MAX_HISTORY_ENTRIES);
      const nextStats = mergeStatsWithEntry(get().stats, entry);
      set({ history: nextHistory, stats: nextStats });
      await Promise.all([
        persistDoc(HISTORY_DOC_ID, { entries: nextHistory, updatedAt: Date.now() }),
        persistDoc(STATS_DOC_ID, { stats: nextStats, updatedAt: Date.now() }),
      ]);
    },
    clearHistory: async () => {
      set({ history: [] });
      await persistDoc(HISTORY_DOC_ID, { entries: [], updatedAt: Date.now() });
    },
    resetStats: async () => {
      const fresh = createInitialUsageStats();
      set({ stats: fresh });
      await persistDoc(STATS_DOC_ID, { stats: fresh, updatedAt: Date.now() });
    },
  };
}

export const createPreferencesSlice: StateCreator<
  PictureStoreState,
  [],
  [],
  PreferencesSlice
> = (set, get) => ({
  hydrated: false,
  prefsSyncHydrated: false,
  userNavigatedSinceBoot: false,
  preferences: createInitialPreferences(),
  history: [],
  recipes: [...DEFAULT_PIPELINE_RECIPES],
  colorPresets: [...DEFAULT_COLOR_PRESETS],
  stats: createInitialUsageStats(),
  hydratePreferencesSync: () => hydratePreferencesSyncState(set, get),
  hydrateFromPlatform: () => hydratePlatformState(set, get),
  updatePreferences: async (patch) => {
    const prev = get().preferences;
    const cleanPatch = omitUndefinedEntries(patch);
    const merged = {
      ...prev,
      ...cleanPatch,
      ...(patch.workshopSubTabs
        ? {
            workshopSubTabs: {
              ...prev.workshopSubTabs,
              ...omitUndefinedEntries(patch.workshopSubTabs),
            },
          }
        : {}),
      ...(patch.lastToolDefaults
        ? {
            lastToolDefaults: {
              ...prev.lastToolDefaults,
              ...omitUndefinedEntries(patch.lastToolDefaults),
            },
          }
        : {}),
    };
    const next = normalizePreferences(merged);
    set({ preferences: next });
    if (getPlatformBridge().isUtools) writeBootPrefsMirror(next);
    await persistDoc(PREFS_DOC_ID, { preferences: next, updatedAt: Date.now() });
  },
  resetAppearancePreferences: () =>
    get().updatePreferences({
      theme: 'system',
      accentColor: DEFAULT_ACCENT_COLOR,
      customAccentColor: DEFAULT_CUSTOM_ACCENT_COLOR,
      uiFontSize: DEFAULT_UI_FONT_SIZE,
      uiScale: DEFAULT_UI_SCALE,
      windowHeight: DEFAULT_WINDOW_HEIGHT,
    }),
  ...createHistoryAndStatsActions(set, get),
  ...createCatalogActions(set, get),
});
