import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, PlugZap } from "lucide-react";
import type { BoundlessRelayedFile } from "@boundless/fusion";
import {
  AppEnvironmentProvider,
  BackendClient,
  createMoteQueryClient,
  MoteOverlayProvider,
  MoteThemeProvider,
  NavigationProvider,
  OperationTraceManager,
  moteToast,
  showMoteToast,
  useMoteTheme,
  useWorkshopBridge,
  WorkshopBridgeProvider,
  type FileRelayPayload,
  type LocalFileRef,
  type MainRouteId,
  type NavigationContextValue,
} from "@boundless/workshop-sdk";
import { JobQueueDrawer } from "./JobQueueDrawer";

const LazyVisionPage = lazy(() =>
  import("@boundless/workshop-vision").then((m) => ({ default: m.VisionPage })),
);
const LazyDocPage = lazy(() =>
  import("@boundless/workshop-doc").then((m) => ({ default: m.DocPage })),
);
const LazyMediaPage = lazy(() =>
  import("@boundless/workshop-media").then((m) => ({ default: m.MediaPage })),
);
const LazySysGeekPage = lazy(() =>
  import("@boundless/workshop-sysgeek").then((m) => ({ default: m.SysGeekPage })),
);
const LazyEnginesPage = lazy(() =>
  import("@boundless/workshop-engines").then((m) => ({ default: m.EnginesPage })),
);

const NATIVE_REQUIRED_WORKSHOPS = new Set(["media", "engines"]);

function readRuntimeParams() {
  if (typeof window === "undefined") {
    return { workshopId: "vision", embedded: false, channel: "" };
  }
  const sp = new URLSearchParams(window.location.search);
  const workshopId = (sp.get("workshop") || "vision").trim().toLowerCase();
  const embedded = sp.get("embedded") === "1";
  const channel = (sp.get("channel") || "").trim();
  return { workshopId, embedded, channel };
}

function toRelayedFiles(files: readonly LocalFileRef[]): BoundlessRelayedFile[] {
  return files.map((f) => ({
    token: f.token,
    path: f.path,
    name: f.name,
    ext: f.ext,
    sizeBytes: f.sizeBytes,
    mimeType: f.mimeType,
    streamUrl: f.streamUrl,
    addedAt: f.addedAt,
    sourceLabel: f.sourceLabel,
  }));
}

async function hydrateRelayedFiles(
  backend: BackendClient,
  incoming: readonly BoundlessRelayedFile[],
): Promise<LocalFileRef[]> {
  const out: LocalFileRef[] = [];
  const localPaths: string[] = [];
  for (const item of incoming) {
    if (item.path && backend.isNativeBackendAvailable()) {
      localPaths.push(item.path);
    }
  }
  const registeredByPath = new Map<string, LocalFileRef>();
  if (localPaths.length > 0) {
    const regs = await backend.registerLocalFiles(localPaths).catch(() => []);
    for (const r of regs) {
      registeredByPath.set(r.path, r);
    }
  }

  for (const item of incoming) {
    if (item.path && registeredByPath.has(item.path)) {
      out.push(registeredByPath.get(item.path)!);
      continue;
    }
    if (item.bytes instanceof ArrayBuffer) {
      const blob = new Blob([item.bytes], { type: item.mimeType || "application/octet-stream" });
      const blobUrl = URL.createObjectURL(blob);
      out.push({
        token: item.token || `mem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        path: item.path || item.name,
        name: item.name,
        ext: item.ext,
        sizeBytes: item.sizeBytes || item.bytes.byteLength,
        mimeType: item.mimeType || "application/octet-stream",
        streamUrl: blobUrl,
        addedAt: item.addedAt || Date.now(),
        sourceLabel: item.sourceLabel,
      });
      continue;
    }
    if (item.streamUrl) {
      out.push({
        token: item.token || `ext-${Date.now()}`,
        path: item.path || item.name,
        name: item.name,
        ext: item.ext,
        sizeBytes: item.sizeBytes,
        mimeType: item.mimeType || "application/octet-stream",
        streamUrl: item.streamUrl,
        addedAt: item.addedAt || Date.now(),
        sourceLabel: item.sourceLabel,
      });
    }
  }
  return out;
}

const WorkshopStage: React.FC<{
  readonly workshopId: string;
  readonly backend: BackendClient;
  readonly traceManager: OperationTraceManager;
}> = ({ workshopId, backend, traceManager }) => {
  const bridge = useWorkshopBridge();
  const theme = useMoteTheme();
  const [localTray, setLocalTray] = useState<LocalFileRef[]>([]);
  const [activeRelay, setActiveRelay] = useState<FileRelayPayload | null>(null);
  const [standaloneNative, setStandaloneNative] = useState(false);
  const [jobDrawerOpen, setJobDrawerOpen] = useState(false);
  const unmountedRef = useRef(false);
  const processedRelayIdRef = useRef<string | null>(null);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  // 仅当确实位于 iframe 中且 URL 带 embedded=1 时才走宿主握手；顶层直访时（即便 URL 带 embedded=1）照常同源探测本地引擎
  const isActuallyInIframe =
    typeof window !== "undefined" && window.parent !== window;
  const isEmbedded = Boolean(bridge?.embedded) && isActuallyInIframe;
  const [standaloneProbing, setStandaloneProbing] = useState<boolean>(() => !isEmbedded);
  const nativeBackend = isEmbedded ? Boolean(bridge?.nativeBackend) : standaloneNative;
  const isActive = isEmbedded ? Boolean(bridge?.active) : true;

  // 独立打开（非嵌入态）时自动探测同源 boundlessd 健康端点
  useEffect(() => {
    if (isEmbedded || typeof window === "undefined") {
      setStandaloneProbing(false);
      return;
    }
    let cancelled = false;
    setStandaloneProbing(true);
    void fetch("/api/health", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (cancelled) return;
        if (body && body.ok && body.service === "boundlessd") {
          backend.setHttpBaseUrl(window.location.origin);
          backend.setNativeBackendAvailable(true);
          setStandaloneNative(true);
          void traceManager.hydrateFromBackend();
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setStandaloneProbing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isEmbedded, backend, traceManager]);

  // 同步宿主推送的主题外观
  useEffect(() => {
    if (!bridge || !isEmbedded) return;
    theme.applyAppearance({
      themeMode: bridge.theme.themeMode,
      accentColor: bridge.theme.accentColor,
      fontSize: bridge.theme.fontSize,
      uiScale: bridge.theme.uiScale,
    });
  }, [bridge, bridge?.theme, isEmbedded, theme]);

  // 将宿主原生对话框请求挂载到 BackendClient
  useEffect(() => {
    if (!bridge || !isEmbedded) {
      backend.setHostActionDelegate(null);
      return;
    }
    if (bridge.hostCapabilities.nativeDialogs) {
      backend.setHostActionDelegate((action, params) => bridge.requestHostAction(action, params));
    } else {
      backend.setHostActionDelegate(null);
    }
    return () => backend.setHostActionDelegate(null);
  }, [backend, bridge, bridge?.hostCapabilities.nativeDialogs, isEmbedded]);

  // 切换离开当前工坊时清理残留轻提示，避免跨工坊一直滞留
  useEffect(() => {
    if (!isActive) {
      moteToast.dismiss();
    }
  }, [isActive]);

  // 接收来自宿主的文件与子页接力（消费会触发 bridge.pendingRelay 置空，绝不能在 cleanup 中误取消异步读取）
  useEffect(() => {
    if (!bridge?.pendingRelay) return;
    const incoming = bridge.consumePendingRelay();
    if (!incoming) return;
    if (processedRelayIdRef.current === incoming.id) return;
    processedRelayIdRef.current = incoming.id;
    void hydrateRelayedFiles(backend, incoming.files)
      .then((hydrated) => {
        if (unmountedRef.current) return;
        if (hydrated.length > 0) {
          setLocalTray((prev) => [...hydrated, ...prev].slice(0, 60));
        }
        setActiveRelay({
          id: incoming.id,
          targetRoute: incoming.targetWorkshopId || workshopId,
          subTab: incoming.subTab,
          files: hydrated,
          textPayload: incoming.textPayload,
          sourceLabel: incoming.sourceLabel,
        });
      })
      .catch((err) => {
        if (unmountedRef.current) return;
        const msg = err instanceof Error ? err.message : "读取投递文件失败";
        if (isEmbedded) {
          bridge.emitToast(msg, "warning");
        } else {
          showMoteToast(msg, { tone: "warning" });
        }
      });
  }, [bridge, bridge?.pendingRelay, backend, isEmbedded, workshopId]);

  // 上报活跃后台任务数给宿主
  useEffect(() => {
    if (!bridge || !isEmbedded || !nativeBackend) return;
    return backend.subscribe("jobs.updated", (payload) => {
      const activeCount = Number((payload as { activeCount?: number })?.activeCount ?? 0);
      bridge.emitJobStatus(activeCount);
    });
  }, [backend, bridge, isEmbedded, nativeBackend]);

  const consumeRelay = useCallback(
    (route: MainRouteId): FileRelayPayload | null => {
      if (!activeRelay || activeRelay.targetRoute !== route) return null;
      const captured = activeRelay;
      setActiveRelay(null);
      return captured;
    },
    [activeRelay],
  );

  const navCtx = useMemo<NavigationContextValue>(
    () => ({
      activeRoute: isActive ? workshopId : "__inactive__",
      navigate: (route, opts) => {
        if (route === "settings") {
          if (isEmbedded && bridge && !bridge.hostCapabilities.settingsRoute) {
            bridge.emitToast("当前宿主未提供独立设置页", "info");
            return;
          }
          if (!isEmbedded) {
            showMoteToast("当前模式未提供独立设置页", { tone: "info" });
            return;
          }
          bridge?.emitOpenSettings();
          return;
        }
        if (isEmbedded) {
          bridge?.emitNavigateWorkshop(route, { highlightEngineId: opts?.highlightEngineId });
        } else if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          params.set("workshop", route);
          window.location.search = params.toString();
        }
      },
      highlightEngineId: bridge?.highlightEngineId ?? null,
      clearHighlightEngine: () => bridge?.clearHighlightEngine(),
      openJobDrawer: () => {
        setJobDrawerOpen(true);
      },
      openCommandPalette: () => bridge?.emitOpenCommandPalette(),
      canOpenSettings: isEmbedded ? Boolean(bridge?.hostCapabilities.settingsRoute) : false,
      openFileTray: () => {
        if (isEmbedded) {
          bridge?.emitToast("文件已同步至宿主暂存箱", "info");
        }
      },
      fileTray: localTray,
      addToFileTray: (files, sourceLabel) => {
        if (files.length === 0) return;
        setLocalTray((prev) => [...files, ...prev].slice(0, 60));
        bridge?.emitAddToFileTray(toRelayedFiles(files), sourceLabel);
      },
      removeFromFileTray: (token) => {
        setLocalTray((prev) => prev.filter((f) => f.token !== token));
      },
      clearFileTray: () => setLocalTray([]),
      pendingRelay: activeRelay,
      relayToWorkshop: (payload) => {
        if (payload.targetRoute === workshopId) {
          setActiveRelay({
            ...payload,
            id: `local-${Date.now()}`,
          });
          return;
        }
        if (isEmbedded) {
          bridge?.emitRelayFiles({
            targetWorkshopId: payload.targetRoute,
            subTab: payload.subTab,
            files: toRelayedFiles(payload.files),
            textPayload: payload.textPayload,
            sourceLabel: payload.sourceLabel,
          });
        }
      },
      consumeRelay,
    }),
    [activeRelay, bridge, consumeRelay, isActive, isEmbedded, localTray, workshopId],
  );

  const renderWorkshop = () => {
    switch (workshopId) {
      case "vision":
        return <LazyVisionPage />;
      case "doc":
        return <LazyDocPage />;
      case "media":
        return <LazyMediaPage />;
      case "sysgeek":
        return <LazySysGeekPage />;
      case "engines":
        return <LazyEnginesPage />;
      default:
        return (
          <div className="flex h-full w-full items-center justify-center text-sm text-ink-muted">
            未知的无界工坊标识：{workshopId}
          </div>
        );
    }
  };

  const showNativeOnlyBanner =
    !standaloneProbing &&
    !nativeBackend &&
    NATIVE_REQUIRED_WORKSHOPS.has(workshopId) &&
    workshopId !== "engines";

  const waitNativeProbe = standaloneProbing && NATIVE_REQUIRED_WORKSHOPS.has(workshopId);

  return (
    <NavigationProvider value={navCtx}>
      <div
        className="flex h-screen w-screen flex-col overflow-hidden"
        style={{ backgroundColor: "var(--mote-app-bg)", color: "var(--mote-text-primary)" }}
      >
        {showNativeOnlyBanner && (
          <div
            data-testid="boundless-native-required-banner"
            className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2 text-xs"
            style={{
              backgroundColor: "var(--mote-warning-soft)",
              borderColor: "var(--mote-border)",
              color: "var(--mote-text-primary)",
            }}
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <PlugZap size={14} />
              当前为纯 Web 模式，该工坊需要连接本地引擎才能使用。
            </span>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {waitNativeProbe ? (
            <div className="flex h-full w-full items-center justify-center gap-2 text-xs text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin text-accent-ink" />
              <span>正在检测本地引擎...</span>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="flex h-full w-full items-center justify-center gap-2 text-xs text-ink-muted">
                  <Loader2 className="h-4 w-4 animate-spin text-accent-ink" />
                  <span>正在按需加载无界工坊模块...</span>
                </div>
              }
            >
              {renderWorkshop()}
            </Suspense>
          )}
        </div>
        <JobQueueDrawer
          open={jobDrawerOpen}
          onClose={() => setJobDrawerOpen(false)}
          backend={backend}
          nativeBackend={nativeBackend}
        />
      </div>
    </NavigationProvider>
  );
};

export const WorkshopRuntimeApp: React.FC = () => {
  const { workshopId, embedded, channel } = useMemo(() => readRuntimeParams(), []);

  const env = useMemo(() => {
    const backend = new BackendClient();
    const traceManager = new OperationTraceManager({ backend });
    const queryClient = createMoteQueryClient();
    return { backend, traceManager, queryClient };
  }, []);

  useEffect(() => {
    return () => {
      env.queryClient.clear();
      env.traceManager.dispose();
      env.backend.close();
    };
  }, [env]);

  const handleBackendConfigured = useCallback(
    (cfg: { apiBaseUrl?: string; sessionToken?: string; nativeBackend: boolean }) => {
      env.backend.setHttpBaseUrl(cfg.apiBaseUrl ?? "");
      env.backend.setSessionToken(cfg.sessionToken ?? "");
      env.backend.setNativeBackendAvailable(cfg.nativeBackend);
      if (cfg.nativeBackend) {
        void env.traceManager.hydrateFromBackend();
      }
    },
    [env],
  );

  return (
    <WorkshopBridgeProvider
      workshopId={workshopId}
      embedded={embedded}
      channel={channel}
      onBackendConfigured={handleBackendConfigured}
    >
      <AppEnvironmentProvider value={env}>
        <MoteThemeProvider>
          <MoteOverlayProvider>
            <WorkshopStage
              workshopId={workshopId}
              backend={env.backend}
              traceManager={env.traceManager}
            />
          </MoteOverlayProvider>
        </MoteThemeProvider>
      </AppEnvironmentProvider>
    </WorkshopBridgeProvider>
  );
};
