import React, { useMemo, useState } from "react";
import { pinyin } from "pinyin-pro";
import { Pin, PinOff, Plug, PlugZap, Search, Trash2, X } from "lucide-react";
import type { BoundlessHostSnapshot, BoundlessWorkshopManifest } from "@boundless/fusion";
import { BoundlessIcon } from "@boundless/fusion/react";

export interface DemoToolboxProps {
  readonly snapshot: BoundlessHostSnapshot;
  readonly endpointDraft: string;
  readonly tokenDraft: string;
  readonly pinnedIds: readonly string[];
  readonly onEndpointDraftChange: (v: string) => void;
  readonly onTokenDraftChange: (v: string) => void;
  readonly onConnect: () => void;
  readonly onConnectPreset: (endpoint: string) => void;
  readonly onUninstall: () => void;
  readonly onToggleWorkshopEnabled: (id: string) => void;
  readonly onTogglePin: (id: string) => void;
  readonly onOpenWorkshop: (id: string) => void;
}

function matchesSearch(ws: BoundlessWorkshopManifest, kw: string): boolean {
  if (!kw) return true;
  const pyFull = pinyin(ws.label, { toneType: "none", type: "array" }).join("");
  const pyFirst = pinyin(ws.label, { pattern: "first", toneType: "none", type: "array" }).join("");
  const hay = `${ws.label} ${ws.shortLabel} ${ws.description} ${ws.keywords.join(" ")} ${pyFull} ${pyFirst}`.toLowerCase();
  return hay.includes(kw);
}

export const DemoToolbox: React.FC<DemoToolboxProps> = ({
  snapshot,
  endpointDraft,
  tokenDraft,
  pinnedIds,
  onEndpointDraftChange,
  onTokenDraftChange,
  onConnect,
  onConnectPreset,
  onUninstall,
  onToggleWorkshopEnabled,
  onTogglePin,
  onOpenWorkshop,
}) => {
  const [query, setQuery] = useState("");
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const visibleWorkshops = useMemo(() => {
    const clean = query.trim().toLowerCase();
    return snapshot.activeWorkshops.filter((w) => matchesSearch(w, clean));
  }, [snapshot.activeWorkshops, query]);

  const isMounted = snapshot.status === "mounted" && snapshot.manifest !== null;

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto px-6 py-5">
      {/* 无界融合模块控制台 */}
      <section
        data-testid="demo-boundless-control"
        className="mb-5 rounded-2xl border p-4"
        style={{
          backgroundColor: "var(--demo-surface)",
          borderColor: "var(--demo-border)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: "var(--demo-accent)" }}
            >
              <PlugZap size={16} />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[14px] font-bold">无界融合模块 (Boundless)</h2>
                <span
                  data-testid="demo-boundless-status-badge"
                  className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: isMounted ? "var(--demo-success-bg)" : "var(--demo-surface-subtle)",
                    color: isMounted ? "var(--demo-success-fg)" : "var(--demo-muted)",
                  }}
                >
                  {isMounted
                    ? snapshot.manifest!.capabilities.nativeBackend
                      ? `已挂载 · 本地引擎 v${snapshot.manifest!.version}`
                      : `已挂载 · 纯 Web 模式 v${snapshot.manifest!.version}`
                    : snapshot.status === "connecting"
                      ? "连接发现中..."
                      : "未挂载"}
                </span>
              </div>
              <p className="text-[12px]" style={{ color: "var(--demo-muted)" }}>
                本壳不直接导入任何工坊源码，全部通过 @boundless/fusion 运行期动态发现、挂载与卸载
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onConnectPreset("http://127.0.0.1:18280")}
              className="rounded-lg border px-2.5 py-1 text-xs font-medium"
              style={{ borderColor: "var(--demo-border)" }}
            >
              连接本地 boundlessd (:18280)
            </button>
            <button
              type="button"
              onClick={() => onConnectPreset("http://localhost:5190")}
              className="rounded-lg border px-2.5 py-1 text-xs font-medium"
              style={{ borderColor: "var(--demo-border)" }}
            >
              纯 Web 开发态 (:5190)
            </button>
            {isMounted && (
              <button
                type="button"
                data-testid="demo-uninstall-btn"
                onClick={onUninstall}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-500/10"
              >
                <Trash2 size={13} />
                卸载无界模块
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={endpointDraft}
            onChange={(e) => onEndpointDraftChange(e.target.value)}
            placeholder="Boundless 端点 URL（如 http://127.0.0.1:18280）"
            className="h-8 min-w-[240px] flex-1 rounded-lg border bg-transparent px-3 text-xs outline-none"
            style={{ borderColor: "var(--demo-border)" }}
          />
          <input
            type="password"
            value={tokenDraft}
            onChange={(e) => onTokenDraftChange(e.target.value)}
            placeholder="可选会话 Token（无鉴权模式留空）"
            className="h-8 w-[200px] rounded-lg border bg-transparent px-3 text-xs outline-none"
            style={{ borderColor: "var(--demo-border)" }}
          />
          <button
            type="button"
            data-testid="demo-connect-btn"
            onClick={onConnect}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-white"
            style={{ backgroundColor: "var(--demo-accent)" }}
          >
            <Plug size={13} />
            {isMounted ? "重新连接" : "挂载无界"}
          </button>
        </div>

        {snapshot.error && (
          <div className="mt-2 rounded-lg bg-rose-500/10 px-3 py-1.5 text-xs text-rose-500">
            {snapshot.error}
          </div>
        )}

        {isMounted && snapshot.manifest && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t pt-3" style={{ borderColor: "var(--demo-border)" }}>
            <span className="mr-1 text-[11px]" style={{ color: "var(--demo-muted)" }}>
              按需挂载节点：
            </span>
            {snapshot.manifest.workshops.map((ws) => {
              const enabled = snapshot.enabledWorkshopIds.includes(ws.id);
              const blockedInWeb = ws.requiresNativeBackend && !snapshot.manifest!.capabilities.nativeBackend;
              return (
                <button
                  key={ws.id}
                  type="button"
                  disabled={blockedInWeb}
                  onClick={() => onToggleWorkshopEnabled(ws.id)}
                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-45"
                  style={{
                    borderColor: enabled && !blockedInWeb ? "var(--demo-accent)" : "var(--demo-border)",
                    backgroundColor: enabled && !blockedInWeb ? "rgba(37,99,235,0.12)" : "transparent",
                    color: enabled && !blockedInWeb ? "var(--demo-accent)" : "var(--demo-muted)",
                  }}
                >
                  <BoundlessIcon iconKey={ws.iconKey} size={12} />
                  <span>{ws.shortLabel}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 百宝箱标题与搜索 */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold tracking-tight">百宝箱</h1>
          <p className="text-xs" style={{ color: "var(--demo-muted)" }}>
            已融合挂载的无界工坊节点，可随时固定到侧边栏或直接打开
          </p>
        </div>
        <div
          className="flex h-9 w-[240px] items-center gap-2 rounded-xl border px-3"
          style={{ backgroundColor: "var(--demo-surface)", borderColor: "var(--demo-border)" }}
        >
          <Search size={14} style={{ color: "var(--demo-muted)" }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索工坊（支持拼音）"
            className="min-w-0 flex-1 bg-transparent text-xs outline-none"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")}>
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* 工坊节点网格 */}
      {!isMounted ? (
        <div
          data-testid="demo-toolbox-empty"
          className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed py-16 text-center"
          style={{ borderColor: "var(--demo-border)", color: "var(--demo-muted)" }}
        >
          <PlugZap size={28} className="mb-2 opacity-60" />
          <div className="text-sm font-medium">当前未挂载无界模块</div>
          <div className="mt-1 text-xs">在上方点击「挂载无界」即可将全部工坊融入百宝箱与侧边栏</div>
        </div>
      ) : visibleWorkshops.length === 0 ? (
        <div className="flex h-40 items-center justify-center text-xs" style={{ color: "var(--demo-muted)" }}>
          未找到匹配的工坊节点
        </div>
      ) : (
        <div
          data-testid="demo-toolbox-grid"
          className="grid gap-3"
          style={{ gridTemplateColumns: "repeat(auto-fill, minmax(268px, 1fr))" }}
        >
          {visibleWorkshops.map((ws) => {
            const pinned = pinnedSet.has(ws.id);
            return (
              <div
                key={ws.id}
                data-testid={`demo-card-${ws.id}`}
                onClick={() => onOpenWorkshop(ws.id)}
                className="flex cursor-pointer flex-col justify-between rounded-2xl border p-4 transition-all hover:shadow-md"
                style={{
                  minHeight: 148,
                  backgroundColor: "var(--demo-surface)",
                  borderColor: "var(--demo-border)",
                }}
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <span
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                      style={{ backgroundColor: "rgba(37,99,235,0.12)", color: "var(--demo-accent)" }}
                    >
                      <BoundlessIcon iconKey={ws.iconKey} size={17} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-semibold">{ws.label}</div>
                    </div>
                  </div>
                  <p className="mt-2.5 line-clamp-2 text-xs leading-5" style={{ color: "var(--demo-muted)" }}>
                    {ws.description}
                  </p>
                </div>

                <div className="mt-3.5 flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-medium"
                    style={{ color: pinned ? "var(--demo-accent)" : "var(--demo-muted)" }}
                  >
                    {pinned ? "已固定在侧栏" : "未固定"}
                  </span>
                  <button
                    type="button"
                    data-testid={`demo-pin-${ws.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onTogglePin(ws.id);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium"
                    style={
                      pinned
                        ? { border: "1px solid var(--demo-border)", color: "var(--demo-muted)" }
                        : { backgroundColor: "var(--demo-accent)", color: "#fff" }
                    }
                  >
                    {pinned ? <PinOff size={12} /> : <Pin size={12} />}
                    <span>{pinned ? "移除" : "添加到侧边栏"}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
