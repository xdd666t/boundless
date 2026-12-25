import React, { useMemo, useState } from "react";
import { pinyin } from "pinyin-pro";
import { Globe, HardDrive, Pin, PinOff, Search, X } from "lucide-react";
import type { BoundlessHostSnapshot, BoundlessWorkshopManifest } from "@boundless/fusion";
import { BoundlessIcon } from "@boundless/fusion/react";
import { BoundlessInfinityIcon, DemoBoundlessBar } from "./DemoBoundlessBar";
import {
  DEFAULT_LOCAL_ENDPOINT,
  DEFAULT_WEB_DEV_ENDPOINT,
  type DemoUpdateStatus,
} from "./demoTypes";

export interface DemoToolboxProps {
  readonly snapshot: BoundlessHostSnapshot;
  readonly paused: boolean;
  readonly busyAction: string | null;
  readonly update: DemoUpdateStatus | null;
  readonly endpointDraft: string;
  readonly hideErrorBanner?: boolean;
  readonly pinnedIds: readonly string[];
  readonly onOpenRemoteDialog: () => void;
  readonly onPrimaryConnect: () => void;
  readonly onConnectPreset: (endpoint: string) => void;
  readonly onCheckUpdate: () => void;
  readonly onOpenUpgradeDialog: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onReconnect: () => void;
  readonly onRetryConnection: () => void;
  readonly onSwitchToLocal: () => void;
  readonly onRequestUninstall: () => void;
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
  paused,
  busyAction,
  update,
  endpointDraft,
  hideErrorBanner = false,
  pinnedIds,
  onOpenRemoteDialog,
  onPrimaryConnect,
  onConnectPreset,
  onCheckUpdate,
  onOpenUpgradeDialog,
  onPause,
  onResume,
  onReconnect,
  onRetryConnection,
  onSwitchToLocal,
  onRequestUninstall,
  onToggleWorkshopEnabled,
  onTogglePin,
  onOpenWorkshop,
}) => {
  const [query, setQuery] = useState("");
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const isMounted = snapshot.status === "mounted" && snapshot.manifest !== null;
  const running = isMounted && !paused;
  const nativeBackend = Boolean(snapshot.manifest?.capabilities.nativeBackend);
  const nativeOnlyCount = useMemo(
    () => (snapshot.manifest?.workshops ?? []).filter((w) => w.requiresNativeBackend).length,
    [snapshot.manifest],
  );

  const visibleWorkshops = useMemo(() => {
    const clean = query.trim().toLowerCase();
    return snapshot.activeWorkshops.filter((w) => matchesSearch(w, clean));
  }, [snapshot.activeWorkshops, query]);

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto px-6 py-5">
      {/* 百宝箱标题与搜索 */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 py-0.5">
        <div className="min-w-0">
          <h1 className="text-[20px] font-bold tracking-tight">百宝箱</h1>
          <p className="mt-0.5 text-[12px]" style={{ color: "var(--demo-muted)" }}>
            按需挂载本地工坊，可固定到侧栏或随时卸载
          </p>
        </div>

        {running ? (
          <div
            className="flex h-9 w-full items-center gap-2 rounded-[10px] border px-3 transition-shadow focus-within:border-[var(--demo-accent)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--demo-accent)_18%,transparent)] sm:w-[240px]"
            style={{
              backgroundColor: "var(--demo-surface)",
              borderColor: "var(--demo-border)",
            }}
          >
            <Search size={14} className="shrink-0" style={{ color: "var(--demo-tertiary)" }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索工坊（支持拼音）"
              className="min-w-0 flex-1 bg-transparent text-[12px] outline-none"
            />
            {query ? (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => setQuery("")}
                className="demo-hover-btn rounded p-0.5"
                style={{ color: "var(--demo-tertiary)" }}
              >
                <X size={12} />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 精简版无界扩展控制条 */}
      <div className="mb-4">
        <DemoBoundlessBar
          snapshot={snapshot}
          paused={paused}
          busyAction={busyAction}
          update={update}
          endpointDraft={endpointDraft}
          hideErrorBanner={hideErrorBanner}
          onOpenRemoteDialog={onOpenRemoteDialog}
          onPrimaryConnect={onPrimaryConnect}
          onConnectPreset={onConnectPreset}
          onToggleWorkshopEnabled={onToggleWorkshopEnabled}
          onCheckUpdate={onCheckUpdate}
          onOpenUpgradeDialog={onOpenUpgradeDialog}
          onPause={onPause}
          onResume={onResume}
          onReconnect={onReconnect}
          onRetryConnection={onRetryConnection}
          onSwitchToLocal={onSwitchToLocal}
          onRequestUninstall={onRequestUninstall}
        />
      </div>

      {/* 工坊节点网格 */}
      {!isMounted ? (
        <div
          data-testid="demo-toolbox-empty"
          className="flex flex-col items-center justify-center rounded-[14px] border border-dashed px-6 py-10 text-center"
          style={{ borderColor: "var(--demo-border)", color: "var(--demo-muted)" }}
        >
          <span
            className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-[12px]"
            style={{
              backgroundColor: "color-mix(in srgb, var(--demo-accent) 12%, transparent)",
              color: "var(--demo-accent-text)",
            }}
          >
            <BoundlessInfinityIcon size={20} />
          </span>
          <div className="text-[14px] font-semibold" style={{ color: "var(--demo-text)" }}>
            当前未挂载无界扩展
          </div>
          <div className="mt-1 max-w-md text-[12px]" style={{ color: "var(--demo-muted)" }}>
            点击上方「挂载」接入当前默认服务，也可切换其他方式
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {endpointDraft.toLowerCase().includes(":5190") ? (
              <button
                type="button"
                title={DEFAULT_LOCAL_ENDPOINT}
                onClick={() => onConnectPreset(DEFAULT_LOCAL_ENDPOINT)}
                className="demo-hover-btn inline-flex h-8 items-center gap-1.5 rounded-[8px] border px-3 text-[12px] font-medium"
                style={{
                  borderColor: "var(--demo-border)",
                  backgroundColor: "var(--demo-surface)",
                  color: "var(--demo-text)",
                }}
              >
                <HardDrive size={13} />
                <span>本地引擎</span>
              </button>
            ) : (
              <button
                type="button"
                title={DEFAULT_WEB_DEV_ENDPOINT}
                onClick={() => onConnectPreset(DEFAULT_WEB_DEV_ENDPOINT)}
                className="demo-hover-btn inline-flex h-8 items-center gap-1.5 rounded-[8px] border px-3 text-[12px] font-medium"
                style={{
                  borderColor: "var(--demo-border)",
                  backgroundColor: "var(--demo-surface)",
                  color: "var(--demo-text)",
                }}
              >
                <Globe size={13} />
                <span>纯 Web 开发态</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenRemoteDialog}
              className="demo-hover-btn inline-flex h-8 items-center gap-1.5 rounded-[8px] border px-3 text-[12px] font-medium"
              style={{
                borderColor: "var(--demo-border)",
                backgroundColor: "var(--demo-surface)",
                color: "var(--demo-text)",
              }}
            >
              <Globe size={13} />
              <span>连接自定义地址</span>
            </button>
          </div>
        </div>
      ) : !running ? (
        <div
          data-testid="demo-toolbox-paused"
          className="flex flex-col items-center justify-center rounded-[14px] border border-dashed px-6 py-10 text-center"
          style={{ borderColor: "var(--demo-border)", color: "var(--demo-muted)" }}
        >
          <div className="text-[14px] font-semibold" style={{ color: "var(--demo-text)" }}>
            无界扩展已暂停
          </div>
          <div className="mt-1 text-[12px]">
            已保留侧栏固定与功能勾选，点击上方「恢复」继续使用
          </div>
        </div>
      ) : visibleWorkshops.length === 0 ? (
        <div
          data-testid="demo-toolbox-no-match"
          className="flex flex-col items-center justify-center gap-2.5 rounded-[12px] border border-dashed px-6 py-8 text-center text-[12px]"
          style={{ borderColor: "var(--demo-border)", color: "var(--demo-muted)" }}
        >
          <span>
            {query.trim()
              ? `未找到匹配「${query.trim()}」的工坊节点`
              : "当前未勾选任何工坊节点，请在上方「⋯」管理菜单中启用"}
          </span>
          {query.trim() ? (
            <button
              type="button"
              data-testid="demo-clear-search-btn"
              onClick={() => setQuery("")}
              className="demo-hover-btn inline-flex h-7 items-center rounded-[7px] border px-3 text-[12px] font-medium"
              style={{
                borderColor: "var(--demo-border)",
                backgroundColor: "var(--demo-surface)",
                color: "var(--demo-text)",
              }}
            >
              清空搜索
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div
            data-testid="demo-toolbox-grid"
            className="grid gap-3"
            style={{ gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}
          >
            {visibleWorkshops.map((ws) => {
              const pinned = pinnedSet.has(ws.id);
              return (
                <div
                  key={ws.id}
                  className="group flex flex-col justify-between rounded-[12px] border p-4 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md"
                  style={{
                    minHeight: 140,
                    backgroundColor: "var(--demo-surface)",
                    borderColor: "var(--demo-border)",
                  }}
                >
                  <button
                    type="button"
                    data-testid={`demo-card-${ws.id}`}
                    onClick={() => onOpenWorkshop(ws.id)}
                    className="flex flex-1 cursor-pointer flex-col rounded-[8px] bg-transparent p-0 text-left text-inherit"
                  >
                    <div className="flex w-full items-center gap-2.5">
                      <span
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]"
                        style={{
                          backgroundColor: "color-mix(in srgb, var(--demo-accent) 12%, transparent)",
                          color: "var(--demo-accent-text)",
                        }}
                      >
                        <BoundlessIcon iconKey={ws.iconKey} size={17} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-semibold">{ws.label}</div>
                      </div>
                    </div>
                    <p
                      className="mt-2.5 line-clamp-2 min-h-[36px] text-[12px] leading-[1.5]"
                      title={ws.description}
                      style={{ color: "var(--demo-muted)" }}
                    >
                      {ws.description}
                    </p>
                  </button>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span
                      className="text-[11px] font-medium"
                      style={{ color: pinned ? "var(--demo-accent-text)" : "var(--demo-tertiary)" }}
                    >
                      {pinned ? "已固定" : "未固定"}
                    </span>
                    <button
                      type="button"
                      data-testid={`demo-pin-${ws.id}`}
                      onClick={() => onTogglePin(ws.id)}
                      className="demo-hover-btn inline-flex h-7 items-center gap-1 rounded-[7px] border px-2.5 text-[11px] font-medium"
                      style={
                        pinned
                          ? {
                              borderColor: "var(--demo-info-border)",
                              backgroundColor: "var(--demo-info-bg)",
                              color: "var(--demo-accent-text)",
                            }
                          : {
                              borderColor: "var(--demo-border)",
                              backgroundColor: "var(--demo-surface-subtle)",
                              color: "var(--demo-text)",
                            }
                      }
                    >
                      {pinned ? <PinOff size={12} /> : <Pin size={12} />}
                      <span>{pinned ? "取消固定" : "固定到侧栏"}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {!nativeBackend && nativeOnlyCount > 0 ? (
            <div
              data-testid="demo-web-mode-note"
              className="mt-3 flex flex-wrap items-center gap-2 px-1 text-[11px]"
              style={{ color: "var(--demo-tertiary)" }}
            >
              <span>另有 {nativeOnlyCount} 个本地能力工坊需连接本地引擎后启用</span>
              <button
                type="button"
                title={DEFAULT_LOCAL_ENDPOINT}
                onClick={() => onConnectPreset(DEFAULT_LOCAL_ENDPOINT)}
                className="font-semibold underline underline-offset-2 transition-opacity hover:opacity-80"
                style={{ color: "var(--demo-accent-text)" }}
              >
                连接本地引擎
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
};
