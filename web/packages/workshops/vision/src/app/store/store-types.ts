import type {
  ColorPreset,
  ImageAsset,
  ImageAssetStatus,
  PicturePreferences,
  PipelineRecipe,
  ProcessedOutput,
  ProcessHistoryEntry,
  QueueFilter,
  SettingsTabId,
  ToolId,
  UsageStats,
} from '../../business';
import type { MoteToastAction, MoteToastTone } from '@boundless/workshop-sdk';
import type { ImportedImageFile } from '../../shared/platform';

export interface PushToastOptions {
  durationMs?: number;
  action?: MoteToastAction;
}

export type SidebarSubPage = 'main' | 'history' | 'presets';
export type QueueSortBy = 'name' | 'size' | 'resolution' | 'addedAt';

export interface RejectedImportItem {
  fileName: string;
  reason: string;
}

export interface ImportBatchResult {
  added: ImageAsset[];
  rejected: RejectedImportItem[];
}

export interface ReplaceAssetSourceInput {
  bytes: Uint8Array;
  format: string;
  mimeType: string;
  width: number;
  height: number;
  fileName?: string;
}

export interface SetAssetOutputOptions {
  recordHistory?: boolean;
}

export interface QueueSlice {
  assets: ImageAsset[];
  activeAssetId: string | null;
  selectedAssetIds: string[];
  queueFilter: QueueFilter;
  exportedOutputAtByAssetId: Record<string, number>;
  importFiles: (files: ImportedImageFile[]) => Promise<ImportBatchResult>;
  importBrowserFiles: (files: FileList | File[]) => Promise<ImportBatchResult>;
  importDataUrl: (dataUrl: string, fileName?: string) => Promise<ImageAsset | null>;
  importSvgCode: (svgText: string, fileName?: string) => Promise<ImageAsset | null>;
  selectAsset: (id: string | null) => void;
  selectAdjacentAsset: (delta: -1 | 1) => void;
  toggleAssetSelection: (id: string) => void;
  setSelectedAssetIds: (ids: string[]) => void;
  selectAllAssets: () => void;
  clearAssetSelection: () => void;
  removeAsset: (id: string) => void;
  removeSelectedAssets: () => void;
  clearQueue: () => void;
  reorderAssets: (draggedId: string, targetId: string, position: 'before' | 'after') => void;
  sortAssets: (by: QueueSortBy) => void;
  setAssetStatus: (id: string, status: ImageAssetStatus, errorMessage?: string) => void;
  setAssetOutput: (id: string, output: ProcessedOutput, options?: SetAssetOutputOptions) => void;
  markAssetsExported: (assetIds: readonly string[]) => void;
  clearAssetOutput: (id: string) => void;
  clearAllOutputs: () => void;
  replaceAssetSource: (id: string, next: ReplaceAssetSourceInput) => void;
  restorePristineSource: (id: string) => void;
  setQueueFilter: (filter: QueueFilter) => void;
}

export interface FocusCanvasSnapshot {
  sidebarCollapsed: boolean;
  inspectorCollapsed: boolean;
}

export interface ReverseImageSeedPayload {
  bytes: Uint8Array;
  mimeType: string;
  name?: string;
  width?: number;
  height?: number;
  timestamp: number;
}

export interface WorkspaceSlice {
  activeView: 'tool' | 'search';
  activeTool: ToolId;
  pendingSearchQuery: string | null;
  pendingReverseImageSeed: ReverseImageSeedPayload | null;
  searchFocusNonce: number;
  sidebarSubPage: SidebarSubPage;
  narrowDrawerOpen: boolean;
  inspectorCollapsed: boolean;
  focusCanvasSnapshot: FocusCanvasSnapshot | null;
  settingsModalOpen: boolean;
  settingsInitialTab: SettingsTabId;
  importModalOpen: boolean;
  exportModalOpen: boolean;
  statsModalOpen: boolean;
  commandModalOpen: boolean;
  setActiveTool: (tool: ToolId) => void;
  openOnlineSearch: (query?: string) => void;
  openReverseImageSearch: (seed: Omit<ReverseImageSeedPayload, 'timestamp'>) => void;
  consumePendingSearchQuery: () => string | null;
  consumePendingReverseImageSeed: () => ReverseImageSeedPayload | null;
  setSidebarSubPage: (page: SidebarSubPage) => void;
  setNarrowDrawerOpen: (open: boolean) => void;
  toggleNarrowDrawer: () => void;
  setInspectorCollapsed: (collapsed: boolean) => void;
  toggleInspectorCollapsed: () => void;
  toggleFocusCanvasMode: () => void;
  openSettingsModal: (tab?: SettingsTabId) => void;
  closeSettingsModal: () => void;
  setImportModalOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setStatsModalOpen: (open: boolean) => void;
  setCommandModalOpen: (open: boolean) => void;
  pushToast: (text: string, type?: MoteToastTone, options?: PushToastOptions) => string;
  dismissToast: (id: string) => void;
}

export interface PreferencesSlice {
  hydrated: boolean;
  prefsSyncHydrated: boolean;
  userNavigatedSinceBoot: boolean;
  preferences: PicturePreferences;
  history: ProcessHistoryEntry[];
  recipes: PipelineRecipe[];
  colorPresets: ColorPreset[];
  stats: UsageStats;
  hydratePreferencesSync: () => PicturePreferences | null;
  hydrateFromPlatform: () => Promise<void>;
  updatePreferences: (patch: Partial<PicturePreferences>) => Promise<void>;
  resetAppearancePreferences: () => Promise<void>;
  recordProcessHistory: (entry: ProcessHistoryEntry) => Promise<void>;
  clearHistory: () => Promise<void>;
  saveRecipe: (recipe: PipelineRecipe) => Promise<void>;
  deleteRecipe: (id: string) => Promise<void>;
  saveColorPreset: (preset: ColorPreset) => Promise<void>;
  deleteColorPreset: (id: string) => Promise<void>;
  resetStats: () => Promise<void>;
}

export type PictureStoreState = QueueSlice & WorkspaceSlice & PreferencesSlice;
