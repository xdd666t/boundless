import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Moon, PanelLeftClose, PanelLeftOpen, Sun } from "lucide-react";
import {
  BoundlessHostClient,
  matchBoundlessDroppedFiles,
  type BoundlessRelayPayload,
  type BoundlessThemeTokens,
} from "@boundless/fusion";
import { BoundlessWorkshopSurface, useBoundlessHost } from "@boundless/fusion/react";
import { DemoSidebar } from "./DemoSidebar";
import { DemoToolbox } from "./DemoToolbox";

const ACCENT_PRESETS = ["#2563EB", "#4F46E5", "#0D9488", "#7C3AED", "#E11D48", "#D97706"];

function readDefaultEndpoint(): string {
  if (typeof window === "undefined") return "http://127.0.0.1:18280";
  const sp = new URLSearchParams(window.location.search);
  return sp.get("endpoint") || "http://127.0.0.1:18280";
}

export const DemoShellApp: React.FC = () => {
  const hostClient = useMemo(() => new BoundlessHostClient(), []);
  const snapshot = useBoundlessHost(hostClient);

  const [endpointDraft, setEndpointDraft] = useState<string>(() => readDefaultEndpoint());
  const [tokenDraft, setTokenDraft] = useState<string>("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeRoute, setActiveRoute] = useState<string>("toolbox");
  const [visitedIds, setVisitedIds] = useState<string[]>([]);
  const [pinnedIds, setPinnedIds] = useState<string[]>(["vision", "doc"]);
  const [pendingRelay, setPendingRelay] = useState<BoundlessRelayPayload | null>(null);
  const [highlightEngineId, setHighlightEngineId] = useState<string | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);
  const [dropFiles, setDropFiles] = useState<File[]>([]);

  const [theme, setTheme] = useState<BoundlessThemeTokens>({
    themeMode: "light",
    resolvedDark: false,
    accentColor: "#2563EB",
    fontSize: 14,
    uiScale: 100,
  });

  // 自动尝试连接默认端点
  useEffect(() => {
    void hostClient.connect({ endpoint: endpointDraft });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostClient]);

  // 同步宿主根主题变量
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme.resolvedDark ? "dark" : "light";
    root.classList.toggle("dark", theme.resolvedDark);
    root.style.setProperty("--demo-accent", theme.accentColor);
  }, [theme]);

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
    setTimeout(() => setToastText((cur) => (cur === msg ? null : cur)), 2800);
  }, []);

  const workshopMap = useMemo(
    () => new Map(snapshot.activeWorkshops.map((w) => [w.id, w])),
    [snapshot.activeWorkshops],
  );

  // 卸载或禁用后，若当前停留在失效工坊，自动切回百宝箱
  useEffect(() => {
    if (activeRoute !== "toolbox" && !workshopMap.has(activeRoute)) {
      setActiveRoute("toolbox");
    }
    setVisitedIds((prev) => prev.filter((id) => workshopMap.has(id)));
  }, [activeRoute, workshopMap]);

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

  const pinnedWorkshops = useMemo(
    () => pinnedIds.map((id) => workshopMap.get(id)).filter((x): x is NonNullable<typeof x> => Boolean(x)),
    [pinnedIds, workshopMap],
  );

  const transientWorkshop =
    activeRoute !== "toolbox" && !pinnedIds.includes(activeRoute)
      ? (workshopMap.get(activeRoute) ?? null)
      : null;

  const dropSuggestions = useMemo(
    () =>
      dropFiles.length > 0
        ? matchBoundlessDroppedFiles(
            snapshot.activeWorkshops,
            dropFiles.map((f) => f.name),
            Boolean(snapshot.manifest?.capabilities.nativeBackend),
          )
        : [],
    [dropFiles, snapshot.activeWorkshops, snapshot.manifest],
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
      sourceLabel: "Demo 壳拖拽投递",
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
        activeRoute={activeRoute}
        pinnedWorkshops={pinnedWorkshops}
        transientWorkshop={transientWorkshop}
        onSelectRoute={(id) => (id === "toolbox" ? setActiveRoute("toolbox") : openWorkshop(id))}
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
          className="flex h-10 shrink-0 items-center justify-between border-b px-3"
          style={{ backgroundColor: "var(--demo-surface)", borderColor: "var(--demo-border)" }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              className="rounded-lg p-1.5 hover:bg-black/5"
              title="折叠/展开侧边栏"
            >
              {sidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            </button>
            <span className="text-xs font-semibold">
              {activeRoute === "toolbox" ? "百宝箱" : (workshopMap.get(activeRoute)?.label ?? "百宝箱")}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              {ACCENT_PRESETS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`切换主题色 ${hex}`}
                  onClick={() => setTheme((t) => ({ ...t, accentColor: hex }))}
                  className="h-4 w-4 rounded-full transition-transform hover:scale-110"
                  style={{
                    backgroundColor: hex,
                    outline: theme.accentColor === hex ? "2px solid var(--demo-text)" : "none",
                    outlineOffset: 1,
                  }}
                />
              ))}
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
              className="rounded-lg p-1.5 hover:bg-black/5"
              title="切换明暗主题"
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
              endpointDraft={endpointDraft}
              tokenDraft={tokenDraft}
              pinnedIds={pinnedIds}
              onEndpointDraftChange={setEndpointDraft}
              onTokenDraftChange={setTokenDraft}
              onConnect={() =>
                void hostClient.connect({
                  endpoint: endpointDraft,
                  sessionToken: tokenDraft || undefined,
                })
              }
              onConnectPreset={(ep) => {
                setEndpointDraft(ep);
                void hostClient.connect({ endpoint: ep, sessionToken: tokenDraft || undefined });
              }}
              onUninstall={() => {
                hostClient.uninstall();
                setVisitedIds([]);
                setActiveRoute("toolbox");
                showToast("已卸载无界模块，全部工坊节点已从侧边栏与百宝箱移除");
              }}
              onToggleWorkshopEnabled={(id) => hostClient.toggleWorkshop(id)}
              onTogglePin={(id) =>
                setPinnedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
              }
              onOpenWorkshop={(id) => openWorkshop(id)}
            />
          </div>

          {snapshot.status === "mounted" &&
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
                    nativeBackend={Boolean(snapshot.manifest?.capabilities.nativeBackend)}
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
                      onToast: (msg) => showToast(msg),
                      onOpenCommandPalette: () => setActiveRoute("toolbox"),
                    }}
                  />
                </div>
              );
            })}
        </main>
      </div>

      {/* 全局文件拖拽投递弹窗 */}
      {dropFiles.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setDropFiles([])}
        >
          <div
            className="w-full max-w-md rounded-2xl border p-4 shadow-xl"
            style={{ backgroundColor: "var(--demo-surface)", borderColor: "var(--demo-border)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-bold">投递 {dropFiles.length} 个文件至无界工坊</div>
            <div className="mt-3 flex flex-col gap-2">
              {dropSuggestions.length === 0 ? (
                <div className="text-xs" style={{ color: "var(--demo-muted)" }}>
                  暂无匹配的已挂载无界工坊（请先挂载无界模块）
                </div>
              ) : (
                dropSuggestions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => void relayDroppedFiles(s.targetWorkshopId, s.subTab)}
                    className="rounded-xl border p-3 text-left transition-colors hover:border-blue-500"
                    style={{ borderColor: "var(--demo-border)" }}
                  >
                    <div className="text-xs font-semibold">{s.title}</div>
                    <div className="mt-0.5 text-[11px]" style={{ color: "var(--demo-muted)" }}>
                      {s.subtitle}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {toastText && (
        <div className="fixed bottom-4 right-4 z-50 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
          {toastText}
        </div>
      )}
    </div>
  );
};
