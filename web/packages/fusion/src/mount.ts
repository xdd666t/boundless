import { resolveWorkshopEntryUrl } from "./discovery";
import {
  BOUNDLESS_PROTOCOL_VERSION,
  isWorkshopToHostMessage,
  type BoundlessHostAction,
  type BoundlessHostCapabilities,
  type BoundlessRelayedFile,
  type BoundlessRelayPayload,
  type BoundlessThemeTokens,
  type BoundlessWorkshopManifest,
  type HostToWorkshopMessage,
} from "./protocol";

export interface BoundlessMountCallbacks {
  readonly onReady?: (workshopId: string) => void;
  readonly onError?: (error: Error, workshopId: string) => void;
  readonly onNavigateWorkshop?: (workshopId: string, opts?: { subTab?: string; highlightEngineId?: string }) => void;
  readonly onRelayFiles?: (payload: Omit<BoundlessRelayPayload, "id">) => void;
  readonly onAddToFileTray?: (files: readonly BoundlessRelayedFile[], sourceLabel?: string) => void;
  readonly onToast?: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
  readonly onOpenCommandPalette?: () => void;
  readonly onOpenSettings?: () => void;
  readonly onJobStatus?: (activeCount: number) => void;
  readonly onHostRequest?: (action: BoundlessHostAction, params?: Record<string, unknown>) => Promise<unknown>;
}

export interface MountBoundlessWorkshopOptions {
  readonly endpoint: string;
  readonly workshop: BoundlessWorkshopManifest;
  readonly sessionToken?: string;
  readonly nativeBackend: boolean;
  readonly theme: BoundlessThemeTokens;
  readonly active?: boolean;
  readonly hostCapabilities?: BoundlessHostCapabilities;
  readonly initialRelay?: BoundlessRelayPayload | null;
  readonly initialSubTab?: string | null;
  readonly highlightEngineId?: string | null;
  readonly readyTimeoutMs?: number;
  readonly callbacks?: BoundlessMountCallbacks;
}

export interface BoundlessMountedHandle {
  readonly channel: string;
  readonly iframe: HTMLIFrameElement;
  readonly updateTheme: (theme: BoundlessThemeTokens) => void;
  readonly setActive: (active: boolean) => void;
  readonly relayFiles: (payload: BoundlessRelayPayload) => void;
  readonly navigateSubTab: (subTab?: string, highlightEngineId?: string | null) => void;
  readonly openJobDrawer: () => void;
  readonly closeJobDrawer: () => void;
  readonly reconnect: () => void;
  readonly destroy: () => void;
}

const DEFAULT_READY_TIMEOUT_MS = 12_000;
const SKELETON_FADE_MS = 160;

function randomChannelId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `bl-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function collectTransferables(files: readonly BoundlessRelayedFile[]): Transferable[] {
  const out: Transferable[] = [];
  for (const f of files) {
    if (f.bytes instanceof ArrayBuffer) {
      out.push(f.bytes);
    }
  }
  return out;
}

function ensureSpinnerStyle(): void {
  if (typeof document === "undefined") return;
  const styleId = "boundless-fusion-spin-style";
  if (document.getElementById(styleId)) return;
  const style = document.createElement("style");
  style.id = styleId;
  style.textContent =
    "@keyframes boundlessSpin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}" +
    ".boundless-fusion-spinner{width:16px;height:16px;border-radius:9999px;border:2px solid currentColor;border-top-color:transparent;opacity:0.8;animation:boundlessSpin 0.8s linear infinite;flex-shrink:0}" +
    "@media(prefers-reduced-motion:reduce){.boundless-fusion-spinner{animation:none;opacity:0.65}}";
  document.head.appendChild(style);
}

function applyRetryButtonTheme(btn: HTMLButtonElement, dark: boolean): void {
  btn.style.backgroundColor = dark ? "#202838" : "#ffffff";
  btn.style.borderColor = dark ? "#334155" : "#d1d5db";
  btn.style.color = dark ? "#f8fafc" : "#111827";
}

function createWorkshopIframe(workshop: BoundlessWorkshopManifest, entryUrl: string): HTMLIFrameElement {
  const el = document.createElement("iframe");
  el.src = entryUrl;
  el.title = workshop.label;
  el.setAttribute("data-boundless-workshop", workshop.id);
  el.style.width = "100%";
  el.style.height = "100%";
  el.style.border = "0";
  el.style.display = "block";
  el.style.opacity = "0";
  el.style.transition = "opacity 140ms ease";
  el.allow = "clipboard-read; clipboard-write";
  return el;
}

/**
 * 框架无关的命令式无界工坊挂载器：React / Vue / Svelte / 原生 HTML 均可一行挂载与销毁。
 */
export function mountBoundlessWorkshop(
  container: HTMLElement,
  opts: MountBoundlessWorkshopOptions,
): BoundlessMountedHandle {
  let channel = randomChannelId();
  let entryUrl = resolveWorkshopEntryUrl(opts.endpoint, opts.workshop.entryPath, channel);
  let expectedOrigin = new URL(entryUrl).origin;
  const readyTimeoutMs = opts.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;

  let currentTheme = opts.theme;
  let currentActive = opts.active ?? true;
  let ready = false;
  let destroyed = false;
  let queuedRelay: BoundlessRelayPayload | null = opts.initialRelay ?? null;
  let queuedSubTab: string | null = opts.initialSubTab ?? null;
  let queuedHighlight: string | null = opts.highlightEngineId ?? null;
  let queuedOpenJobDrawer = false;
  let readyTimer: ReturnType<typeof setTimeout> | null = null;
  let skeletonRemoveTimer: ReturnType<typeof setTimeout> | null = null;

  const wrapper = document.createElement("div");
  wrapper.style.position = "relative";
  wrapper.style.width = "100%";
  wrapper.style.height = "100%";
  wrapper.style.overflow = "hidden";
  wrapper.style.backgroundColor = currentTheme.resolvedDark ? "#0f131b" : "#f6f7f9";

  ensureSpinnerStyle();

  const skeleton = document.createElement("div");
  skeleton.setAttribute("data-boundless-skeleton", opts.workshop.id);
  skeleton.style.position = "absolute";
  skeleton.style.inset = "0";
  skeleton.style.display = "flex";
  skeleton.style.flexDirection = "column";
  skeleton.style.alignItems = "center";
  skeleton.style.justifyContent = "center";
  skeleton.style.gap = "10px";
  skeleton.style.padding = "16px";
  skeleton.style.textAlign = "center";
  skeleton.style.fontSize = "12px";
  skeleton.style.color = currentTheme.resolvedDark ? "#9fb0c8" : "#4b5563";
  skeleton.style.backgroundColor = currentTheme.resolvedDark ? "#0f131b" : "#f6f7f9";
  skeleton.style.transition = `opacity ${SKELETON_FADE_MS}ms ease`;

  const statusRow = document.createElement("div");
  statusRow.style.display = "inline-flex";
  statusRow.style.alignItems = "center";
  statusRow.style.gap = "8px";

  const spinner = document.createElement("span");
  spinner.className = "boundless-fusion-spinner";
  spinner.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.textContent = `正在打开 ${opts.workshop.label}...`;
  statusRow.appendChild(spinner);
  statusRow.appendChild(label);

  const retryBtn = document.createElement("button");
  retryBtn.type = "button";
  retryBtn.setAttribute("data-boundless-retry", opts.workshop.id);
  retryBtn.textContent = "重试加载";
  retryBtn.style.display = "none";
  retryBtn.style.alignItems = "center";
  retryBtn.style.justifyContent = "center";
  retryBtn.style.height = "30px";
  retryBtn.style.padding = "0 12px";
  retryBtn.style.borderRadius = "8px";
  retryBtn.style.border = "1px solid transparent";
  retryBtn.style.fontSize = "12px";
  retryBtn.style.fontWeight = "600";
  retryBtn.style.cursor = "pointer";
  applyRetryButtonTheme(retryBtn, currentTheme.resolvedDark);

  skeleton.appendChild(statusRow);
  skeleton.appendChild(retryBtn);

  let iframe = createWorkshopIframe(opts.workshop, entryUrl);
  wrapper.appendChild(iframe);
  wrapper.appendChild(skeleton);
  container.appendChild(wrapper);

  const clearTimers = () => {
    if (readyTimer !== null) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
    if (skeletonRemoveTimer !== null) {
      clearTimeout(skeletonRemoveTimer);
      skeletonRemoveTimer = null;
    }
  };

  const postToIframe = (msg: HostToWorkshopMessage, transfer?: Transferable[]) => {
    if (destroyed || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(msg, expectedOrigin, transfer);
  };

  const revealIframe = () => {
    clearTimers();
    iframe.style.opacity = "1";
    skeleton.style.opacity = "0";
    skeleton.style.pointerEvents = "none";
    skeleton.setAttribute("aria-hidden", "true");
    skeleton.removeAttribute("role");
    skeletonRemoveTimer = setTimeout(() => {
      skeletonRemoveTimer = null;
      if (!destroyed && ready) {
        skeleton.remove();
      }
    }, SKELETON_FADE_MS);
  };

  const showSkeletonError = (message: string, allowRetry: boolean) => {
    if (destroyed || ready) return;
    clearTimers();
    spinner.style.display = "none";
    label.textContent = message;
    retryBtn.style.display = allowRetry ? "inline-flex" : "none";
    skeleton.setAttribute("role", "alert");
    skeleton.removeAttribute("aria-hidden");
    skeleton.style.opacity = "1";
    skeleton.style.pointerEvents = "auto";
    if (!skeleton.parentNode) {
      wrapper.appendChild(skeleton);
    }
    opts.callbacks?.onError?.(new Error(message), opts.workshop.id);
  };

  const showTimeoutError = () => {
    if (destroyed || ready) return;
    const message = `加载「${opts.workshop.label}」超时，服务可能尚未就绪或地址不可达`;
    showSkeletonError(message, true);
  };

  const armReadyTimer = () => {
    if (readyTimer !== null) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
    if (readyTimeoutMs <= 0) return;
    readyTimer = setTimeout(() => {
      readyTimer = null;
      showTimeoutError();
    }, readyTimeoutMs);
  };

  const onMessage = (event: MessageEvent) => {
    if (destroyed) return;
    if (event.source !== iframe.contentWindow) return;
    if (event.origin !== expectedOrigin) return;
    if (!isWorkshopToHostMessage(event.data)) return;
    const msg = event.data;
    if (msg.channel !== channel) return;

    switch (msg.type) {
      case "boundless:ready": {
        if (opts.sessionToken) {
          let endpointOrigin = "";
          try {
            endpointOrigin = new URL(opts.endpoint).origin;
          } catch {
            endpointOrigin = "";
          }
          if (expectedOrigin !== endpointOrigin) {
            const errMsg = "工坊入口与服务地址不同源，已拒绝发送会话令牌";
            showSkeletonError(errMsg, false);
            return;
          }
        }
        ready = true;
        const resolvedRelay = queuedRelay
          ? queuedSubTab && queuedRelay.subTab !== queuedSubTab
            ? { ...queuedRelay, subTab: queuedSubTab }
            : queuedRelay
          : null;
        const pendingSubTab = queuedSubTab;
        const pendingHighlight = queuedHighlight;
        const initTransfer = resolvedRelay ? collectTransferables(resolvedRelay.files) : [];
        postToIframe(
          {
            type: "boundless:init",
            protocolVersion: BOUNDLESS_PROTOCOL_VERSION,
            channel,
            apiBaseUrl: opts.endpoint.replace(/\/+$/, ""),
            sessionToken: opts.sessionToken,
            nativeBackend: opts.nativeBackend,
            theme: currentTheme,
            active: currentActive,
            hostCapabilities: opts.hostCapabilities ?? {
              nativeDialogs: Boolean(opts.callbacks?.onHostRequest),
              commandPalette: Boolean(opts.callbacks?.onOpenCommandPalette),
              fileTray: Boolean(opts.callbacks?.onAddToFileTray),
              settingsRoute: Boolean(opts.callbacks?.onOpenSettings),
              hostToast: Boolean(opts.callbacks?.onToast),
            },
            initialRelay: resolvedRelay,
            initialSubTab: pendingSubTab,
            highlightEngineId: pendingHighlight,
          },
          initTransfer,
        );
        if (queuedOpenJobDrawer) {
          postToIframe({
            type: "boundless:open-job-drawer",
            channel,
          });
          iframe.focus?.();
          queuedOpenJobDrawer = false;
        }
        queuedRelay = null;
        queuedSubTab = null;
        queuedHighlight = null;
        revealIframe();
        opts.callbacks?.onReady?.(msg.workshopId);
        break;
      }
      case "boundless:navigate-workshop":
        opts.callbacks?.onNavigateWorkshop?.(msg.workshopId, {
          subTab: msg.subTab,
          highlightEngineId: msg.highlightEngineId,
        });
        break;
      case "boundless:relay-files":
        opts.callbacks?.onRelayFiles?.(msg.payload);
        break;
      case "boundless:add-to-file-tray":
        opts.callbacks?.onAddToFileTray?.(msg.files, msg.sourceLabel);
        break;
      case "boundless:toast":
        opts.callbacks?.onToast?.(msg.message, msg.tone);
        break;
      case "boundless:open-command-palette":
        opts.callbacks?.onOpenCommandPalette?.();
        break;
      case "boundless:open-settings":
        if (opts.callbacks?.onOpenSettings) {
          opts.callbacks.onOpenSettings();
        } else if (typeof console !== "undefined") {
          console.warn("[boundless/fusion] 宿主未提供 onOpenSettings 回调，已忽略 boundless:open-settings");
        }
        break;
      case "boundless:job-status":
        opts.callbacks?.onJobStatus?.(msg.activeCount);
        break;
      case "boundless:host-request": {
        const handler = opts.callbacks?.onHostRequest;
        if (!handler) {
          postToIframe({
            type: "boundless:host-response",
            channel,
            requestId: msg.requestId,
            ok: false,
            error: "HOST_UNSUPPORTED",
          });
          return;
        }
        void handler(msg.action, msg.params)
          .then((result) => {
            postToIframe({
              type: "boundless:host-response",
              channel,
              requestId: msg.requestId,
              ok: true,
              result,
            });
          })
          .catch((err) => {
            postToIframe({
              type: "boundless:host-response",
              channel,
              requestId: msg.requestId,
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          });
        break;
      }
    }
  };

  const retryLoad = () => {
    if (destroyed) return;
    clearTimers();
    window.removeEventListener("message", onMessage);
    ready = false;

    spinner.style.display = "";
    label.textContent = `正在打开 ${opts.workshop.label}...`;
    retryBtn.style.display = "none";
    skeleton.removeAttribute("role");
    skeleton.removeAttribute("aria-hidden");
    skeleton.style.opacity = "1";
    skeleton.style.pointerEvents = "auto";
    if (!skeleton.parentNode) {
      wrapper.appendChild(skeleton);
    }

    const prevIframe = iframe;
    channel = randomChannelId();
    entryUrl = resolveWorkshopEntryUrl(opts.endpoint, opts.workshop.entryPath, channel);
    expectedOrigin = new URL(entryUrl).origin;
    iframe = createWorkshopIframe(opts.workshop, entryUrl);
    wrapper.insertBefore(iframe, skeleton);
    prevIframe.remove();

    window.addEventListener("message", onMessage);
    armReadyTimer();
  };

  retryBtn.addEventListener("click", retryLoad);
  window.addEventListener("message", onMessage);
  armReadyTimer();

  return {
    get channel() {
      return channel;
    },
    get iframe() {
      return iframe;
    },
    updateTheme(nextTheme: BoundlessThemeTokens) {
      currentTheme = nextTheme;
      wrapper.style.backgroundColor = nextTheme.resolvedDark ? "#0f131b" : "#f6f7f9";
      skeleton.style.backgroundColor = nextTheme.resolvedDark ? "#0f131b" : "#f6f7f9";
      skeleton.style.color = nextTheme.resolvedDark ? "#9fb0c8" : "#4b5563";
      applyRetryButtonTheme(retryBtn, nextTheme.resolvedDark);
      if (ready) {
        postToIframe({ type: "boundless:theme", channel, theme: nextTheme });
      }
    },
    setActive(active: boolean) {
      currentActive = active;
      if (ready) {
        postToIframe({ type: "boundless:visibility", channel, active });
      }
    },
    relayFiles(payload: BoundlessRelayPayload) {
      if (!ready) {
        if (queuedRelay && queuedRelay.files.length > 0 && payload.files.length === 0) {
          queuedRelay = {
            ...queuedRelay,
            id: payload.id || queuedRelay.id,
            targetWorkshopId: payload.targetWorkshopId || queuedRelay.targetWorkshopId,
            subTab: payload.subTab ?? queuedRelay.subTab,
            textPayload: payload.textPayload ?? queuedRelay.textPayload,
            sourceLabel: payload.sourceLabel ?? queuedRelay.sourceLabel,
          };
        } else {
          queuedRelay = payload;
        }
        return;
      }
      postToIframe(
        { type: "boundless:relay", channel, payload },
        collectTransferables(payload.files),
      );
    },
    navigateSubTab(subTab?: string, highlightEngineId?: string | null) {
      if (!ready) {
        if (subTab !== undefined) {
          queuedSubTab = subTab ?? null;
        }
        if (highlightEngineId !== undefined) {
          queuedHighlight = highlightEngineId ?? null;
        }
        return;
      }
      postToIframe({ type: "boundless:navigate-subtab", channel, subTab, highlightEngineId });
    },
    openJobDrawer() {
      if (!ready) {
        queuedOpenJobDrawer = true;
        return;
      }
      postToIframe({ type: "boundless:open-job-drawer", channel });
      iframe.focus?.();
    },
    closeJobDrawer() {
      if (!ready) {
        queuedOpenJobDrawer = false;
        return;
      }
      postToIframe({ type: "boundless:close-job-drawer", channel });
    },
    reconnect() {
      if (!ready) return;
      postToIframe({ type: "boundless:reconnect", channel });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimers();
      retryBtn.removeEventListener("click", retryLoad);
      window.removeEventListener("message", onMessage);
      wrapper.remove();
    },
  };
}
