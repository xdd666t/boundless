import {
  PLATFORM_EVENTS,
  type DbDoc,
  type DbPutResult,
  type DialogFileResult,
  type OpenFileDialogOptions,
  type PlatformBridge,
  type PluginEnterPayload,
  type SaveFileDialogOptions,
} from './types';

const WEB_DB_PREFIX = 'om:db:';

function readWebDoc<T extends DbDoc>(id: string): T | null {
  try {
    const raw = window.localStorage.getItem(`${WEB_DB_PREFIX}${id}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function writeWebDoc(doc: DbDoc): DbPutResult {
  try {
    const rev = `web-${Date.now()}`;
    window.localStorage.setItem(`${WEB_DB_PREFIX}${doc._id}`, JSON.stringify({ ...doc, _rev: rev }));
    return { id: doc._id, ok: true, rev };
  } catch (err) {
    return {
      id: doc._id,
      ok: false,
      error: true,
      message: err instanceof Error ? err.message : 'localStorage write failed',
    };
  }
}

function removeWebDoc(id: string): DbPutResult {
  try {
    window.localStorage.removeItem(`${WEB_DB_PREFIX}${id}`);
  } catch {
    // Ignore storage errors
  }
  return { id, ok: true };
}

function listWebDocs<T extends DbDoc>(idPrefix?: string): T[] {
  const results: T[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(WEB_DB_PREFIX)) continue;
      const docId = key.slice(WEB_DB_PREFIX.length);
      if (idPrefix && !docId.startsWith(idPrefix)) continue;
      const doc = readWebDoc<T>(docId);
      if (doc) results.push(doc);
    }
  } catch {
    // Ignore restricted localStorage
  }
  return results;
}

function toArrayBufferCopy(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

async function convertImageBytesToPngBlob(bytes: Uint8Array, mimeType: string): Promise<Blob> {
  if (mimeType === 'image/png') {
    return new Blob([toArrayBufferCopy(bytes)], { type: 'image/png' });
  }
  const srcBlob = new Blob([toArrayBufferCopy(bytes)], { type: mimeType || 'image/png' });
  const url = URL.createObjectURL(srcBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法解码待复制图片'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, img.naturalWidth);
    canvas.height = Math.max(1, img.naturalHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建图片复制画布');
    ctx.drawImage(img, 0, 0);
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png');
    });
    canvas.width = 0;
    canvas.height = 0;
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function copyImageViaBrowserClipboard(
  bytes: Uint8Array,
  mimeType = 'image/png'
): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  try {
    const pngBlob = await convertImageBytesToPngBlob(bytes, mimeType);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

function triggerBrowserDownload(fileName: string, content: Uint8Array | string): void {
  const blobPart: BlobPart = content instanceof Uint8Array ? toArrayBufferCopy(content) : content;
  const blob = new Blob([blobPart], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName || 'office-output.bin';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function buildAcceptString(options: OpenFileDialogOptions): string {
  if (!options.filters || options.filters.length === 0) return '';
  const exts = new Set<string>();
  for (const filter of options.filters) {
    for (const ext of filter.extensions) {
      const clean = ext.trim().replace(/^\./, '').toLowerCase();
      if (clean && clean !== '*') exts.add(`.${clean}`);
    }
  }
  return Array.from(exts).join(',');
}

async function readNativeFileResult(file: File, binary: boolean): Promise<DialogFileResult> {
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  if (binary) {
    return {
      fileName: file.name,
      extension: ext,
      size: file.size,
      bytes: new Uint8Array(await file.arrayBuffer()),
    };
  }
  return {
    fileName: file.name,
    extension: ext,
    size: file.size,
    content: await file.text(),
  };
}

function openBrowserFileDialog(options: OpenFileDialogOptions): Promise<DialogFileResult[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = Boolean(options.multiple);
    const accept = buildAcceptString(options);
    if (accept) input.accept = accept;

    let settled = false;
    let focusTimer: number | null = null;
    const clearFocusTimer = () => {
      if (focusTimer !== null) {
        window.clearTimeout(focusTimer);
        focusTimer = null;
      }
    };
    const finish = (files: DialogFileResult[]) => {
      if (settled) return;
      settled = true;
      clearFocusTimer();
      window.removeEventListener('focus', onWindowFocus);
      input.remove();
      resolve(files);
    };
    const onWindowFocus = () => {
      clearFocusTimer();
      focusTimer = window.setTimeout(() => {
        if (!settled && (input.files?.length ?? 0) === 0) finish([]);
      }, 300);
    };

    input.addEventListener('change', () => {
      clearFocusTimer();
      const fileList = Array.from(input.files ?? []);
      if (fileList.length === 0) return finish([]);
      const readBinary = options.binary !== false;
      void Promise.all(fileList.map((f) => readNativeFileResult(f, readBinary)))
        .then(finish)
        .catch(() => finish([]));
    });
    input.addEventListener('cancel', () => finish([]));
    window.addEventListener('focus', onWindowFocus);
    input.style.display = 'none';
    document.body.appendChild(input);
    input.click();
  });
}

function subscribeWindowEvent<T>(eventName: string, handler: (detail: T) => void): () => void {
  const listener = (evt: Event) => {
    const detail = (evt as CustomEvent<T>).detail;
    if (detail) handler(detail);
  };
  window.addEventListener(eventName, listener);
  return () => window.removeEventListener(eventName, listener);
}

function subscribeMediaDarkMode(handler: (isDark: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = (e: MediaQueryListEvent) => handler(e.matches);
  mql.addEventListener?.('change', onChange);
  return () => mql.removeEventListener?.('change', onChange);
}

export function createWebPlatformBridge(): PlatformBridge {
  return {
    isUtools: false,
    pluginVersion: '1.0.0',
    readDoc: async <T extends DbDoc>(id: string) => readWebDoc<T>(id),
    putDoc: async (doc) => writeWebDoc(doc),
    removeDoc: async (id) => removeWebDoc(id),
    listDocs: async <T extends DbDoc>(idPrefix?: string) => listWebDocs<T>(idPrefix),
    copyText: async (text) => { await navigator.clipboard?.writeText?.(text); },
    copyImage: (bytes, mimeType) => copyImageViaBrowserClipboard(bytes, mimeType),
    saveFileDialog: async (options: SaveFileDialogOptions) => {
      const fileName = options.defaultFileName?.trim() || 'office-output.bin';
      triggerBrowserDownload(fileName, options.content);
      return fileName;
    },
    openFileDialog: openBrowserFileDialog,
    readLaunchedFiles: async () => [],
    readBundledAsset: async () => null,
    showNotification: () => {},
    setExpendHeight: () => {},
    hideWindow: () => {},
    outPlugin: () => {},
    isDarkTheme: () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches,
    consumePendingPluginEnter: () => null,
    onPluginEnter: (handler) => subscribeWindowEvent<PluginEnterPayload>(PLATFORM_EVENTS.PLUGIN_ENTER, handler),
    onThemeChange: subscribeMediaDarkMode,
  };
}
