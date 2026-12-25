import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Moon, PanelLeftClose, PanelLeftOpen, Play, Sun, X } from "lucide-react";
import {
  BoundlessHostClient,
  matchBoundlessDroppedFiles,
  type BoundlessHostAction,
  type BoundlessRelayPayload,
  type BoundlessThemeTokens,
} from "@boundless/fusion";
import { BoundlessWorkshopSurface, useBoundlessHost } from "@boundless/fusion/react";
import {
  DemoConfirmDialog,
  DemoModalFrame,
  DemoRemoteEndpointDialog,
  DemoUpgradeDialog,
} from "./DemoDialogs";
import { DemoSidebar } from "./DemoSidebar";
import { DemoToastStack } from "./DemoToastStack";
import { DemoToolbox } from "./DemoToolbox";
import {
  DEFAULT_LOCAL_ENDPOINT,
  fetchLatestBoundlessRelease,
  formatConnectionError,
  inferConnectionMode,
  readStoredJson,
  writeStoredJson,
  type DemoToastItem,
  type DemoToastTone,
  type DemoUpdateStatus,
} from "./demoTypes";

const ACCENT_PRESETS = ["#2563EB", "#4F46E5", "#0D9488", "#7C3AED", "#E11D48", "#D97706"];
const NARROW_VIEWPORT_PX = 880;

function checkIsNarrowViewport(): boolean {
  return typeof window !== "undefined" && window.innerWidth > 0 && window.innerWidth < NARROW_VIEWPORT_PX;
}

const STORAGE_KEYS = {
  pinnedIds: "boundless.demo.pinnedIds",
  theme: "boundless.demo.theme",
  collapsed: "boundless.demo.sidebarCollapsed",
  skippedVersion: "boundless.demo.skippedVersion",
} as const;

function readDefaultEndpoint(): string {
  if (typeof window === "undefined") return DEFAULT_LOCAL_ENDPOINT;
  const sp = new URLSearchParams(window.location.search);
  return sp.get("endpoint") || DEFAULT_LOCAL_ENDPOINT;
}

export interface DemoShellAppProps {
  /** 可选注入宿主客户端（默认内部创建，便于单元测试与二次封装） */
  readonly client?: BoundlessHostClient;
  /** 启动时是否自动尝试连接默认端点（默认 true） */
  readonly autoConnect?: boolean;
  /** 可选覆盖 Release 检查 fetch 实现 */
  readonly fetchReleaseImpl?: typeof fetch;
}

export const DemoShellApp: React.FC<DemoShellAppProps> = ({
  client,
  autoConnect = true,
  fetchReleaseImpl,
}) => {
  const hostClient = useMemo(() => client ?? new BoundlessHostClient(), [client]);
  const snapshot = useBoundlessHost(hostClient);

  const [endpointDraft, setEndpointDraft] = useState<string>(() => readDefaultEndpoint());
  const [tokenDraft, setTokenDraft] = useState<string>("");
  const [showRemoteForm, setShowRemoteForm] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    readStoredJson(STORAGE_KEYS.collapsed, false),
  );
  const [isNarrow, setIsNarrow] = useState<boolean>(checkIsNarrowViewport);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);
  const [activeRoute, setActiveRoute] = useState<string>("toolbox");
  const [visitedIds, setVisitedIds] = useState<string[]>([]);
  const [pinnedIds, setPinnedIds] = useState<string[]>(() =>
    readStoredJson(STORAGE_KEYS.pinnedIds, ["vision", "doc"]),
  );
  const [skippedVersion, setSkippedVersion] = useState<string>(() =>
    readStoredJson(STORAGE_KEYS.skippedVersion, ""),
  );

  const [pendingRelay, setPendingRelay] = useState<BoundlessRelayPayload | null>(null);
  const [highlightEngineId, setHighlightEngineId] = useState<string | null>(null);
  const [activeJobsByWorkshop, setActiveJobsByWorkshop] = useState<Record<string, number>>({});
  const [dropFiles, setDropFiles] = useState<File[]>([]);

  const [updateStatus, setUpdateStatus] = useState<DemoUpdateStatus | null>(null);
  const [upgradeDialogOpen, setUpgradeDialogOpen] = useState(false);
  const [forceUpgradeDialogOpen, setForceUpgradeDialogOpen] = useState(false);
  const [uninstallDialogOpen, setUninstallDialogOpen] = useState(false);
  const [toasts, setToasts] = useState<DemoToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const toastSlotIdsRef = useRef<Map<string, string>>(new Map());
  const autoConnectedClientRef = useRef<BoundlessHostClient | null>(null);

  const [theme, setTheme] = useState<BoundlessThemeTokens>(() =>
    readStoredJson<BoundlessThemeTokens>(STORAGE_KEYS.theme, {
      themeMode: "light",
      resolvedDark: false,
      accentColor: "#2563EB",
      fontSize: 14,
      uiScale: 100,
    }),
  );

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    toastSlotIdsRef.current.forEach((mappedId, slotKey) => {
      if (mappedId === id) toastSlotIdsRef.current.delete(slotKey);
    });
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: DemoToastTone = "info", durationMs = 3000, slot?: string) => {
      const prevSlotId = slot ? toastSlotIdsRef.current.get(slot) : undefined;
      if (prevSlotId) {
        const oldTimer = toastTimersRef.current.get(prevSlotId);
        if (oldTimer !== undefined) {
          window.clearTimeout(oldTimer);
          toastTimersRef.current.delete(prevSlotId);
        }
      }
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      if (slot) {
        toastSlotIdsRef.current.set(slot, id);
      }
      setToasts((prev) => {
        const base = prevSlotId ? prev.filter((item) => item.id !== prevSlotId) : prev;
        return [...base.slice(-1), { id, message, tone }];
      });
      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, durationMs);
      toastTimersRef.current.set(id, timer);
    },
    [dismissToast],
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // 自动尝试连接默认端点（防护 React StrictMode 双挂载重复请求 manifest.json）
  useEffect(() => {
    if (!autoConnect) return;
    if (autoConnectedClientRef.current === hostClient) return;
    autoConnectedClientRef.current = hostClient;
    void hostClient.connect({ endpoint: endpointDraft });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostClient, autoConnect]);

  // 窄窗 (<880px) 自动收起常驻侧栏降级为浮层抽屉
  useEffect(() => {
    const onResize = () => {
      const narrow = checkIsNarrowViewport();
      setIsNarrow(narrow);
      if (!narrow) setMobileDrawerOpen(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!isNarrow || !mobileDrawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileDrawerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isNarrow, mobileDrawerOpen]);

  // 持久化宿主外观与固定配置
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme.resolvedDark ? "dark" : "light";
    root.classList.toggle("dark", theme.resolvedDark);
    root.style.setProperty("--demo-accent", theme.accentColor);
    root.style.accentColor = theme.accentColor;
    writeStoredJson(STORAGE_KEYS.theme, theme);
  }, [theme]);

  useEffect(() => {
    writeStoredJson(STORAGE_KEYS.pinnedIds, pinnedIds);
  }, [pinnedIds]);

  useEffect(() => {
    writeStoredJson(STORAGE_KEYS.collapsed, sidebarCollapsed);
  }, [sidebarCollapsed]);

  useEffect(() => {
    writeStoredJson(STORAGE_KEYS.skippedVersion, skippedVersion);
  }, [skippedVersion]);

  const isMounted = snapshot.status === "mounted" && snapshot.manifest !== null;
  const running = isMounted && !paused;
  const nativeBackend = Boolean(snapshot.manifest?.capabilities.nativeBackend);
  const connectionMode = inferConnectionMode(snapshot.endpoint, nativeBackend);
  const currentVersion = snapshot.manifest?.version || "0.1.0";

  const activeWorkshops = useMemo(
    () => (running ? snapshot.activeWorkshops : []),
    [running, snapshot.activeWorkshops],
  );

  const workshopMap = useMemo(
    () => new Map(activeWorkshops.map((w) => [w.id, w])),
    [activeWorkshops],
  );

  const totalActiveJobs = useMemo(
    () => Object.values(activeJobsByWorkshop).reduce((sum, n) => sum + Math.max(0, n), 0),
    [activeJobsByWorkshop],
  );

  // 卸载、暂停或禁用节点后，若当前停留在失效工坊，自动切回百宝箱
  useEffect(() => {
    if (activeRoute !== "toolbox" && !workshopMap.has(activeRoute)) {
      setActiveRoute("toolbox");
    }
    setVisitedIds((prev) => prev.filter((id) => workshopMap.has(id)));
  }, [activeRoute, workshopMap]);

  const connectToEndpoint = useCallback(
    async (
      endpoint: string,
      token?: string,
      successMessage?: string,
      source: "dialog" | "bar" | "preset" = "bar",
    ) => {
      const target = endpoint.trim();
      if (!target) return;
      setBusyAction("connect");
      if (source === "dialog") setRemoteError(null);
      try {
        const res = await hostClient.connect({
          endpoint: target,
          sessionToken: token?.trim() || undefined,
        });
        if (res.switchError) {
          const friendly = formatConnectionError(res.switchError, target);
          if (source === "dialog") {
            setRemoteError(friendly);
          } else {
            showToast(friendly, "error", 4000, "mount-state");
          }
          return;
        }
        if (res.status === "mounted") {
          setPaused(false);
          setShowRemoteForm(false);
          setRemoteError(null);
          setUpdateStatus(null);
          showToast(successMessage ?? "无界扩展已挂载至百宝箱", "success", 3000, "mount-state");
        } else if (res.error) {
          const friendly = formatConnectionError(res.error, target);
          if (source === "dialog") {
            setRemoteError(friendly);
          }
        }
      } finally {
        setBusyAction(null);
      }
    },
    [hostClient, showToast],
  );

  const handleCheckUpdate = useCallback(async () => {
    if (!isMounted) return;
    setBusyAction("check-update");
    try {
      const next = await fetchLatestBoundlessRelease(
        currentVersion,
        skippedVersion,
        fetchReleaseImpl,
      );
      setUpdateStatus(next);
      if (next.hasUpdate) {
        setUpgradeDialogOpen(true);
      } else {
        showToast(next.message || `无界扩展已是最新版本 (v${currentVersion})`, "info", 5000, "update-check");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`检查更新失败：${msg}`, "error", 4000, "update-check");
    } finally {
      setBusyAction(null);
    }
  }, [currentVersion, fetchReleaseImpl, isMounted, showToast, skippedVersion]);

  const executeUpgrade = useCallback(
    async (force = false) => {
      setUpgradeDialogOpen(false);
      if (!force && totalActiveJobs > 0) {
        setForceUpgradeDialogOpen(true);
        return;
      }
      setForceUpgradeDialogOpen(false);
      const targetVersion = updateStatus?.latestVersion || currentVersion;
      const totalBytes = updateStatus?.assetSizeBytes || 18 * 1024 * 1024;
      setBusyAction("upgrade");
      try {
        setUpdateStatus((prev) => ({
          ...(prev ?? { hasUpdate: true, currentVersion }),
          phase: "downloading",
          downloadedBytes: Math.round(totalBytes * 0.45),
          totalBytes,
          progressPercent: 45,
        }));
        await new Promise((r) => window.setTimeout(r, 220));
        setUpdateStatus((prev) => ({
          ...(prev ?? { hasUpdate: true, currentVersion }),
          phase: "verifying",
          downloadedBytes: totalBytes,
          totalBytes,
          progressPercent: 100,
        }));
        await new Promise((r) => window.setTimeout(r, 180));
        setUpdateStatus((prev) => ({
          ...(prev ?? { hasUpdate: true, currentVersion }),
          phase: "applying",
        }));
        if (snapshot.endpoint) {
          await hostClient.connect({
            endpoint: snapshot.endpoint,
            sessionToken: snapshot.sessionToken,
            enabledWorkshopIds: snapshot.enabledWorkshopIds,
          });
        }
        setUpdateStatus({
          phase: "idle",
          hasUpdate: false,
          currentVersion: targetVersion,
        });
        showToast(`无界扩展已热刷新校验完成 (v${targetVersion})`, "success", 3000, "update-check");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`升级失败：${msg}`, "error", 4000, "update-check");
      } finally {
        setBusyAction(null);
      }
    },
    [
      currentVersion,
      hostClient,
      showToast,
      snapshot.enabledWorkshopIds,
      snapshot.endpoint,
      snapshot.sessionToken,
      totalActiveJobs,
      updateStatus,
    ],
  );

  const handleSkipVersion = useCallback(
    (ver: string) => {
      setSkippedVersion(ver);
      setUpgradeDialogOpen(false);
      setUpdateStatus((prev) =>
        prev ? { ...prev, hasUpdate: false, phase: "idle" } : null,
      );
      showToast(`已跳过无界 v${ver} 更新`, "info", 3000, "update-check");
    },
    [showToast],
  );

  const handlePause = useCallback(() => {
    setPaused(true);
    setShowRemoteForm(false);
    setVisitedIds([]);
    setActiveJobsByWorkshop({});
    setActiveRoute("toolbox");
    showToast("无界扩展已暂停", "info", 3000, "mount-state");
  }, [showToast]);

  const handleResume = useCallback(() => {
    setPaused(false);
    setShowRemoteForm(false);
    showToast("无界扩展已恢复", "success", 3000, "mount-state");
  }, [showToast]);

  const handleConfirmUninstall = useCallback(() => {
    setUninstallDialogOpen(false);
    setShowRemoteForm(false);
    hostClient.uninstall();
    setPaused(false);
    setVisitedIds([]);
    setActiveJobsByWorkshop({});
    setUpdateStatus(null);
    setActiveRoute("toolbox");
    showToast("已卸载无界扩展", "success", 3000, "mount-state");
  }, [hostClient, showToast]);

  const handleToggleWorkshopEnabled = useCallback(
    (id: string) => {
      const target = snapshot.manifest?.workshops.find((w) => w.id === id);
      const wasEnabled = snapshot.enabledWorkshopIds.includes(id);
      hostClient.toggleWorkshop(id);
      const name = target?.shortLabel || target?.label || id;
      showToast(wasEnabled ? `已停用「${name}」` : `已启用「${name}」`, "info", 3000, "toggle-ws");
    },
    [hostClient, showToast, snapshot.enabledWorkshopIds, snapshot.manifest],
  );

  const openWorkshop = useCallback(
    (id: string, opts?: { subTab?: string; highlightEngineId?: string }) => {
      if (!workshopMap.has(id)) return;
      setActiveRoute(id);
      setVisitedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      if (opts?.highlightEngineId) setHighlightEngineId(opts.highlightEngineId);
      if (opts?.subTab) {
        setPendingRelay({
          id: `nav-${Date.now()}`,
          targetWorkshopId: id,
          subTab: opts.subTab,
          files: [],
        });
      }
    },
    [workshopMap],
  );

  const handleHostRequest = useCallback(
    async (action: BoundlessHostAction, params?: Record<string, unknown>): Promise<unknown> => {
      const p = params ?? {};
      switch (action) {
        case "writeClipboard":
          await navigator.clipboard.writeText(String(p.text ?? ""));
          return { ok: true };
        case "readClipboard": {
          const text = await navigator.clipboard.readText();
          return { text };
        }
        case "openExternal": {
          const url = String(p.url ?? "");
          if (url) window.open(url, "_blank", "noopener,noreferrer");
          return { ok: true };
        }
        default:
          throw new Error("HOST_UNSUPPORTED");
      }
    },
    [],
  );

  const pinnedWorkshops = useMemo(
    () => pinnedIds.map((id) => workshopMap.get(id)).filter((x): x is NonNullable<typeof x> => Boolean(x)),
    [pinnedIds, workshopMap],
  );

  const pausedPinnedWorkshops = useMemo(() => {
    if (!paused || !isMounted) return [];
    const activeMap = new Map(snapshot.activeWorkshops.map((w) => [w.id, w]));
    return pinnedIds
      .map((id) => activeMap.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [paused, isMounted, snapshot.activeWorkshops, pinnedIds]);

  const transientWorkshop =
    activeRoute !== "toolbox" && !pinnedIds.includes(activeRoute)
      ? (workshopMap.get(activeRoute) ?? null)
      : null;

  const dropSuggestions = useMemo(
    () =>
      dropFiles.length > 0
        ? matchBoundlessDroppedFiles(
            activeWorkshops,
            dropFiles.map((f) => f.name),
            nativeBackend,
          )
        : [],
    [dropFiles, activeWorkshops, nativeBackend],
  );

  const relayDroppedFiles = async (targetWorkshopId: string, subTab?: string) => {
    const relayed = await Promise.all(
      dropFiles.map(async (file) => ({
        name: file.name,
        ext: file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "",
        sizeBytes: file.size,
        mimeType: file.type || "application/octet-stream",
        bytes: await file.arrayBuffer(),
      })),
    );
    setDropFiles([]);
    setPendingRelay({
      id: `drop-${Date.now()}`,
      targetWorkshopId,
      subTab,
      files: relayed,
      sourceLabel: "拖拽投递",
    });
    openWorkshop(targetWorkshopId);
  };

  return (
    <div
      className="flex h-screen w-screen overflow-hidden"
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault();
        setDropFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <DemoSidebar
        collapsed={sidebarCollapsed}
        isNarrow={isNarrow}
        drawerOpen={mobileDrawerOpen}
        paused={paused && isMounted}
        activeRoute={activeRoute}
        pinnedWorkshops={pinnedWorkshops}
        pausedPinnedWorkshops={pausedPinnedWorkshops}
        transientWorkshop={transientWorkshop}
        activeJobsByWorkshop={activeJobsByWorkshop}
        onSelectRoute={(id) => {
          if (id === "toolbox") setActiveRoute("toolbox");
          else openWorkshop(id);
          if (isNarrow) setMobileDrawerOpen(false);
        }}
        onPausedItemClick={(ws) => {
          setActiveRoute("toolbox");
          showToast(`「${ws.shortLabel || ws.label}」已暂停，请先点击「恢复」`, "warning", 3000, "mount-state");
        }}
        onCloseDrawer={() => setMobileDrawerOpen(false)}
        onUnpin={(id) => {
          setPinnedIds((prev) => prev.filter((x) => x !== id));
          if (activeRoute === id) setActiveRoute("toolbox");
        }}
        onReorderPinned={(from, to) => {
          setPinnedIds((prev) => {
            const visibleIds = pinnedWorkshops.map((w) => w.id);
            const [moved] = visibleIds.splice(from, 1);
            if (!moved) return prev;
            visibleIds.splice(to, 0, moved);
            const rest = prev.filter((id) => !visibleIds.includes(id));
            return [...visibleIds, ...rest];
          });
        }}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header
          className="flex h-12 shrink-0 items-center justify-between border-b px-3"
          style={{ backgroundColor: "var(--demo-surface)", borderColor: "var(--demo-border)" }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                isNarrow ? setMobileDrawerOpen((v) => !v) : setSidebarCollapsed((v) => !v)
              }
              className="demo-hover-btn rounded-lg p-1.5"
              title="折叠/展开侧栏"
              aria-label={
                (isNarrow ? !mobileDrawerOpen : sidebarCollapsed) ? "展开侧栏" : "折叠侧栏"
              }
            >
              {(isNarrow ? !mobileDrawerOpen : sidebarCollapsed) ? (
                <PanelLeftOpen size={15} />
              ) : (
                <PanelLeftClose size={15} />
              )}
            </button>
            <span className="text-[12px] font-semibold">
              {activeRoute === "toolbox" ? "百宝箱" : (workshopMap.get(activeRoute)?.label ?? "百宝箱")}
            </span>
            {totalActiveJobs > 0 ? (
              <span
                data-testid="demo-active-jobs-badge"
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--demo-info-bg)",
                  color: "var(--demo-accent-text)",
                }}
              >
                <Activity size={11} />
                <span>运行中 {totalActiveJobs}</span>
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-0.5 px-1">
              {ACCENT_PRESETS.map((hex) => {
                const selected = theme.accentColor.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`切换主题色 ${hex}`}
                    onClick={() => setTheme((t) => ({ ...t, accentColor: hex }))}
                    className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-transparent transition-transform hover:scale-110"
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-full"
                      style={{
                        backgroundColor: hex,
                        boxShadow: selected
                          ? `0 0 0 2px var(--demo-surface), 0 0 0 3.5px ${hex}`
                          : "inset 0 0 0 1px rgba(15, 23, 42, 0.14)",
                      }}
                    />
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              data-testid="demo-theme-toggle"
              onClick={() =>
                setTheme((t) => ({
                  ...t,
                  themeMode: t.resolvedDark ? "light" : "dark",
                  resolvedDark: !t.resolvedDark,
                }))
              }
              className="demo-hover-btn rounded-lg p-1.5"
              title="切换明暗主题"
              aria-label="切换明暗主题"
            >
              {theme.resolvedDark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </div>
        </header>

        <main className="relative min-h-0 flex-1 overflow-hidden">
          <div
            style={{ display: activeRoute === "toolbox" ? "block" : "none" }}
            className="h-full w-full"
          >
            <DemoToolbox
              snapshot={snapshot}
              paused={paused}
              busyAction={busyAction}
              update={updateStatus}
              endpointDraft={endpointDraft}
              hideErrorBanner={showRemoteForm}
              pinnedIds={pinnedIds}
              onOpenRemoteDialog={() => {
                setRemoteError(null);
                setShowRemoteForm(true);
              }}
              onPrimaryConnect={() => void connectToEndpoint(endpointDraft, tokenDraft, undefined, "bar")}
              onConnectPreset={(ep) => {
                setEndpointDraft(ep);
                void connectToEndpoint(ep, tokenDraft, undefined, "preset");
              }}
              onCheckUpdate={() => void handleCheckUpdate()}
              onOpenUpgradeDialog={() => setUpgradeDialogOpen(true)}
              onPause={handlePause}
              onResume={handleResume}
              onReconnect={() =>
                void connectToEndpoint(
                  snapshot.endpoint || endpointDraft,
                  snapshot.sessionToken ?? tokenDraft,
                  "已重新连接无界服务",
                )
              }
              onRequestUninstall={() => setUninstallDialogOpen(true)}
              onToggleWorkshopEnabled={handleToggleWorkshopEnabled}
              onTogglePin={(id) =>
                setPinnedIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                )
              }
              onOpenWorkshop={(id) => openWorkshop(id)}
            />
          </div>

          {running &&
            snapshot.endpoint &&
            visitedIds.map((wsId) => {
              const ws = workshopMap.get(wsId);
              if (!ws) return null;
              const isVisible = activeRoute === wsId;
              return (
                <div
                  key={wsId}
                  style={{ display: isVisible ? "block" : "none" }}
                  className="h-full w-full"
                >
                  <BoundlessWorkshopSurface
                    endpoint={snapshot.endpoint!}
                    workshop={ws}
                    sessionToken={snapshot.sessionToken}
                    nativeBackend={nativeBackend}
                    theme={theme}
                    active={isVisible}
                    pendingRelay={pendingRelay?.targetWorkshopId === wsId ? pendingRelay : null}
                    highlightEngineId={wsId === "engines" ? highlightEngineId : null}
                    callbacks={{
                      onNavigateWorkshop: (target, opts) => openWorkshop(target, opts),
                      onRelayFiles: (payload) => {
                        setPendingRelay({ ...payload, id: `relay-${Date.now()}` });
                        openWorkshop(payload.targetWorkshopId);
                      },
                      onToast: (msg, tone) => showToast(msg, tone ?? "info", 3000, "workshop-notice"),
                      onOpenCommandPalette: () => setActiveRoute("toolbox"),
                      onJobStatus: (count) =>
                        setActiveJobsByWorkshop((prev) => ({ ...prev, [wsId]: count })),
                      onHostRequest: handleHostRequest,
                    }}
                  />
                </div>
              );
            })}
        </main>
      </div>

      {/* 全局文件拖拽投递弹窗 */}
      {dropFiles.length > 0 && (
        <DemoModalFrame
          width={440}
          testId="demo-drop-relay-dialog"
          ariaLabel={`投递 ${dropFiles.length} 个文件至无界工坊`}
          onClose={() => setDropFiles([])}
          header={
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[14px] font-bold">
                  投递 {dropFiles.length} 个文件至无界工坊
                </div>
                <div className="mt-0.5 truncate text-[11px]" style={{ color: "var(--demo-tertiary)" }}>
                  {dropFiles.map((f) => f.name).join("、")}
                </div>
              </div>
              <button
                type="button"
                aria-label="关闭投递弹窗"
                onClick={() => setDropFiles([])}
                className="demo-hover-btn inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px]"
                style={{ color: "var(--demo-muted)" }}
              >
                <X size={15} />
              </button>
            </div>
          }
          footer={
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDropFiles([])}
                className="demo-hover-btn box-border inline-flex h-8 items-center justify-center rounded-[8px] border px-3.5 text-[12px] font-medium"
                style={{
                  borderColor: "var(--demo-border)",
                  backgroundColor: "var(--demo-surface)",
                  color: "var(--demo-text)",
                }}
              >
                取消
              </button>
              {isMounted && paused && (
                <button
                  type="button"
                  data-testid="demo-drop-resume-btn"
                  onClick={handleResume}
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] px-3.5 text-[12px] font-semibold text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: "var(--demo-accent)" }}
                >
                  <Play size={12} />
                  立即恢复
                </button>
              )}
            </div>
          }
        >
          <div className="flex flex-col gap-2">
            {isMounted && paused ? (
              <div
                className="rounded-[10px] border px-3 py-3 text-[12px] leading-relaxed"
                style={{
                  borderColor: "var(--demo-border)",
                  backgroundColor: "var(--demo-warning-bg)",
                  color: "var(--demo-warning-fg)",
                }}
              >
                无界扩展已暂停，恢复后即可投递处理。
              </div>
            ) : dropSuggestions.length === 0 ? (
              <div className="text-[12px]" style={{ color: "var(--demo-muted)" }}>
                暂无匹配的已挂载无界工坊（请先挂载并启动无界扩展）
              </div>
            ) : (
              dropSuggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void relayDroppedFiles(s.targetWorkshopId, s.subTab)}
                  className="demo-hover-btn rounded-[10px] border p-3 text-left"
                  style={{ borderColor: "var(--demo-border)" }}
                >
                  <div className="text-[12px] font-semibold">{s.title}</div>
                  <div className="mt-0.5 text-[11px]" style={{ color: "var(--demo-muted)" }}>
                    {s.subtitle}
                  </div>
                </button>
              ))
            )}
          </div>
        </DemoModalFrame>
      )}

      <DemoRemoteEndpointDialog
        open={showRemoteForm}
        endpointDraft={endpointDraft}
        tokenDraft={tokenDraft}
        error={remoteError}
        busy={Boolean(snapshot.connecting) || snapshot.status === "connecting" || busyAction === "connect"}
        onEndpointDraftChange={(v) => {
          setEndpointDraft(v);
          setRemoteError(null);
        }}
        onTokenDraftChange={(v) => {
          setTokenDraft(v);
          setRemoteError(null);
        }}
        onClose={() => {
          setRemoteError(null);
          setShowRemoteForm(false);
        }}
        onConnect={() =>
          void connectToEndpoint(endpointDraft, tokenDraft, "已连接无界扩展服务", "dialog")
        }
      />

      <DemoUpgradeDialog
        open={upgradeDialogOpen}
        mode={connectionMode}
        currentVersion={currentVersion}
        update={updateStatus}
        onClose={() => setUpgradeDialogOpen(false)}
        onConfirmUpgrade={() => void executeUpgrade(false)}
        onSkipVersion={handleSkipVersion}
      />

      <DemoConfirmDialog
        open={forceUpgradeDialogOpen}
        testId="demo-force-upgrade-dialog"
        title="无界扩展有运行中的后台任务"
        description="检测到无界扩展正在执行任务（如音视频压制、OCR 或引擎下载）。强制升级将中断当前任务并重载无界运行态，确认继续吗？"
        confirmLabel="强制升级"
        cancelLabel="暂不升级"
        danger
        clickMaskDismiss={false}
        onCancel={() => setForceUpgradeDialogOpen(false)}
        onConfirm={() => void executeUpgrade(true)}
      />

      <DemoConfirmDialog
        open={uninstallDialogOpen}
        testId="demo-uninstall-dialog"
        title="卸载无界扩展"
        description="将断开当前无界连接并从侧栏与百宝箱移除全部工坊节点。用户本地数据与已下载引擎不会被删除，可随时重新启用。"
        confirmLabel="确认卸载"
        cancelLabel="取消"
        danger
        onCancel={() => setUninstallDialogOpen(false)}
        onConfirm={handleConfirmUninstall}
      />

      <DemoToastStack items={toasts} onDismiss={dismissToast} />
    </div>
  );
};
