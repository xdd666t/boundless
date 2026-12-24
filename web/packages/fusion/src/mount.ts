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
  readonly highlightEngineId?: string | null;
  readonly callbacks?: BoundlessMountCallbacks;
}

export interface BoundlessMountedHandle {
  readonly channel: string;
  readonly iframe: HTMLIFrameElement;
  readonly updateTheme: (theme: BoundlessThemeTokens) => void;
  readonly setActive: (active: boolean) => void;
  readonly relayFiles: (payload: BoundlessRelayPayload) => void;
  readonly navigateSubTab: (subTab?: string, highlightEngineId?: string | null) => void;
  readonly destroy: () => void;
}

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

/**
 * 框架无关的命令式无界工坊挂载器：React / Vue / Svelte / 原生 HTML 均可一行挂载与销毁。
 */
export function mountBoundlessWorkshop(
  container: HTMLElement,
  opts: MountBoundlessWorkshopOptions,
): BoundlessMountedHandle {
  const channel = randomChannelId();
  const entryUrl = resolveWorkshopEntryUrl(opts.endpoint, opts.workshop.entryPath, channel);
  const expectedOrigin = new URL(entryUrl).origin;

  let currentTheme = opts.theme;
  let currentActive = opts.active ?? true;
  let ready = false;
  let destroyed = false;
  let queuedRelay: BoundlessRelayPayload | null = opts.initialRelay ?? null;
  let queuedHighlight: string | null = opts.highlightEngineId ?? null;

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
  skeleton.style.alignItems = "center";
  skeleton.style.justifyContent = "center";
  skeleton.style.gap = "8px";
  skeleton.style.fontSize = "12px";
  skeleton.style.color = currentTheme.resolvedDark ? "#9fb0c8" : "#4b5563";
  skeleton.style.backgroundColor = currentTheme.resolvedDark ? "#0f131b" : "#f6f7f9";
  skeleton.style.transition = "opacity 160ms ease";

  const spinner = document.createElement("span");
  spinner.className = "boundless-fusion-spinner";
  spinner.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.textContent = `正在打开 ${opts.workshop.label}...`;
  skeleton.appendChild(spinner);
  skeleton.appendChild(label);

  const iframe = document.createElement("iframe");
  iframe.src = entryUrl;
  iframe.title = opts.workshop.label;
  iframe.setAttribute("data-boundless-workshop", opts.workshop.id);
  iframe.style.width = "100%";
  iframe.style.height = "100%";
  iframe.style.border = "0";
  iframe.style.display = "block";
  iframe.style.opacity = "0";
  iframe.style.transition = "opacity 140ms ease";
  iframe.allow = "clipboard-read; clipboard-write";

  wrapper.appendChild(iframe);
  wrapper.appendChild(skeleton);
  container.appendChild(wrapper);

  const postToIframe = (msg: HostToWorkshopMessage, transfer?: Transferable[]) => {
    if (destroyed || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(msg, expectedOrigin, transfer);
  };

  const revealIframe = () => {
    iframe.style.opacity = "1";
    skeleton.style.opacity = "0";
    skeleton.style.pointerEvents = "none";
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
        ready = true;
        const initTransfer = queuedRelay ? collectTransferables(queuedRelay.files) : [];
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
            initialRelay: queuedRelay,
            highlightEngineId: queuedHighlight,
          },
          initTransfer,
        );
        queuedRelay = null;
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
        opts.callbacks?.onOpenSettings?.();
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

  window.addEventListener("message", onMessage);

  return {
    channel,
    iframe,
    updateTheme(nextTheme: BoundlessThemeTokens) {
      currentTheme = nextTheme;
      wrapper.style.backgroundColor = nextTheme.resolvedDark ? "#0f131b" : "#f6f7f9";
      skeleton.style.backgroundColor = nextTheme.resolvedDark ? "#0f131b" : "#f6f7f9";
      skeleton.style.color = nextTheme.resolvedDark ? "#9fb0c8" : "#4b5563";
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
        queuedRelay = payload;
        return;
      }
      postToIframe(
        { type: "boundless:relay", channel, payload },
        collectTransferables(payload.files),
      );
    },
    navigateSubTab(subTab?: string, highlightEngineId?: string | null) {
      if (!ready) {
        queuedHighlight = highlightEngineId ?? null;
        return;
      }
      postToIframe({ type: "boundless:navigate-subtab", channel, subTab, highlightEngineId });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      window.removeEventListener("message", onMessage);
      wrapper.remove();
    },
  };
}
