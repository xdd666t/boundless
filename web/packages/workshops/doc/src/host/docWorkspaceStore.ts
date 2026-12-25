import type { AppEnvironment } from "@boundless/workshop-sdk";
import {
  createScopedStoreContext,
  createStore,
  type DisposableStoreApi,
} from "@boundless/workshop-sdk";
import { DocTraceKeys } from "../generated/traceKeys";
import {
  DEFAULT_PINNED_TOOL_IDS,
  isValidToolId,
  normalizeToolIdList,
  normalizeToolPreferencesMap,
  sanitizeToolPrefsPatch,
  type DocEngineAvailability,
  type OfficeFileItem,
  type SmartRouteReason,
  type ToolId,
  type ToolPreferencesMap,
} from "../office/business";

const MAX_KEEP_ALIVE_SLOTS = 3;
const PREFS_STORAGE_KEY = "mote:doc:tool-prefs:v1";
const PINNED_STORAGE_KEY = "mote:doc:pinned-tools:v1";

const LEGACY_SUBTAB_ALIAS: Record<string, ToolId> = {
  pdf: "pdf-pages",
  "pdf-image": "pdf-to-image",
  "pdf-stamp": "pdf-watermark-stamp",
  "pdf-invoice": "pdf-imposition",
  word: "word-studio",
  excel: "excel-studio",
  ppt: "ppt-studio",
  diff: "doc-diff",
  office_diff: "doc-diff",
  ocr: "doc-ocr",
  convert: "doc-engine-convert",
  "privacy-ocr": "privacy-scrub",
};

export const DEFAULT_DOC_AVAILABILITY: DocEngineAvailability = {
  pdfcpuBuiltin: true,
  paddleOcrReady: false,
  pandocReady: false,
  typstReady: false,
  libreOfficeReady: false,
};

export interface DocSmartRoutePayload {
  readonly id: number;
  readonly files: OfficeFileItem[];
  readonly reason: SmartRouteReason;
}

export function resolveRelayToolId(subTab?: string, firstExt?: string): ToolId {
  if (subTab) {
    if (isValidToolId(subTab)) return subTab;
    const mapped = LEGACY_SUBTAB_ALIAS[subTab];
    if (mapped) return mapped;
  }
  const ext = (firstExt ?? "").toLowerCase();
  if (["docx", "doc", "md", "markdown", "html", "htm", "txt"].includes(ext)) return "word-studio";
  if (["xlsx", "xls", "csv", "tsv"].includes(ext)) return "excel-studio";
  if (["pptx", "ppt"].includes(ext)) return "ppt-studio";
  if (["epub", "tex", "rtf", "typ"].includes(ext)) return "doc-engine-convert";
  if (["png", "jpg", "jpeg", "webp", "bmp"].includes(ext)) return "image-to-pdf";
  return "pdf-pages";
}

export function pushLruKeepAliveSlot(prev: readonly ToolId[], nextId: ToolId): ToolId[] {
  const next = [...prev.filter((id) => id !== nextId), nextId];
  return next.length > MAX_KEEP_ALIVE_SLOTS ? next.slice(-MAX_KEEP_ALIVE_SLOTS) : next;
}

function readStoredToolPrefs(): ToolPreferencesMap {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    return raw ? normalizeToolPreferencesMap(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

function readStoredPinnedTools(): ToolId[] {
  try {
    const raw = window.localStorage.getItem(PINNED_STORAGE_KEY);
    if (!raw) return [...DEFAULT_PINNED_TOOL_IDS];
    return normalizeToolIdList(JSON.parse(raw), DEFAULT_PINNED_TOOL_IDS);
  } catch {
    return [...DEFAULT_PINNED_TOOL_IDS];
  }
}

export interface DocWorkspaceStoreState {
  readonly activeToolId: ToolId;
  readonly lruSlots: readonly ToolId[];
  readonly pinnedToolIds: readonly ToolId[];
  readonly toolPrefs: ToolPreferencesMap;
  readonly toolInputs: Partial<Record<ToolId, OfficeFileItem[]>>;
  readonly localTrayItems: OfficeFileItem[];
  readonly smartRoute: DocSmartRoutePayload | null;

  readonly selectTool: (nextId: ToolId) => void;
  readonly enqueueToolInputs: (targetId: ToolId, files: OfficeFileItem[], sourceLabel?: string) => void;
  readonly clearToolInputs: (toolId: ToolId) => void;
  readonly prependLocalTrayItems: (files: OfficeFileItem[]) => void;
  readonly triggerSmartRoute: (files: OfficeFileItem[], reason: SmartRouteReason) => void;
  readonly dismissSmartRoute: () => void;
  readonly updateToolPrefs: (toolId: ToolId, patch: Record<string, unknown>) => void;
  readonly togglePinTool: (toolId: ToolId) => void;
}

export type DocWorkspaceStore = DisposableStoreApi<DocWorkspaceStoreState>;

export function createDocWorkspaceStore(env: AppEnvironment): DocWorkspaceStore {
  let routeSeq = 0;
  const savedInitial = env.traceManager.get(DocTraceKeys.docActiveTool);
  const initialTool: ToolId = isValidToolId(savedInitial) ? savedInitial : "pdf-pages";

  const store = createStore<DocWorkspaceStoreState>()((set, get) => ({
    activeToolId: initialTool,
    lruSlots: [initialTool],
    pinnedToolIds: readStoredPinnedTools(),
    toolPrefs: readStoredToolPrefs(),
    toolInputs: {},
    localTrayItems: [],
    smartRoute: null,

    selectTool: (nextId) => {
      set((prev) => ({
        activeToolId: nextId,
        lruSlots: pushLruKeepAliveSlot(prev.lruSlots, nextId),
      }));
      env.traceManager.set(DocTraceKeys.docActiveTool, nextId);
    },

    enqueueToolInputs: (targetId, files, sourceLabel) => {
      if (files.length === 0) return;
      const tagged = sourceLabel ? files.map((f) => ({ ...f, sourceLabel })) : files;
      set((prev) => ({
        toolInputs: {
          ...prev.toolInputs,
          [targetId]: [...(prev.toolInputs[targetId] ?? []), ...tagged],
        },
      }));
    },

    clearToolInputs: (toolId) => {
      if (!get().toolInputs[toolId]?.length) return;
      set((prev) => {
        if (!prev.toolInputs[toolId]?.length) return prev;
        const next = { ...prev.toolInputs };
        delete next[toolId];
        return { toolInputs: next };
      });
    },

    prependLocalTrayItems: (files) => {
      if (files.length === 0) return;
      set((prev) => {
        const existing = new Set(prev.localTrayItems.map((x) => x.id));
        const added = files.filter((f) => !existing.has(f.id));
        if (added.length === 0) return prev;
        return { localTrayItems: [...added, ...prev.localTrayItems].slice(0, 60) };
      });
    },

    triggerSmartRoute: (files, reason) => {
      if (files.length === 0) return;
      routeSeq += 1;
      set({ smartRoute: { id: routeSeq, files, reason } });
    },

    dismissSmartRoute: () => {
      if (get().smartRoute !== null) set({ smartRoute: null });
    },

    updateToolPrefs: (toolId, patch) => {
      const cleaned = sanitizeToolPrefsPatch(patch);
      if (Object.keys(cleaned).length === 0) return;
      set((prev) => {
        const next: ToolPreferencesMap = {
          ...prev.toolPrefs,
          [toolId]: { ...(prev.toolPrefs[toolId] ?? {}), ...cleaned },
        };
        try {
          window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore quota errors
        }
        return { toolPrefs: next };
      });
    },

    togglePinTool: (toolId) => {
      set((prev) => {
        const next = prev.pinnedToolIds.includes(toolId)
          ? prev.pinnedToolIds.filter((id) => id !== toolId)
          : [...prev.pinnedToolIds, toolId];
        try {
          window.localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return { pinnedToolIds: next };
      });
    },
  }));

  const unsubTrace =
    typeof env.traceManager.subscribe === "function"
      ? env.traceManager.subscribe(() => {
          const saved = env.traceManager.get(DocTraceKeys.docActiveTool);
          if (!isValidToolId(saved)) return;
          const prev = store.getState();
          if (prev.activeToolId === saved) return;
          store.setState({
            activeToolId: saved,
            lruSlots: pushLruKeepAliveSlot(prev.lruSlots, saved),
          });
        })
      : () => {};

  return Object.assign(store, {
    dispose: () => {
      unsubTrace();
    },
  });
}

export const DocWorkspaceStoreContext = createScopedStoreContext<
  DocWorkspaceStoreState,
  DocWorkspaceStore
>("DocWorkspaceStore");
