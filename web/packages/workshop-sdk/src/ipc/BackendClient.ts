import type { BoundlessHostAction } from "@boundless/fusion";
import type { LocalFileRef } from "../foundation";
import type {
  BackendEventTopicMap,
  KnownBackendEventTopic,
  KnownRpcMethod,
  RpcMethodMap,
} from "./index";

interface RPCResponseEnvelope<T> {
  readonly requestId?: string;
  readonly ok: boolean;
  readonly result?: T;
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
  };
}

const PURE_WEB_UNAVAILABLE_MSG = "当前为纯 Web 模式，该操作需连接本地引擎后使用";
const SSE_BACKOFF_STEPS_MS = [1000, 2000, 4000, 8000, 10000] as const;
const SSE_MAX_CONSECUTIVE_FAILURES = 5;
const SSE_AUTH_PROBE_TIMEOUT_MS = 4000;

export type EventStreamState = "connected" | "reconnecting" | "exhausted" | "unauthorized";

export interface EventStreamOpenInfo {
  readonly isReconnect: boolean;
}

export class BackendRpcError extends Error {
  public readonly code: string;
  public readonly method?: string;
  public constructor(code: string, message: string, method?: string) {
    super(message);
    this.name = "BackendRpcError";
    this.code = code;
    this.method = method;
  }
}

export type HostActionDelegate = (
  action: BoundlessHostAction,
  params?: Record<string, unknown>,
) => Promise<unknown>;

const DELEGATED_HOST_METHODS: Readonly<Record<string, BoundlessHostAction>> = {
  "host.pickFile": "pickFile",
  "host.pickFiles": "pickFiles",
  "host.pickDirectory": "pickDirectory",
  "host.saveFileAs": "saveFileAs",
  "host.openPath": "openPath",
  "host.showInFolder": "showInFolder",
  "host.openExternal": "openExternal",
  "host.writeClipboard": "writeClipboard",
  "host.readClipboard": "readClipboard",
};

export class BackendClient {
  private httpBaseUrl = "";
  private sessionToken = "";
  private nativeBackend = false;
  private hostActionDelegate: HostActionDelegate | null = null;
  private reqCounter = 0;
  private eventSource: EventSource | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private sseReconnectAttempts = 0;
  private sseExhausted = false;
  private sseUnauthorized = false;
  private sseGeneration = 0;
  private sseAuthProbeInFlight: AbortController | null = null;
  private eventStreamState: EventStreamState = "reconnecting";
  private eventStreamSuspended = false;
  private onlineListenerAttached = false;
  private hadEventStreamOpen = false;
  private hadEventStreamError = false;
  private closed = false;
  private readonly topicListeners = new Map<string, Set<(payload: unknown) => void>>();
  private readonly nativeStateListeners = new Set<() => void>();
  private readonly eventStreamOpenListeners = new Set<(info: EventStreamOpenInfo) => void>();
  private readonly eventStreamStateListeners = new Set<(state: EventStreamState) => void>();

  public constructor(opts?: {
    baseUrl?: string;
    sessionToken?: string;
    nativeBackend?: boolean;
  }) {
    if (opts?.baseUrl !== undefined) this.setHttpBaseUrl(opts.baseUrl);
    if (opts?.sessionToken !== undefined) this.setSessionToken(opts.sessionToken);
    if (opts?.nativeBackend !== undefined) this.nativeBackend = opts.nativeBackend;
  }

  private emitNativeStateChange(): void {
    for (const listener of this.nativeStateListeners) {
      try {
        listener();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private hasTopicListeners(): boolean {
    for (const bucket of this.topicListeners.values()) {
      if (bucket.size > 0) return true;
    }
    return false;
  }

  private emitEventStreamOpen(isReconnect: boolean): void {
    const info: EventStreamOpenInfo = { isReconnect };
    for (const listener of this.eventStreamOpenListeners) {
      try {
        listener(info);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private emitEventStreamState(state: EventStreamState): void {
    for (const listener of this.eventStreamStateListeners) {
      try {
        listener(state);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private setEventStreamState(next: EventStreamState): void {
    if (next === this.eventStreamState) return;
    this.eventStreamState = next;
    this.emitEventStreamState(next);
  }

  private abortAuthProbe(): void {
    if (!this.sseAuthProbeInFlight) return;
    const ctrl = this.sseAuthProbeInFlight;
    this.sseAuthProbeInFlight = null;
    ctrl.abort();
  }

  private async probeEventStreamAuth(): Promise<void> {
    if (
      this.closed ||
      this.sseUnauthorized ||
      !this.nativeBackend ||
      !this.httpBaseUrl ||
      this.sseAuthProbeInFlight ||
      typeof fetch !== "function"
    ) {
      if (
        !this.closed &&
        !this.sseUnauthorized &&
        !this.sseExhausted &&
        this.hadEventStreamError &&
        this.hasTopicListeners() &&
        !this.sseAuthProbeInFlight
      ) {
        this.setEventStreamState("reconnecting");
      }
      return;
    }
    const gen = this.sseGeneration;
    const controller = new AbortController();
    this.sseAuthProbeInFlight = controller;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, SSE_AUTH_PROBE_TIMEOUT_MS);
    try {
      const resp = await fetch(`${this.getHttpBaseUrl()}/api/rpc`, {
        method: "POST",
        headers: this.buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          requestId: "boundless-sse-auth-probe",
          method: "host.status",
          params: {},
        }),
        signal: controller.signal,
      });
      if (
        this.closed ||
        this.sseAuthProbeInFlight !== controller ||
        gen !== this.sseGeneration
      ) {
        return;
      }
      let unauthorized = resp.status === 401 || resp.status === 403;
      if (!unauthorized && typeof resp.json === "function") {
        const envelope = (await resp.json().catch(() => null)) as RPCResponseEnvelope<unknown> | null;
        if (envelope?.error?.code === "UNAUTHORIZED") {
          unauthorized = true;
        }
      }
      if (
        unauthorized &&
        !this.closed &&
        gen === this.sseGeneration &&
        this.sseAuthProbeInFlight === controller
      ) {
        this.sseUnauthorized = true;
        this.clearReconnectTimer();
        this.closeEventStream();
        this.setEventStreamState("unauthorized");
        console.warn(
          "[boundless/sdk] SSE 会话鉴权失败 (401/403)，已关闭事件流并停止自动重试；请更新令牌后重试。",
        );
      } else if (
        !this.closed &&
        gen === this.sseGeneration &&
        !this.sseUnauthorized &&
        !this.sseExhausted &&
        this.hadEventStreamError &&
        this.hasTopicListeners()
      ) {
        this.setEventStreamState("reconnecting");
      }
    } catch {
      if (
        !this.closed &&
        gen === this.sseGeneration &&
        (timedOut || !controller.signal.aborted) &&
        !this.sseUnauthorized &&
        !this.sseExhausted &&
        this.hadEventStreamError &&
        this.hasTopicListeners()
      ) {
        this.setEventStreamState("reconnecting");
      }
    } finally {
      clearTimeout(timer);
      if (this.sseAuthProbeInFlight === controller) {
        this.sseAuthProbeInFlight = null;
      }
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private handleBrowserOnline = (): void => {
    if (
      this.closed ||
      !this.nativeBackend ||
      this.eventStreamSuspended ||
      this.sseUnauthorized ||
      !this.hasTopicListeners()
    ) {
      return;
    }
    if (this.sseExhausted || !this.eventSource) {
      this.sseExhausted = false;
      this.sseReconnectAttempts = 0;
      this.clearReconnectTimer();
      this.hadEventStreamError = true;
      this.setEventStreamState("reconnecting");
      this.ensureEventStream();
    }
  };

  private attachOnlineListener(): void {
    if (this.onlineListenerAttached || typeof window === "undefined") return;
    window.addEventListener("online", this.handleBrowserOnline);
    this.onlineListenerAttached = true;
  }

  private detachOnlineListener(): void {
    if (!this.onlineListenerAttached || typeof window === "undefined") return;
    window.removeEventListener("online", this.handleBrowserOnline);
    this.onlineListenerAttached = false;
  }

  private resetEventStreamBackoff(): void {
    this.sseGeneration += 1;
    this.abortAuthProbe();
    this.clearReconnectTimer();
    this.sseReconnectAttempts = 0;
    this.sseExhausted = false;
    this.sseUnauthorized = false;
    this.hadEventStreamOpen = false;
    this.hadEventStreamError = false;
    // 静默复位内部状态，避免 close()/退订清空/停用后端时误广播虚假重连事件
    this.eventStreamState = "reconnecting";
  }

  private scheduleEventStreamReconnect(): void {
    if (
      this.closed ||
      this.eventStreamSuspended ||
      this.sseExhausted ||
      this.sseUnauthorized ||
      !this.nativeBackend ||
      !this.hasTopicListeners()
    ) {
      return;
    }
    if (this.reconnectTimer !== null) return;
    this.sseReconnectAttempts += 1;
    if (this.sseReconnectAttempts >= SSE_MAX_CONSECUTIVE_FAILURES) {
      this.sseExhausted = true;
      this.setEventStreamState("exhausted");
      console.warn(
        `[boundless/sdk] SSE 连续重连失败 ${this.sseReconnectAttempts} 次，已暂停自动重试；等待网络恢复、后续 RPC 成功或手动重连。`,
      );
      return;
    }
    const idx = Math.min(this.sseReconnectAttempts - 1, SSE_BACKOFF_STEPS_MS.length - 1);
    const delayMs = SSE_BACKOFF_STEPS_MS[idx]!;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (
        !this.closed &&
        !this.eventStreamSuspended &&
        !this.sseExhausted &&
        !this.sseUnauthorized &&
        this.nativeBackend &&
        this.hasTopicListeners()
      ) {
        this.ensureEventStream();
      }
    }, delayMs);
  }

  public isEventStreamSuspended(): boolean {
    return this.eventStreamSuspended;
  }

  public isEventStreamExhausted(): boolean {
    return this.sseExhausted;
  }

  public isEventStreamUnauthorized(): boolean {
    return this.sseUnauthorized;
  }

  public getEventStreamState(): EventStreamState {
    return this.eventStreamState;
  }

  public setEventStreamSuspended(suspended: boolean): boolean {
    const next = Boolean(suspended);
    if (next === this.eventStreamSuspended) return false;
    this.eventStreamSuspended = next;
    if (next) {
      this.abortAuthProbe();
      this.clearReconnectTimer();
      this.closeEventStream();
      return false;
    }
    if (
      !this.closed &&
      this.nativeBackend &&
      this.hasTopicListeners() &&
      !this.sseExhausted &&
      !this.sseUnauthorized
    ) {
      this.hadEventStreamError = this.hadEventStreamOpen || this.hadEventStreamError;
      this.setEventStreamState("reconnecting");
      this.ensureEventStream();
      return this.eventSource !== null;
    }
    return false;
  }

  private closeEventStream(): void {
    if (!this.eventSource) return;
    this.eventSource.close();
    this.eventSource = null;
  }

  private rebuildEventStreamIfActive(): void {
    const shouldRebuild =
      this.eventSource !== null ||
      this.reconnectTimer !== null ||
      this.sseUnauthorized ||
      this.sseExhausted;
    const prevState = this.eventStreamState;
    this.resetEventStreamBackoff();
    this.closeEventStream();
    if (
      shouldRebuild &&
      !this.closed &&
      !this.eventStreamSuspended &&
      this.nativeBackend &&
      this.hasTopicListeners()
    ) {
      if (prevState !== "reconnecting") {
        this.emitEventStreamState("reconnecting");
      }
      this.ensureEventStream();
    }
  }

  public reconnectEventStream(): boolean {
    this.sseGeneration += 1;
    this.abortAuthProbe();
    this.clearReconnectTimer();
    this.sseReconnectAttempts = 0;
    this.sseExhausted = false;
    this.sseUnauthorized = false;
    this.hadEventStreamError = true;
    this.closeEventStream();
    if (
      !this.closed &&
      !this.eventStreamSuspended &&
      this.nativeBackend &&
      this.hasTopicListeners()
    ) {
      this.setEventStreamState("reconnecting");
      this.ensureEventStream();
      return this.eventSource !== null;
    }
    return false;
  }

  public subscribeEventStreamOpen = (
    listener: (info: EventStreamOpenInfo) => void,
  ): (() => void) => {
    this.eventStreamOpenListeners.add(listener);
    return () => {
      this.eventStreamOpenListeners.delete(listener);
    };
  };

  public subscribeEventStreamState = (
    listener: (state: EventStreamState) => void,
  ): (() => void) => {
    this.eventStreamStateListeners.add(listener);
    return () => {
      this.eventStreamStateListeners.delete(listener);
    };
  };

  public subscribeNativeState = (listener: () => void): (() => void) => {
    this.nativeStateListeners.add(listener);
    return () => {
      this.nativeStateListeners.delete(listener);
    };
  };

  public setHttpBaseUrl(url: string): void {
    const clean = url.trim().replace(/\/+$/, "");
    if (clean === this.httpBaseUrl) return;
    this.httpBaseUrl = clean;
    this.rebuildEventStreamIfActive();
    this.emitNativeStateChange();
  }

  public getHttpBaseUrl(): string {
    return this.httpBaseUrl;
  }

  public setSessionToken(token: string): void {
    const clean = token.trim();
    if (clean === this.sessionToken) return;
    this.sessionToken = clean;
    this.rebuildEventStreamIfActive();
    this.emitNativeStateChange();
  }

  public getSessionToken(): string {
    return this.sessionToken;
  }

  public setNativeBackendAvailable(available: boolean): void {
    const next = Boolean(available);
    if (next === this.nativeBackend) return;
    this.nativeBackend = next;
    if (next) {
      this.attachOnlineListener();
      if (
        !this.eventStreamSuspended &&
        !this.sseExhausted &&
        !this.sseUnauthorized &&
        this.hasTopicListeners()
      ) {
        this.ensureEventStream();
      }
    } else {
      this.detachOnlineListener();
      this.resetEventStreamBackoff();
      this.closeEventStream();
    }
    this.emitNativeStateChange();
  }

  public isNativeBackendAvailable(): boolean {
    return this.nativeBackend;
  }

  public setHostActionDelegate(delegate: HostActionDelegate | null): void {
    this.hostActionDelegate = delegate;
  }

  public isUsingNativeIPC(): boolean {
    return this.nativeBackend || this.hostActionDelegate !== null;
  }

  public startWindowDrag(): void {
    // 嵌入态由宿主顶栏处理窗口拖拽
  }

  private buildAuthHeaders(extra?: HeadersInit): Headers {
    const headers = new Headers(extra);
    if (this.sessionToken && !headers.has("X-Boundless-Token")) {
      headers.set("X-Boundless-Token", this.sessionToken);
    }
    return headers;
  }

  public resolveStreamUrl(refOrToken: string | LocalFileRef): string {
    if (typeof refOrToken !== "string") {
      if (
        refOrToken.streamUrl.startsWith("http://") ||
        refOrToken.streamUrl.startsWith("https://") ||
        refOrToken.streamUrl.startsWith("blob:") ||
        refOrToken.streamUrl.startsWith("data:")
      ) {
        return refOrToken.streamUrl;
      }
      return `${this.getHttpBaseUrl()}/api/local-file/${refOrToken.token}`;
    }
    if (
      refOrToken.startsWith("http://") ||
      refOrToken.startsWith("https://") ||
      refOrToken.startsWith("blob:") ||
      refOrToken.startsWith("data:")
    ) {
      return refOrToken;
    }
    return `${this.getHttpBaseUrl()}/api/local-file/${refOrToken}`;
  }

  public resolveApiUrl(apiPath: string): string {
    const clean = apiPath.startsWith("/") ? apiPath : `/${apiPath}`;
    return `${this.getHttpBaseUrl()}${clean}`;
  }

  public async fetchBinaryResponse(apiPath: string, init?: RequestInit): Promise<Response> {
    if (!this.nativeBackend) {
      throw new BackendRpcError("NATIVE_BACKEND_UNAVAILABLE", PURE_WEB_UNAVAILABLE_MSG, apiPath);
    }
    const headers = this.buildAuthHeaders(init?.headers);
    return fetch(this.resolveApiUrl(apiPath), { ...init, headers });
  }

  public async stageFile(file: File): Promise<LocalFileRef> {
    if (!this.nativeBackend) {
      throw new BackendRpcError("NATIVE_BACKEND_UNAVAILABLE", PURE_WEB_UNAVAILABLE_MSG, "/api/stage-file");
    }
    const endpoint = `${this.getHttpBaseUrl()}/api/stage-file?name=${encodeURIComponent(file.name || "pasted.bin")}`;
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: this.buildAuthHeaders({
        "Content-Type": file.type || "application/octet-stream",
        "X-File-Name": encodeURIComponent(file.name || "pasted.bin"),
      }),
      body: file,
    });
    const parsed = (await resp.json().catch(() => null)) as { ok?: boolean; file?: LocalFileRef; error?: string } | null;
    if (!resp.ok || !parsed?.ok || !parsed.file) {
      throw new BackendRpcError(`HTTP_${resp.status}`, parsed?.error ?? `暂存本地文件失败 (${file.name})`);
    }
    const f = parsed.file;
    return {
      ...f,
      name: f.name || file.name,
      streamUrl: this.resolveStreamUrl(f),
    };
  }

  public async stageFiles(files: FileList | readonly File[]): Promise<LocalFileRef[]> {
    const out: LocalFileRef[] = [];
    for (const file of Array.from(files)) {
      out.push(await this.stageFile(file));
    }
    return out;
  }

  public async registerLocalFiles(paths: readonly string[]): Promise<LocalFileRef[]> {
    const cleaned = paths.map((p) => p.trim()).filter(Boolean);
    if (cleaned.length === 0 || !this.nativeBackend) return [];
    const res = await this.call("host.registerLocalFiles", { paths: cleaned });
    const raw = (res.files ?? []) as LocalFileRef[];
    return raw.map((f) => ({ ...f, streamUrl: this.resolveStreamUrl(f) }));
  }

  public call<M extends KnownRpcMethod>(
    method: M,
    params?: RpcMethodMap[M]["req"],
  ): Promise<RpcMethodMap[M]["resp"]>;
  public call<T = unknown>(method: string, params?: unknown): Promise<T>;
  public async call<T = unknown>(method: string, params?: unknown): Promise<T> {
    // 优先通过宿主桥接执行系统原生对话框/文件打开/剪贴板（例如由 Mote 桌面壳弹出归属主窗的 Win32 文件选择器）
    const delegatedAction = DELEGATED_HOST_METHODS[method];
    if (delegatedAction && this.hostActionDelegate) {
      try {
        return (await this.hostActionDelegate(
          delegatedAction,
          (params ?? {}) as Record<string, unknown>,
        )) as T;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (msg !== "HOST_UNSUPPORTED") {
          throw err;
        }
      }
    }

    if (!this.nativeBackend) {
      throw new BackendRpcError("NATIVE_BACKEND_UNAVAILABLE", PURE_WEB_UNAVAILABLE_MSG, method);
    }

    this.reqCounter += 1;
    const requestId = `bl-req-${Date.now()}-${this.reqCounter}`;
    const response = await fetch(`${this.getHttpBaseUrl()}/api/rpc`, {
      method: "POST",
      headers: this.buildAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        requestId,
        method,
        params: params ?? {},
      }),
    });

    const envelope = (await response.json().catch(() => null)) as RPCResponseEnvelope<T> | null;
    if (!response.ok || !envelope?.ok) {
      throw new BackendRpcError(
        envelope?.error?.code ?? `HTTP_${response.status}`,
        envelope?.error?.message ?? `RPC 调用失败 (${method})`,
      );
    }
    if (this.sseExhausted || this.sseUnauthorized) {
      this.sseExhausted = false;
      this.sseUnauthorized = false;
      this.sseReconnectAttempts = 0;
      this.sseGeneration += 1;
      this.abortAuthProbe();
      if (!this.closed && this.nativeBackend && !this.eventStreamSuspended && this.hasTopicListeners()) {
        this.hadEventStreamError = true;
        this.setEventStreamState("reconnecting");
        this.ensureEventStream();
      }
    }
    return envelope.result as T;
  }

  public subscribe<K extends KnownBackendEventTopic>(
    topic: K,
    listener: (payload: BackendEventTopicMap[K]) => void,
  ): () => void {
    let bucket = this.topicListeners.get(topic);
    if (!bucket) {
      bucket = new Set();
      this.topicListeners.set(topic, bucket);
    }
    const wrapped = listener as (payload: unknown) => void;
    bucket.add(wrapped);
    if (this.nativeBackend) {
      this.attachOnlineListener();
      if (!this.eventStreamSuspended && !this.sseExhausted && !this.sseUnauthorized) {
        this.ensureEventStream();
      }
    }
    return () => {
      bucket?.delete(wrapped);
      if (bucket && bucket.size === 0) {
        this.topicListeners.delete(topic);
      }
      if (!this.hasTopicListeners()) {
        this.resetEventStreamBackoff();
        this.closeEventStream();
      }
    };
  }

  private ensureEventStream(): void {
    if (
      this.closed ||
      this.eventStreamSuspended ||
      this.sseExhausted ||
      this.sseUnauthorized ||
      this.eventSource ||
      !this.nativeBackend ||
      typeof window === "undefined"
    ) {
      return;
    }
    this.attachOnlineListener();
    if (typeof EventSource !== "function") return;
    this.clearReconnectTimer();
    this.setEventStreamState("reconnecting");
    const qs = this.sessionToken ? `?token=${encodeURIComponent(this.sessionToken)}` : "";
    const es = new EventSource(`${this.getHttpBaseUrl()}/api/events${qs}`);
    es.onopen = () => {
      if (this.eventSource !== es) return;
      const isReconnect =
        this.hadEventStreamOpen || this.hadEventStreamError || this.sseReconnectAttempts > 0;
      this.sseReconnectAttempts = 0;
      this.sseExhausted = false;
      this.sseUnauthorized = false;
      this.sseGeneration += 1;
      this.abortAuthProbe();
      this.clearReconnectTimer();
      this.hadEventStreamOpen = true;
      this.hadEventStreamError = false;
      this.setEventStreamState("connected");
      this.emitEventStreamOpen(isReconnect);
    };
    es.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as { topic?: string; payload?: unknown };
        if (typeof parsed.topic === "string") {
          this.dispatchEvent(parsed.topic, parsed.payload);
        }
      } catch {
        // ignore keepalive
      }
    };
    es.onerror = () => {
      if (this.eventSource !== es) return;
      this.hadEventStreamError = true;
      if (es.readyState === EventSource.CLOSED) {
        this.closeEventStream();
        this.scheduleEventStreamReconnect();
        void this.probeEventStreamAuth();
        return;
      }
      if (es.readyState === EventSource.CONNECTING) {
        this.sseReconnectAttempts += 1;
        if (this.sseReconnectAttempts >= SSE_MAX_CONSECUTIVE_FAILURES) {
          this.closeEventStream();
          this.sseExhausted = true;
          this.setEventStreamState("exhausted");
          console.warn(
            `[boundless/sdk] SSE 连续连接失败 ${this.sseReconnectAttempts} 次，已暂停自动重试；等待网络恢复、后续 RPC 成功或手动重连。`,
          );
          return;
        }
        void this.probeEventStreamAuth();
        return;
      }
      this.setEventStreamState("reconnecting");
    };
    this.eventSource = es;
  }

  private dispatchEvent(topic: string, payload: unknown): void {
    const bucket = this.topicListeners.get(topic);
    if (!bucket) return;
    for (const fn of bucket) {
      try {
        fn(payload);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  public close(): void {
    this.closed = true;
    this.detachOnlineListener();
    this.resetEventStreamBackoff();
    this.closeEventStream();
    this.topicListeners.clear();
    this.nativeStateListeners.clear();
    this.eventStreamOpenListeners.clear();
    this.eventStreamStateListeners.clear();
  }
}
