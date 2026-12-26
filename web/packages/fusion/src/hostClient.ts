import { discoverBoundlessManifest, normalizeBoundlessEndpoint } from "./discovery";
import type { BoundlessManifest, BoundlessWorkshopManifest } from "./protocol";

export type BoundlessConnectionStatus = "unmounted" | "connecting" | "mounted" | "error";

export interface BoundlessHostSnapshot {
  readonly status: BoundlessConnectionStatus;
  readonly endpoint: string | null;
  readonly sessionToken?: string;
  readonly manifest: BoundlessManifest | null;
  readonly enabledWorkshopIds: readonly string[];
  readonly activeWorkshops: readonly BoundlessWorkshopManifest[];
  readonly error: string | null;
  readonly connecting?: boolean;
  readonly switchError?: string | null;
}

export interface ConnectBoundlessOptions {
  readonly endpoint: string;
  readonly sessionToken?: string;
  readonly enabledWorkshopIds?: readonly string[];
  readonly includeNativeOnlyInWebMode?: boolean;
  readonly verifyAuth?: boolean;
  readonly fetchImpl?: typeof fetch;
}

const AUTH_INVALID_MSG = "访问令牌无效或缺失，请核对后重试";
const AUTH_TIMEOUT_MS = 6000;

async function verifyBoundlessAuth(
  endpoint: string,
  sessionToken: string | undefined,
  fetchImpl?: typeof fetch,
): Promise<void> {
  const fetchFn = fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (sessionToken) {
    headers["X-Boundless-Token"] = sessionToken;
  }

  try {
    const resp = await fetchFn(`${endpoint}/api/rpc`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        requestId: "boundless-auth-check",
        method: "host.status",
        params: {},
      }),
      signal: controller.signal,
    });
    if (resp.status === 401 || resp.status === 403) {
      throw new Error(AUTH_INVALID_MSG);
    }
    if (!resp.ok) {
      throw new Error(`校验本地引擎令牌失败 (HTTP ${resp.status})`);
    }
    const contentType = resp.headers?.get?.("content-type") ?? "";
    if (contentType && !/json/i.test(contentType)) {
      throw new Error("本地引擎鉴权响应格式异常");
    }
    const parsed = (await resp.json().catch(() => null)) as {
      ok?: unknown;
      error?: { code?: string; message?: string };
    } | null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("本地引擎鉴权响应格式异常");
    }
    if (parsed.ok === false) {
      if (parsed.error?.code === "UNAUTHORIZED") {
        throw new Error(AUTH_INVALID_MSG);
      }
      throw new Error(parsed.error?.message || "本地引擎鉴权校验失败");
    }
    if (parsed.ok !== true) {
      throw new Error("本地引擎鉴权响应格式异常");
    }
  } finally {
    clearTimeout(timer);
  }
}

function buildEnabledKey(ids?: readonly string[]): string {
  if (ids === undefined) return "__ALL__";
  return JSON.stringify([...ids].sort());
}

/**
 * BoundlessHostClient 是无界融合框架的宿主级状态机：
 * 负责连接/发现清单、令牌预校验、筛选启用工坊节点，以及运行期一键热卸载。
 */
export class BoundlessHostClient {
  private snapshot: BoundlessHostSnapshot = {
    status: "unmounted",
    endpoint: null,
    manifest: null,
    enabledWorkshopIds: [],
    activeWorkshops: [],
    error: null,
    connecting: false,
    switchError: null,
  };
  private includeNativeOnly = false;
  private connectSeq = 0;
  private inflightConnect: {
    readonly key: string;
    readonly fetchImpl?: typeof fetch;
    readonly promise: Promise<BoundlessHostSnapshot>;
  } | null = null;
  private readonly listeners = new Set<() => void>();

  public getSnapshot = (): BoundlessHostSnapshot => this.snapshot;

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private recomputeActive(
    manifest: BoundlessManifest | null,
    enabledIds: readonly string[],
    includeNativeOnly = this.includeNativeOnly,
  ): readonly BoundlessWorkshopManifest[] {
    if (!manifest) return [];
    const allowSet = new Set(enabledIds);
    return manifest.workshops.filter((w) => {
      if (!allowSet.has(w.id)) return false;
      if (w.requiresNativeBackend && !manifest.capabilities.nativeBackend && !includeNativeOnly) {
        return false;
      }
      return true;
    });
  }

  public async connect(opts: ConnectBoundlessOptions): Promise<BoundlessHostSnapshot> {
    const hasMountedSession = this.snapshot.status === "mounted" && this.snapshot.manifest !== null;
    const cleanToken = opts.sessionToken?.trim() || undefined;
    let endpoint: string;
    try {
      endpoint = normalizeBoundlessEndpoint(opts.endpoint);
    } catch (err) {
      this.connectSeq += 1;
      this.inflightConnect = null;
      const msg = err instanceof Error ? err.message : String(err);
      if (hasMountedSession) {
        this.snapshot = {
          ...this.snapshot,
          connecting: false,
          switchError: msg,
        };
      } else {
        this.snapshot = {
          status: "error",
          endpoint: opts.endpoint.trim() || null,
          sessionToken: cleanToken,
          manifest: null,
          enabledWorkshopIds: [],
          activeWorkshops: [],
          error: msg,
          connecting: false,
          switchError: null,
        };
      }
      this.emit();
      return this.snapshot;
    }

    const nextIncludeNativeOnly = Boolean(opts.includeNativeOnlyInWebMode);
    const shouldVerifyAuth = opts.verifyAuth !== false;
    const dedupeKey = JSON.stringify([
      endpoint,
      cleanToken ?? "",
      nextIncludeNativeOnly,
      buildEnabledKey(opts.enabledWorkshopIds),
      shouldVerifyAuth,
    ]);

    if (
      this.inflightConnect &&
      this.inflightConnect.key === dedupeKey &&
      this.inflightConnect.fetchImpl === opts.fetchImpl
    ) {
      return this.inflightConnect.promise;
    }

    const seq = ++this.connectSeq;
    if (hasMountedSession) {
      // 隔离探测：切换端点期间绝不提前清空已有健康会话与侧栏固定项
      this.snapshot = {
        ...this.snapshot,
        connecting: true,
        switchError: null,
      };
    } else {
      this.snapshot = {
        ...this.snapshot,
        status: "connecting",
        endpoint,
        sessionToken: cleanToken,
        error: null,
        connecting: true,
        switchError: null,
      };
    }
    this.emit();

    const task = (async (): Promise<BoundlessHostSnapshot> => {
      try {
        const manifest = await discoverBoundlessManifest(endpoint, { fetchImpl: opts.fetchImpl });
        if (seq !== this.connectSeq) {
          return this.snapshot;
        }
        if (manifest.capabilities.nativeBackend && shouldVerifyAuth) {
          await verifyBoundlessAuth(endpoint, cleanToken, opts.fetchImpl);
          if (seq !== this.connectSeq) {
            return this.snapshot;
          }
        }
        const resolvedEnabled =
          opts.enabledWorkshopIds !== undefined
            ? opts.enabledWorkshopIds.filter((id) => manifest.workshops.some((w) => w.id === id))
            : manifest.workshops.map((w) => w.id);
        this.includeNativeOnly = nextIncludeNativeOnly;
        this.snapshot = {
          status: "mounted",
          endpoint,
          sessionToken: cleanToken,
          manifest,
          enabledWorkshopIds: resolvedEnabled,
          activeWorkshops: this.recomputeActive(manifest, resolvedEnabled, nextIncludeNativeOnly),
          error: null,
          connecting: false,
          switchError: null,
        };
        this.emit();
        return this.snapshot;
      } catch (err) {
        if (seq !== this.connectSeq) {
          return this.snapshot;
        }
        const msg = err instanceof Error ? err.message : String(err);
        if (this.snapshot.status === "mounted" && this.snapshot.manifest !== null) {
          this.snapshot = {
            ...this.snapshot,
            connecting: false,
            switchError: msg,
          };
        } else {
          this.snapshot = {
            status: "error",
            endpoint,
            sessionToken: cleanToken,
            manifest: null,
            enabledWorkshopIds: [],
            activeWorkshops: [],
            error: msg,
            connecting: false,
            switchError: null,
          };
        }
        this.emit();
        return this.snapshot;
      }
    })();

    const inflightEntry = { key: dedupeKey, fetchImpl: opts.fetchImpl, promise: task };
    this.inflightConnect = inflightEntry;
    void task.finally(() => {
      if (this.inflightConnect === inflightEntry) {
        this.inflightConnect = null;
      }
    });
    return task;
  }

  public setEnabledWorkshops(ids: readonly string[]): void {
    const manifest = this.snapshot.manifest;
    if (!manifest) return;
    const valid = ids.filter((id) => manifest.workshops.some((w) => w.id === id));
    this.snapshot = {
      ...this.snapshot,
      enabledWorkshopIds: valid,
      activeWorkshops: this.recomputeActive(manifest, valid),
    };
    this.emit();
  }

  public toggleWorkshop(id: string): void {
    const cur = this.snapshot.enabledWorkshopIds;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    this.setEnabledWorkshops(next);
  }

  public uninstall(): void {
    this.connectSeq += 1;
    this.inflightConnect = null;
    this.snapshot = {
      status: "unmounted",
      endpoint: null,
      sessionToken: undefined,
      manifest: null,
      enabledWorkshopIds: [],
      activeWorkshops: [],
      error: null,
      connecting: false,
      switchError: null,
    };
    this.emit();
  }
}
