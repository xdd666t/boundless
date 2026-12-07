import React from "react";
import {
  ArrowDownToLine,
  Check,
  Download,
  Globe,
  HardDrive,
  Loader2,
  MoreHorizontal,
  Play,
  RefreshCw,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type { BoundlessHostSnapshot } from "@boundless/fusion";
import {
  DemoPopoverMenu,
  DemoPopoverMenuItem,
  DemoPopoverMenuSeparator,
} from "./DemoPopoverMenu";
import {
  buildCompactActionProgress,
  buildLiveUpgradeLabel,
  DEFAULT_LOCAL_ENDPOINT,
  DEFAULT_WEB_DEV_ENDPOINT,
  inferConnectionMode,
  modeShortLabel,
  type DemoUpdateStatus,
} from "./demoTypes";

export const BoundlessInfinityIcon: React.FC<{ readonly size?: number }> = ({ size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.133-8-12.739-8-4.585 0-4.585 8 0 8 5.606 0 7.644-8 12.74-8z" />
  </svg>
);

export interface DemoBoundlessBarProps {
  readonly snapshot: BoundlessHostSnapshot;
  readonly paused: boolean;
  readonly busyAction: string | null;
  readonly update: DemoUpdateStatus | null;
  readonly showRemoteForm: boolean;
  readonly endpointDraft: string;
  readonly tokenDraft: string;
  readonly onToggleRemoteForm: (show: boolean) => void;
  readonly onEndpointDraftChange: (value: string) => void;
  readonly onTokenDraftChange: (value: string) => void;
  readonly onPrimaryConnect: () => void;
  readonly onConnectPreset: (endpoint: string) => void;
  readonly onConnectCustom: () => void;
  readonly onToggleWorkshopEnabled: (workshopId: string) => void;
  readonly onCheckUpdate: () => void;
  readonly onOpenUpgradeDialog: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onReconnect: () => void;
  readonly onRequestUninstall: () => void;
}

/**
 * 生产级「无界扩展」单行精简控制条（参考 Easy Kit / 桌面壳真实落地方案）：
 * - 未挂载态：主按钮一键挂载 + `⋯` 更多方式（本地守护进程 / 纯 Web 开发态 / 自定义远程地址）
 * - 已挂载态：版本徽章 + 启用功能计数 + 升级入口 + `⋯` 管理菜单（按需勾选节点/检查更新/切端点/暂停/重连）+ 卸载按钮
 */
export const DemoBoundlessBar: React.FC<DemoBoundlessBarProps> = ({
  snapshot,
  paused,
  busyAction,
  update,
  showRemoteForm,
  endpointDraft,
  tokenDraft,
  onToggleRemoteForm,
  onEndpointDraftChange,
  onTokenDraftChange,
  onPrimaryConnect,
  onConnectPreset,
  onConnectCustom,
  onToggleWorkshopEnabled,
  onCheckUpdate,
  onOpenUpgradeDialog,
  onPause,
  onResume,
  onReconnect,
  onRequestUninstall,
}) => {
  const isMounted = snapshot.status === "mounted" && snapshot.manifest !== null;
  const isConnecting = snapshot.status === "connecting";
  const running = isMounted && !paused;
  const workshops = snapshot.manifest?.workshops ?? [];
  const nativeBackend = Boolean(snapshot.manifest?.capabilities.nativeBackend);
  const mode = inferConnectionMode(snapshot.endpoint, nativeBackend);
  const enabledSet = new Set(snapshot.enabledWorkshopIds);

  const isUpgrading =
    update?.phase === "downloading" ||
    update?.phase === "verifying" ||
    update?.phase === "applying";
  const hasActionableUpdate =
    isMounted && !isUpgrading && Boolean(update?.hasUpdate) && update?.phase === "available";
  const liveProgressText = isUpgrading ? buildLiveUpgradeLabel(update) : "";
  const isBusy = isConnecting || busyAction !== null || isUpgrading;

  const badgeBg = !isMounted
    ? isConnecting
      ? "var(--demo-info-bg)"
      : "var(--demo-surface-subtle)"
    : running
      ? "var(--demo-success-bg)"
      : "var(--demo-warning-bg)";
  const badgeColor = !isMounted
    ? isConnecting
      ? "var(--demo-accent)"
      : "var(--demo-muted)"
    : running
      ? "var(--demo-success-fg)"
      : "var(--demo-warning-fg)";
  const badgeText = !isMounted
    ? isConnecting
      ? "连接中..."
      : "未挂载"
    : running
      ? `v${snapshot.manifest!.version || "0.1.0"}`
      : "已暂停";

  const handleFormKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Enter" && endpointDraft.trim() && !isBusy) {
      event.preventDefault();
      onConnectCustom();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onToggleRemoteForm(false);
    }
  };

  return (
    <section
      data-testid="demo-boundless-control"
      className="rounded-[10px] border px-3 py-2"
      style={{
        backgroundColor: "var(--demo-surface)",
        borderColor: "var(--demo-border)",
      }}
    >
      <div className="flex h-7 items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px]"
            style={{
              backgroundColor: "color-mix(in srgb, var(--demo-accent) 12%, transparent)",
              color: "var(--demo-accent)",
            }}
          >
            <BoundlessInfinityIcon size={15} />
          </span>
          <span className="shrink-0 whitespace-nowrap text-[13px] font-semibold">
            无界扩展
          </span>
          <span
            data-testid="demo-boundless-status-badge"
            className="shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{ backgroundColor: badgeBg, color: badgeColor }}
          >
            {badgeText}
          </span>
          <span
            className="min-w-0 truncate text-[11px]"
            style={{
              color: isUpgrading ? "var(--demo-accent)" : "var(--demo-tertiary)",
            }}
          >
            {liveProgressText
              ? liveProgressText
              : isMounted
                ? `${snapshot.activeWorkshops.length}/${workshops.length} 个功能 · ${modeShortLabel(mode, nativeBackend)}`
                : "视觉 · Office · 音视频 · 极客 · 引擎中心，按需挂载与卸载"}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!isMounted ? (
            <>
              <button
                type="button"
                data-testid="demo-connect-btn"
                disabled={isBusy}
                onClick={onPrimaryConnect}
                className="inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-[11px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                style={{ backgroundColor: "var(--demo-accent)" }}
              >
                {isConnecting || busyAction === "connect" ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Download size={12} />
                )}
                <span>
                  {isConnecting || busyAction === "connect"
                    ? buildCompactActionProgress(update, "挂载中...")
                    : "挂载"}
                </span>
              </button>

              <DemoPopoverMenu
                trigger={<MoreHorizontal size={14} />}
                triggerAriaLabel="更多挂载方式"
                triggerTitle="更多挂载方式"
                triggerTestId="demo-install-options-btn"
                disabled={isBusy}
                minWidth={196}
              >
                {(close) => (
                  <>
                    <DemoPopoverMenuItem
                      testId="demo-preset-local"
                      onClick={() => {
                        close();
                        onConnectPreset(DEFAULT_LOCAL_ENDPOINT);
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <HardDrive size={12} style={{ color: "var(--demo-muted)" }} />
                        <span>连接本地 boundlessd (:18280)</span>
                      </span>
                    </DemoPopoverMenuItem>
                    <DemoPopoverMenuItem
                      testId="demo-preset-web"
                      onClick={() => {
                        close();
                        onConnectPreset(DEFAULT_WEB_DEV_ENDPOINT);
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Globe size={12} style={{ color: "var(--demo-muted)" }} />
                        <span>纯 Web 开发态 (:5190)</span>
                      </span>
                    </DemoPopoverMenuItem>
                    <DemoPopoverMenuSeparator />
                    <DemoPopoverMenuItem
                      testId="demo-toggle-remote-form"
                      onClick={() => {
                        close();
                        onToggleRemoteForm(!showRemoteForm);
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Globe size={12} style={{ color: "var(--demo-accent)" }} />
                        <span>自定义远程地址 / 令牌</span>
                      </span>
                    </DemoPopoverMenuItem>
                  </>
                )}
              </DemoPopoverMenu>
            </>
          ) : (
            <>
              {hasActionableUpdate && update?.latestVersion ? (
                <button
                  type="button"
                  data-testid="demo-upgrade-btn"
                  disabled={isBusy}
                  onClick={onOpenUpgradeDialog}
                  className="inline-flex h-7 items-center gap-1 rounded-[7px] px-2.5 text-[11px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                  style={{ backgroundColor: "var(--demo-accent)" }}
                >
                  <ArrowDownToLine size={12} />
                  <span>升级 v{update.latestVersion}</span>
                </button>
              ) : null}

              {!running && !isUpgrading ? (
                <button
                  type="button"
                  data-testid="demo-resume-btn"
                  disabled={isBusy}
                  onClick={onResume}
                  className="inline-flex h-7 items-center gap-1 rounded-[7px] px-2.5 text-[11px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                  style={{ backgroundColor: "var(--demo-accent)" }}
                >
                  <Play size={11} />
                  <span>启动</span>
                </button>
              ) : null}

              <DemoPopoverMenu
                trigger={
                  busyAction === "check-update" || isUpgrading ? (
                    <Loader2 size={13} className="animate-spin" style={{ color: "var(--demo-accent)" }} />
                  ) : (
                    <MoreHorizontal size={14} />
                  )
                }
                triggerAriaLabel="管理无界扩展"
                triggerTitle="管理启用的无界扩展功能、检查更新与服务"
                triggerTestId="demo-manage-menu-btn"
                disabled={isBusy}
                minWidth={186}
              >
                {(close) => (
                  <>
                    {workshops.map((ws) => {
                      const blockedInWeb = ws.requiresNativeBackend && !nativeBackend;
                      const checked = enabledSet.has(ws.id) && !blockedInWeb;
                      return (
                        <DemoPopoverMenuItem
                          key={ws.id}
                          testId={`demo-toggle-ws-${ws.id}`}
                          disabled={blockedInWeb}
                          title={blockedInWeb ? "该工坊需要连接本地 boundlessd 引擎" : ws.label}
                          onClick={() => onToggleWorkshopEnabled(ws.id)}
                        >
                          <span className="truncate">{ws.shortLabel || ws.label}</span>
                          {checked ? (
                            <Check size={12} style={{ color: "var(--demo-accent)" }} />
                          ) : blockedInWeb ? (
                            <span className="text-[10px]" style={{ color: "var(--demo-tertiary)" }}>
                              需本地引擎
                            </span>
                          ) : null}
                        </DemoPopoverMenuItem>
                      );
                    })}
                    {workshops.length > 0 ? <DemoPopoverMenuSeparator /> : null}
                    <DemoPopoverMenuItem
                      testId="demo-check-update-item"
                      onClick={() => {
                        close();
                        onCheckUpdate();
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <ArrowDownToLine size={12} style={{ color: "var(--demo-muted)" }} />
                        <span>检查更新</span>
                      </span>
                    </DemoPopoverMenuItem>
                    <DemoPopoverMenuItem
                      testId="demo-switch-endpoint-item"
                      onClick={() => {
                        close();
                        onToggleRemoteForm(!showRemoteForm);
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Globe size={12} style={{ color: "var(--demo-muted)" }} />
                        <span>切换端点 / 令牌</span>
                      </span>
                    </DemoPopoverMenuItem>
                    <DemoPopoverMenuSeparator />
                    {running ? (
                      <DemoPopoverMenuItem
                        testId="demo-pause-item"
                        onClick={() => {
                          close();
                          onPause();
                        }}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Square size={11} style={{ color: "var(--demo-muted)" }} />
                          <span>暂停服务</span>
                        </span>
                      </DemoPopoverMenuItem>
                    ) : null}
                    <DemoPopoverMenuItem
                      testId="demo-reconnect-item"
                      onClick={() => {
                        close();
                        onReconnect();
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <RefreshCw size={12} style={{ color: "var(--demo-muted)" }} />
                        <span>重连刷新</span>
                      </span>
                    </DemoPopoverMenuItem>
                  </>
                )}
              </DemoPopoverMenu>

              <button
                type="button"
                data-testid="demo-uninstall-btn"
                disabled={isBusy}
                onClick={onRequestUninstall}
                className="inline-flex h-7 items-center gap-1 rounded-[7px] px-2.5 text-[11px] font-semibold transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-55"
                style={{
                  backgroundColor: "var(--demo-danger-bg)",
                  color: "var(--demo-danger-fg)",
                }}
              >
                <Trash2 size={11} />
                <span>卸载</span>
              </button>
            </>
          )}
        </div>
      </div>

      {showRemoteForm ? (
        <div
          data-testid="demo-remote-form"
          className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-2"
          style={{ borderColor: "var(--demo-divider)" }}
          onKeyDown={handleFormKeyDown}
        >
          <input
            type="text"
            data-testid="demo-remote-url-input"
            value={endpointDraft}
            onChange={(e) => onEndpointDraftChange(e.target.value)}
            placeholder="http://127.0.0.1:18280"
            className="h-7 min-w-[200px] flex-1 rounded-[7px] border px-2 font-mono text-[11px] outline-none"
            style={{
              backgroundColor: "var(--demo-input-bg)",
              borderColor: "var(--demo-border)",
              color: "var(--demo-text)",
            }}
          />
          <input
            type="password"
            data-testid="demo-remote-token-input"
            value={tokenDraft}
            onChange={(e) => onTokenDraftChange(e.target.value)}
            placeholder="可选会话 Token"
            className="h-7 w-[156px] rounded-[7px] border px-2 font-mono text-[11px] outline-none"
            style={{
              backgroundColor: "var(--demo-input-bg)",
              borderColor: "var(--demo-border)",
              color: "var(--demo-text)",
            }}
          />
          <button
            type="button"
            data-testid="demo-remote-connect-btn"
            disabled={!endpointDraft.trim() || isBusy}
            onClick={onConnectCustom}
            className="h-7 rounded-[7px] px-2.5 text-[11px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ backgroundColor: "var(--demo-accent)" }}
          >
            连接
          </button>
          <button
            type="button"
            aria-label="关闭地址栏"
            onClick={() => onToggleRemoteForm(false)}
            className="demo-hover-btn inline-flex h-7 w-7 items-center justify-center rounded-[7px]"
            style={{ color: "var(--demo-tertiary)" }}
          >
            <X size={12} />
          </button>
        </div>
      ) : null}

      {snapshot.error && !isMounted ? (
        <div
          data-testid="demo-connection-error"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-[11px]"
          style={{
            backgroundColor: "var(--demo-danger-bg)",
            color: "var(--demo-danger-fg)",
          }}
        >
          <span className="min-w-0 flex-1 truncate">
            {/failed to fetch/i.test(snapshot.error)
              ? `无法连接 ${snapshot.endpoint || endpointDraft}（请先启动 boundlessd 或切换至纯 Web 开发态）`
              : snapshot.error}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onConnectPreset(DEFAULT_WEB_DEV_ENDPOINT)}
              className="font-semibold underline underline-offset-2 hover:opacity-80"
            >
              尝试纯 Web 开发态 (:5190)
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
};
