import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Link2,
  ListChecks,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { showMoteToast, useAppEnvironment } from "@boundless/workshop-sdk";
import { formatBytes, useScopedStore, useStore } from "@boundless/workshop-sdk";
import { useMoteNavigation } from "@boundless/workshop-sdk";
import type { EngineCategory, EngineStatusSnapshot } from "@boundless/workshop-sdk";
import {
  MoteBadge,
  MoteButton,
  MoteCard,
  MoteConfirmDialog,
  MoteDialogFrame,
  MoteFilterPills,
  MoteIconButton,
  MoteInput,
  MoteSearchInput,
  MoteToolbar,
} from "@boundless/workshop-sdk";
import { createEnginesStore, EnginesStoreContext } from "./enginesStore";

const CategoryDefs: readonly { readonly id: EngineCategory; readonly label: string }[] = [
  { id: "all", label: "全部" },
  { id: "vision", label: "视觉 AI" },
  { id: "doc", label: "文档 PDF" },
  { id: "media", label: "音视频" },
  { id: "system", label: "系统极客" },
];

export interface EnginesPageProps {
  readonly authRequired?: boolean;
  readonly onAuthRequiredChange?: (next: boolean) => void;
}

export const EnginesPage: React.FC<EnginesPageProps> = ({ authRequired, onAuthRequiredChange }) => {
  const env = useAppEnvironment();
  const store = useScopedStore(() => createEnginesStore(env));
  return (
    <EnginesStoreContext.Provider store={store}>
      <EnginesPageView authRequired={authRequired} onAuthRequiredChange={onAuthRequiredChange} />
    </EnginesStoreContext.Provider>
  );
};

const EnginesPageView: React.FC<EnginesPageProps> = ({ authRequired, onAuthRequiredChange }) => {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();
  const store = EnginesStoreContext.useStoreApi();
  const snapshot = useStore(store, (s) => s.snapshot);
  const loading = useStore(store, (s) => s.loading);
  const loadError = useStore(store, (s) => s.loadError);
  const nativeUnavailable = useStore(store, (s) => s.nativeUnavailable);
  const activeCategory = useStore(store, (s) => s.activeCategory);
  const searchKeyword = useStore(store, (s) => s.searchKeyword);
  const rescanning = useStore(store, (s) => s.rescanning);
  const busyEngineIds = useStore(store, (s) => s.busyEngineIds);
  const busyModelIds = useStore(store, (s) => s.busyModelIds);
  const jobsById = useStore(store, (s) => s.jobsById);
  const cancellingJobIds = useStore(store, (s) => s.cancellingJobIds);
  const [recheckingNative, setRecheckingNative] = useState(false);
  const [localAuthRequired, setLocalAuthRequired] = useState(false);
  const effectiveAuthRequired = authRequired !== undefined ? authRequired : localAuthRequired;
  const updateAuthRequired = (next: boolean) => {
    setLocalAuthRequired(next);
    onAuthRequiredChange?.(next);
  };
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const scrolledHighlightRef = useRef<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const allEngines = snapshot?.engines ?? [];
  const allModels = snapshot?.models ?? [];

  const clearHighlightTimer = () => {
    if (highlightTimerRef.current !== null) {
      clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearHighlightTimer();
    };
  }, []);

  // 外部工坊通过 highlightEngineId 跳转进来时，自动解除遮蔽筛选
  useEffect(() => {
    const targetId = nav.highlightEngineId;
    if (!targetId || allEngines.length === 0) return;
    store.getState().ensureEngineVisible(targetId);
  }, [nav.highlightEngineId, allEngines.length, store]);

  const categoryItems = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of allEngines) {
      counts.set(e.spec.category, (counts.get(e.spec.category) ?? 0) + 1);
    }
    return CategoryDefs.map((c) => ({
      id: c.id,
      label: c.label,
      count: c.id === "all" ? allEngines.length : (counts.get(c.id) ?? 0),
    }));
  }, [allEngines]);

  const filteredEngines = useMemo(() => {
    const kw = searchKeyword.trim().toLowerCase();
    return allEngines.filter((item) => {
      if (activeCategory !== "all" && item.spec.category !== activeCategory) {
        return false;
      }
      if (!kw) return true;
      return (
        item.spec.name.toLowerCase().includes(kw) ||
        item.spec.summary.toLowerCase().includes(kw) ||
        item.spec.id.toLowerCase().includes(kw)
      );
    });
  }, [allEngines, activeCategory, searchKeyword]);

  // 卡片 ref 挂载完成后仅单次居中滚动，并在 3.5s 后自动清除高亮框
  useEffect(() => {
    const targetId = nav.highlightEngineId;
    if (!targetId) {
      scrolledHighlightRef.current = null;
      clearHighlightTimer();
      return;
    }
    const el = cardRefs.current[targetId];
    if (!el || scrolledHighlightRef.current === targetId) return;
    scrolledHighlightRef.current = targetId;
    if (typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    clearHighlightTimer();
    highlightTimerRef.current = setTimeout(() => {
      highlightTimerRef.current = null;
      nav.clearHighlightEngine();
    }, 3500);
  }, [nav, nav.highlightEngineId, filteredEngines]);

  const handleRecheckNative = async () => {
    if (recheckingNative) return;
    setRecheckingNative(true);
    try {
      const isAlreadyNative =
        typeof env.backend.isNativeBackendAvailable === "function" &&
        env.backend.isNativeBackendAvailable();
      if (isAlreadyNative) {
        await store.getState().loadSnapshot();
        return;
      }
      const baseUrl =
        (typeof env.backend.getHttpBaseUrl === "function" ? env.backend.getHttpBaseUrl() : "") ||
        (typeof window !== "undefined" ? window.location.origin : "");
      const resp = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/health`, { cache: "no-store" });
      const body = resp.ok
        ? ((await resp.json().catch(() => null)) as {
            ok?: boolean;
            service?: string;
            requireToken?: boolean;
          } | null)
        : null;
      if (body?.ok && body.service === "boundlessd") {
        const localToken =
          typeof env.backend.getSessionToken === "function" ? env.backend.getSessionToken() : "";
        if (body.requireToken === true && !localToken) {
          updateAuthRequired(true);
          showMoteToast("本地引擎已启用令牌鉴权，请通过宿主挂载并填写令牌后使用", {
            tone: "warning",
          });
          return;
        }
        updateAuthRequired(false);
        if (typeof env.backend.setHttpBaseUrl === "function" && baseUrl) {
          env.backend.setHttpBaseUrl(baseUrl);
        }
        if (typeof env.backend.setNativeBackendAvailable === "function") {
          env.backend.setNativeBackendAvailable(true);
        }
        await store.getState().loadSnapshot();
        showMoteToast("已连接本地引擎", { tone: "success" });
        return;
      }
      updateAuthRequired(false);
      showMoteToast("仍未检测到本地引擎，请确认服务已启动后重试", { tone: "warning" });
    } catch {
      updateAuthRequired(false);
      showMoteToast("仍未检测到本地引擎，请确认服务已启动后重试", { tone: "warning" });
    } finally {
      setRecheckingNative(false);
    }
  };

  const filteredModels = useMemo(() => {
    const kw = searchKeyword.trim().toLowerCase();
    return allModels.filter((m) => {
      if (activeCategory !== "all" && m.spec.category !== activeCategory) {
        return false;
      }
      if (!kw) return true;
      return (
        m.spec.name.toLowerCase().includes(kw) ||
        m.spec.summary.toLowerCase().includes(kw) ||
        m.spec.id.toLowerCase().includes(kw) ||
        m.spec.engineId.toLowerCase().includes(kw)
      );
    });
  }, [allModels, activeCategory, searchKeyword]);

  const hasActiveFilter = activeCategory !== "all" || searchKeyword.trim().length > 0;
  const isEmptyAfterFilter =
    !loading &&
    !loadError &&
    snapshot !== null &&
    filteredEngines.length === 0 &&
    filteredModels.length === 0;

  const statusMeta = (item: EngineStatusSnapshot) => {
    switch (item.status) {
      case "builtin":
        return { label: "内置", tone: "success" as const };
      case "ready":
        return {
          label:
            item.source === "system_path"
              ? "本机复用"
              : item.source === "custom_path"
                ? "已绑定"
                : "就绪",
          tone: "success" as const,
        };
      case "installing":
        return { label: "拉取中", tone: "accent" as const };
      case "error":
        return { label: "异常", tone: "danger" as const };
      default:
        return { label: "未安装", tone: "neutral" as const };
    }
  };

  if (nativeUnavailable) {
    return (
      <div
        className="flex h-full w-full items-center justify-center p-6"
        data-testid="engines-page"
      >
        <MoteCard
          data-testid="engines-native-unavailable"
          data-auth-required={effectiveAuthRequired ? "true" : "false"}
          className="flex max-w-md flex-col items-center gap-2.5 px-6 py-8 text-center"
        >
          <span
            className="inline-flex h-10 w-10 items-center justify-center rounded-[12px]"
            style={{
              backgroundColor: "var(--mote-warning-soft)",
              color: "var(--mote-warning)",
            }}
          >
            <AlertCircle size={20} />
          </span>
          <div className="text-[14px] font-semibold" style={{ color: "var(--mote-text-primary)" }}>
            {effectiveAuthRequired
              ? "本地引擎已运行，但已启用令牌鉴权"
              : "引擎中心需连接本地引擎后使用"}
          </div>
          <p className="text-xs leading-5" style={{ color: "var(--mote-text-secondary)" }}>
            {effectiveAuthRequired
              ? "请通过宿主挂载并传入会话令牌，或开发联调时附带 --dev-no-token 启动。"
              : "当前为纯 Web 模式，无法读取或管理本机工具。请启动本地引擎后重新连接，即可浏览、下载和绑定开源组件。"}
          </p>
          <MoteButton
            size="sm"
            variant="secondary"
            data-testid="engines-recheck-native-btn"
            disabled={recheckingNative}
            icon={<RefreshCw size={12} className={recheckingNative ? "animate-spin" : ""} />}
            onClick={() => void handleRecheckNative()}
          >
            {recheckingNative ? "检测中..." : "重新检测"}
          </MoteButton>
        </MoteCard>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-3.5 p-4" data-testid="engines-page">
      {/* 单行极简顶栏：分类胶囊 + 搜索 + 浓缩状态与快捷图标 */}
      <MoteToolbar>
        <MoteFilterPills
          items={categoryItems}
          value={activeCategory}
          onChange={(id) => {
            if (nav.highlightEngineId) nav.clearHighlightEngine();
            store.getState().selectCategory(id);
          }}
        />

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <MoteSearchInput
            value={searchKeyword}
            onChange={(v) => {
              if (nav.highlightEngineId) nav.clearHighlightEngine();
              store.getState().setSearchKeyword(v);
            }}
            placeholder="搜索引擎或模型..."
            ariaLabel="筛选开源引擎与模型"
            className="w-[180px]"
          />
          <div
            data-testid="engines-summary-pill"
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-mono text-[11px] font-semibold tabular-nums"
            style={{ backgroundColor: "var(--mote-surface-subtle)", color: "var(--mote-text-secondary)" }}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: "var(--mote-success)" }} />
            <span>
              已装 {snapshot?.readyCount ?? 0}/{snapshot?.totalCount ?? 0}
            </span>
            <span className="hidden sm:inline" style={{ color: "var(--mote-text-tertiary)" }}>
              ·
            </span>
            <span className="hidden sm:inline">占用 {formatBytes(snapshot?.totalDiskBytes ?? 0)}</span>
          </div>
          <MoteIconButton
            size="sm"
            data-testid="engines-open-job-drawer"
            title="打开后台任务队列"
            aria-label="打开后台任务队列"
            onClick={() => nav.openJobDrawer()}
          >
            <ListChecks size={14} />
          </MoteIconButton>
          <MoteIconButton
            size="sm"
            title="打开受管引擎目录"
            aria-label="打开受管引擎目录"
            disabled={!snapshot?.enginesDir}
            onClick={() => store.getState().openEnginesDir()}
          >
            <FolderOpen size={14} />
          </MoteIconButton>
          <MoteIconButton
            size="sm"
            title="重新扫描全部引擎"
            aria-label="重新扫描全部引擎"
            disabled={rescanning}
            onClick={() => void store.getState().rescan()}
          >
            <RefreshCw size={14} className={rescanning ? "animate-spin" : ""} />
          </MoteIconButton>
        </div>
      </MoteToolbar>

      {/* 初始加载状态 */}
      {loading && !snapshot && (
        <div data-testid="engines-loading">
          <MoteCard className="flex items-center justify-center gap-2.5 py-14">
            <Loader2 size={16} className="animate-spin" style={{ color: "var(--mote-accent)" }} />
            <span className="text-[13px]" style={{ color: "var(--mote-text-secondary)" }}>
              正在探测本机与受管开源引擎...
            </span>
          </MoteCard>
        </div>
      )}

      {/* 加载失败重试态 */}
      {!loading && loadError && !snapshot && (
        <div data-testid="engines-load-error">
          <MoteCard className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <AlertCircle size={22} style={{ color: "var(--mote-danger)" }} />
            <div className="flex flex-col gap-1">
              <span className="text-[14px] font-semibold" style={{ color: "var(--mote-text-primary)" }}>
                无法加载引擎中心状态
              </span>
              <span className="text-xs" style={{ color: "var(--mote-text-tertiary)" }}>
                {loadError}
              </span>
            </div>
            <MoteButton
              size="sm"
              variant="primary"
              icon={<RotateCcw size={12} />}
              onClick={() => void store.getState().loadSnapshot()}
            >
              重新加载
            </MoteButton>
          </MoteCard>
        </div>
      )}

      {/* 筛选零结果空态 */}
      {isEmptyAfterFilter && (
        <div data-testid="engines-empty-state">
          <MoteCard className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <span className="text-[13px] font-medium" style={{ color: "var(--mote-text-secondary)" }}>
              未找到匹配当前筛选条件的引擎或模型
            </span>
            {hasActiveFilter && (
              <MoteButton
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (nav.highlightEngineId) nav.clearHighlightEngine();
                  store.getState().resetFilters();
                }}
              >
                清空筛选条件
              </MoteButton>
            )}
          </MoteCard>
        </div>
      )}

      {/* 三列极净开源引擎网格 */}
      {filteredEngines.length > 0 && (
        <div
          className="grid gap-3.5"
          style={{ gridTemplateColumns: "repeat(auto-fill, minmax(308px, 1fr))" }}
        >
          {filteredEngines.map((item) => {
            const st = statusMeta(item);
            const highlighted = nav.highlightEngineId === item.spec.id;
            const isReady = item.status === "ready" || item.status === "builtin";
            const hasBindCta = !isReady && !item.canInstallAuto && item.spec.tier === "sidecar";
            const isSubmitting = busyEngineIds.has(item.spec.id);
            const activeJob =
              item.status === "installing" && item.installJobId
                ? jobsById[item.installJobId]
                : undefined;
            const jobPct = Math.max(0, Math.min(100, Math.round(activeJob?.progress ?? 0)));
            const isCancelling = Boolean(
              item.installJobId && cancellingJobIds.has(item.installJobId),
            );

            return (
              <div
                key={item.spec.id}
                ref={(el) => {
                  cardRefs.current[item.spec.id] = el;
                }}
                data-testid={`engine-card-${item.spec.id}`}
                data-highlighted={highlighted ? "true" : "false"}
                onClick={() => {
                  if (highlighted) nav.clearHighlightEngine();
                }}
              >
                <MoteCard
                  active={highlighted}
                  interactive
                  className="flex h-full flex-col justify-between gap-3 p-4"
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span
                            className="break-words text-[14px] font-semibold leading-snug"
                            style={{ color: "var(--mote-text-primary)" }}
                          >
                            {item.spec.name}
                          </span>
                          <MoteBadge tone={st.tone} dot>
                            {st.label}
                          </MoteBadge>
                        </div>
                        <div
                          className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]"
                          style={{ color: "var(--mote-text-tertiary)" }}
                        >
                          <span
                            className="rounded-[5px] px-1.5 py-0.5 font-mono text-[10px]"
                            style={{
                              backgroundColor: "var(--mote-surface-subtle)",
                              color: "var(--mote-text-secondary)",
                            }}
                          >
                            {item.spec.license}
                          </span>
                          {item.diskBytes > 0 ? (
                            <span className="font-mono">{formatBytes(item.diskBytes)}</span>
                          ) : item.spec.approxSizeMB > 0 ? (
                            <span className="font-mono">~{item.spec.approxSizeMB} MB</span>
                          ) : null}
                        </div>
                      </div>
                      <MoteIconButton
                        size="sm"
                        variant="ghost"
                        title="打开官方开源仓库"
                        aria-label={`打开 ${item.spec.name} 官方仓库`}
                        onClick={() => store.getState().openRepo(item.spec.repoUrl)}
                      >
                        <ExternalLink size={13} />
                      </MoteIconButton>
                    </div>

                    <p className="line-clamp-2 text-xs leading-5" style={{ color: "var(--mote-text-secondary)" }}>
                      {item.spec.summary}
                    </p>

                    {item.binaryPath && (
                      <div
                        className="truncate rounded-[8px] px-2.5 py-1 font-mono text-[11px]"
                        title={item.binaryPath}
                        style={{
                          backgroundColor: "var(--mote-surface-subtle)",
                          color: "var(--mote-text-tertiary)",
                        }}
                      >
                        {item.binaryPath}
                      </div>
                    )}

                    {item.customPathMissing && item.customPath && (
                      <div
                        data-testid={`engine-custom-missing-${item.spec.id}`}
                        className="rounded-[8px] px-2.5 py-1 text-[11px]"
                        style={{ backgroundColor: "var(--mote-warning-soft)", color: "var(--mote-warning)" }}
                      >
                        原绑定路径已失效：{item.customPath}（可点击绑定图标更新或清除）
                      </div>
                    )}

                    {item.lastError && (
                      <div
                        className="rounded-[8px] px-2.5 py-1 text-[11px]"
                        style={{ backgroundColor: "var(--mote-danger-soft)", color: "var(--mote-danger)" }}
                      >
                        {item.lastError}
                      </div>
                    )}

                    {item.status === "installing" && (
                      <div
                        data-testid={`engine-progress-${item.spec.id}`}
                        className="flex flex-col gap-1 rounded-[8px] px-2.5 py-2"
                        style={{ backgroundColor: "var(--mote-surface-subtle)" }}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate font-medium" style={{ color: "var(--mote-text-primary)" }}>
                            {activeJob?.stage || "准备下载"}
                          </span>
                          <span className="shrink-0 font-mono tabular-nums" style={{ color: "var(--mote-accent-text)" }}>
                            {jobPct}%
                          </span>
                        </div>
                        <div
                          className="h-1.5 w-full overflow-hidden rounded-full"
                          style={{ backgroundColor: "var(--mote-border)" }}
                        >
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${jobPct}%`, backgroundColor: "var(--mote-accent)" }}
                          />
                        </div>
                        {activeJob?.detail && (
                          <span className="truncate font-mono text-[10px]" style={{ color: "var(--mote-text-tertiary)" }}>
                            {activeJob.detail}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div
                    className="flex items-center justify-between gap-2 pt-2.5"
                    style={{ borderTop: "1px solid var(--mote-border)" }}
                  >
                    <span className="truncate font-mono text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>
                      {item.versionText ||
                        (item.spec.tier === "system_probe" ? "探测本机安装" : "按需校验拉取")}
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      {item.spec.tier !== "builtin" && !hasBindCta && (
                        <MoteIconButton
                          size="sm"
                          title="绑定本机自定义路径"
                          aria-label={`绑定 ${item.spec.name} 本机自定义路径`}
                          onClick={() => store.getState().openBindModal(item)}
                        >
                          <Link2 size={13} />
                        </MoteIconButton>
                      )}

                      {item.canUninstall && item.status !== "installing" && (
                        <MoteIconButton
                          size="sm"
                          variant="danger"
                          title="卸载托管引擎"
                          aria-label={`卸载 ${item.spec.name}`}
                          onClick={() =>
                            store.getState().setUninstallTarget({
                              kind: "engine",
                              id: item.spec.id,
                              name: item.spec.name,
                            })
                          }
                        >
                          <Trash2 size={13} />
                        </MoteIconButton>
                      )}

                      {item.status === "installing" ? (
                        <div className="flex items-center gap-1">
                          <MoteButton
                            size="sm"
                            variant="secondary"
                            disabled={isCancelling || !item.installJobId}
                            onClick={() => {
                              if (item.installJobId) {
                                void store.getState().cancelInstall(item.installJobId);
                              }
                            }}
                          >
                            {isCancelling ? "取消中" : "取消"}
                          </MoteButton>
                          <MoteButton
                            size="sm"
                            variant="ghost"
                            onClick={() => nav.openJobDrawer()}
                          >
                            队列
                          </MoteButton>
                        </div>
                      ) : !isReady && item.canInstallAuto ? (
                        <MoteButton
                          size="sm"
                          variant="primary"
                          disabled={isSubmitting}
                          icon={
                            isSubmitting ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <Download size={12} />
                            )
                          }
                          onClick={() => void store.getState().installEngine(item.spec.id, () => nav.openJobDrawer())}
                        >
                          {item.status === "error" ? "重试安装" : "安装"}
                        </MoteButton>
                      ) : !isReady && !item.canInstallAuto && item.spec.tier === "system_probe" ? (
                        <MoteButton
                          size="sm"
                          variant="secondary"
                          disabled={rescanning}
                          icon={<RefreshCw size={12} className={rescanning ? "animate-spin" : ""} />}
                          onClick={() => void store.getState().rescan(item.spec.id)}
                        >
                          {rescanning ? "探测中..." : "探测"}
                        </MoteButton>
                      ) : hasBindCta ? (
                        <MoteButton
                          size="sm"
                          variant="secondary"
                          data-testid={`engine-bind-cta-${item.spec.id}`}
                          icon={<Link2 size={12} />}
                          onClick={() => store.getState().openBindModal(item)}
                        >
                          绑定路径
                        </MoteButton>
                      ) : isReady ? (
                        <span
                          className="inline-flex h-7 items-center gap-1 rounded-[8px] px-2 text-[11px] font-semibold"
                          style={{ backgroundColor: "var(--mote-success-soft)", color: "var(--mote-success)" }}
                        >
                          <CheckCircle2 size={12} />
                          可用
                        </span>
                      ) : null}
                    </div>
                  </div>
                </MoteCard>
              </div>
            );
          })}
        </div>
      )}

      {/* 受管离线 AI 权重模型清单（随分类与关键词同步过滤） */}
      {filteredModels.length > 0 && (
        <div className="flex flex-col gap-2.5 pt-1" data-testid="engines-models-section">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold" style={{ color: "var(--mote-text-primary)" }}>
              离线 AI 推理权重模型 ({filteredModels.filter((m) => m.status === "ready").length}/
              {filteredModels.length} 就绪)
            </span>
            <span className="text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>
              配合 Sherpa-ONNX 在本地离线完成语音转文字与字幕生成
            </span>
          </div>
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))" }}>
            {filteredModels.map((m) => {
              const ready = m.status === "ready";
              const installing = m.status === "installing";
              const busy = busyModelIds.has(m.spec.id);
              const modelJob =
                installing && m.installJobId ? jobsById[m.installJobId] : undefined;
              const modelPct = Math.max(0, Math.min(100, Math.round(modelJob?.progress ?? 0)));
              const modelCancelling = Boolean(
                m.installJobId && cancellingJobIds.has(m.installJobId),
              );
              return (
                <div key={m.spec.id} data-testid={`model-card-${m.spec.id}`}>
                  <MoteCard className="flex h-full flex-col justify-between gap-2.5 p-4">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-semibold">{m.spec.name}</span>
                      <MoteBadge
                        tone={ready ? "success" : installing ? "accent" : m.status === "error" ? "danger" : "neutral"}
                        dot
                      >
                        {ready
                          ? "就绪"
                          : installing
                            ? "下载中"
                            : m.status === "error"
                              ? "异常"
                              : `~${m.spec.approxSizeMB} MB`}
                      </MoteBadge>
                    </div>
                    <p className="text-xs leading-5" style={{ color: "var(--mote-text-secondary)" }}>
                      {m.spec.summary}
                    </p>
                    {m.modelDir && (
                      <div
                        className="truncate rounded-[7px] px-2 py-1 font-mono text-[10px]"
                        title={m.modelDir}
                        style={{
                          backgroundColor: "var(--mote-surface-subtle)",
                          color: "var(--mote-text-tertiary)",
                        }}
                      >
                        {m.modelDir}
                      </div>
                    )}
                    {m.lastError && (
                      <div
                        className="rounded-[7px] px-2 py-1 text-[11px]"
                        style={{ backgroundColor: "var(--mote-danger-soft)", color: "var(--mote-danger)" }}
                      >
                        {m.lastError}
                      </div>
                    )}
                    {installing && (
                      <div
                        data-testid={`model-progress-${m.spec.id}`}
                        className="flex flex-col gap-1 rounded-[8px] px-2.5 py-2"
                        style={{ backgroundColor: "var(--mote-surface-subtle)" }}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate font-medium" style={{ color: "var(--mote-text-primary)" }}>
                            {modelJob?.stage || "准备下载"}
                          </span>
                          <span className="shrink-0 font-mono tabular-nums" style={{ color: "var(--mote-accent-text)" }}>
                            {modelPct}%
                          </span>
                        </div>
                        <div
                          className="h-1.5 w-full overflow-hidden rounded-full"
                          style={{ backgroundColor: "var(--mote-border)" }}
                        >
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${modelPct}%`, backgroundColor: "var(--mote-accent)" }}
                          />
                        </div>
                        {modelJob?.detail && (
                          <span className="truncate font-mono text-[10px]" style={{ color: "var(--mote-text-tertiary)" }}>
                            {modelJob.detail}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-2" style={{ borderTop: "1px solid var(--mote-border)" }}>
                    <span className="font-mono text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>
                      {m.spec.license} {m.diskBytes > 0 ? `· ${formatBytes(m.diskBytes)}` : ""}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {m.canUninstall && !installing && (
                        <MoteIconButton
                          size="sm"
                          variant="danger"
                          title="卸载模型"
                          aria-label={`卸载模型 ${m.spec.name}`}
                          onClick={() =>
                            store.getState().setUninstallTarget({
                              kind: "model",
                              id: m.spec.id,
                              name: m.spec.name,
                            })
                          }
                        >
                          <Trash2 size={12} />
                        </MoteIconButton>
                      )}
                      {installing ? (
                        <div className="flex items-center gap-1">
                          <MoteButton
                            size="sm"
                            variant="secondary"
                            disabled={modelCancelling || !m.installJobId}
                            onClick={() => {
                              if (m.installJobId) {
                                void store.getState().cancelInstall(m.installJobId);
                              }
                            }}
                          >
                            {modelCancelling ? "取消中" : "取消"}
                          </MoteButton>
                          <MoteButton
                            size="sm"
                            variant="ghost"
                            onClick={() => nav.openJobDrawer()}
                          >
                            队列
                          </MoteButton>
                        </div>
                      ) : !ready ? (
                        <MoteButton
                          size="sm"
                          variant="primary"
                          disabled={busy}
                          icon={
                            busy ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />
                          }
                          onClick={() => void store.getState().installModel(m.spec.id, () => nav.openJobDrawer())}
                        >
                          {m.status === "error" ? "重试下载" : "一键下载模型"}
                        </MoteButton>
                      ) : (
                        <span
                          className="inline-flex h-7 items-center gap-1 rounded-[8px] px-2 text-[11px] font-semibold"
                          style={{ backgroundColor: "var(--mote-success-soft)", color: "var(--mote-success)" }}
                        >
                          <CheckCircle2 size={12} />
                          已就绪
                        </span>
                      )}
                    </div>
                  </div>
                </MoteCard>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <EnginesDialogsHost />
    </div>
  );
};

const EnginesDialogsHost: React.FC = () => {
  const store = EnginesStoreContext.useStoreApi();
  const bindModal = EnginesStoreContext.useSelector((s) => s.bindModal);
  const bindPathDraft = EnginesStoreContext.useSelector((s) => s.bindPathDraft);
  const bindError = EnginesStoreContext.useSelector((s) => s.bindError);
  const submittingBind = EnginesStoreContext.useSelector((s) => s.submittingBind);
  const uninstallTarget = EnginesStoreContext.useSelector((s) => s.uninstallTarget);
  const uninstalling = EnginesStoreContext.useSelector((s) => s.uninstalling);

  return (
    <>
      <MoteDialogFrame
        open={bindModal !== null}
        onClose={() => store.getState().closeBindModal()}
        title={bindModal ? `绑定 ${bindModal.engineName} 本机路径` : "绑定本机已安装引擎路径"}
        subtitle="指向本机已部署的可执行文件，零重复下载直接复用。"
        size="sm"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <div>
              {(bindModal?.source === "custom_path" || Boolean(bindModal?.customPath)) && (
                <MoteButton
                  variant="ghost"
                  data-testid="engines-clear-bind-btn"
                  disabled={submittingBind}
                  onClick={() => void store.getState().submitCustomPath("")}
                >
                  清除绑定
                </MoteButton>
              )}
            </div>
            <div className="flex items-center gap-2">
              <MoteButton
                variant="secondary"
                disabled={submittingBind}
                onClick={() => store.getState().closeBindModal()}
              >
                取消
              </MoteButton>
              <MoteButton
                variant="primary"
                disabled={submittingBind}
                onClick={() => void store.getState().submitCustomPath()}
              >
                {submittingBind ? "验证中..." : "保存验证"}
              </MoteButton>
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-2.5">
          {bindModal?.customPathMissing && bindModal.customPath && (
            <div
              data-testid="engines-bind-missing-notice"
              className="rounded-[8px] px-2.5 py-1.5 text-[11px]"
              style={{ backgroundColor: "var(--mote-warning-soft)", color: "var(--mote-warning)" }}
            >
              已保存的绑定路径已失效：
              <span className="ml-1 font-mono break-all">{bindModal.customPath}</span>
            </div>
          )}
          {bindModal?.currentPath && bindModal.source !== "custom_path" && (
            <div
              className="rounded-[8px] px-2.5 py-1.5 text-[11px]"
              style={{ backgroundColor: "var(--mote-surface-subtle)", color: "var(--mote-text-secondary)" }}
            >
              当前自动探测路径：
              <span className="ml-1 font-mono break-all" style={{ color: "var(--mote-text-primary)" }}>
                {bindModal.currentPath}
              </span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <MoteInput
              value={bindPathDraft}
              onChange={(e) => store.getState().setBindPathDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void store.getState().submitCustomPath();
                }
              }}
              placeholder={
                bindModal
                  ? `填写 ${bindModal.engineName} 可执行文件路径（留空清除绑定）`
                  : "填写本机可执行文件路径（留空清除绑定）"
              }
              aria-label="引擎可执行文件路径"
            />
            <MoteButton
              variant="secondary"
              disabled={submittingBind}
              onClick={() => void store.getState().pickBinaryAndFill()}
            >
              浏览
            </MoteButton>
          </div>
          <div className="flex h-[38px] items-center" aria-live="polite">
            {bindError ? (
              <div
                data-testid="engines-bind-error"
                title={bindError}
                className="line-clamp-2 w-full rounded-[8px] px-2.5 py-1.5 text-[11px] leading-[1.35]"
                style={{
                  backgroundColor: "var(--mote-danger-soft)",
                  color: "var(--mote-danger)",
                }}
              >
                {bindError}
              </div>
            ) : (
              <div className="px-0.5 text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>
                留空并保存可清除已有自定义绑定
              </div>
            )}
          </div>
        </div>
      </MoteDialogFrame>

      <MoteConfirmDialog
        open={uninstallTarget !== null}
        title={
          uninstallTarget
            ? uninstallTarget.kind === "model"
              ? `卸载离线模型「${uninstallTarget.name}」`
              : `卸载托管引擎「${uninstallTarget.name}」`
            : "卸载确认"
        }
        description={
          uninstallTarget?.kind === "model"
            ? "将删除 Boundless 受管模型目录中的离线权重文件以释放磁盘空间，后续可随时重新下载。"
            : "仅删除 Boundless 受管引擎目录文件，不影响系统 PATH 中的自有程序。"
        }
        confirmLabel={uninstalling ? "卸载中..." : "确认卸载"}
        danger
        onCancel={() => store.getState().setUninstallTarget(null)}
        onConfirm={() => void store.getState().confirmUninstall()}
      />
    </>
  );
};
