import type { AppEnvironment } from "@boundless/workshop-sdk";
import {
  createScopedStoreContext,
  createStore,
  type DisposableStoreApi,
} from "@boundless/workshop-sdk";
import { EnginesTraceKeys } from "./generated/traceKeys";
import type { EngineCategory, EngineHubSnapshot, EngineStatusSnapshot, JobRecord } from "@boundless/workshop-sdk";
import { showMoteToast } from "@boundless/workshop-sdk";

const VALID_CATEGORIES = new Set<EngineCategory>(["all", "vision", "doc", "media", "system"]);
const TERMINAL_JOB_STATUSES = new Set<JobRecord["status"]>(["succeeded", "failed", "cancelled"]);

export interface BindModalContext {
  readonly engineId: string;
  readonly engineName: string;
  readonly source: EngineStatusSnapshot["source"];
  readonly currentPath: string;
  readonly customPath: string;
  readonly customPathMissing: boolean;
}

export interface UninstallTarget {
  readonly kind: "engine" | "model";
  readonly id: string;
  readonly name: string;
}

export interface EnginesStoreState {
  readonly snapshot: EngineHubSnapshot | null;
  readonly loading: boolean;
  readonly loadError: string | null;
  readonly nativeUnavailable: boolean;
  readonly activeCategory: EngineCategory;
  readonly searchKeyword: string;
  readonly rescanning: boolean;
  readonly bindModal: BindModalContext | null;
  readonly bindPathDraft: string;
  readonly bindError: string | null;
  readonly submittingBind: boolean;
  readonly uninstallTarget: UninstallTarget | null;
  readonly uninstalling: boolean;
  readonly busyEngineIds: ReadonlySet<string>;
  readonly busyModelIds: ReadonlySet<string>;
  readonly jobsById: Readonly<Record<string, JobRecord>>;
  readonly cancellingJobIds: ReadonlySet<string>;

  readonly loadSnapshot: () => Promise<void>;
  readonly hydrateJobs: () => Promise<void>;
  readonly selectCategory: (cat: EngineCategory) => void;
  readonly setSearchKeyword: (kw: string) => void;
  readonly resetFilters: () => void;
  readonly ensureEngineVisible: (engineId: string) => void;
  readonly rescan: (targetEngineId?: string) => Promise<void>;
  readonly installEngine: (engineId: string, onOpenJobs?: () => void) => Promise<void>;
  readonly installModel: (modelId: string, onOpenJobs?: () => void) => Promise<void>;
  readonly cancelInstall: (jobId: string) => Promise<void>;
  readonly openBindModal: (item: EngineStatusSnapshot) => void;
  readonly closeBindModal: () => void;
  readonly setBindPathDraft: (val: string) => void;
  readonly pickBinaryAndFill: () => Promise<void>;
  readonly submitCustomPath: (overridePath?: string) => Promise<void>;
  readonly setUninstallTarget: (target: UninstallTarget | null) => void;
  readonly confirmUninstall: () => Promise<void>;
  readonly openEnginesDir: () => void;
  readonly openRepo: (url: string) => void;
}

export type EnginesStoreApi = DisposableStoreApi<EnginesStoreState>;

export const EnginesStoreContext = createScopedStoreContext<EnginesStoreState, EnginesStoreApi>(
  "EnginesStore",
);

export function createEnginesStore(env: AppEnvironment): EnginesStoreApi {
  let disposed = false;
  let snapshotSeq = 0;
  let jobsSeq = 0;
  let activeHydrateJobs = 0;
  const pendingJobUpdates = new Map<string, JobRecord>();

  const mergeJobRecord = (base: JobRecord | undefined, incoming: JobRecord): JobRecord => {
    if (!base) return incoming;
    return (incoming.updatedAt ?? 0) >= (base.updatedAt ?? 0) ? incoming : base;
  };

  const readTraceFilters = () => {
    const saved = env.traceManager.get(EnginesTraceKeys.enginesActiveCategory) as EngineCategory;
    const activeCategory: EngineCategory = VALID_CATEGORIES.has(saved) ? saved : "all";
    const searchKeyword = env.traceManager.get(EnginesTraceKeys.enginesSearchKeyword);
    return { activeCategory, searchKeyword };
  };

  const initialFilters = readTraceFilters();

  const store = createStore<EnginesStoreState>()((set, get) => {
    const setEngineBusy = (id: string, busy: boolean) => {
      set((s) => {
        const next = new Set(s.busyEngineIds);
        if (busy) next.add(id);
        else next.delete(id);
        return { busyEngineIds: next };
      });
    };

    const setModelBusy = (id: string, busy: boolean) => {
      set((s) => {
        const next = new Set(s.busyModelIds);
        if (busy) next.add(id);
        else next.delete(id);
        return { busyModelIds: next };
      });
    };

    return {
      snapshot: null,
      loading: true,
      loadError: null,
      nativeUnavailable: false,
      activeCategory: initialFilters.activeCategory,
      searchKeyword: initialFilters.searchKeyword,
      rescanning: false,
      bindModal: null,
      bindPathDraft: "",
      bindError: null,
      submittingBind: false,
      uninstallTarget: null,
      uninstalling: false,
      busyEngineIds: new Set<string>(),
      busyModelIds: new Set<string>(),
      jobsById: {},
      cancellingJobIds: new Set<string>(),

      hydrateJobs: async () => {
        const nativeAvailable =
          typeof env.backend.isNativeBackendAvailable === "function"
            ? env.backend.isNativeBackendAvailable()
            : true;
        if (!nativeAvailable) return;
        const reqSeq = ++jobsSeq;
        activeHydrateJobs += 1;
        try {
          const res = (await env.backend.call("jobs.snapshot", {})) as unknown as {
            jobs?: JobRecord[];
          };
          if (!disposed && reqSeq === jobsSeq && Array.isArray(res?.jobs)) {
            const next: Record<string, JobRecord> = {};
            for (const j of res.jobs) {
              if (j?.id) next[j.id] = j;
            }
            for (const [id, pending] of pendingJobUpdates) {
              next[id] = mergeJobRecord(next[id], pending);
            }
            pendingJobUpdates.clear();
            set({ jobsById: next });
          }
        } catch {
          // 任务列表水合失败不阻断引擎卡片展示
        } finally {
          activeHydrateJobs = Math.max(0, activeHydrateJobs - 1);
          if (activeHydrateJobs === 0) {
            pendingJobUpdates.clear();
          }
        }
      },

      loadSnapshot: async () => {
        const nativeAvailable =
          typeof env.backend.isNativeBackendAvailable === "function"
            ? env.backend.isNativeBackendAvailable()
            : true;
        if (!nativeAvailable) {
          snapshotSeq += 1;
          if (!disposed) {
            set({ loading: false, loadError: null, nativeUnavailable: true });
          }
          return;
        }
        const reqSeq = ++snapshotSeq;
        if (!get().snapshot) {
          set({ loading: true, nativeUnavailable: false });
        }
        try {
          const snap = (await env.backend.call("engines.snapshot", {})) as unknown as EngineHubSnapshot;
          if (!disposed && reqSeq === snapshotSeq && snap) {
            set({ snapshot: snap, loading: false, loadError: null, nativeUnavailable: false });
            void get().hydrateJobs();
          }
        } catch (err) {
          if (!disposed && reqSeq === snapshotSeq) {
            const raw = err instanceof Error ? err.message : "加载引擎中心失败";
            const msg = /engines\.snapshot|boundlessd|NATIVE_BACKEND_UNAVAILABLE/i.test(raw)
              ? "无法连接本地引擎，请确认本地引擎已启动后重试"
              : raw;
            set({ loading: false, loadError: msg });
            showMoteToast(msg, { tone: "error" });
          }
        }
      },

      selectCategory: (cat) => {
        if (get().activeCategory !== cat) {
          set({ activeCategory: cat });
        }
        env.traceManager.set(EnginesTraceKeys.enginesActiveCategory, cat);
      },

      setSearchKeyword: (kw) => {
        if (get().searchKeyword !== kw) {
          set({ searchKeyword: kw });
        }
        env.traceManager.set(EnginesTraceKeys.enginesSearchKeyword, kw);
      },

      resetFilters: () => {
        get().selectCategory("all");
        get().setSearchKeyword("");
      },

      ensureEngineVisible: (engineId) => {
        const s = get();
        const target = s.snapshot?.engines.find((e) => e.spec.id === engineId);
        if (!target) return;

        if (s.activeCategory !== "all" && target.spec.category !== s.activeCategory) {
          s.selectCategory("all");
        }
        const kw = get().searchKeyword.trim().toLowerCase();
        if (kw) {
          const matched =
            target.spec.name.toLowerCase().includes(kw) ||
            target.spec.summary.toLowerCase().includes(kw) ||
            target.spec.id.toLowerCase().includes(kw);
          if (!matched) {
            get().setSearchKeyword("");
          }
        }
      },

      rescan: async (targetEngineId) => {
        if (get().rescanning) return;
        const reqSeq = ++snapshotSeq;
        set({ rescanning: true });
        try {
          const snap = (await env.backend.call("engines.rescan", {})) as unknown as EngineHubSnapshot;
          if (!disposed && reqSeq === snapshotSeq) {
            if (snap) {
              set({ snapshot: snap, loading: false, loadError: null });
            } else if (!get().snapshot) {
              set({ loading: false, loadError: "扫描引擎返回空结果" });
            }
          }
          if (targetEngineId && snap && Array.isArray(snap.engines)) {
            const target = snap.engines.find((e) => e.spec.id === targetEngineId);
            const rawName = target?.spec.name ?? targetEngineId;
            const name = rawName.replace(/\s*\(本机探测\)$/, "");
            if (target && (target.status === "ready" || target.status === "builtin")) {
              showMoteToast(
                target.binaryPath
                  ? `已检测到本机 ${name}：${target.binaryPath}`
                  : `已检测到本机 ${name}，可直接使用`,
                { tone: "success" },
              );
            } else {
              showMoteToast(`未在本机检测到 ${name}，可手动绑定路径`, { tone: "warning" });
            }
          } else {
            showMoteToast("已完成本机开源引擎重新扫描", { tone: "success" });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "扫描引擎失败";
          if (!disposed && reqSeq === snapshotSeq && !get().snapshot) {
            set({ loading: false, loadError: msg });
          }
          showMoteToast(msg, { tone: "error" });
        } finally {
          if (!disposed) set({ rescanning: false });
        }
      },

      installEngine: async (engineId, onOpenJobs) => {
        if (get().busyEngineIds.has(engineId)) return;
        setEngineBusy(engineId, true);
        try {
          const jobRec = (await env.backend.call("engines.install", { engineId })) as unknown as
            | JobRecord
            | undefined;
          if (!disposed && jobRec?.id) {
            snapshotSeq += 1;
            if (activeHydrateJobs > 0) {
              pendingJobUpdates.set(jobRec.id, mergeJobRecord(pendingJobUpdates.get(jobRec.id), jobRec));
            }
            set((s) => ({
              jobsById: {
                ...s.jobsById,
                [jobRec.id]: mergeJobRecord(s.jobsById[jobRec.id], jobRec),
              },
              snapshot: s.snapshot
                ? {
                    ...s.snapshot,
                    engines: s.snapshot.engines.map((e) =>
                      e.spec.id === engineId
                        ? { ...e, status: "installing", installJobId: jobRec.id, lastError: undefined }
                        : e,
                    ),
                  }
                : s.snapshot,
            }));
          }
          void get().loadSnapshot();
          showMoteToast("已提交后台下载任务", { tone: "info" });
          onOpenJobs?.();
        } catch (err) {
          showMoteToast(err instanceof Error ? err.message : "启动下载失败", { tone: "error" });
        } finally {
          if (!disposed) setEngineBusy(engineId, false);
        }
      },

      installModel: async (modelId, onOpenJobs) => {
        if (get().busyModelIds.has(modelId)) return;
        setModelBusy(modelId, true);
        try {
          const jobRec = (await env.backend.call("engines.installModel", { modelId })) as unknown as
            | JobRecord
            | undefined;
          if (!disposed && jobRec?.id) {
            snapshotSeq += 1;
            if (activeHydrateJobs > 0) {
              pendingJobUpdates.set(jobRec.id, mergeJobRecord(pendingJobUpdates.get(jobRec.id), jobRec));
            }
            set((s) => ({
              jobsById: {
                ...s.jobsById,
                [jobRec.id]: mergeJobRecord(s.jobsById[jobRec.id], jobRec),
              },
              snapshot: s.snapshot
                ? {
                    ...s.snapshot,
                    models: s.snapshot.models?.map((m) =>
                      m.spec.id === modelId
                        ? { ...m, status: "installing", installJobId: jobRec.id, lastError: undefined }
                        : m,
                    ),
                  }
                : s.snapshot,
            }));
          }
          void get().loadSnapshot();
          showMoteToast("已提交后台下载任务", { tone: "info" });
          onOpenJobs?.();
        } catch (err) {
          showMoteToast(err instanceof Error ? err.message : "下载模型失败", { tone: "error" });
        } finally {
          if (!disposed) setModelBusy(modelId, false);
        }
      },

      cancelInstall: async (jobId) => {
        if (!jobId || get().cancellingJobIds.has(jobId)) return;
        set((s) => {
          const next = new Set(s.cancellingJobIds);
          next.add(jobId);
          return { cancellingJobIds: next };
        });
        try {
          const res = (await env.backend.call("jobs.cancel", { jobId })) as unknown as {
            cancelled?: boolean;
          };
          if (res?.cancelled === false) {
            showMoteToast("任务已结束或无法取消", { tone: "info" });
            void get().loadSnapshot();
          } else {
            showMoteToast("已请求取消下载任务", { tone: "info" });
          }
        } catch (err) {
          showMoteToast(err instanceof Error ? err.message : "取消任务失败", { tone: "error" });
        } finally {
          if (!disposed) {
            set((s) => {
              const next = new Set(s.cancellingJobIds);
              next.delete(jobId);
              return { cancellingJobIds: next };
            });
          }
        }
      },

      openBindModal: (item) => {
        const savedCustom =
          item.customPath?.trim() || (item.source === "custom_path" ? item.binaryPath : "");
        set({
          bindModal: {
            engineId: item.spec.id,
            engineName: item.spec.name,
            source: item.source,
            currentPath: item.binaryPath,
            customPath: savedCustom,
            customPathMissing: Boolean(item.customPathMissing),
          },
          bindPathDraft: savedCustom,
          bindError: null,
          submittingBind: false,
        });
      },

      closeBindModal: () => {
        if (get().submittingBind) return;
        set({ bindModal: null, bindPathDraft: "", bindError: null });
      },

      setBindPathDraft: (val) => set({ bindPathDraft: val, bindError: null }),

      pickBinaryAndFill: async () => {
        try {
          const res = await env.backend.call("host.pickFile", {
            title: "选择本机已安装的引擎可执行文件",
          });
          if (!disposed && res?.path) {
            set({ bindPathDraft: res.path, bindError: null });
          }
        } catch (err) {
          const detail = err instanceof Error && err.message.trim() ? err.message.trim() : "打开文件选择器失败";
          showMoteToast(`${detail}，可手动填写路径`, { tone: "warning" });
        }
      },

      submitCustomPath: async (overridePath) => {
        const s = get();
        const modal = s.bindModal;
        if (!modal || s.submittingBind) return;
        const targetPath = (overridePath !== undefined ? overridePath : s.bindPathDraft).trim();
        const reqSeq = ++snapshotSeq;
        set({ submittingBind: true, bindError: null });
        try {
          const snap = (await env.backend.call("engines.bindCustomPath", {
            engineId: modal.engineId,
            binaryPath: targetPath,
          })) as unknown as EngineHubSnapshot;
          if (!disposed) {
            set({
              ...(reqSeq === snapshotSeq && snap ? { snapshot: snap, loading: false, loadError: null } : {}),
              submittingBind: false,
              bindModal: null,
              bindPathDraft: "",
              bindError: null,
            });
          }
          showMoteToast(targetPath ? "已更新引擎可执行路径" : "已清除自定义路径绑定", {
            tone: "success",
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "绑定路径失败";
          if (!disposed) {
            set((cur) => ({
              submittingBind: false,
              bindError: msg,
              ...(reqSeq === snapshotSeq && !cur.snapshot ? { loading: false, loadError: msg } : {}),
            }));
          }
        }
      },

      setUninstallTarget: (target) => {
        if (get().uninstalling && target === null) return;
        set({ uninstallTarget: target });
      },

      confirmUninstall: async () => {
        const s = get();
        const target = s.uninstallTarget;
        if (!target || s.uninstalling) return;
        const reqSeq = ++snapshotSeq;
        set({ uninstalling: true });
        try {
          const snap =
            target.kind === "model"
              ? ((await env.backend.call("engines.uninstallModel", {
                  modelId: target.id,
                })) as unknown as EngineHubSnapshot)
              : ((await env.backend.call("engines.uninstall", {
                  engineId: target.id,
                })) as unknown as EngineHubSnapshot);
          if (!disposed && reqSeq === snapshotSeq && snap) {
            set({ snapshot: snap, loading: false, loadError: null });
          }
          showMoteToast(
            target.kind === "model" ? "已卸载离线模型并释放磁盘空间" : "已安全清理 Boundless 托管引擎文件",
            { tone: "success" },
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : "卸载失败";
          if (!disposed && reqSeq === snapshotSeq && !get().snapshot) {
            set({ loading: false, loadError: msg });
          }
          showMoteToast(msg, { tone: "error" });
        } finally {
          if (!disposed) {
            set({ uninstalling: false, uninstallTarget: null });
          }
        }
      },

      openEnginesDir: () => {
        const dir = get().snapshot?.enginesDir;
        if (dir) {
          void env.backend.call("host.openPath", { path: dir }).catch((err) => {
            showMoteToast(err instanceof Error ? err.message : "打开受管引擎目录失败", {
              tone: "error",
            });
          });
        }
      },

      openRepo: (url) => {
        void env.backend.call("host.openExternal", { url }).catch(() => {
          window.open(url, "_blank", "noopener,noreferrer");
        });
      },
    };
  });

  const rescanSilent = async () => {
    const reqSeq = ++snapshotSeq;
    try {
      const snap = (await env.backend.call("engines.rescan", {})) as unknown as EngineHubSnapshot;
      if (!disposed && reqSeq === snapshotSeq && snap) {
        store.setState({ snapshot: snap, loading: false, loadError: null });
      }
    } catch (err) {
      if (!disposed && reqSeq === snapshotSeq && !store.getState().snapshot) {
        store.setState({
          loading: false,
          loadError: err instanceof Error ? err.message : "扫描引擎失败",
        });
      }
    }
  };

  const unsubTrace =
    typeof env.traceManager.subscribe === "function"
      ? env.traceManager.subscribe(() => {
          const next = readTraceFilters();
          const cur = store.getState();
          if (cur.activeCategory !== next.activeCategory || cur.searchKeyword !== next.searchKeyword) {
            store.setState(next);
          }
        })
      : () => {};

  const unsubEngines = env.backend.subscribe("engines.updated", (payload) => {
    if (!disposed && payload && typeof payload === "object") {
      snapshotSeq += 1;
      store.setState({
        snapshot: payload as unknown as EngineHubSnapshot,
        loading: false,
        loadError: null,
      });
    }
  });

  const unsubJobs = env.backend.subscribe("jobs.updated", (payload) => {
    if (disposed || !payload || typeof payload !== "object") return;
    const job = (payload as { job?: JobRecord }).job;
    if (!job?.id) return;
    if (activeHydrateJobs > 0) {
      pendingJobUpdates.set(job.id, mergeJobRecord(pendingJobUpdates.get(job.id), job));
    }
    store.setState((s) => ({
      jobsById: {
        ...s.jobsById,
        [job.id]: mergeJobRecord(s.jobsById[job.id], job),
      },
    }));
    if (!job.status || !TERMINAL_JOB_STATUSES.has(job.status)) return;
    if (job.kind !== "engine.install" && job.kind !== "engine.installModel") return;
    const snap = store.getState().snapshot;
    const stillInstalling =
      snap?.engines.some((e) => e.status === "installing" && e.installJobId === job.id) ||
      snap?.models?.some((m) => m.status === "installing" && m.installJobId === job.id);
    if (stillInstalling) {
      void rescanSilent();
    }
  });

  const unsubJobsSnapshot = env.backend.subscribe("jobs.snapshot", (payload) => {
    if (disposed || !payload || typeof payload !== "object") return;
    const list = (payload as { jobs?: JobRecord[] }).jobs;
    if (!Array.isArray(list)) return;
    jobsSeq += 1;
    pendingJobUpdates.clear();
    const next: Record<string, JobRecord> = {};
    for (const j of list) {
      if (j?.id) next[j.id] = j;
    }
    store.setState({ jobsById: next });
  });

  void store.getState().loadSnapshot();

  return Object.assign(store, {
    dispose: () => {
      disposed = true;
      unsubTrace();
      unsubJobs();
      unsubJobsSnapshot();
      unsubEngines();
    },
  });
}
