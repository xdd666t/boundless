import type { AppEnvironment } from "@boundless/workshop-sdk";
import type { LocalFileRef } from "@boundless/workshop-sdk";
import type {
  DbDoc,
  DbPutResult,
  DialogFileResult,
  OpenFileDialogOptions,
  PlatformBridge,
  SaveFileDialogOptions,
} from "./types";
import { copyImageViaBrowserClipboard, createWebPlatformBridge } from "./web";

const MOTE_DOC_DB_PREFIX = "mote:doc:db:";

function readLocalDoc<T extends DbDoc>(id: string): T | null {
  try {
    const raw = window.localStorage.getItem(`${MOTE_DOC_DB_PREFIX}${id}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function writeLocalDoc(doc: DbDoc): DbPutResult {
  try {
    const rev = `mote-${Date.now()}`;
    window.localStorage.setItem(`${MOTE_DOC_DB_PREFIX}${doc._id}`, JSON.stringify({ ...doc, _rev: rev }));
    return { id: doc._id, ok: true, rev };
  } catch (err) {
    return {
      id: doc._id,
      ok: false,
      error: true,
      message: err instanceof Error ? err.message : "localStorage write failed",
    };
  }
}

function removeLocalDoc(id: string): DbPutResult {
  try {
    window.localStorage.removeItem(`${MOTE_DOC_DB_PREFIX}${id}`);
  } catch {
    // ignore
  }
  return { id, ok: true };
}

function listLocalDocs<T extends DbDoc>(idPrefix?: string): T[] {
  const results: T[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(MOTE_DOC_DB_PREFIX)) continue;
      const docId = key.slice(MOTE_DOC_DB_PREFIX.length);
      if (idPrefix && !docId.startsWith(idPrefix)) continue;
      const doc = readLocalDoc<T>(docId);
      if (doc) results.push(doc);
    }
  } catch {
    // ignore
  }
  return results;
}

function extractExtensions(options: OpenFileDialogOptions): string[] | undefined {
  if (!options.filters || options.filters.length === 0) return undefined;
  const set = new Set<string>();
  for (const f of options.filters) {
    for (const ext of f.extensions) {
      const clean = ext.trim().replace(/^\./, "").toLowerCase();
      if (clean && clean !== "*") set.add(clean);
    }
  }
  return set.size > 0 ? Array.from(set) : undefined;
}

export async function readLocalFileRefToBytes(
  env: AppEnvironment,
  ref: LocalFileRef,
): Promise<Uint8Array> {
  const url = env.backend.resolveStreamUrl(ref);
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`读取本地文件失败 (${resp.status}): ${ref.name}`);
  }
  return new Uint8Array(await resp.arrayBuffer());
}

export function createMotePlatformBridge(env: AppEnvironment | null): PlatformBridge {
  const webFallback = createWebPlatformBridge();

  return {
    isUtools: false,
    pluginVersion: "1.0.0",
    readDoc: async <T extends DbDoc>(id: string) => readLocalDoc<T>(id),
    putDoc: async (doc) => writeLocalDoc(doc),
    removeDoc: async (id) => removeLocalDoc(id),
    listDocs: async <T extends DbDoc>(idPrefix?: string) => listLocalDocs<T>(idPrefix),
    copyText: async (text) => {
      if (env) {
        try {
          await env.backend.call("host.writeClipboard", { text });
          return;
        } catch {
          // fallback to browser clipboard
        }
      }
      await webFallback.copyText(text);
    },
    copyImage: (bytes, mimeType) => copyImageViaBrowserClipboard(bytes, mimeType),
    saveFileDialog: async (options: SaveFileDialogOptions) => {
      const fileName = options.defaultFileName?.trim() || "mote-output.bin";
      if (env && env.backend.isUsingNativeIPC()) {
        try {
          const rawBytes =
            options.content instanceof Uint8Array
              ? options.content
              : new TextEncoder().encode(options.content);
          const buf = new ArrayBuffer(rawBytes.byteLength);
          new Uint8Array(buf).set(rawBytes);
          const staged = await env.backend.stageFile(
            new File([buf], fileName, { type: "application/octet-stream" }),
          );
          const saved = await env.backend.call("host.saveFileAs", {
            sourcePath: staged.path,
            title: options.title ?? `保存 ${fileName}`,
            defaultName: fileName,
          });
          return saved.savedPath || null;
        } catch {
          // fallback to browser download below
        }
      }
      return webFallback.saveFileDialog(options);
    },
    openFileDialog: async (options: OpenFileDialogOptions): Promise<DialogFileResult[]> => {
      if (env && env.backend.isUsingNativeIPC()) {
        try {
          const extensions = extractExtensions(options);
          const pickedPaths = options.multiple
            ? (await env.backend.call("host.pickFiles", { title: options.title ?? "选择办公文件", extensions })).paths
            : await (async () => {
                const res = await env.backend.call("host.pickFiles", {
                  title: options.title ?? "选择办公文件",
                  extensions,
                });
                return res.paths.slice(0, 1);
              })();
          if (!pickedPaths || pickedPaths.length === 0) return [];
          const refs = await env.backend.registerLocalFiles(pickedPaths);
          const readBinary = options.binary !== false;
          const out: DialogFileResult[] = [];
          for (const ref of refs) {
            const bytes = await readLocalFileRefToBytes(env, ref);
            const ext = ref.ext || (ref.name.includes(".") ? ref.name.split(".").pop()!.toLowerCase() : "");
            out.push({
              filePath: ref.path,
              fileName: ref.name,
              extension: ext,
              size: bytes.byteLength,
              ...(readBinary ? { bytes } : { content: new TextDecoder("utf-8").decode(bytes) }),
            });
          }
          return out;
        } catch {
          // fallback to native <input type="file">
        }
      }
      return webFallback.openFileDialog(options);
    },
    readLaunchedFiles: async (paths: string[]) => {
      if (!env || paths.length === 0) return [];
      const refs = await env.backend.registerLocalFiles(paths);
      const results: DialogFileResult[] = [];
      for (const ref of refs) {
        const bytes = await readLocalFileRefToBytes(env, ref);
        results.push({
          filePath: ref.path,
          fileName: ref.name,
          extension: ref.ext,
          size: bytes.byteLength,
          bytes,
        });
      }
      return results;
    },
    showNotification: () => {},
    setExpendHeight: () => {},
    hideWindow: () => {},
    outPlugin: () => {},
    isDarkTheme: () =>
      typeof document !== "undefined" && document.documentElement.dataset.theme === "dark",
    consumePendingPluginEnter: () => null,
    onPluginEnter: () => () => {},
    onThemeChange: (handler) => {
      if (typeof document === "undefined" || typeof MutationObserver === "undefined") {
        return webFallback.onThemeChange(handler);
      }
      let lastDark = document.documentElement.dataset.theme === "dark";
      const observer = new MutationObserver(() => {
        const nextDark = document.documentElement.dataset.theme === "dark";
        if (nextDark !== lastDark) {
          lastDark = nextDark;
          handler(nextDark);
        }
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
      return () => observer.disconnect();
    },
  };
}

let activeBridge: PlatformBridge | null = null;

export function setActivePlatformBridge(bridge: PlatformBridge): void {
  activeBridge = bridge;
}

export function resolvePlatformBridge(): PlatformBridge {
  if (!activeBridge) {
    activeBridge = createMotePlatformBridge(null);
  }
  return activeBridge;
}
