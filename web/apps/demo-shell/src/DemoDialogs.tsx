import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, Copy, ExternalLink, RefreshCw, ShieldCheck } from "lucide-react";
import {
  formatBytes,
  formatDateLabel,
  type DemoConnectionMode,
  type DemoUpdateStatus,
} from "./demoTypes";

// 模块级 LIFO 弹窗栈：动态同步 z-index，确保最顶层可见弹窗 === 栈顶 === Escape 首个关闭目标
const BASE_MODAL_Z = 1500;
const MODAL_Z_STEP = 10;
const modalStack: symbol[] = [];
const modalStackListeners = new Set<() => void>();

function notifyModalStack(): void {
  for (const listener of modalStackListeners) {
    listener();
  }
}

function subscribeModalStack(listener: () => void): () => void {
  modalStackListeners.add(listener);
  return () => {
    modalStackListeners.delete(listener);
  };
}

const MODAL_EXIT_MS = 130;

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true",
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export interface ModalFrameProps {
  readonly open?: boolean;
  readonly width: number;
  readonly testId?: string;
  readonly ariaLabel: string;
  readonly clickMaskDismiss?: boolean;
  readonly onSubmit?: React.FormEventHandler<HTMLFormElement>;
  readonly onClose: () => void;
  readonly header: React.ReactNode;
  readonly footer: React.ReactNode;
  readonly children: React.ReactNode;
}

export const DemoModalFrame: React.FC<ModalFrameProps> = ({
  open = true,
  width,
  testId,
  ariaLabel,
  clickMaskDismiss = false,
  onSubmit,
  onClose,
  header,
  footer,
  children,
}) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const instanceIdRef = useRef<symbol | null>(null);
  if (!instanceIdRef.current) {
    instanceIdRef.current = Symbol("demo-modal");
  }
  const instanceId = instanceIdRef.current;
  const lastActiveZIndexRef = useRef(BASE_MODAL_Z);
  const startedInsideRef = useRef(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rendered, setRendered] = useState(open);
  const [phase, setPhase] = useState<"open" | "closing">(open ? "open" : "closing");

  const stackIndex = useSyncExternalStore(
    subscribeModalStack,
    () => modalStack.indexOf(instanceId),
    () => -1,
  );
  if (stackIndex >= 0) {
    lastActiveZIndexRef.current = BASE_MODAL_Z + stackIndex * MODAL_Z_STEP;
  }
  const zIndex = stackIndex >= 0 ? BASE_MODAL_Z + stackIndex * MODAL_Z_STEP : lastActiveZIndexRef.current;

  const retainedRef = useRef({
    width,
    testId,
    ariaLabel,
    header,
    footer,
    children,
    hasForm: Boolean(onSubmit),
  });
  if (open) {
    retainedRef.current = {
      width,
      testId,
      ariaLabel,
      header,
      footer,
      children,
      hasForm: Boolean(onSubmit),
    };
  }

  useEffect(() => {
    if (open) {
      if (exitTimerRef.current !== null) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      setRendered(true);
      setPhase("open");
      return;
    }
    if (!rendered) return;
    if (prefersReducedMotion()) {
      setRendered(false);
      setPhase("open");
      return;
    }
    setPhase("closing");
    exitTimerRef.current = setTimeout(() => {
      exitTimerRef.current = null;
      setRendered(false);
      setPhase("open");
    }, MODAL_EXIT_MS);
  }, [open, rendered]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const existingIdx = modalStack.indexOf(instanceId);
    if (existingIdx >= 0) {
      modalStack.splice(existingIdx, 1);
    }
    modalStack.push(instanceId);
    notifyModalStack();
    const onKeyDown = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== instanceId) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab") {
        const panel = panelRef.current;
        if (!panel) return;
        const focusables = getFocusableElements(panel);
        if (focusables.length === 0) {
          event.preventDefault();
          panel.focus();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement;
        if (event.shiftKey) {
          if (!panel.contains(active) || active === first || active === panel) {
            event.preventDefault();
            last.focus();
          }
        } else if (!panel.contains(active) || active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const idx = modalStack.lastIndexOf(instanceId);
      if (idx >= 0) {
        modalStack.splice(idx, 1);
        notifyModalStack();
      }
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected && typeof prev.focus === "function") {
        prev.focus();
      }
    };
  }, [open, instanceId]);

  useEffect(() => {
    if (!open || !rendered) return;
    if (modalStack[modalStack.length - 1] !== instanceId) return;
    const panel = panelRef.current;
    if (!panel || panel.contains(document.activeElement)) return;
    const focusables = getFocusableElements(panel);
    if (focusables.length > 0) {
      focusables[0]!.focus();
    } else {
      panel.focus();
    }
  }, [open, rendered, instanceId]);

  if (!rendered) return null;

  const snap = retainedRef.current;
  const isClosing = !open || phase === "closing";

  const bodyAndFooter = (
    <>
      <div className="overflow-y-auto px-5 py-4">{snap.children}</div>
      <div
        className="border-t px-5 py-3"
        style={{
          borderColor: "var(--demo-divider)",
          backgroundColor: "var(--demo-surface-subtle)",
        }}
      >
        {snap.footer}
      </div>
    </>
  );

  return (
    <div
      data-testid={snap.testId ? `${snap.testId}-backdrop` : undefined}
      aria-hidden={isClosing ? true : undefined}
      className={`${
        isClosing ? "demo-fade-out pointer-events-none" : "demo-fade-in"
      } fixed inset-0 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]`}
      style={{ zIndex }}
      onMouseDown={() => {
        startedInsideRef.current = false;
      }}
      onClick={(e) => {
        const startedInside = startedInsideRef.current;
        startedInsideRef.current = false;
        if (!startedInside && e.target === e.currentTarget && clickMaskDismiss && !isClosing) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={snap.ariaLabel}
        data-testid={snap.testId}
        data-closing={isClosing ? "true" : undefined}
        onMouseDown={(e) => {
          startedInsideRef.current = true;
          e.stopPropagation();
        }}
        onClick={(e) => e.stopPropagation()}
        className={`${
          isClosing ? "demo-pop-out" : "demo-pop-in"
        } flex max-h-[85vh] w-full flex-col overflow-hidden rounded-[14px] border outline-none`}
        style={{
          maxWidth: snap.width,
          backgroundColor: "var(--demo-surface)",
          borderColor: "var(--demo-border)",
          boxShadow: "var(--demo-shadow)",
        }}
      >
        <div
          className="border-b px-5 py-4"
          style={{ borderColor: "var(--demo-divider)" }}
        >
          {snap.header}
        </div>
        {snap.hasForm ? (
          <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
            {bodyAndFooter}
          </form>
        ) : (
          bodyAndFooter
        )}
      </div>
    </div>
  );
};

export interface DemoRemoteEndpointDialogProps {
  readonly open: boolean;
  readonly endpointDraft: string;
  readonly tokenDraft: string;
  readonly error?: string | null;
  readonly busy: boolean;
  readonly onEndpointDraftChange: (value: string) => void;
  readonly onTokenDraftChange: (value: string) => void;
  readonly onClose: () => void;
  readonly onConnect: () => void;
}

export const DemoRemoteEndpointDialog: React.FC<DemoRemoteEndpointDialogProps> = ({
  open,
  endpointDraft,
  tokenDraft,
  error,
  busy,
  onEndpointDraftChange,
  onTokenDraftChange,
  onClose,
  onConnect,
}) => {
  const canConnect = endpointDraft.trim().length > 0 && !busy;

  return (
    <DemoModalFrame
      open={open}
      width={440}
      testId="demo-remote-form"
      ariaLabel="连接自定义地址与令牌"
      clickMaskDismiss={false}
      onSubmit={(e) => {
        e.preventDefault();
        if (canConnect) onConnect();
      }}
      onClose={onClose}
      header={
        <div>
          <div className="text-[15px] font-bold">连接自定义地址</div>
          <div className="mt-0.5 text-[11px]" style={{ color: "var(--demo-tertiary)" }}>
            填写无界服务地址及可选访问令牌
          </div>
        </div>
      }
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="demo-hover-btn box-border inline-flex h-8 items-center justify-center rounded-[8px] border px-3.5 text-[12px] font-medium"
            style={{
              borderColor: "var(--demo-border)",
              backgroundColor: "var(--demo-surface)",
              color: "var(--demo-text)",
            }}
          >
            取消
          </button>
          <button
            type="submit"
            data-testid="demo-remote-connect-btn"
            disabled={!canConnect}
            className="box-border inline-flex h-8 items-center justify-center rounded-[8px] border border-transparent px-3.5 text-[12px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              backgroundColor: "var(--demo-accent-solid-bg)",
              color: "var(--demo-accent-solid-fg)",
            }}
          >
            {busy ? "连接中..." : "连接"}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="demo-remote-url-field"
            className="text-[12px] font-semibold"
            style={{ color: "var(--demo-text)" }}
          >
            服务地址
          </label>
          <input
            id="demo-remote-url-field"
            type="text"
            autoFocus
            data-testid="demo-remote-url-input"
            value={endpointDraft}
            onChange={(e) => onEndpointDraftChange(e.target.value)}
            placeholder="http://127.0.0.1:18280"
            className="h-9 w-full rounded-[8px] border px-3 font-mono text-[12px] outline-none transition-shadow focus:border-[var(--demo-accent)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--demo-accent)_18%,transparent)]"
            style={{
              backgroundColor: "var(--demo-input-bg)",
              borderColor: "var(--demo-border)",
              color: "var(--demo-text)",
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="demo-remote-token-field"
            className="text-[12px] font-semibold"
            style={{ color: "var(--demo-text)" }}
          >
            访问令牌（可选）
          </label>
          <input
            id="demo-remote-token-field"
            type="password"
            autoComplete="current-password"
            data-testid="demo-remote-token-input"
            value={tokenDraft}
            onChange={(e) => onTokenDraftChange(e.target.value)}
            placeholder="若服务端启用鉴权，请填写访问令牌"
            className="h-9 w-full rounded-[8px] border px-3 font-mono text-[12px] outline-none transition-shadow focus:border-[var(--demo-accent)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--demo-accent)_18%,transparent)]"
            style={{
              backgroundColor: "var(--demo-input-bg)",
              borderColor: "var(--demo-border)",
              color: "var(--demo-text)",
            }}
          />
        </div>
        <div className="flex min-h-[40px] items-center" aria-live="polite">
          {error ? (
            <div
              data-testid="demo-remote-error"
              title={error}
              className="demo-fade-in w-full break-all rounded-[8px] px-3 py-2 text-[11px] leading-[1.45] [overflow-wrap:anywhere]"
              style={{
                backgroundColor: "var(--demo-danger-bg)",
                color: "var(--demo-danger-fg)",
              }}
            >
              {error}
            </div>
          ) : (
            <div
              className="px-0.5 text-[11px] leading-[1.35]"
              style={{ color: "var(--demo-tertiary)" }}
            >
              默认本地服务地址：http://127.0.0.1:18280
            </div>
          )}
        </div>
      </div>
    </DemoModalFrame>
  );
};

export interface DemoConfirmDialogProps {
  readonly open: boolean;
  readonly testId?: string;
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  readonly danger?: boolean;
  readonly clickMaskDismiss?: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

export const DemoConfirmDialog: React.FC<DemoConfirmDialogProps> = ({
  open,
  testId,
  title,
  description,
  confirmLabel,
  cancelLabel = "取消",
  danger = false,
  clickMaskDismiss = false,
  onCancel,
  onConfirm,
}) => {
  return (
    <DemoModalFrame
      open={open}
      width={420}
      testId={testId}
      ariaLabel={title}
      clickMaskDismiss={clickMaskDismiss}
      onClose={onCancel}
      header={<div className="text-[15px] font-bold">{title}</div>}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="demo-hover-btn box-border inline-flex h-8 items-center justify-center rounded-[8px] border px-3.5 text-[12px] font-medium"
            style={{
              borderColor: "var(--demo-border)",
              backgroundColor: "var(--demo-surface)",
              color: "var(--demo-text)",
            }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            data-testid={testId ? `${testId}-confirm` : undefined}
            onClick={onConfirm}
            className={
              danger
                ? "demo-danger-solid-btn box-border inline-flex h-8 items-center justify-center rounded-[8px] border border-transparent px-3.5 text-[12px] font-semibold"
                : "box-border inline-flex h-8 items-center justify-center rounded-[8px] border border-transparent px-3.5 text-[12px] font-semibold transition-opacity hover:opacity-90"
            }
            style={
              danger
                ? undefined
                : {
                    backgroundColor: "var(--demo-accent-solid-bg)",
                    color: "var(--demo-accent-solid-fg)",
                  }
            }
          >
            {confirmLabel}
          </button>
        </div>
      }
    >
      <div className="text-[13px] leading-[1.6]" style={{ color: "var(--demo-muted)" }}>
        {description}
      </div>
    </DemoModalFrame>
  );
};

export interface DemoUpgradeDialogProps {
  readonly open: boolean;
  readonly mode: DemoConnectionMode;
  readonly currentVersion: string;
  readonly update: DemoUpdateStatus | null;
  readonly onClose: () => void;
  readonly onConfirmUpgrade: () => void;
  readonly onSkipVersion: (version: string) => void;
  readonly onCopyReleaseUrl?: (url: string) => void;
}

export const DemoUpgradeDialog: React.FC<DemoUpgradeDialogProps> = ({
  open,
  mode,
  currentVersion,
  update,
  onClose,
  onConfirmUpgrade,
  onSkipVersion,
  onCopyReleaseUrl,
}) => {
  const retainedUpdateRef = useRef<DemoUpdateStatus | null>(update);
  if (open && update) {
    retainedUpdateRef.current = update;
  }
  const effectiveUpdate = open && update ? update : retainedUpdateRef.current;
  if (!effectiveUpdate) return null;

  const fromVer = currentVersion || effectiveUpdate.currentVersion || "0.1.0";
  const toVer = effectiveUpdate.latestVersion || "";
  const isLocalRebuild = mode === "local-daemon" && effectiveUpdate.updateSource === "local-rebuild";
  const sizeText = formatBytes(effectiveUpdate.assetSizeBytes);
  const dateText = formatDateLabel(effectiveUpdate.publishedAt);
  const primaryLabel = "重新校验版本";

  return (
    <DemoModalFrame
      open={open && Boolean(update)}
      width={560}
      testId="demo-upgrade-dialog"
      ariaLabel="发现无界扩展新版本"
      clickMaskDismiss={false}
      onClose={onClose}
      header={
        <div className="flex items-center gap-2.5">
          <span
            className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px]"
            style={{
              backgroundColor: "color-mix(in srgb, var(--demo-accent) 13%, transparent)",
              color: "var(--demo-accent-text)",
            }}
          >
            <RefreshCw size={15} />
          </span>
          <div className="min-w-0">
            <div className="text-[15px] font-bold">发现无界扩展新版本</div>
            <div className="mt-0.5 text-[11px]" style={{ color: "var(--demo-tertiary)" }}>
              {isLocalRebuild
                ? "本地构建目录检测到新版本，重启后可重新校验"
                : "参考壳不执行包体覆盖，请下载最新扩展包后重新校验"}
            </div>
          </div>
        </div>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex shrink-0 items-center gap-1 whitespace-nowrap">
            {toVer && !isLocalRebuild ? (
              <button
                type="button"
                data-testid="demo-skip-update-btn"
                onClick={() => onSkipVersion(toVer)}
                className="demo-hover-btn box-border inline-flex h-8 items-center justify-center whitespace-nowrap rounded-[8px] px-2 text-[12px] font-medium"
                style={{ color: "var(--demo-tertiary)" }}
              >
                跳过 v{toVer}
              </button>
            ) : null}
            {effectiveUpdate.releaseUrl && onCopyReleaseUrl ? (
              <button
                type="button"
                data-testid="demo-copy-release-url-btn"
                onClick={() => onCopyReleaseUrl(effectiveUpdate.releaseUrl!)}
                className="demo-hover-btn box-border inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-[8px] px-2 text-[12px] font-medium"
                style={{ color: "var(--demo-muted)" }}
              >
                <Copy size={12} />
                <span>复制发行页链接</span>
              </button>
            ) : null}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap">
            <button
              type="button"
              onClick={onClose}
              className="demo-hover-btn box-border inline-flex h-8 items-center justify-center whitespace-nowrap rounded-[8px] border px-3.5 text-[12px] font-medium"
              style={{
                borderColor: "var(--demo-border)",
                backgroundColor: "var(--demo-surface)",
                color: "var(--demo-text)",
              }}
            >
              稍后
            </button>
            {effectiveUpdate.releaseUrl ? (
              <a
                href={effectiveUpdate.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="demo-open-release-link"
                className="demo-hover-btn box-border inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-[8px] border px-3 text-[12px] font-medium"
                style={{
                  borderColor: "var(--demo-border)",
                  backgroundColor: "var(--demo-surface)",
                  color: "var(--demo-accent-text)",
                }}
              >
                <span>前往发行页</span>
                <ExternalLink size={12} />
              </a>
            ) : null}
            <button
              type="button"
              data-testid="demo-confirm-upgrade-btn"
              onClick={onConfirmUpgrade}
              className="box-border inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-transparent px-3.5 text-[12px] font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: "var(--demo-accent-solid-bg)",
                color: "var(--demo-accent-solid-fg)",
              }}
            >
              <RefreshCw size={13} />
              <span>{primaryLabel}</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border px-3 py-2"
          style={{
            backgroundColor: "var(--demo-surface-subtle)",
            borderColor: "var(--demo-border)",
          }}
        >
          <div className="flex items-center gap-2">
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: "var(--demo-border)",
                color: "var(--demo-muted)",
              }}
            >
              v{fromVer}
            </span>
            <ArrowRight size={13} style={{ color: "var(--demo-tertiary)" }} />
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: "color-mix(in srgb, var(--demo-accent) 14%, transparent)",
                color: "var(--demo-accent-text)",
              }}
            >
              v{toVer || "最新"}
            </span>
          </div>

          <div
            className="flex items-center gap-2 text-[11px]"
            style={{ color: "var(--demo-tertiary)" }}
          >
            {sizeText ? <span>{sizeText}</span> : null}
            {dateText ? <span>{dateText}</span> : null}
            {effectiveUpdate.releaseUrl ? (
              <a
                href={effectiveUpdate.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 font-semibold hover:underline"
                style={{ color: "var(--demo-accent-text)" }}
              >
                <span>发行页</span>
                <ExternalLink size={11} />
              </a>
            ) : null}
          </div>
        </div>

        <div
          className="flex items-start gap-2 rounded-[9px] border px-3 py-2.5 text-[12px] leading-relaxed"
          style={{
            backgroundColor: "var(--demo-info-bg)",
            borderColor: "var(--demo-info-border)",
            color: "var(--demo-muted)",
          }}
        >
          <ShieldCheck
            size={15}
            className="mt-0.5 shrink-0"
            style={{ color: "var(--demo-accent-text)" }}
          />
          <span>
            {isLocalRebuild
              ? "点击「重新校验版本」将重新连接当前无界服务并读取最新版本号，已固定的侧栏入口保持不变。"
              : "参考壳不执行本地包体覆盖写盘。请先前往发行页下载最新扩展包并重启服务，再点击「重新校验版本」核对当前运行版本。"}
          </span>
        </div>

        {effectiveUpdate.releaseNotes ? (
          <div className="flex flex-col gap-1">
            <div className="text-[12px] font-semibold" style={{ color: "var(--demo-muted)" }}>
              更新说明
            </div>
            <pre
              className="m-0 max-h-[176px] overflow-auto whitespace-pre-wrap break-words rounded-[9px] border px-3 py-2.5 text-[12px] leading-[1.55]"
              style={{
                fontFamily: "inherit",
                backgroundColor: "var(--demo-surface-subtle)",
                borderColor: "var(--demo-border)",
                color: "var(--demo-muted)",
              }}
            >
              {effectiveUpdate.releaseNotes}
            </pre>
          </div>
        ) : null}
      </div>
    </DemoModalFrame>
  );
};
