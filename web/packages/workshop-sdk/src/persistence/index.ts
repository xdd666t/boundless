import {
  DefaultOperationTraceValues,
  OperationTraceKeys,
  type CoreOperationTraceKey,
  type CoreOperationTraceKeyMap,
} from "./CoreTraceKeys";

export interface OperationTraceKeyMap extends CoreOperationTraceKeyMap {}
export type OperationTraceKey = keyof OperationTraceKeyMap;

export {
  DefaultOperationTraceValues,
  OperationTraceKeys,
  type CoreOperationTraceKey,
  type CoreOperationTraceKeyMap,
};

export interface TraceBackendTransport {
  call<T = unknown>(method: string, params?: unknown): Promise<T>;
  isNativeBackendAvailable?: () => boolean;
}

export type TraceMigrationFn = (
  raw: Readonly<Record<string, string>>,
  values: Record<string, string>,
) => void;

export interface TraceNamespaceRegistration {
  readonly prefix: string;
  readonly defaults: Readonly<Record<string, string>>;
  readonly migrate?: TraceMigrationFn;
}

const LOCAL_STORAGE_KEY = "boundless.operation_trace.v1";
const VALID_TRACE_KEY_RE = /^[a-z0-9_]+\.[a-z0-9_]+$/;

const registeredDefaults: Record<string, string> = { ...DefaultOperationTraceValues };
const registeredMigrations = new Map<string, TraceMigrationFn>();
const activeManagers = new Set<OperationTraceManager>();

export function registerTraceNamespace(reg: TraceNamespaceRegistration): void {
  const prefix = reg.prefix.trim();
  if (!prefix) return;
  for (const [k, v] of Object.entries(reg.defaults)) {
    registeredDefaults[k] = v;
  }
  if (reg.migrate) {
    registeredMigrations.set(prefix, reg.migrate);
  }
  for (const mgr of activeManagers) {
    mgr.applyNamespaceRegistration(prefix, reg.defaults, reg.migrate);
  }
}

export function registerTraceMigration(prefix: string, migrate: TraceMigrationFn): void {
  const clean = prefix.trim();
  if (!clean) return;
  registeredMigrations.set(clean, migrate);
  for (const mgr of activeManagers) {
    mgr.applyNamespaceMigration(migrate);
  }
}

export function getTraceDefaultValue(key: string): string {
  return registeredDefaults[key] ?? "";
}

export class OperationTraceManager {
  private readonly backend: TraceBackendTransport;
  private readonly values: Record<string, string> = { ...registeredDefaults };
  private readonly rawLocalCache: Record<string, string> = {};
  private readonly listeners = new Set<() => void>();
  private pending: Record<string, string> = {};
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private detachLifecycle: (() => void) | null = null;

  public constructor(opts: { backend: TraceBackendTransport }) {
    this.backend = opts.backend;
    this.hydrateFromLocalCache();
    this.attachLifecycleFlush();
    activeManagers.add(this);
  }

  private attachLifecycleFlush(): void {
    if (typeof window === "undefined") return;
    const onHide = () => this.flush();
    const onVisChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        this.flush();
      }
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("beforeunload", onHide);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisChange);
    }
    this.detachLifecycle = () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onHide);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisChange);
      }
    };
  }

  private hydrateFromLocalCache(): void {
    try {
      const raw = window.localStorage?.getItem(LOCAL_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const [key, val] of Object.entries(parsed)) {
        if (typeof val !== "string" || !VALID_TRACE_KEY_RE.test(key)) continue;
        this.rawLocalCache[key] = val;
        this.values[key] = val;
      }
      for (const migrate of registeredMigrations.values()) {
        migrate(this.rawLocalCache, this.values);
      }
    } catch {
      // ignore corrupted cache
    }
  }

  /** @internal */
  public applyNamespaceRegistration(
    _prefix: string,
    defaults: Readonly<Record<string, string>>,
    migrate?: TraceMigrationFn,
  ): void {
    let changed = false;
    for (const [k, defVal] of Object.entries(defaults)) {
      if (!(k in this.values)) {
        this.values[k] = this.rawLocalCache[k] ?? defVal;
        changed = true;
      }
    }
    if (migrate && Object.keys(this.rawLocalCache).length > 0) {
      const before = JSON.stringify(this.values);
      migrate(this.rawLocalCache, this.values);
      if (JSON.stringify(this.values) !== before) changed = true;
    }
    if (changed) this.emit();
  }

  /** @internal */
  public applyNamespaceMigration(migrate: TraceMigrationFn): void {
    if (Object.keys(this.rawLocalCache).length === 0) return;
    const before = JSON.stringify(this.values);
    migrate(this.rawLocalCache, this.values);
    if (JSON.stringify(this.values) !== before) this.emit();
  }

  private saveLocalCache(): void {
    try {
      window.localStorage?.setItem(LOCAL_STORAGE_KEY, JSON.stringify(this.values));
    } catch {
      // ignore
    }
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  public get(key: OperationTraceKey): string {
    return this.values[key] ?? getTraceDefaultValue(key);
  }

  public set(key: OperationTraceKey, value: string): void {
    if (this.values[key] === value) return;
    this.values[key] = value;
    this.rawLocalCache[key] = value;
    this.pending[key] = value;
    this.saveLocalCache();
    this.emit();
    this.scheduleFlush();
  }

  public setBatch(updates: Partial<Record<OperationTraceKey, string>>): void {
    let changed = false;
    for (const [k, v] of Object.entries(updates)) {
      if (typeof v !== "string" || this.values[k] === v) continue;
      this.values[k] = v;
      this.rawLocalCache[k] = v;
      this.pending[k] = v;
      changed = true;
    }
    if (!changed) return;
    this.saveLocalCache();
    this.emit();
    this.scheduleFlush();
  }

  public async hydrateFromBackend(): Promise<void> {
    if (this.backend.isNativeBackendAvailable && !this.backend.isNativeBackendAvailable()) {
      return;
    }
    try {
      const remote = await this.backend.call<Record<string, string>>("trace.snapshot", {});
      if (!remote || typeof remote !== "object") return;
      let changed = false;
      for (const [key, val] of Object.entries(remote)) {
        if (typeof val !== "string" || !VALID_TRACE_KEY_RE.test(key)) continue;
        this.rawLocalCache[key] = val;
        if (!(key in this.pending) && this.values[key] !== val) {
          this.values[key] = val;
          changed = true;
        }
      }
      if (changed) {
        this.saveLocalCache();
        this.emit();
      }
    } catch {
      // degrade silently to localStorage
    }
  }

  public flush(): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    const batch = { ...this.pending };
    this.pending = {};
    if (Object.keys(batch).length === 0) return;
    if (this.backend.isNativeBackendAvailable && !this.backend.isNativeBackendAvailable()) {
      return;
    }
    void this.backend.call("trace.writeBatch", { updates: batch }).catch(() => {
      this.pending = { ...batch, ...this.pending };
    });
  }

  public dispose(): void {
    this.flush();
    activeManagers.delete(this);
    this.detachLifecycle?.();
    this.detachLifecycle = null;
  }

  private scheduleFlush(): void {
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, 80);
  }
}
