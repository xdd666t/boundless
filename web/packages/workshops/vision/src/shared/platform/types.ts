export const PLATFORM_EVENTS = {
  PLUGIN_ENTER: 'upm:plugin-enter',
  PLUGIN_OUT: 'upm:plugin-out',
  THEME_CHANGED: 'upm:theme-changed',
  DB_PULL: 'upm:db-pull',
} as const;

export interface SyncDocument {
  _id: string;
  _rev?: string;
  [key: string]: unknown;
}

export interface SyncDocResult {
  id: string;
  ok?: boolean;
  rev?: string;
  error?: boolean;
  name?: string;
  message?: string;
}

export interface ImportedImageFile {
  filePath?: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface DialogFilter {
  name: string;
  extensions: string[];
}

export interface OpenImagesDialogOptions {
  title?: string;
  multiple?: boolean;
  filters?: DialogFilter[];
}

export interface SaveFileDialogOptions {
  title?: string;
  defaultFileName?: string;
  filters?: DialogFilter[];
  content: Uint8Array | string;
  onDownloadFallback?: (fileName: string) => void;
}

export interface BatchExportFileItem {
  fileName: string;
  content: Uint8Array | string;
}

export interface BatchExportFailedItem {
  fileName: string;
  reason: string;
}

export interface BatchExportResult {
  directory: string;
  savedCount: number;
  files: string[];
  savedFileNames?: string[];
  failedItems?: BatchExportFailedItem[];
}

export interface PluginLaunchContext {
  featureCode: string;
  type: string;
  filePaths: string[];
  imageDataUrl?: string;
  searchQuery?: string;
  timestamp: number;
}

export interface PluginEnterEventDetail {
  code: string;
  type: string;
  context: PluginLaunchContext;
}

export type OnlineSearchProviderId =
  | 'bing'
  | 'huaban'
  | 'baidu'
  | 'sogou'
  | 'so360'
  | 'wikimedia'
  | 'openverse';

export type OnlineSearchSceneFilter = 'all' | 'hd' | 'transparent' | 'gif';
export type OnlineSearchAspectFilter = 'all' | 'wide' | 'tall' | 'square';

export interface RawOnlineImageItem {
  id: string;
  provider: OnlineSearchProviderId;
  title: string;
  thumbUrl: string;
  origUrl: string;
  fallbackUrl?: string;
  thumbFallbackUrl?: string;
  width: number;
  height: number;
  fileSize?: number;
  format: string;
  mimeType?: string;
  isGif: boolean;
  isSvg?: boolean;
  isTransparentHint?: boolean;
  license?: string;
  author?: string;
  sourcePageUrl?: string;
  needsProxy?: boolean;
  assetToken: string;
}

export interface OnlineSearchQueryParams {
  provider: OnlineSearchProviderId;
  query: string;
  page?: number;
  sceneFilter?: OnlineSearchSceneFilter;
  aspectFilter?: OnlineSearchAspectFilter;
}

export interface OnlineSearchQueryResult {
  provider: OnlineSearchProviderId;
  items: RawOnlineImageItem[];
  hasMore: boolean;
}

export type CopyImagePayload = string | Uint8Array | { bytes: Uint8Array; mimeType?: string };

export interface OnlineImageBinaryParams {
  assetToken: string;
  preferThumb?: boolean;
  strictOriginal?: boolean;
}

export interface OnlineImageBinaryResult {
  bytes: Uint8Array;
  mimeType: string;
  ext: string;
  width: number;
  height: number;
  size: number;
  degradedToThumb: boolean;
}

export interface ClipboardImageResult {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
}

export type ReverseImageMatchKind = 'exact-original' | 'similar';

export interface RawReverseImageItem extends RawOnlineImageItem {
  matchKind: ReverseImageMatchKind;
  sourceDomain?: string;
}

export interface ReverseImageSearchParams {
  bytes: Uint8Array;
  mimeType?: string;
}

export interface ReverseImageSearchResult {
  items: RawReverseImageItem[];
  guessKeywords: string[];
  engine: 'bing-visual' | 'web-limited';
  webPreviewLimited?: boolean;
}

export interface PlatformBridge {
  readonly isUtools: boolean;
  readonly pluginVersion: string;
  readSyncDocumentSync?: <T extends SyncDocument = SyncDocument>(id: string) => T | null;
  readSyncDocument: <T extends SyncDocument = SyncDocument>(id: string) => Promise<T | null>;
  putSyncDocument: (doc: SyncDocument) => Promise<SyncDocResult>;
  removeSyncDocument: (id: string) => Promise<SyncDocResult>;
  listSyncDocuments: <T extends SyncDocument = SyncDocument>(idPrefix?: string) => Promise<T[]>;
  readBundledAsset: (assetName: string) => Promise<Uint8Array | null>;
  openImagesDialog: (options?: OpenImagesDialogOptions) => Promise<ImportedImageFile[]>;
  readEnteredFiles: (paths?: string[]) => Promise<ImportedImageFile[]>;
  saveFileDialog: (options: SaveFileDialogOptions) => Promise<string | null>;
  exportBatchToDirectory: (
    items: BatchExportFileItem[],
    title?: string
  ) => Promise<BatchExportResult | null>;
  copyText: (text: string) => Promise<void>;
  copyImage: (payload: CopyImagePayload) => Promise<boolean>;
  readClipboardImage?: () => Promise<ClipboardImageResult | null>;
  showNotification: (body: string, title?: string) => void;
  setExpendHeight: (height: number) => void;
  hideWindow: (restore?: boolean) => void;
  outPlugin: (kill?: boolean) => void;
  isDarkTheme: () => boolean;
  consumePendingPluginEnter: () => PluginEnterEventDetail | null;
  consumePendingDbPulls: () => SyncDocument[][];
  searchOnlineImages: (params: OnlineSearchQueryParams) => Promise<OnlineSearchQueryResult>;
  fetchSearchSuggestions: (params: { query: string }) => Promise<string[]>;
  fetchOnlineImageBinary: (params: OnlineImageBinaryParams) => Promise<OnlineImageBinaryResult>;
  searchOnlineImagesByImage?: (params: ReverseImageSearchParams) => Promise<ReverseImageSearchResult>;
}

declare global {
  interface Window {
    __PICTURE_MANAGER_BRIDGE__?: Partial<PlatformBridge>;
  }
}
