export const PLATFORM_EVENTS = {
  PLUGIN_ENTER: 'om:plugin-enter',
  PLUGIN_OUT: 'om:plugin-out',
  THEME_CHANGED: 'om:theme-changed',
} as const;

export interface DialogFileFilter {
  name: string;
  extensions: string[];
}

export interface DialogFileResult {
  filePath?: string;
  fileName: string;
  extension: string;
  size: number;
  bytes?: Uint8Array;
  content?: string;
}

export interface SaveFileDialogOptions {
  title?: string;
  defaultFileName?: string;
  filters?: DialogFileFilter[];
  content: Uint8Array | string;
}

export interface OpenFileDialogOptions {
  title?: string;
  filters?: DialogFileFilter[];
  multiple?: boolean;
  binary?: boolean;
}

export interface QuickLaunchContext {
  featureCode: string;
  type: string;
  payloadText: string;
  filePaths: string[];
  targetToolId: string | null;
  timestamp: number;
}

export interface PluginEnterPayload {
  code: string;
  type: string;
  context: QuickLaunchContext;
}

export interface DbDoc {
  _id: string;
  _rev?: string;
  [key: string]: unknown;
}

export interface DbPutResult {
  id: string;
  ok: boolean;
  rev?: string;
  error?: boolean;
  name?: string;
  message?: string;
}

export interface PlatformBridge {
  readonly isUtools: boolean;
  readonly pluginVersion: string;
  readDoc<T extends DbDoc = DbDoc>(id: string): Promise<T | null>;
  putDoc(doc: DbDoc): Promise<DbPutResult>;
  removeDoc(id: string): Promise<DbPutResult>;
  listDocs<T extends DbDoc = DbDoc>(idPrefix?: string): Promise<T[]>;
  copyText(text: string): Promise<void>;
  copyImage(bytes: Uint8Array, mimeType?: string): Promise<boolean>;
  saveFileDialog(options: SaveFileDialogOptions): Promise<string | null>;
  openFileDialog(options: OpenFileDialogOptions): Promise<DialogFileResult[]>;
  readLaunchedFiles(paths: string[]): Promise<DialogFileResult[]>;
  readBundledAsset?: (fileName: string) => Promise<Uint8Array | null>;
  showNotification(body: string, title?: string): void;
  setExpendHeight(height: number): void;
  hideWindow(restore?: boolean): void;
  outPlugin(kill?: boolean): void;
  isDarkTheme(): boolean;
  consumePendingPluginEnter(): PluginEnterPayload | null;
  onPluginEnter(handler: (payload: PluginEnterPayload) => void): () => void;
  onThemeChange(handler: (isDark: boolean) => void): () => void;
}
