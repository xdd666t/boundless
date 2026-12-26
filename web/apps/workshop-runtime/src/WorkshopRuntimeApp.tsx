import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, PlugZap } from "lucide-react";
import type { BoundlessRelayedFile } from "@boundless/fusion";
import {
  AppEnvironmentProvider,
  BackendClient,
  createMoteQueryClient,
  isNativeFileDrag,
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
  type JobRecord,
  type LocalFileRef,
  type MainRouteId,
  type NavigationContextValue,
} from "@boundless/workshop-sdk";
import { JobQueueDrawer, type JobQueueExternalSnapshot } from "./JobQueueDrawer";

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

function mergeJobIntoList(base: readonly JobRecord[], nextJob: JobRecord): JobRecord[] {
  const idx = base.findIndex((j) => j.id === nextJob.id);
  let merged: JobRecord[];
  if (idx < 0) {
    merged = [nextJob, ...base];
  } else {
    const existing = base[idx]!;
    if ((nextJob.updatedAt ?? 0) < (existing.updatedAt ?? 0)) {
      return base.slice();
    }
    merged = base.slice();
    merged[idx] = nextJob;
  }
  if (merged.length > 100) {
    let overflow = merged.length - 100;
    for (let i = merged.length - 1; i >= 0 && overflow > 0; i -= 1) {
      const st = merged[i]?.status;
      if (st === "queued" || st === "running") continue;
      merged.splice(i, 1);
      overflow -= 1;
    }
    if (merged.length > 100) {
      return merged.slice(0, 100);
    }
  }
  return merged;
}

async function hydrateRelayedFiles(
  backend: BackendClient,
  incoming: readonly BoundlessRelayedFile[],
  allocToken: () => string,
  onCreatedBlobUrl: (url: string) => void,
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
    if (item.path && backend.isNativeBackendAvailable()) {
      if (registeredByPath.has(item.path)) {
        const registered = registeredByPath.get(item.path)!;
        out.push({
          ...registered,
          name: typeof item.name === "string" && item.name.trim().length > 0 ? item.name : registered.name,
          sourceLabel: item.sourceLabel ?? registered.sourceLabel,
        });
        continue;
      }
      if (!(item.bytes instanceof ArrayBuffer)) {
        // 原生模式下指定了本地 path 但注册失败且无内存 bytes，禁止回退到失效 streamUrl
        continue;
      }
    }
    if (item.bytes instanceof ArrayBuffer) {
      const blob = new Blob([item.bytes], { type: item.mimeType || "application/octet-stream" });
      const blobUrl = URL.createObjectURL(blob);
      onCreatedBlobUrl(blobUrl);
      out.push({
        token: item.token || `mem-${allocToken()}`,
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
        token: item.token || allocToken(),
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
  const [standaloneNative, setStandaloneNative] = useState<boolean>(() =>
    backend.isNativeBackendAvailable(),
  );
  const [standaloneAuthRequired, setStandaloneAuthRequired] = useState(false);
  const [jobDrawerOpen, setJobDrawerOpen] = useState(false);
  const [latestJobsSnapshot, setLatestJobsSnapshot] = useState<JobQueueExternalSnapshot | null>(
    null,
  );
  const unmountedRef = useRef(false);
  const processedRelayIdRef = useRef<string | null>(null);
  const relaySeqRef = useRef(0);
  const extTokenSeqRef = useRef(0);
  const localRelaySeqRef = useRef(0);
  const externalJobsSeqRef = useRef(0);
  const blobUrlsRef = useRef<Set<string>>(new Set());
  const lastJobDrawerSeqRef = useRef(0);
  const lastCloseJobDrawerSeqRef = useRef(0);
  const lastReconnectSeqRef = useRef(0);
  const syncJobSnapshotRef = useRef<((opts?: { suppressNextOpen?: boolean }) => void) | null>(null);

  useEffect(() => {
    unmountedRef.current = false;
    const blobUrls = blobUrlsRef.current;
    return () => {
      unmountedRef.current = true;
      for (const url of blobUrls) {
        if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(url);
        }
      }
      blobUrls.clear();
    };
  }, []);

  // 仅当确实位于 iframe 中且 URL 带 embedded=1 时才走宿主握手；顶层直访时（即便 URL 带 embedded=1）照常同源探测本地引擎
  const isActuallyInIframe =
    typeof window !== "undefined" && window.parent !== window;
  const isEmbedded = Boolean(bridge?.embedded) && isActuallyInIframe;
  const [standaloneProbing, setStandaloneProbing] = useState<boolean>(() => !isEmbedded);
  const nativeBackend = isEmbedded ? Boolean(bridge?.nativeBackend) : standaloneNative;
  const isActive = isEmbedded ? Boolean(bridge?.active) : true;

  // 独立打开（非嵌入态）时监听 nativeBackend 状态变化（供引擎中心「重新检测」联动）并自动探测同源健康端点
  useEffect(() => {
    if (isEmbedded || typeof window === "undefined") {
      setStandaloneProbing(false);
      return;
    }
    const unsubNative = backend.subscribeNativeState(() => {
      const next = backend.isNativeBackendAvailable();
      setStandaloneNative(next);
      if (next) {
        setStandaloneAuthRequired(false);
        void traceManager.hydrateFromBackend();
      }
    });
    const onVisibility = () => {
      backend.setEventStreamSuspended(document.hidden);
    };
    document.addEventListener("visibilitychange", onVisibility);
    let cancelled = false;
    setStandaloneProbing(true);
    void fetch("/api/health", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (cancelled) return;
        if (body && body.ok && body.service === "boundlessd") {
          if (body.requireToken === true && !backend.getSessionToken()) {
            setStandaloneNative(false);
            setStandaloneAuthRequired(true);
            showMoteToast(
              "本地引擎已启用令牌鉴权，请通过宿主挂载或以 --dev-no-token 联调",
              { tone: "warning" },
            );
            return;
          }
          setStandaloneAuthRequired(false);
          backend.setHttpBaseUrl(window.location.origin);
          backend.setNativeBackendAvailable(true);
          setStandaloneNative(true);
          void traceManager.hydrateFromBackend();
        } else {
          setStandaloneAuthRequired(false);
        }
      })
      .catch(() => {
        if (!cancelled) setStandaloneAuthRequired(false);
      })
      .finally(() => {
        if (!cancelled) setStandaloneProbing(false);
      });
    return () => {
      cancelled = true;
      unsubNative();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isEmbedded, backend, traceManager]);

  // 嵌入态非活跃工坊挂起 SSE（保证单页 ≤ 1 条 /api/events 连接）
  useEffect(() => {
    if (!isEmbedded) return;
    backend.setEventStreamSuspended(!isActive);
  }, [backend, isActive, isEmbedded]);

  // 同步宿主推送的主题外观（显式透传 resolvedDark，确保 system 模式下与宿主一致）
  useEffect(() => {
    if (!bridge || !isEmbedded) return;
    theme.applyAppearance({
      themeMode: bridge.theme.themeMode,
      resolvedDark: bridge.theme.resolvedDark,
      accentColor: bridge.theme.accentColor,
      fontSize: bridge.theme.fontSize,
      uiScale: bridge.theme.uiScale,
    });
  }, [bridge, bridge?.theme, isEmbedded, theme]);

  // 响应宿主顶栏点击活跃任务/队列按钮打开队列抽屉
  useEffect(() => {
    if (!bridge || !isEmbedded) return;
    if (bridge.jobDrawerRequestSeq > lastJobDrawerSeqRef.current) {
      lastJobDrawerSeqRef.current = bridge.jobDrawerRequestSeq;
      setJobDrawerOpen(true);
    }
  }, [bridge, bridge?.jobDrawerRequestSeq, isEmbedded]);

  // 响应宿主焦点按 Escape 转发关闭任务队列抽屉
  useEffect(() => {
    if (!bridge || !isEmbedded) return;
    if (bridge.closeJobDrawerRequestSeq > lastCloseJobDrawerSeqRef.current) {
      lastCloseJobDrawerSeqRef.current = bridge.closeJobDrawerRequestSeq;
      setJobDrawerOpen(false);
    }
  }, [bridge, bridge?.closeJobDrawerRequestSeq, isEmbedded]);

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
    const relaySeq = ++relaySeqRef.current;
    const createdBlobUrls: string[] = [];
    void hydrateRelayedFiles(
      backend,
      incoming.files,
      () => `ext-${++extTokenSeqRef.current}-${Date.now()}`,
      (url) => createdBlobUrls.push(url),
    )
      .then((hydrated) => {
        if (unmountedRef.current || relaySeq !== relaySeqRef.current) {
          for (const url of createdBlobUrls) {
            URL.revokeObjectURL(url);
          }
          return;
        }
        for (const url of createdBlobUrls) {
          blobUrlsRef.current.add(url);
        }
        const droppedCount = incoming.files.length - hydrated.length;
        if (droppedCount > 0) {
          const warnMsg = `有 ${droppedCount} 个投递文件已失效或无法读取，已跳过`;
          if (isEmbedded) {
            bridge.emitToast(warnMsg, "warning");
          } else {
            showMoteToast(warnMsg, { tone: "warning" });
          }
        }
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
        for (const url of createdBlobUrls) {
          URL.revokeObjectURL(url);
        }
        if (unmountedRef.current || relaySeq !== relaySeqRef.current) return;
        const msg = err instanceof Error ? err.message : "读取投递文件失败";
        if (isEmbedded) {
          bridge.emitToast(msg, "warning");
        } else {
          showMoteToast(msg, { tone: "warning" });
        }
      });
  }, [bridge, bridge?.pendingRelay, backend, isEmbedded, workshopId]);

  // 上报活跃后台任务数给宿主，并在建立/恢复/激活/重连后通过去重后的 jobs.snapshot 校准
  useEffect(() => {
    if (!bridge || !isEmbedded || !nativeBackend || !isActive) return;
    let cancelled = false;
    let snapshotSeq = 0;
    let activeCountSeq = 0;
    let inFlightSeq: number | null = null;
    const pendingJobUpdates = new Map<string, JobRecord>();
    let needsResyncOnOpen = false;
    let suppressNextOpenSync = false;

    const extractActiveCount = (payload: unknown): number => {
      const p = payload as { jobs?: Array<{ status?: string }>; activeCount?: number } | null;
      if (typeof p?.activeCount === "number" && Number.isFinite(p.activeCount)) {
        return Math.max(0, p.activeCount);
      }
      if (Array.isArray(p?.jobs)) {
        return p.jobs.filter((j) => j?.status === "queued" || j?.status === "running").length;
      }
      return 0;
    };

    const syncJobSnapshot = (opts?: { suppressNextOpen?: boolean }) => {
      if (opts?.suppressNextOpen) {
        suppressNextOpenSync = true;
      }
      if (inFlightSeq !== null && inFlightSeq === snapshotSeq) return;
      const seq = ++snapshotSeq;
      const countSeq = ++activeCountSeq;
      inFlightSeq = seq;
      void backend
        .call("jobs.snapshot", {})
        .then((res) => {
          if (inFlightSeq === seq) inFlightSeq = null;
          if (cancelled) return;
          if (countSeq === activeCountSeq) {
            bridge.emitJobStatus(extractActiveCount(res));
          }
          if (seq !== snapshotSeq) return;
          needsResyncOnOpen = false;
          const list = (res as { jobs?: JobRecord[] } | null)?.jobs;
          if (Array.isArray(list)) {
            let merged = list.slice();
            for (const pending of pendingJobUpdates.values()) {
              merged = mergeJobIntoList(merged, pending);
            }
            pendingJobUpdates.clear();
            setLatestJobsSnapshot({
              seq: ++externalJobsSeqRef.current,
              jobs: merged,
              kind: "snapshot",
            });
          }
        })
        .catch((err) => {
          if (inFlightSeq === seq) inFlightSeq = null;
          if (cancelled || seq !== snapshotSeq) return;
          needsResyncOnOpen = true;
          suppressNextOpenSync = false;
          console.warn("[boundless/runtime] 同步后台任务快照失败:", err);
        });
    };
    syncJobSnapshotRef.current = syncJobSnapshot;

    const unsubUpdated = backend.subscribe("jobs.updated", (payload) => {
      // 仅推进 activeCountSeq 以防旧快照覆写活跃数；绝不推进 snapshotSeq 作废在途全量快照
      activeCountSeq += 1;
      bridge.emitJobStatus(extractActiveCount(payload));
      const nextJob = (payload as { job?: JobRecord } | null)?.job;
      if (nextJob?.id) {
        if (inFlightSeq !== null) {
          const prevPending = pendingJobUpdates.get(nextJob.id);
          if (!prevPending || (nextJob.updatedAt ?? 0) >= (prevPending.updatedAt ?? 0)) {
            pendingJobUpdates.set(nextJob.id, nextJob);
          }
        }
        const nextSeq = ++externalJobsSeqRef.current;
        setLatestJobsSnapshot((prev) => ({
          seq: nextSeq,
          jobs: mergeJobIntoList(prev?.jobs ?? [], nextJob),
          kind: "delta",
          deltaJob: nextJob,
        }));
      }
    });
    const unsubSnapshot = backend.subscribe("jobs.snapshot", (payload) => {
      activeCountSeq += 1;
      snapshotSeq += 1;
      pendingJobUpdates.clear();
      bridge.emitJobStatus(extractActiveCount(payload));
      const list = (payload as { jobs?: JobRecord[] } | null)?.jobs;
      if (Array.isArray(list)) {
        setLatestJobsSnapshot({
          seq: ++externalJobsSeqRef.current,
          jobs: list,
          kind: "snapshot",
        });
      }
    });
    const unsubOpen = backend.subscribeEventStreamOpen(({ isReconnect }) => {
      if (suppressNextOpenSync && !needsResyncOnOpen) {
        suppressNextOpenSync = false;
        return;
      }
      if (isReconnect || needsResyncOnOpen) {
        syncJobSnapshot();
      }
    });
    const unsubStreamState = backend.subscribeEventStreamState((state) => {
      if (state === "unauthorized" && !cancelled) {
        bridge.emitToast(
          "本地会话鉴权已失效，实时状态同步已暂停，请重新连接无界引擎",
          "warning",
        );
      }
    });

    // 激活进入时仅拉取 1 次快照，并抑制同批次恢复建连引发的重复 onopen 拉取
    syncJobSnapshot({ suppressNextOpen: true });

    return () => {
      cancelled = true;
      syncJobSnapshotRef.current = null;
      unsubUpdated();
      unsubSnapshot();
      unsubOpen();
      unsubStreamState();
    };
  }, [backend, bridge, isActive, isEmbedded, nativeBackend]);

  // 响应宿主无损轻重连：原地刷新 SSE 并单次校准任务快照与操作轨迹，绝不重建 iframe 或丢弃草稿
  useEffect(() => {
    if (!bridge || !isEmbedded) return;
    if (bridge.reconnectRequestSeq > lastReconnectSeqRef.current) {
      lastReconnectSeqRef.current = bridge.reconnectRequestSeq;
      if (nativeBackend && isActive) {
        const restarted = backend.reconnectEventStream();
        syncJobSnapshotRef.current?.({ suppressNextOpen: restarted });
        void traceManager.hydrateFromBackend();
      }
    }
  }, [backend, bridge, bridge?.reconnectRequestSeq, isActive, isEmbedded, nativeBackend, traceManager]);

  const notifyUser = useCallback(
    (msg: string, tone: "info" | "success" | "warning" | "error" = "info") => {
      if (isEmbedded && bridge?.hostCapabilities.hostToast) {
        bridge.emitToast(msg, tone);
      } else {
        showMoteToast(msg, { tone });
      }
    },
    [bridge, isEmbedded],
  );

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
      canOpenFileTray: isEmbedded ? Boolean(bridge?.hostCapabilities.fileTray) : false,
      openFileTray: () => {
        if (isEmbedded && bridge?.hostCapabilities.fileTray) {
          notifyUser("请在宿主侧栏打开全局暂存箱查看文件", "info");
          return;
        }
        notifyUser("当前宿主未启用全局暂存箱，文件已保留在本工坊", "info");
      },
      fileTray: localTray,
      addToFileTray: (files, sourceLabel) => {
        if (files.length === 0) return;
        setLocalTray((prev) => [...files, ...prev].slice(0, 60));
        if (isEmbedded && bridge?.hostCapabilities.fileTray) {
          bridge.emitAddToFileTray(toRelayedFiles(files), sourceLabel);
          return;
        }
        notifyUser("当前宿主未启用全局暂存箱，文件已保留在本工坊", "info");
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
            id: `local-${++localRelaySeqRef.current}-${Date.now()}`,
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
        } else {
          showMoteToast("独立页面暂不支持跨工坊直传，请切换到对应工坊导入", { tone: "info" });
        }
      },
      consumeRelay,
    }),
    [activeRelay, bridge, consumeRelay, isActive, isEmbedded, localTray, notifyUser, workshopId],
  );

  const authRequired = isEmbedded ? false : standaloneAuthRequired;

  const renderWorkshop = () => {
    switch (workshopId) {
      case "vision":
        return <LazyVisionPage />;
      case "doc":
        return <LazyDocPage />;
      case "media":
        return <LazyMediaPage authRequired={authRequired} />;
      case "sysgeek":
        return <LazySysGeekPage />;
      case "engines":
        return (
          <LazyEnginesPage
            authRequired={authRequired}
            onAuthRequiredChange={isEmbedded ? undefined : setStandaloneAuthRequired}
          />
        );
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
        data-testid="workshop-runtime-root"
        onDragOver={(e) => {
          if (e.defaultPrevented || !isNativeFileDrag(e)) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
        }}
        onDrop={(e) => {
          if (e.defaultPrevented || !isNativeFileDrag(e)) return;
          e.preventDefault();
          showMoteToast("当前区域不支持直接拖入文件，请点击选择按钮或切到对应工坊导入", {
            tone: "info",
          });
        }}
        className="flex h-screen w-screen flex-col overflow-hidden"
        style={{ backgroundColor: "var(--mote-app-bg)", color: "var(--mote-text-primary)" }}
      >
        {showNativeOnlyBanner && (
          <div
            data-testid="boundless-native-required-banner"
            data-auth-required={authRequired ? "true" : "false"}
            className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2 text-xs"
            style={{
              backgroundColor: "var(--mote-warning-soft)",
              borderColor: "var(--mote-border)",
              color: "var(--mote-text-primary)",
            }}
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <PlugZap size={14} />
              {authRequired
                ? "本地引擎已启用令牌鉴权，请通过宿主挂载并传入会话令牌，或开发联调时附带 --dev-no-token 启动"
                : "当前为纯 Web 模式，该工坊需要连接本地引擎才能使用。"}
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
          externalSnapshot={isEmbedded ? latestJobsSnapshot : null}
          disableAutoReconnectFetch={isEmbedded}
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
      const nextUrl = (cfg.apiBaseUrl ?? "").trim().replace(/\/+$/, "");
      const nextToken = (cfg.sessionToken ?? "").trim();
      const nextNative = Boolean(cfg.nativeBackend);

      env.backend.setHttpBaseUrl(nextUrl);
      env.backend.setSessionToken(nextToken);
      env.backend.setNativeBackendAvailable(nextNative);
      if (nextNative) {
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
