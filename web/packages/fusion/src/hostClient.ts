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
}

export interface ConnectBoundlessOptions {
  readonly endpoint: string;
  readonly sessionToken?: string;
  readonly enabledWorkshopIds?: readonly string[];
  readonly includeNativeOnlyInWebMode?: boolean;
  readonly fetchImpl?: typeof fetch;
}

/**
 * BoundlessHostClient 是无界融合框架的宿主级状态机：
 * 负责连接/发现清单、筛选启用工坊节点，以及运行期一键热卸载。
 */
export class BoundlessHostClient {
  private snapshot: BoundlessHostSnapshot = {
    status: "unmounted",
    endpoint: null,
    manifest: null,
    enabledWorkshopIds: [],
    activeWorkshops: [],
    error: null,
  };
  private includeNativeOnly = false;
  private inflightConnect: {
    readonly endpoint: string;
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
  ): readonly BoundlessWorkshopManifest[] {
    if (!manifest) return [];
    const allowSet = new Set(enabledIds);
    return manifest.workshops.filter((w) => {
      if (!allowSet.has(w.id)) return false;
      if (w.requiresNativeBackend && !manifest.capabilities.nativeBackend && !this.includeNativeOnly) {
        return false;
      }
      return true;
    });
  }

  public async connect(opts: ConnectBoundlessOptions): Promise<BoundlessHostSnapshot> {
    const endpoint = normalizeBoundlessEndpoint(opts.endpoint);
    if (
      this.inflightConnect &&
      this.inflightConnect.endpoint === endpoint &&
      this.inflightConnect.fetchImpl === opts.fetchImpl
    ) {
      return this.inflightConnect.promise;
    }

    this.includeNativeOnly = Boolean(opts.includeNativeOnlyInWebMode);
    this.snapshot = {
      ...this.snapshot,
      status: "connecting",
      endpoint,
      sessionToken: opts.sessionToken,
      error: null,
    };
    this.emit();

    const task = (async (): Promise<BoundlessHostSnapshot> => {
      try {
        const manifest = await discoverBoundlessManifest(endpoint, { fetchImpl: opts.fetchImpl });
        const defaultEnabled =
          opts.enabledWorkshopIds && opts.enabledWorkshopIds.length > 0
            ? opts.enabledWorkshopIds.filter((id) => manifest.workshops.some((w) => w.id === id))
            : manifest.workshops.map((w) => w.id);
        this.snapshot = {
          status: "mounted",
          endpoint,
          sessionToken: opts.sessionToken,
          manifest,
          enabledWorkshopIds: defaultEnabled,
          activeWorkshops: this.recomputeActive(manifest, defaultEnabled),
          error: null,
        };
        this.emit();
        return this.snapshot;
      } catch (err) {
        this.snapshot = {
          status: "error",
          endpoint,
          sessionToken: opts.sessionToken,
          manifest: null,
          enabledWorkshopIds: [],
          activeWorkshops: [],
          error: err instanceof Error ? err.message : String(err),
        };
        this.emit();
        return this.snapshot;
      }
    })();

    const inflightEntry = { endpoint, fetchImpl: opts.fetchImpl, promise: task };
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
    this.inflightConnect = null;
    this.snapshot = {
      status: "unmounted",
      endpoint: null,
      sessionToken: undefined,
      manifest: null,
      enabledWorkshopIds: [],
      activeWorkshops: [],
      error: null,
    };
    this.emit();
  }
}
