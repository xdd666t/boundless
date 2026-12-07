import React, { useMemo, useState } from "react";
import { pinyin } from "pinyin-pro";
import { Globe, HardDrive, Pin, PinOff, Play, Search, X } from "lucide-react";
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
  readonly showRemoteForm: boolean;
  readonly endpointDraft: string;
  readonly tokenDraft: string;
  readonly pinnedIds: readonly string[];
  readonly onToggleRemoteForm: (show: boolean) => void;
  readonly onEndpointDraftChange: (v: string) => void;
  readonly onTokenDraftChange: (v: string) => void;
  readonly onPrimaryConnect: () => void;
  readonly onConnectPreset: (endpoint: string) => void;
  readonly onConnectCustom: () => void;
  readonly onCheckUpdate: () => void;
  readonly onOpenUpgradeDialog: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onReconnect: () => void;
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
  showRemoteForm,
  endpointDraft,
  tokenDraft,
  pinnedIds,
  onToggleRemoteForm,
  onEndpointDraftChange,
  onTokenDraftChange,
  onPrimaryConnect,
  onConnectPreset,
  onConnectCustom,
  onCheckUpdate,
  onOpenUpgradeDialog,
  onPause,
  onResume,
  onReconnect,
  onRequestUninstall,
  onToggleWorkshopEnabled,
  onTogglePin,
  onOpenWorkshop,
}) => {
  const [query, setQuery] = useState("");
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const isMounted = snapshot.status === "mounted" && snapshot.manifest !== null;
  const running = isMounted && !paused;

  const visibleWorkshops = useMemo(() => {
    const clean = query.trim().toLowerCase();
    return snapshot.activeWorkshops.filter((w) => matchesSearch(w, clean));
  }, [snapshot.activeWorkshops, query]);

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto px-6 py-5">
      {/* 百宝箱标题与搜索 */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold tracking-tight">百宝箱</h1>
          <p className="mt-0.5 text-[12px]" style={{ color: "var(--demo-muted)" }}>
            100% 通过 @boundless/fusion 运行期动态发现与融合，支持固定到侧边栏、热切换与一键卸载
          </p>
        </div>

        <div
          className="flex h-9 w-[240px] items-center gap-2 rounded-[10px] border px-3"
          style={{
            backgroundColor: "var(--demo-surface)",
            borderColor: "var(--demo-border)",
          }}
        >
          <Search size={14} style={{ color: "var(--demo-tertiary)" }} />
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
      </div>

      {/* 精简版无界扩展控制条 */}
      <div className="mb-4">
        <DemoBoundlessBar
          snapshot={snapshot}
          paused={paused}
          busyAction={busyAction}
          update={update}
          showRemoteForm={showRemoteForm}
          endpointDraft={endpointDraft}
          tokenDraft={tokenDraft}
          onToggleRemoteForm={onToggleRemoteForm}
          onEndpointDraftChange={onEndpointDraftChange}
          onTokenDraftChange={onTokenDraftChange}
          onPrimaryConnect={onPrimaryConnect}
          onConnectPreset={onConnectPreset}
          onConnectCustom={onConnectCustom}
          onToggleWorkshopEnabled={onToggleWorkshopEnabled}
          onCheckUpdate={onCheckUpdate}
          onOpenUpgradeDialog={onOpenUpgradeDialog}
          onPause={onPause}
          onResume={onResume}
          onReconnect={onReconnect}
          onRequestUninstall={onRequestUninstall}
        />
      </div>

      {/* 工坊节点网格 */}
      {!isMounted ? (
        <div
          data-testid="demo-toolbox-empty"
          className="flex flex-1 flex-col items-center justify-center rounded-[14px] border border-dashed px-6 py-16 text-center"
          style={{ borderColor: "var(--demo-border)", color: "var(--demo-muted)" }}
        >
          <span
            className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-[12px]"
            style={{
              backgroundColor: "color-mix(in srgb, var(--demo-accent) 12%, transparent)",
              color: "var(--demo-accent)",
            }}
          >
            <BoundlessInfinityIcon size={22} />
          </span>
          <div className="text-[14px] font-semibold" style={{ color: "var(--demo-text)" }}>
            当前未挂载无界扩展
          </div>
          <div className="mt-1 max-w-md text-[12px]" style={{ color: "var(--demo-muted)" }}>
            点击上方「挂载」一键接入本地无界引擎，或从下方快速选择连接预设
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => onConnectPreset(DEFAULT_LOCAL_ENDPOINT)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-semibold text-white transition-opacity hover:opacity-90"
              style={{ backgroundColor: "var(--demo-accent)" }}
            >
              <HardDrive size={13} />
              <span>连接本地 boundlessd (:18280)</span>
            </button>
            <button
              type="button"
              onClick={() => onConnectPreset(DEFAULT_WEB_DEV_ENDPOINT)}
              className="demo-hover-btn inline-flex h-8 items-center gap-1.5 rounded-[8px] border px-3 text-[12px] font-medium"
              style={{
                borderColor: "var(--demo-border)",
                backgroundColor: "var(--demo-surface)",
                color: "var(--demo-text)",
              }}
            >
              <Globe size={13} />
              <span>纯 Web 开发态 (:5190)</span>
            </button>
          </div>
        </div>
      ) : !running ? (
        <div
          data-testid="demo-toolbox-paused"
          className="flex flex-1 flex-col items-center justify-center rounded-[14px] border border-dashed px-6 py-16 text-center"
          style={{ borderColor: "var(--demo-border)", color: "var(--demo-muted)" }}
        >
          <div className="text-[14px] font-semibold" style={{ color: "var(--demo-text)" }}>
            无界扩展已暂停
          </div>
          <div className="mt-1 text-[12px]">
            已保留侧栏固定与工坊勾选配置，点击「启动」即可立即恢复使用
          </div>
          <button
            type="button"
            onClick={onResume}
            className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3.5 text-[12px] font-semibold text-white transition-opacity hover:opacity-90"
            style={{ backgroundColor: "var(--demo-accent)" }}
          >
            <Play size={12} />
            <span>启动无界扩展</span>
          </button>
        </div>
      ) : visibleWorkshops.length === 0 ? (
        <div
          className="flex h-40 items-center justify-center text-[12px]"
          style={{ color: "var(--demo-muted)" }}
        >
          {query.trim()
            ? "未找到匹配的工坊节点"
            : "当前未勾选任何工坊节点，请在上方「⋯」管理菜单中启用"}
        </div>
      ) : (
        <div
          data-testid="demo-toolbox-grid"
          className="grid gap-3"
          style={{ gridTemplateColumns: "repeat(auto-fill, minmax(264px, 1fr))" }}
        >
          {visibleWorkshops.map((ws) => {
            const pinned = pinnedSet.has(ws.id);
            return (
              <div
                key={ws.id}
                data-testid={`demo-card-${ws.id}`}
                onClick={() => onOpenWorkshop(ws.id)}
                className="group flex cursor-pointer flex-col justify-between rounded-[12px] border p-4 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md"
                style={{
                  minHeight: 142,
                  backgroundColor: "var(--demo-surface)",
                  borderColor: "var(--demo-border)",
                }}
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <span
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]"
                      style={{
                        backgroundColor: "color-mix(in srgb, var(--demo-accent) 12%, transparent)",
                        color: "var(--demo-accent)",
                      }}
                    >
                      <BoundlessIcon iconKey={ws.iconKey} size={17} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold">{ws.label}</div>
                    </div>
                  </div>
                  <p
                    className="mt-2.5 line-clamp-2 text-[12px] leading-[1.55]"
                    style={{ color: "var(--demo-muted)" }}
                  >
                    {ws.description}
                  </p>
                </div>

                <div className="mt-3.5 flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-medium"
                    style={{ color: pinned ? "var(--demo-accent)" : "var(--demo-tertiary)" }}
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
                    className="inline-flex h-7 items-center gap-1 rounded-[7px] px-2.5 text-[11px] font-semibold transition-opacity hover:opacity-90"
                    style={
                      pinned
                        ? {
                            border: "1px solid var(--demo-border)",
                            color: "var(--demo-muted)",
                            backgroundColor: "transparent",
                          }
                        : {
                            backgroundColor: "var(--demo-accent)",
                            color: "#fff",
                          }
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
