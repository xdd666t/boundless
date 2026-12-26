import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Moon, PanelLeftClose, PanelLeftOpen, Play, Sun, X } from "lucide-react";
import {
  BoundlessHostClient,
  matchBoundlessDroppedFiles,
  normalizeBoundlessEndpoint,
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
  computeAccentSolidTokens,
  DEFAULT_LOCAL_ENDPOINT,
  compareSemver,
  fetchLatestBoundlessRelease,
  formatConnectionError,
  inferConnectionMode,
  isAuthConnectionError,
  readStoredJson,
  writeStoredJson,
  type DemoToastAction,
  type DemoToastItem,
  type DemoToastTone,
  type DemoUpdateStatus,
} from "./demoTypes";

const ACCENT_PRESETS = ["#2563EB", "#4F46E5", "#0D9488", "#7C3AED", "#E11D48", "#D97706"];
const NARROW_VIEWPORT_PX = 880;
const MAX_MEMORY_RELAY_BYTES = 100 * 1024 * 1024;
const MAX_STAGE_UPLOAD_BYTES = 512 * 1024 * 1024;
const STAGE_UPLOAD_TIMEOUT_MS = 120_000;

function isAbortError(err: unknown): boolean {
  return (
    (typeof DOMException !== "undefined" && err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

function checkIsNarrowViewport(): boolean {
  return typeof window !== "undefined" && window.innerWidth > 0 && window.innerWidth < NARROW_VIEWPORT_PX;
}

const STORAGE_KEYS = {
  pinnedIds: "boundless.demo.pinnedIds",
  theme: "boundless.demo.theme",
  collapsed: "boundless.demo.sidebarCollapsed",
  skippedVersion: "boundless.demo.skippedVersion",
  lastEndpoint: "boundless.demo.lastEndpoint",
  enabledWorkshopIds: "boundless.demo.enabledWorkshopIds",
  paused: "boundless.demo.paused",
} as const;

export function parseSafeEndpoint(raw: string | null): string | null {
  if (!raw) return null;
  let normalized: string;
  try {
    normalized = normalizeBoundlessEndpoint(raw);
  } catch {
    return null;
  }
  if (!normalized) return null;
  try {
    const u = new URL(normalized);
    if (u.protocol === "http:" || u.protocol === "https:") {
      return normalized;
    }
  } catch {
    return null;
  }
  return null;
}

interface InitialEndpointInfo {
  readonly endpoint: string;
  readonly corruptedLastEndpoint: boolean;
  readonly notice: string | null;
}

function readDefaultEndpointInfo(): InitialEndpointInfo {
  if (typeof window === "undefined") {
    return { endpoint: DEFAULT_LOCAL_ENDPOINT, corruptedLastEndpoint: false, notice: null };
  }
  const sp = new URLSearchParams(window.location.search);
  const rawQuery = sp.get("endpoint");
  const hasInvalidQuery =
    rawQuery !== null && rawQuery.trim() !== "" && parseSafeEndpoint(rawQuery) === null;
  const queryEndpoint = parseSafeEndpoint(rawQuery);
  if (queryEndpoint) {
    return { endpoint: queryEndpoint, corruptedLastEndpoint: false, notice: null };
  }

  let corruptedLastEndpoint = false;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.lastEndpoint);
    if (raw !== null) {
      let candidate: string | null = raw;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed === "string") {
          candidate = parsed;
        } else {
          candidate = null;
          corruptedLastEndpoint = true;
        }
      } catch {
        // 兼容未加 JSON 引号的纯文本端点值
      }
      if (!corruptedLastEndpoint) {
        const stored = parseSafeEndpoint(candidate);
        if (stored) {
          return {
            endpoint: stored,
            corruptedLastEndpoint: false,
            notice: hasInvalidQuery ? "链接中的服务地址无效，已保留本地保存的服务地址" : null,
          };
        }
        corruptedLastEndpoint = true;
      }
    }
  } catch {
    // 忽略存储不可用环境
  }

  if (corruptedLastEndpoint) {
    return {
      endpoint: DEFAULT_LOCAL_ENDPOINT,
      corruptedLastEndpoint: true,
      notice: hasInvalidQuery
        ? "链接与本地保存的服务地址均无效，已清理并回退至默认地址"
        : "本地保存的服务地址无效，已清理并回退至默认地址",
    };
  }
  if (hasInvalidQuery) {
    return {
      endpoint: DEFAULT_LOCAL_ENDPOINT,
      corruptedLastEndpoint: false,
      notice: "链接中的服务地址无效，已回退至默认地址",
    };
  }
  return { endpoint: DEFAULT_LOCAL_ENDPOINT, corruptedLastEndpoint: false, notice: null };
}

function readStoredEnabledWorkshopIds(): string[] | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.enabledWorkshopIds);
    if (raw === null) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) {
      return parsed;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function readStoredPaused(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.paused);
    if (raw === null) return false;
    if (raw === "1" || raw === "true") return true;
    const parsed: unknown = JSON.parse(raw);
    return parsed === true;
  } catch {
    return false;
  }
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

  const [initialEndpointInfo] = useState<InitialEndpointInfo>(() => readDefaultEndpointInfo());
  const [lastValidEndpoint, setLastValidEndpoint] = useState<string>(initialEndpointInfo.endpoint);
  const [endpointDraft, setEndpointDraft] = useState<string>(initialEndpointInfo.endpoint);
  const [tokenDraft, setTokenDraft] = useState<string>("");
  const [showRemoteForm, setShowRemoteForm] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [paused, setPaused] = useState<boolean>(() => readStoredPaused());
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const persistedEnabledIdsRef = useRef<string[] | undefined>(readStoredEnabledWorkshopIds());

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
  const [jobDrawerSeqByWorkshop, setJobDrawerSeqByWorkshop] = useState<Record<string, number>>({});
  const [closeJobDrawerSeqByWorkshop, setCloseJobDrawerSeqByWorkshop] = useState<Record<string, number>>({});
  const [reconnectSeq, setReconnectSeq] = useState<number>(0);
  const [dropFiles, setDropFiles] = useState<File[]>([]);
  const [stagingFiles, setStagingFiles] = useState(false);

  const [updateStatus, setUpdateStatus] = useState<DemoUpdateStatus | null>(null);
  const [upgradeDialogOpen, setUpgradeDialogOpen] = useState(false);
  const [forceUpgradeDialogOpen, setForceUpgradeDialogOpen] = useState(false);
  const [uninstallDialogOpen, setUninstallDialogOpen] = useState(false);
  const [toasts, setToasts] = useState<DemoToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const toastSlotIdsRef = useRef<Map<string, string>>(new Map());
  const autoConnectedClientRef = useRef<BoundlessHostClient | null>(null);
  const handledEndpointNoticeRef = useRef<boolean>(false);
  const mountedReadyIdsRef = useRef<Set<string>>(new Set());
  const remoteDialogOpenRef = useRef<boolean>(false);
  const dialogSessionIdRef = useRef<number>(0);
  const activeRouteRef = useRef<string>(activeRoute);
  const stageAbortRef = useRef<AbortController | null>(null);
  const stagingFilesRef = useRef<boolean>(false);
  activeRouteRef.current = activeRoute;

  useEffect(() => {
    remoteDialogOpenRef.current = showRemoteForm;
  }, [showRemoteForm]);

  useEffect(() => {
    return () => {
      stageAbortRef.current?.abort();
      stageAbortRef.current = null;
    };
  }, []);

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
    (
      message: string,
      tone: DemoToastTone = "info",
      durationMs = 3000,
      slot?: string,
      action?: DemoToastAction,
    ) => {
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
        return [...base.slice(-1), { id, message, tone, action }];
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

  // 一次性清理损坏缓存并提示回退默认地址（兼容 React StrictMode 不双发 Toast）
  useEffect(() => {
    if (handledEndpointNoticeRef.current) return;
    handledEndpointNoticeRef.current = true;
    if (initialEndpointInfo.corruptedLastEndpoint) {
      try {
        window.localStorage.removeItem(STORAGE_KEYS.lastEndpoint);
      } catch {
        // 忽略存储不可用环境
      }
    }
    if (initialEndpointInfo.notice) {
      showToast(initialEndpointInfo.notice, "warning", 4500, "endpoint-fallback");
    }
  }, [initialEndpointInfo, showToast]);

  // 自动尝试连接默认端点（防护 React StrictMode 双挂载重复请求 manifest.json）
  useEffect(() => {
    if (!autoConnect) return;
    if (autoConnectedClientRef.current === hostClient) return;
    autoConnectedClientRef.current = hostClient;
    void hostClient
      .connect({
        endpoint: lastValidEndpoint,
        enabledWorkshopIds: persistedEnabledIdsRef.current,
      })
      .then((res) => {
        if (res.status === "mounted" && res.endpoint) {
          setLastValidEndpoint(res.endpoint);
          writeStoredJson(STORAGE_KEYS.lastEndpoint, res.endpoint);
        }
      });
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

  // 宿主焦点停留在顶栏/外壳时，无宿主弹窗/菜单/抽屉开启则按 Esc 转发关闭当前活跃工坊任务队列抽屉
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (
        showRemoteForm ||
        upgradeDialogOpen ||
        forceUpgradeDialogOpen ||
        uninstallDialogOpen ||
        dropFiles.length > 0 ||
        (isNarrow && mobileDrawerOpen)
      ) {
        return;
      }
      if (document.querySelector('[role="menu"]')) return;
      if (
        snapshot.status !== "mounted" ||
        paused ||
        activeRoute === "toolbox" ||
        !visitedIds.includes(activeRoute)
      ) {
        return;
      }
      setCloseJobDrawerSeqByWorkshop((prev) => ({
        ...prev,
        [activeRoute]: (prev[activeRoute] ?? 0) + 1,
      }));
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [
    activeRoute,
    dropFiles.length,
    forceUpgradeDialogOpen,
    isNarrow,
    mobileDrawerOpen,
    paused,
    showRemoteForm,
    snapshot.status,
    uninstallDialogOpen,
    upgradeDialogOpen,
    visitedIds,
  ]);

  const prevResolvedDarkRef = useRef<boolean | null>(null);

  // 持久化宿主外观与固定配置，并动态计算实心强调色按钮的高对比度前景/背景
  useEffect(() => {
    const root = document.documentElement;
    const prevDark = prevResolvedDarkRef.current;
    const themeChanged = prevDark !== null && prevDark !== theme.resolvedDark;
    prevResolvedDarkRef.current = theme.resolvedDark;
    let raf1 = 0;
    let raf2 = 0;
    if (themeChanged) {
      root.dataset.themeSwitching = "true";
    }
    const solid = computeAccentSolidTokens(theme.accentColor);
    root.dataset.theme = theme.resolvedDark ? "dark" : "light";
    root.classList.toggle("dark", theme.resolvedDark);
    root.style.setProperty("--demo-accent", theme.accentColor);
    root.style.setProperty("--demo-accent-solid-bg", solid.bg);
    root.style.setProperty("--demo-accent-solid-fg", solid.fg);
    root.style.accentColor = theme.accentColor;
    writeStoredJson(STORAGE_KEYS.theme, theme);

    if (themeChanged) {
      void root.offsetHeight;
      if (typeof requestAnimationFrame === "function") {
        raf1 = requestAnimationFrame(() => {
          raf2 = requestAnimationFrame(() => {
            delete root.dataset.themeSwitching;
          });
        });
      } else {
        delete root.dataset.themeSwitching;
      }
    }

    return () => {
      if (raf1 && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf1);
      if (raf2 && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf2);
      if (themeChanged) {
        delete root.dataset.themeSwitching;
      }
    };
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

  useEffect(() => {
    writeStoredJson(STORAGE_KEYS.paused, paused);
  }, [paused]);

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

  // 卸载、暂停或禁用节点后，若当前停留在失效工坊，自动切回百宝箱并清理失效接力引用
  useEffect(() => {
    if (activeRoute !== "toolbox" && !workshopMap.has(activeRoute)) {
      setActiveRoute("toolbox");
    }
    setVisitedIds((prev) => prev.filter((id) => workshopMap.has(id)));
    mountedReadyIdsRef.current.forEach((id) => {
      if (!workshopMap.has(id)) mountedReadyIdsRef.current.delete(id);
    });
  }, [activeRoute, workshopMap]);

  // 子组件 BoundlessWorkshopSurface 的 useEffect 先于父组件运行，已投递给就绪 iframe 的一次性接力立即释放
  useEffect(() => {
    if (!running || !pendingRelay) return;
    if (
      visitedIds.includes(pendingRelay.targetWorkshopId) &&
      mountedReadyIdsRef.current.has(pendingRelay.targetWorkshopId)
    ) {
      setPendingRelay(null);
    }
  }, [pendingRelay, running, visitedIds]);

  useEffect(() => {
    if (!running || !highlightEngineId) return;
    if (visitedIds.includes("engines") && mountedReadyIdsRef.current.has("engines")) {
      setHighlightEngineId(null);
    }
  }, [highlightEngineId, running, visitedIds]);

  const openRemoteDialogForEndpoint = useCallback(
    (targetEndpoint?: string) => {
      const snap = hostClient.getSnapshot();
      setRemoteError(null);
      setEndpointDraft(targetEndpoint || snap.endpoint || lastValidEndpoint);
      setTokenDraft(
        targetEndpoint && targetEndpoint !== snap.endpoint ? "" : (snap.sessionToken ?? ""),
      );
      dialogSessionIdRef.current += 1;
      remoteDialogOpenRef.current = true;
      setShowRemoteForm(true);
    },
    [hostClient, lastValidEndpoint],
  );

  const closeRemoteDialog = useCallback(() => {
    dialogSessionIdRef.current += 1;
    remoteDialogOpenRef.current = false;
    setRemoteError(null);
    setShowRemoteForm(false);
    setEndpointDraft(snapshot.endpoint || lastValidEndpoint);
    setTokenDraft("");
  }, [lastValidEndpoint, snapshot.endpoint]);

  const connectToEndpoint = useCallback(
    async (
      endpoint: string,
      token?: string,
      successMessage?: string,
      source: "dialog" | "bar" | "preset" = "bar",
    ) => {
      const target = endpoint.trim();
      if (!target) return;
      const reqDialogSessionId = source === "dialog" ? dialogSessionIdRef.current : -1;
      const beforeSnap = hostClient.getSnapshot();
      const prevEndpoint = beforeSnap.endpoint;
      const prevToken = (beforeSnap.sessionToken ?? "").trim();
      setBusyAction("connect");
      if (source === "dialog") setRemoteError(null);
      try {
        const res = await hostClient.connect({
          endpoint: target,
          sessionToken: token?.trim() || undefined,
          enabledWorkshopIds: persistedEnabledIdsRef.current,
        });
        const isCurrentDialog =
          source === "dialog" &&
          remoteDialogOpenRef.current &&
          dialogSessionIdRef.current === reqDialogSessionId;
        if (res.switchError) {
          const friendly = formatConnectionError(res.switchError, target);
          const isAuth = isAuthConnectionError(res.switchError);
          if (isCurrentDialog) {
            setRemoteError(friendly);
          } else {
            showToast(
              friendly,
              "error",
              isAuth ? 6000 : 4000,
              "mount-state",
              isAuth
                ? {
                    label: "填写令牌",
                    testId: "demo-toast-fill-token-btn",
                    onClick: () => openRemoteDialogForEndpoint(target),
                  }
                : undefined,
            );
          }
          return res;
        }
        if (res.status === "mounted") {
          const canonicalEndpoint = res.endpoint || target;
          const nextToken = (res.sessionToken ?? "").trim();
          setLastValidEndpoint(canonicalEndpoint);
          writeStoredJson(STORAGE_KEYS.lastEndpoint, canonicalEndpoint);
          if (
            prevEndpoint &&
            (prevEndpoint !== canonicalEndpoint || prevToken !== nextToken)
          ) {
            mountedReadyIdsRef.current.clear();
            setJobDrawerSeqByWorkshop({});
            setCloseJobDrawerSeqByWorkshop({});
            setActiveJobsByWorkshop({});
            setPendingRelay(null);
            setHighlightEngineId(null);
          }
          setPaused(false);
          if (source !== "dialog" || isCurrentDialog) {
            setEndpointDraft(canonicalEndpoint);
            setTokenDraft("");
            dialogSessionIdRef.current += 1;
            remoteDialogOpenRef.current = false;
            setShowRemoteForm(false);
            setRemoteError(null);
          }
          setUpdateStatus(null);
          showToast(successMessage ?? "无界扩展已挂载至百宝箱", "success", 3000, "mount-state");
        } else if (res.error) {
          const friendly = formatConnectionError(res.error, target);
          const isAuth = isAuthConnectionError(res.error);
          if (isCurrentDialog) {
            setRemoteError(friendly);
          } else if (source === "dialog") {
            showToast(
              friendly,
              "error",
              isAuth ? 6000 : 4000,
              "mount-state",
              isAuth
                ? {
                    label: "填写令牌",
                    testId: "demo-toast-fill-token-btn",
                    onClick: () => openRemoteDialogForEndpoint(target),
                  }
                : undefined,
            );
          }
        }
        return res;
      } finally {
        setBusyAction(null);
      }
    },
    [hostClient, openRemoteDialogForEndpoint, showToast],
  );

  const handleReconnect = useCallback(async () => {
    const target = snapshot.endpoint || lastValidEndpoint;
    const prevEndpoint = snapshot.endpoint;
    const res = await connectToEndpoint(
      target,
      snapshot.sessionToken,
      "已重新连接无界服务",
      "bar",
    );
    if (res?.status === "mounted" && !res.switchError && res.endpoint === prevEndpoint) {
      setReconnectSeq((n) => n + 1);
    }
  }, [connectToEndpoint, lastValidEndpoint, snapshot.endpoint, snapshot.sessionToken]);

  const handleRetryConnection = useCallback(() => {
    void connectToEndpoint(
      snapshot.endpoint || lastValidEndpoint,
      snapshot.sessionToken,
      "无界扩展已挂载至百宝箱",
      "bar",
    );
  }, [connectToEndpoint, lastValidEndpoint, snapshot.endpoint, snapshot.sessionToken]);

  const handleSwitchToLocal = useCallback(() => {
    setRemoteError(null);
    void connectToEndpoint(DEFAULT_LOCAL_ENDPOINT, undefined, "已切回本地引擎", "bar");
  }, [connectToEndpoint]);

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
      if (!snapshot.endpoint) {
        showToast("当前未连接无界服务，无法校验运行版本", "warning", 4000, "update-check");
        return;
      }
      const targetVersion = updateStatus?.latestVersion || "";
      setBusyAction("upgrade");
      try {
        const res = await hostClient.connect({
          endpoint: snapshot.endpoint,
          sessionToken: snapshot.sessionToken,
          enabledWorkshopIds: snapshot.enabledWorkshopIds,
        });
        if (res.switchError || res.status !== "mounted" || !res.manifest) {
          const reason = res.switchError || res.error || "连接失败";
          showToast(
            `重新校验版本失败：${formatConnectionError(reason, snapshot.endpoint)}`,
            "error",
            4500,
            "update-check",
          );
          return;
        }
        const actualVersion = res.manifest.version || currentVersion;
        if (targetVersion && compareSemver(actualVersion, targetVersion) < 0) {
          setUpdateStatus((prev) =>
            prev
              ? {
                  ...prev,
                  phase: "available",
                  hasUpdate: true,
                  currentVersion: actualVersion,
                  latestVersion: targetVersion,
                }
              : null,
          );
          showToast(
            `当前服务版本仍为 v${actualVersion}，参考壳不执行包体覆盖，请前往发行页下载最新扩展包`,
            "warning",
            6000,
            "update-check",
          );
          return;
        }
        setUpdateStatus({
          phase: "idle",
          hasUpdate: false,
          currentVersion: actualVersion,
        });
        showToast(`当前已是最新版本 v${actualVersion}`, "success", 3500, "update-check");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`重新校验版本失败：${msg}`, "error", 4000, "update-check");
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

  const handleCopyReleaseUrl = useCallback(
    async (url: string) => {
      try {
        await navigator.clipboard.writeText(url);
        showToast("已复制发行页链接", "success", 2500, "update-check");
      } catch {
        showToast("复制失败，请直接点击「前往发行页」", "warning", 3500, "update-check");
      }
    },
    [showToast],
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
    dialogSessionIdRef.current += 1;
    remoteDialogOpenRef.current = false;
    setShowRemoteForm(false);
    setVisitedIds([]);
    mountedReadyIdsRef.current.clear();
    setPendingRelay(null);
    setHighlightEngineId(null);
    setActiveJobsByWorkshop({});
    setJobDrawerSeqByWorkshop({});
    setCloseJobDrawerSeqByWorkshop({});
    setActiveRoute("toolbox");
    showToast("无界扩展已暂停", "info", 3000, "mount-state");
  }, [showToast]);

  const handleResume = useCallback(() => {
    setPaused(false);
    dialogSessionIdRef.current += 1;
    remoteDialogOpenRef.current = false;
    setShowRemoteForm(false);
    showToast("无界扩展已恢复", "success", 3000, "mount-state");
  }, [showToast]);

  const handleConfirmUninstall = useCallback(() => {
    setUninstallDialogOpen(false);
    dialogSessionIdRef.current += 1;
    remoteDialogOpenRef.current = false;
    setShowRemoteForm(false);
    hostClient.uninstall();
    setPaused(false);
    setVisitedIds([]);
    mountedReadyIdsRef.current.clear();
    setPendingRelay(null);
    setHighlightEngineId(null);
    setActiveJobsByWorkshop({});
    setJobDrawerSeqByWorkshop({});
    setCloseJobDrawerSeqByWorkshop({});
    setUpdateStatus(null);
    setActiveRoute("toolbox");
    showToast("已卸载无界扩展", "success", 3000, "mount-state");
  }, [hostClient, showToast]);

  const handleToggleWorkshopEnabled = useCallback(
    (id: string) => {
      const target = snapshot.manifest?.workshops.find((w) => w.id === id);
      const wasEnabled = snapshot.enabledWorkshopIds.includes(id);
      if (wasEnabled) {
        mountedReadyIdsRef.current.delete(id);
        setActiveJobsByWorkshop((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setJobDrawerSeqByWorkshop((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setCloseJobDrawerSeqByWorkshop((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setPendingRelay((cur) => (cur?.targetWorkshopId === id ? null : cur));
        if (id === "engines") setHighlightEngineId(null);
      }
      hostClient.toggleWorkshop(id);
      const nextEnabled = [...hostClient.getSnapshot().enabledWorkshopIds];
      persistedEnabledIdsRef.current = nextEnabled;
      writeStoredJson(STORAGE_KEYS.enabledWorkshopIds, nextEnabled);
      const name = target?.shortLabel || target?.label || id;
      showToast(wasEnabled ? `已停用「${name}」` : `已启用「${name}」`, "info", 3000, "toggle-ws");
    },
    [hostClient, showToast, snapshot.enabledWorkshopIds, snapshot.manifest],
  );

  const openWorkshop = useCallback(
    (id: string, opts?: { subTab?: string; highlightEngineId?: string }) => {
      if (!workshopMap.has(id)) {
        const targetManifest = snapshot.manifest?.workshops.find((w) => w.id === id);
        if (!nativeBackend && (targetManifest?.requiresNativeBackend || id === "engines" || id === "media")) {
          showToast("当前为纯 Web 模式，请先连接本地引擎后使用", "warning", 4000, "native-required");
        }
        return;
      }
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
    [nativeBackend, showToast, snapshot.manifest, workshopMap],
  );

  const handleOpenJobDrawerFromHeader = useCallback(() => {
    let targetWsId: string | null = null;
    if (
      activeRoute !== "toolbox" &&
      visitedIds.includes(activeRoute) &&
      workshopMap.has(activeRoute)
    ) {
      targetWsId = activeRoute;
    } else {
      targetWsId =
        visitedIds.find((id) => workshopMap.has(id) && (activeJobsByWorkshop[id] ?? 0) > 0) ??
        visitedIds.find((id) => workshopMap.has(id)) ??
        (workshopMap.has("engines") ? "engines" : null) ??
        activeWorkshops[0]?.id ??
        null;
    }
    if (!targetWsId) {
      showToast("请先启用任一工坊以查看后台任务队列", "info", 3000, "job-drawer");
      return;
    }
    const resolvedId = targetWsId;
    setVisitedIds((prev) => (prev.includes(resolvedId) ? prev : [...prev, resolvedId]));
    setActiveRoute(resolvedId);
    setJobDrawerSeqByWorkshop((prev) => ({
      ...prev,
      [resolvedId]: (prev[resolvedId] ?? 0) + 1,
    }));
  }, [activeJobsByWorkshop, activeRoute, activeWorkshops, showToast, visitedIds, workshopMap]);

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
          const rawUrl = String(p.url ?? "").trim();
          if (!rawUrl) return { ok: false };
          let parsed: URL;
          try {
            parsed = new URL(rawUrl);
          } catch {
            throw new Error("不支持的外部链接格式");
          }
          if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            throw new Error(`已拦截不安全的外部链接协议：${parsed.protocol}`);
          }
          window.open(parsed.toString(), "_blank", "noopener,noreferrer");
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

  const stageLargeFileToBackend = async (file: File, signal?: AbortSignal) => {
    const endpoint = snapshot.endpoint?.replace(/\/+$/, "");
    if (!endpoint) throw new Error("未连接本地引擎");
    const headers: Record<string, string> = {
      "Content-Type": file.type || "application/octet-stream",
      "X-File-Name": encodeURIComponent(file.name || "dropped-file.bin"),
    };
    if (snapshot.sessionToken) {
      headers["X-Boundless-Token"] = snapshot.sessionToken;
    }
    const controller = new AbortController();
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, STAGE_UPLOAD_TIMEOUT_MS);
    const onExternalAbort = () => controller.abort();
    if (signal?.aborted) {
      window.clearTimeout(timer);
      const abortErr = new Error("已取消暂存");
      abortErr.name = "AbortError";
      throw abortErr;
    }
    signal?.addEventListener("abort", onExternalAbort, { once: true });
    try {
      const resp = await fetch(
        `${endpoint}/api/stage-file?name=${encodeURIComponent(file.name || "dropped-file.bin")}`,
        { method: "POST", headers, body: file, signal: controller.signal },
      );
      const parsed = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        file?: {
          token?: string;
          path?: string;
          name?: string;
          ext?: string;
          sizeBytes?: number;
          mimeType?: string;
          streamUrl?: string;
          addedAt?: number;
        };
      } | null;
      if (!resp.ok || !parsed?.ok || !parsed.file) {
        throw new Error(parsed?.error || `暂存文件失败 (HTTP ${resp.status})`);
      }
      const f = parsed.file;
      return {
        token: f.token,
        path: f.path,
        name: f.name || file.name,
        ext: f.ext || (file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : ""),
        sizeBytes: f.sizeBytes ?? file.size,
        mimeType: f.mimeType || file.type || "application/octet-stream",
        streamUrl: f.streamUrl,
        addedAt: f.addedAt,
      };
    } catch (err) {
      if (timedOut) {
        throw new Error(`暂存「${file.name || "未命名文件"}」超时，请稍后重试`);
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", onExternalAbort);
    }
  };

  const canStreamStage = Boolean(
    nativeBackend && snapshot.manifest?.capabilities.fileStream && snapshot.endpoint,
  );

  const cancelStagingFiles = useCallback(() => {
    const controller = stageAbortRef.current;
    stageAbortRef.current = null;
    if (controller) {
      controller.abort();
    }
    stagingFilesRef.current = false;
    setStagingFiles(false);
    setDropFiles([]);
    showToast("已取消暂存", "info", 3000, "drop-relay");
  }, [showToast]);

  const relayDroppedFiles = async (targetWorkshopId: string, subTab?: string) => {
    if (stagingFilesRef.current || stagingFiles) return;
    const tooLargeForStage = dropFiles.find((f) => f.size > MAX_STAGE_UPLOAD_BYTES);
    if (tooLargeForStage && canStreamStage) {
      setDropFiles([]);
      showToast(
        `「${tooLargeForStage.name}」超过 512 MB 暂存上限，请直接前往工坊内选择本地文件`,
        "warning",
        5500,
        "drop-relay",
      );
      return;
    }

    const oversized = dropFiles.find((f) => f.size > MAX_MEMORY_RELAY_BYTES);
    if (oversized && !canStreamStage) {
      setDropFiles([]);
      showToast(
        `「${oversized.name}」超过 100 MB，当前模式不支持内存直传，请连接本地引擎或直接前往工坊内选择文件`,
        "warning",
        5500,
        "drop-relay",
      );
      return;
    }

    const needsStaging = canStreamStage && dropFiles.some((f) => f.size > MAX_MEMORY_RELAY_BYTES);
    const controller = needsStaging ? new AbortController() : null;
    if (needsStaging && controller) {
      stageAbortRef.current = controller;
      stagingFilesRef.current = true;
      setStagingFiles(true);
    }
    try {
      const relayed = await Promise.all(
        dropFiles.map(async (file) => {
          if (file.size > MAX_MEMORY_RELAY_BYTES && canStreamStage) {
            return stageLargeFileToBackend(file, controller?.signal);
          }
          return {
            name: file.name,
            ext: file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "",
            sizeBytes: file.size,
            mimeType: file.type || "application/octet-stream",
            bytes: await file.arrayBuffer(),
          };
        }),
      );
      if (controller?.signal.aborted) return;
      setDropFiles([]);
      setPendingRelay({
        id: `drop-${Date.now()}`,
        targetWorkshopId,
        subTab,
        files: relayed,
        sourceLabel: "拖拽投递",
      });
      openWorkshop(targetWorkshopId);
    } catch (err) {
      if (controller?.signal.aborted || isAbortError(err)) {
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`投递大文件失败：${msg}`, "error", 5000, "drop-relay");
    } finally {
      if (needsStaging && controller && stageAbortRef.current === controller) {
        stageAbortRef.current = null;
        stagingFilesRef.current = false;
        setStagingFiles(false);
      }
    }
  };

  const handleGlobalDrop = (dropped: File[]) => {
    if (dropped.length === 0) return;
    if (stagingFilesRef.current || stagingFiles) {
      showToast("正在暂存上一批文件，请稍候", "info", 3000, "drop-relay");
      return;
    }
    const limitBytes = canStreamStage ? MAX_STAGE_UPLOAD_BYTES : MAX_MEMORY_RELAY_BYTES;
    const limitLabel = canStreamStage ? "512 MB" : "100 MB";
    const allowed = dropped.filter((f) => f.size <= limitBytes);
    const skipped = dropped.filter((f) => f.size > limitBytes);
    if (allowed.length === 0) {
      const first = skipped[0] ?? dropped[0]!;
      const msg =
        skipped.length > 1
          ? `${skipped.length} 个文件均超过 ${limitLabel} 上限（如「${first.name}」），请直接前往工坊内选择本地文件`
          : canStreamStage
            ? `「${first.name}」超过 ${limitLabel} 暂存上限，请直接前往工坊内选择本地文件`
            : `「${first.name}」超过 ${limitLabel}，当前模式不支持内存直传，请连接本地引擎或直接前往工坊内选择文件`;
      showToast(msg, "warning", 5500, "drop-relay");
      return;
    }
    if (skipped.length > 0) {
      // 混合拖入时保留合法文件照常弹窗，仅跳过超限项并明确提示
      setDropFiles(allowed);
      showToast(
        `已跳过超过 ${limitLabel} 的文件：${skipped.map((f) => f.name).join("、")}`,
        "warning",
        5500,
        "drop-relay",
      );
      return;
    }
    setDropFiles(allowed);
  };

  const effectiveEndpoint = snapshot.endpoint || lastValidEndpoint;

  return (
    <div
      className="flex h-screen w-screen overflow-hidden"
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault();
        handleGlobalDrop(Array.from(e.dataTransfer.files));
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
          className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3"
          style={{ backgroundColor: "var(--demo-surface)", borderColor: "var(--demo-border)" }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() =>
                isNarrow ? setMobileDrawerOpen((v) => !v) : setSidebarCollapsed((v) => !v)
              }
              className="demo-hover-btn inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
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
            <span
              className="truncate text-[12px] font-semibold"
              title={activeRoute === "toolbox" ? "百宝箱" : (workshopMap.get(activeRoute)?.label ?? "百宝箱")}
            >
              {activeRoute === "toolbox" ? "百宝箱" : (workshopMap.get(activeRoute)?.label ?? "百宝箱")}
            </span>
            {totalActiveJobs > 0 ? (
              <button
                type="button"
                data-testid="demo-active-jobs-badge"
                onClick={handleOpenJobDrawerFromHeader}
                title={`查看 ${totalActiveJobs} 个运行中的后台任务`}
                aria-label={`查看 ${totalActiveJobs} 个运行中的后台任务`}
                className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[11px] font-semibold transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: "var(--demo-info-bg)",
                  color: "var(--demo-accent-text)",
                }}
              >
                <Activity size={11} className="shrink-0" />
                <span>运行中 {totalActiveJobs}</span>
              </button>
            ) : running && nativeBackend && activeWorkshops.length > 0 ? (
              <button
                type="button"
                data-testid="demo-job-drawer-btn"
                onClick={handleOpenJobDrawerFromHeader}
                title="打开后台任务队列"
                aria-label="打开后台任务队列"
                className="demo-hover-btn inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-medium"
                style={{
                  borderColor: "var(--demo-border)",
                  backgroundColor: "var(--demo-surface-subtle)",
                  color: "var(--demo-muted)",
                }}
              >
                <Activity size={11} className="shrink-0" />
                <span>队列</span>
              </button>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="flex shrink-0 items-center gap-0.5 px-1">
              {ACCENT_PRESETS.map((hex) => {
                const selected = theme.accentColor.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`切换主题色 ${hex}`}
                    onClick={() => setTheme((t) => ({ ...t, accentColor: hex }))}
                    className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-transparent transition-transform hover:scale-110"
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
              className="demo-hover-btn inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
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
              endpointDraft={effectiveEndpoint}
              hideErrorBanner={showRemoteForm}
              pinnedIds={pinnedIds}
              onOpenRemoteDialog={() => openRemoteDialogForEndpoint()}
              onPrimaryConnect={() => {
                const token =
                  snapshot.endpoint === effectiveEndpoint ? snapshot.sessionToken : undefined;
                void connectToEndpoint(effectiveEndpoint, token, undefined, "bar");
              }}
              onConnectPreset={(ep) => {
                void connectToEndpoint(ep, undefined, undefined, "preset");
              }}
              onCheckUpdate={() => void handleCheckUpdate()}
              onOpenUpgradeDialog={() => setUpgradeDialogOpen(true)}
              onPause={handlePause}
              onResume={handleResume}
              onReconnect={() => void handleReconnect()}
              onRetryConnection={handleRetryConnection}
              onSwitchToLocal={handleSwitchToLocal}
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
                    hostCapabilities={{
                      nativeDialogs: true,
                      commandPalette: true,
                      fileTray: false,
                      settingsRoute: false,
                      hostToast: true,
                    }}
                    pendingRelay={pendingRelay?.targetWorkshopId === wsId ? pendingRelay : null}
                    highlightEngineId={wsId === "engines" ? highlightEngineId : null}
                    openJobDrawerSeq={jobDrawerSeqByWorkshop[wsId] ?? 0}
                    closeJobDrawerSeq={closeJobDrawerSeqByWorkshop[wsId] ?? 0}
                    reconnectSeq={reconnectSeq}
                    callbacks={{
                      onReady: (readyId) => {
                        mountedReadyIdsRef.current.add(readyId);
                        setPendingRelay((cur) => (cur?.targetWorkshopId === readyId ? null : cur));
                        if (readyId === "engines") {
                          setHighlightEngineId(null);
                        }
                      },
                      onNavigateWorkshop: (target, opts) => openWorkshop(target, opts),
                      onRelayFiles: (payload) => {
                        setPendingRelay({ ...payload, id: `relay-${Date.now()}` });
                        openWorkshop(payload.targetWorkshopId);
                      },
                      onToast: (msg, tone) => showToast(msg, tone ?? "info", 3000, "workshop-notice"),
                      onOpenCommandPalette: () => setActiveRoute("toolbox"),
                      onOpenSettings: () =>
                        showToast(
                          "参考壳可在顶部外观控件切换明暗主题与强调色，无独立设置页",
                          "info",
                          3500,
                          "workshop-notice",
                        ),
                      onJobStatus: (count) => {
                        const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
                        const activeRouteNow = activeRouteRef.current;
                        setActiveJobsByWorkshop((prev) => {
                          if (wsId === activeRouteNow) {
                            if (safeCount > 0) return { [wsId]: safeCount };
                            return Object.keys(prev).length === 0 ? prev : {};
                          }
                          if (activeRouteNow === "toolbox") {
                            if (safeCount === 0) {
                              if (!(wsId in prev)) return prev;
                              const next = { ...prev };
                              delete next[wsId];
                              return next;
                            }
                            return prev[wsId] === safeCount ? prev : { [wsId]: safeCount };
                          }
                          if (safeCount === 0 && (prev[wsId] ?? 0) > 0) {
                            const next = { ...prev };
                            delete next[wsId];
                            return next;
                          }
                          return prev;
                        });
                      },
                      onHostRequest: handleHostRequest,
                    }}
                  />
                </div>
              );
            })}
        </main>
      </div>

      {/* 全局文件拖拽投递弹窗 */}
      <DemoModalFrame
        open={dropFiles.length > 0}
        width={440}
        testId="demo-drop-relay-dialog"
        ariaLabel={`投递 ${dropFiles.length} 个文件至无界工坊`}
        clickMaskDismiss={!stagingFiles}
        onClose={() => {
          if (stagingFilesRef.current) cancelStagingFiles();
          else setDropFiles([]);
        }}
        header={
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-bold">
                {stagingFiles ? "正在暂存文件..." : `投递 ${dropFiles.length} 个文件至无界工坊`}
              </div>
              <div className="mt-0.5 truncate text-[11px]" style={{ color: "var(--demo-tertiary)" }}>
                {dropFiles.map((f) => f.name).join("、")}
              </div>
            </div>
            <button
              type="button"
              aria-label={stagingFiles ? "取消上传并关闭" : "关闭投递弹窗"}
              onClick={() => {
                if (stagingFilesRef.current) cancelStagingFiles();
                else setDropFiles([]);
              }}
              className="demo-hover-btn inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px]"
              style={{ color: "var(--demo-muted)" }}
            >
              <X size={15} />
            </button>
          </div>
        }
        footer={
          <div className="flex items-center justify-end gap-2">
            {stagingFiles ? (
              <button
                type="button"
                data-testid="demo-cancel-stage-btn"
                onClick={cancelStagingFiles}
                className="demo-hover-btn box-border inline-flex h-8 cursor-pointer items-center justify-center rounded-[8px] border px-3.5 text-[12px] font-medium"
                style={{
                  borderColor: "var(--demo-danger-fg)",
                  backgroundColor: "var(--demo-surface)",
                  color: "var(--demo-danger-fg)",
                }}
              >
                取消上传
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setDropFiles([])}
                className="demo-hover-btn box-border inline-flex h-8 cursor-pointer items-center justify-center rounded-[8px] border px-3.5 text-[12px] font-medium"
                style={{
                  borderColor: "var(--demo-border)",
                  backgroundColor: "var(--demo-surface)",
                  color: "var(--demo-text)",
                }}
              >
                取消
              </button>
            )}
            {isMounted && paused && (
              <button
                type="button"
                data-testid="demo-drop-resume-btn"
                onClick={handleResume}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] px-3.5 text-[12px] font-semibold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: "var(--demo-accent-solid-bg)",
                  color: "var(--demo-accent-solid-fg)",
                }}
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
                disabled={stagingFiles}
                onClick={() => void relayDroppedFiles(s.targetWorkshopId, s.subTab)}
                className="demo-hover-btn rounded-[10px] border p-3 text-left disabled:cursor-not-allowed disabled:opacity-55"
                style={{ borderColor: "var(--demo-border)" }}
              >
                <div className="text-[12px] font-semibold">
                  {stagingFiles ? "正在暂存文件..." : s.title}
                </div>
                <div className="mt-0.5 text-[11px]" style={{ color: "var(--demo-muted)" }}>
                  {s.subtitle}
                </div>
              </button>
            ))
          )}
        </div>
      </DemoModalFrame>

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
        onClose={closeRemoteDialog}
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
        onCopyReleaseUrl={(url) => void handleCopyReleaseUrl(url)}
      />

      <DemoConfirmDialog
        open={forceUpgradeDialogOpen}
        testId="demo-force-upgrade-dialog"
        title="无界扩展有运行中的后台任务"
        description="检测到无界扩展正在执行后台任务。重新连接校验可能影响当前视图状态，确认继续吗？"
        confirmLabel="确认重新校验"
        cancelLabel="暂不校验"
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
