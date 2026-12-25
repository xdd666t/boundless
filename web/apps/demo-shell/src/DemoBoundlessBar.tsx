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
  formatConnectionError,
  inferConnectionMode,
  isAuthConnectionError,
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
  readonly endpointDraft: string;
  readonly hideErrorBanner?: boolean;
  readonly onOpenRemoteDialog: () => void;
  readonly onPrimaryConnect: () => void;
  readonly onConnectPreset: (endpoint: string) => void;
  readonly onToggleWorkshopEnabled: (workshopId: string) => void;
  readonly onCheckUpdate: () => void;
  readonly onOpenUpgradeDialog: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onReconnect: () => void;
  readonly onRetryConnection: () => void;
  readonly onSwitchToLocal: () => void;
  readonly onRequestUninstall: () => void;
}

const MenuIconSlot: React.FC<{ readonly children?: React.ReactNode }> = ({ children }) => (
  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">{children}</span>
);

/**
 * 生产级「无界扩展」单行精简控制条：
 * - 未挂载态：主按钮一键挂载 + `⋯` 更多方式（本地引擎 / 纯 Web 开发态 / 自定义远程地址）
 * - 已挂载态：版本徽章 + 启用功能计数 + 升级/恢复入口 + `⋯` 管理菜单 + 卸载按钮
 */
export const DemoBoundlessBar: React.FC<DemoBoundlessBarProps> = ({
  snapshot,
  paused,
  busyAction,
  update,
  endpointDraft,
  hideErrorBanner = false,
  onOpenRemoteDialog,
  onPrimaryConnect,
  onConnectPreset,
  onToggleWorkshopEnabled,
  onCheckUpdate,
  onOpenUpgradeDialog,
  onPause,
  onResume,
  onReconnect,
  onRetryConnection,
  onSwitchToLocal,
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
      ? "var(--demo-accent-text)"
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
              color: "var(--demo-accent-text)",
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
              color: isUpgrading ? "var(--demo-accent-text)" : "var(--demo-tertiary)",
            }}
          >
            {liveProgressText
              ? liveProgressText
              : busyAction === "check-update"
                ? "正在检查更新..."
                : isMounted
                  ? `${snapshot.activeWorkshops.length}/${workshops.length} 个功能 · ${modeShortLabel(mode, nativeBackend)}`
                  : "视觉工坊 · 文档工坊 · 音视频转写 · 极客开发 · 引擎中心"}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!isMounted ? (
            <>
              <button
                type="button"
                data-testid="demo-connect-btn"
                disabled={isBusy}
                title={`连接 ${endpointDraft}`}
                onClick={onPrimaryConnect}
                className="inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                style={{
                  backgroundColor: "var(--demo-accent-solid-bg)",
                  color: "var(--demo-accent-solid-fg)",
                }}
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
                minWidth={204}
              >
                {(close) => (
                  <>
                    <DemoPopoverMenuItem
                      testId="demo-preset-local"
                      title={DEFAULT_LOCAL_ENDPOINT}
                      onClick={() => {
                        close();
                        onConnectPreset(DEFAULT_LOCAL_ENDPOINT);
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <MenuIconSlot>
                          <HardDrive size={12} style={{ color: "var(--demo-muted)" }} />
                        </MenuIconSlot>
                        <span>本地引擎</span>
                      </span>
                    </DemoPopoverMenuItem>
                    <DemoPopoverMenuItem
                      testId="demo-preset-web"
                      title={DEFAULT_WEB_DEV_ENDPOINT}
                      onClick={() => {
                        close();
                        onConnectPreset(DEFAULT_WEB_DEV_ENDPOINT);
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <MenuIconSlot>
                          <Globe size={12} style={{ color: "var(--demo-muted)" }} />
                        </MenuIconSlot>
                        <span>纯 Web 开发态</span>
                      </span>
                    </DemoPopoverMenuItem>
                    <DemoPopoverMenuSeparator />
                    <DemoPopoverMenuItem
                      testId="demo-toggle-remote-form"
                      onClick={() => {
                        close();
                        onOpenRemoteDialog();
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <MenuIconSlot>
                          <Globe size={12} style={{ color: "var(--demo-accent-text)" }} />
                        </MenuIconSlot>
                        <span>连接自定义地址</span>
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
                  className="inline-flex h-7 items-center gap-1 rounded-[7px] px-2.5 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                  style={{
                    backgroundColor: "var(--demo-accent-solid-bg)",
                    color: "var(--demo-accent-solid-fg)",
                  }}
                >
                  <ArrowDownToLine size={12} />
                  <span>发现 v{update.latestVersion}</span>
                </button>
              ) : null}

              {!running && !isUpgrading ? (
                <button
                  type="button"
                  data-testid="demo-resume-btn"
                  disabled={isBusy}
                  onClick={onResume}
                  className="inline-flex h-7 items-center gap-1 rounded-[7px] px-2.5 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                  style={{
                    backgroundColor: "var(--demo-accent-solid-bg)",
                    color: "var(--demo-accent-solid-fg)",
                  }}
                >
                  <Play size={11} />
                  <span>恢复</span>
                </button>
              ) : null}

              <DemoPopoverMenu
                trigger={
                  busyAction === "check-update" || isUpgrading ? (
                    <Loader2 size={13} className="animate-spin" style={{ color: "var(--demo-accent-text)" }} />
                  ) : (
                    <MoreHorizontal size={14} />
                  )
                }
                triggerAriaLabel="管理无界扩展"
                triggerTitle="管理启用的无界扩展功能、检查更新与服务"
                triggerTestId="demo-manage-menu-btn"
                disabled={isBusy}
                minWidth={208}
              >
                {(close) => (
                  <>
                    {workshops.length > 0 ? (
                      <>
                        <div
                          className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold"
                          style={{ color: "var(--demo-tertiary)" }}
                        >
                          启用功能
                        </div>
                        {workshops.map((ws) => {
                          const blockedInWeb = ws.requiresNativeBackend && !nativeBackend;
                          const checked = enabledSet.has(ws.id) && !blockedInWeb;
                          return (
                            <DemoPopoverMenuItem
                              key={ws.id}
                              testId={`demo-toggle-ws-${ws.id}`}
                              checked={checked}
                              disabled={blockedInWeb}
                              title={blockedInWeb ? "该工坊需要连接本地引擎" : ws.label}
                              onClick={() => onToggleWorkshopEnabled(ws.id)}
                            >
                              <span className="inline-flex min-w-0 items-center gap-2">
                                <MenuIconSlot>
                                  {checked ? (
                                    <Check size={12} style={{ color: "var(--demo-accent-text)" }} />
                                  ) : null}
                                </MenuIconSlot>
                                <span className="truncate">{ws.shortLabel || ws.label}</span>
                              </span>
                              {blockedInWeb ? (
                                <span
                                  className="shrink-0 text-[10px]"
                                  style={{ color: "var(--demo-tertiary)" }}
                                >
                                  需本地引擎
                                </span>
                              ) : null}
                            </DemoPopoverMenuItem>
                          );
                        })}
                        <DemoPopoverMenuSeparator />
                      </>
                    ) : null}
                    <DemoPopoverMenuItem
                      testId="demo-check-update-item"
                      onClick={() => {
                        close();
                        onCheckUpdate();
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <MenuIconSlot>
                          <ArrowDownToLine size={12} style={{ color: "var(--demo-muted)" }} />
                        </MenuIconSlot>
                        <span>检查更新</span>
                      </span>
                    </DemoPopoverMenuItem>
                    <DemoPopoverMenuItem
                      testId="demo-switch-endpoint-item"
                      onClick={() => {
                        close();
                        onOpenRemoteDialog();
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <MenuIconSlot>
                          <Globe size={12} style={{ color: "var(--demo-muted)" }} />
                        </MenuIconSlot>
                        <span>连接自定义地址</span>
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
                          <MenuIconSlot>
                            <Square size={11} style={{ color: "var(--demo-muted)" }} />
                          </MenuIconSlot>
                          <span>暂停服务</span>
                        </span>
                      </DemoPopoverMenuItem>
                    ) : (
                      <DemoPopoverMenuItem
                        testId="demo-resume-item"
                        onClick={() => {
                          close();
                          onResume();
                        }}
                      >
                        <span className="inline-flex items-center gap-2">
                          <MenuIconSlot>
                            <Play size={11} style={{ color: "var(--demo-muted)" }} />
                          </MenuIconSlot>
                          <span>恢复服务</span>
                        </span>
                      </DemoPopoverMenuItem>
                    )}
                    <DemoPopoverMenuItem
                      testId="demo-reconnect-item"
                      onClick={() => {
                        close();
                        onReconnect();
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <MenuIconSlot>
                          <RefreshCw size={12} style={{ color: "var(--demo-muted)" }} />
                        </MenuIconSlot>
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

      {snapshot.error && !isMounted && !hideErrorBanner ? (() => {
        const currentTarget = (snapshot.endpoint || endpointDraft).trim();
        const formattedError = formatConnectionError(snapshot.error, currentTarget);
        const isAuthError = isAuthConnectionError(snapshot.error);
        const normalizedTarget = currentTarget.replace(/\/+$/, "").toLowerCase();
        const canSwitchToLocal = normalizedTarget !== DEFAULT_LOCAL_ENDPOINT.toLowerCase();

        return (
          <div
            data-testid="demo-connection-error"
            className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-[11px]"
            style={{
              backgroundColor: "var(--demo-danger-bg)",
              color: "var(--demo-danger-fg)",
            }}
          >
            <span
              title={formattedError}
              className="min-w-[160px] flex-1 break-words leading-[1.45]"
            >
              {formattedError}
            </span>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {isAuthError ? (
                <button
                  type="button"
                  data-testid="demo-error-fill-token-btn"
                  disabled={isBusy}
                  onClick={onOpenRemoteDialog}
                  className="inline-flex h-6 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-[6px] px-2.5 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                  style={{
                    backgroundColor: "var(--demo-accent-solid-bg)",
                    color: "var(--demo-accent-solid-fg)",
                  }}
                >
                  填写令牌
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="demo-error-retry-btn"
                  disabled={isBusy}
                  onClick={onRetryConnection}
                  className="demo-hover-btn inline-flex h-6 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-[6px] border px-2.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-55"
                  style={{
                    borderColor: "color-mix(in srgb, var(--demo-danger-fg) 35%, transparent)",
                    backgroundColor: "var(--demo-surface)",
                    color: "var(--demo-danger-fg)",
                  }}
                >
                  重试
                </button>
              )}
              {canSwitchToLocal ? (
                <button
                  type="button"
                  data-testid="demo-error-switch-local-btn"
                  disabled={isBusy}
                  onClick={onSwitchToLocal}
                  className="demo-hover-btn inline-flex h-6 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-[6px] border px-2.5 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-55"
                  style={{
                    borderColor: "var(--demo-border)",
                    backgroundColor: "var(--demo-surface)",
                    color: "var(--demo-text)",
                  }}
                >
                  切回本地引擎
                </button>
              ) : null}
            </div>
          </div>
        );
      })() : null}
    </section>
  );
};
