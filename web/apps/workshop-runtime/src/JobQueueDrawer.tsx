import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, Copy, ExternalLink, FolderOpen, Loader2, Trash2, XCircle } from "lucide-react";
import {
  MoteBadge,
  MoteButton,
  MoteDrawer,
  showMoteToast,
  type BackendClient,
  type JobRecord,
} from "@boundless/workshop-sdk";

const TERMINAL_STATUSES = new Set<JobRecord["status"]>(["succeeded", "failed", "cancelled"]);

function mergeJobIntoList(base: readonly JobRecord[], nextJob: JobRecord): JobRecord[] {
  const idx = base.findIndex((j) => j.id === nextJob.id);
  if (idx < 0) return [nextJob, ...base];
  const existing = base[idx]!;
  if ((nextJob.updatedAt ?? 0) < (existing.updatedAt ?? 0)) {
    return base.slice();
  }
  const copy = base.slice();
  copy[idx] = nextJob;
  return copy;
}

export interface JobQueueExternalSnapshot {
  readonly seq: number;
  readonly jobs: readonly JobRecord[];
  readonly kind?: "snapshot" | "delta";
  readonly deltaJob?: JobRecord;
}

function statusBadge(status: JobRecord["status"]) {
  switch (status) {
    case "running":
      return { label: "执行中", tone: "accent" as const };
    case "queued":
      return { label: "排队中", tone: "neutral" as const };
    case "succeeded":
      return { label: "已完成", tone: "success" as const };
    case "cancelled":
      return { label: "已取消", tone: "warning" as const };
    case "failed":
    default:
      return { label: "失败", tone: "danger" as const };
  }
}

export interface JobQueueDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly backend: BackendClient;
  readonly nativeBackend: boolean;
  readonly externalSnapshot?: JobQueueExternalSnapshot | null;
  readonly disableAutoReconnectFetch?: boolean;
}

export const JobQueueDrawer: React.FC<JobQueueDrawerProps> = ({
  open,
  onClose,
  backend,
  nativeBackend,
  externalSnapshot,
  disableAutoReconnectFetch = false,
}) => {
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cancellingIds, setCancellingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [clearing, setClearing] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapshotSeqRef = useRef(0);
  const pendingUpdatesRef = useRef<Map<string, JobRecord>>(new Map());
  const lastConsumedExtSeqRef = useRef(0);
  const wasOpenRef = useRef(false);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  const fetchSnapshot = useCallback(async () => {
    if (!nativeBackend) {
      setJobs([]);
      setLoadError(null);
      return;
    }
    const seq = ++snapshotSeqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const res = (await backend.call("jobs.snapshot", {})) as unknown as {
        jobs?: JobRecord[];
      };
      if (unmountedRef.current || seq !== snapshotSeqRef.current) return;
      if (Array.isArray(res?.jobs)) {
        let merged = res.jobs.slice();
        for (const pending of pendingUpdatesRef.current.values()) {
          merged = mergeJobIntoList(merged, pending);
        }
        pendingUpdatesRef.current.clear();
        setJobs(merged);
      }
      setLoadError(null);
    } catch (err) {
      if (unmountedRef.current || seq !== snapshotSeqRef.current) return;
      const msg = err instanceof Error ? err.message : "读取任务队列失败";
      setLoadError(msg);
      showMoteToast(msg, { tone: "error" });
    } finally {
      if (!unmountedRef.current && seq === snapshotSeqRef.current) {
        setLoading(false);
      }
    }
  }, [backend, nativeBackend]);

  useEffect(() => {
    if (!open || !nativeBackend) {
      if (!nativeBackend) {
        pendingUpdatesRef.current.clear();
        setJobs([]);
        setLoadError(null);
      }
      return;
    }
    const recordPendingUpdate = (nextJob: JobRecord) => {
      const existing = pendingUpdatesRef.current.get(nextJob.id);
      if (!existing || (nextJob.updatedAt ?? 0) >= (existing.updatedAt ?? 0)) {
        pendingUpdatesRef.current.set(nextJob.id, nextJob);
      }
    };
    void fetchSnapshot();
    const unsubUpdate = backend.subscribe("jobs.updated", (payload) => {
      // 单条增量绝不自增 snapshotSeqRef，防止作废在途全量 fetchSnapshot()
      const nextJob = (payload as { job?: JobRecord } | null)?.job;
      if (!nextJob?.id) return;
      recordPendingUpdate(nextJob);
      setLoadError(null);
      setJobs((prev) => mergeJobIntoList(prev, nextJob));
    });
    const unsubSnapshot = backend.subscribe("jobs.snapshot", (payload) => {
      snapshotSeqRef.current += 1;
      pendingUpdatesRef.current.clear();
      const list = (payload as { jobs?: JobRecord[] } | null)?.jobs;
      if (Array.isArray(list)) {
        setLoadError(null);
        setLoading(false);
        setJobs(list);
      }
    });
    const unsubOpen = disableAutoReconnectFetch
      ? () => {}
      : backend.subscribeEventStreamOpen(({ isReconnect }) => {
          if (isReconnect) {
            void fetchSnapshot();
          }
        });
    return () => {
      snapshotSeqRef.current += 1;
      pendingUpdatesRef.current.clear();
      unsubUpdate();
      unsubSnapshot();
      unsubOpen();
    };
  }, [backend, disableAutoReconnectFetch, fetchSnapshot, nativeBackend, open]);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      // 打开抽屉瞬间记录既有 externalSnapshot 序号，避免陈旧快照作废刚发起的 fetchSnapshot()
      wasOpenRef.current = true;
      if (externalSnapshot && externalSnapshot.seq > lastConsumedExtSeqRef.current) {
        lastConsumedExtSeqRef.current = externalSnapshot.seq;
      }
      return;
    }
    if (!externalSnapshot) return;
    if (externalSnapshot.seq <= lastConsumedExtSeqRef.current) return;
    lastConsumedExtSeqRef.current = externalSnapshot.seq;
    if (externalSnapshot.kind === "delta" && externalSnapshot.deltaJob) {
      const nextJob = externalSnapshot.deltaJob;
      const existing = pendingUpdatesRef.current.get(nextJob.id);
      if (!existing || (nextJob.updatedAt ?? 0) >= (existing.updatedAt ?? 0)) {
        pendingUpdatesRef.current.set(nextJob.id, nextJob);
      }
      setLoadError(null);
      setJobs((prev) => mergeJobIntoList(prev, nextJob));
      return;
    }
    snapshotSeqRef.current += 1;
    pendingUpdatesRef.current.clear();
    setLoadError(null);
    setLoading(false);
    setJobs([...externalSnapshot.jobs]);
  }, [externalSnapshot, open]);

  const handleShowInFolder = async (targetPath: string) => {
    try {
      await backend.call("host.showInFolder", { path: targetPath });
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "定位输出目录失败", { tone: "error" });
    }
  };

  const handleOpenPath = async (targetPath: string) => {
    try {
      await backend.call("host.openPath", { path: targetPath });
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "打开输出文件失败", { tone: "error" });
    }
  };

  const handleCopyText = async (text: string, key: string) => {
    try {
      await backend.call("host.writeClipboard", { text });
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
      }
      setCopiedKey(key);
      copiedTimerRef.current = setTimeout(() => {
        copiedTimerRef.current = null;
        if (!unmountedRef.current) setCopiedKey(null);
      }, 1800);
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "复制失败", { tone: "error" });
    }
  };

  const handleCancel = async (jobId: string) => {
    if (cancellingIds.has(jobId)) return;
    setCancellingIds((prev) => {
      const next = new Set(prev);
      next.add(jobId);
      return next;
    });
    try {
      const res = (await backend.call("jobs.cancel", { jobId })) as unknown as {
        cancelled?: boolean;
      };
      if (res?.cancelled === false) {
        showMoteToast("任务已结束或无法取消", { tone: "info" });
        void fetchSnapshot();
      } else {
        showMoteToast("已发送取消请求", { tone: "info" });
      }
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "取消任务失败", { tone: "error" });
    } finally {
      setCancellingIds((prev) => {
        const next = new Set(prev);
        next.delete(jobId);
        return next;
      });
    }
  };

  const handleClearCompleted = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      const res = (await backend.call("jobs.clearCompleted", {})) as unknown as {
        removed?: number;
      };
      setJobs((prev) => prev.filter((j) => !TERMINAL_STATUSES.has(j.status)));
      showMoteToast(`已清理 ${res?.removed ?? 0} 条已完成记录`, { tone: "success" });
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "清理已完成任务失败", { tone: "error" });
    } finally {
      setClearing(false);
    }
  };

  const activeCount = jobs.filter((j) => j.status === "queued" || j.status === "running").length;
  const terminalCount = jobs.filter((j) => TERMINAL_STATUSES.has(j.status)).length;

  return (
    <MoteDrawer
      open={open}
      onClose={onClose}
      title="后台任务队列"
      subtitle={nativeBackend ? `进行中 ${activeCount} · 历史记录 ${jobs.length}` : "未连接本地引擎"}
      testId="job-queue-drawer"
      width="420px"
      footer={
        nativeBackend ? (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>
              实时同步本地引擎执行状态
            </span>
            <MoteButton
              size="sm"
              variant="secondary"
              disabled={clearing || terminalCount === 0}
              icon={<Trash2 size={12} />}
              onClick={() => void handleClearCompleted()}
            >
              {clearing ? "清理中..." : `清理已完成 (${terminalCount})`}
            </MoteButton>
          </div>
        ) : undefined
      }
    >
      {!nativeBackend ? (
        <div
          className="flex h-full min-h-[200px] items-center justify-center p-4 text-center text-xs"
          style={{ color: "var(--mote-text-secondary)" }}
        >
          未连接本地引擎，后台任务队列仅在连接本地引擎后可用。
        </div>
      ) : loading && jobs.length === 0 ? (
        <div
          className="flex h-full min-h-[200px] items-center justify-center gap-2 text-xs"
          style={{ color: "var(--mote-text-secondary)" }}
        >
          <Loader2 size={14} className="animate-spin" />
          <span>正在读取任务列表...</span>
        </div>
      ) : loadError && jobs.length === 0 ? (
        <div
          data-testid="job-queue-error"
          className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2.5 p-4 text-center text-xs"
          style={{ color: "var(--mote-text-secondary)" }}
        >
          <XCircle size={18} style={{ color: "var(--mote-danger)" }} />
          <span className="max-w-[300px] break-words">{loadError}</span>
          <MoteButton
            size="sm"
            variant="secondary"
            data-testid="job-queue-retry-btn"
            onClick={() => void fetchSnapshot()}
          >
            重试
          </MoteButton>
        </div>
      ) : jobs.length === 0 ? (
        <div
          className="flex h-full min-h-[200px] items-center justify-center p-4 text-center text-xs"
          style={{ color: "var(--mote-text-tertiary)" }}
        >
          当前暂无后台任务
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {jobs.map((job) => {
            const meta = statusBadge(job.status);
            const active = job.status === "queued" || job.status === "running";
            const pct = Math.max(0, Math.min(100, Math.round(job.progress ?? 0)));
            const cancelling = cancellingIds.has(job.id);
            return (
              <div
                key={job.id}
                data-testid={`job-item-${job.id}`}
                className="flex flex-col gap-2 rounded-[10px] p-3"
                style={{
                  backgroundColor: "var(--mote-surface-subtle)",
                  border: "1px solid var(--mote-border)",
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold" style={{ color: "var(--mote-text-primary)" }}>
                      {job.title}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>
                      <span>{job.stage || meta.label}</span>
                      {job.detail && <span className="truncate">{job.detail}</span>}
                    </div>
                  </div>
                  <MoteBadge tone={meta.tone} dot>
                    {meta.label}
                  </MoteBadge>
                </div>

                {active && (
                  <div className="flex items-center gap-2">
                    <div
                      className="h-1.5 flex-1 overflow-hidden rounded-full"
                      style={{ backgroundColor: "var(--mote-border)" }}
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: "var(--mote-accent)",
                        }}
                      />
                    </div>
                    <span className="w-8 text-right font-mono text-[10px] tabular-nums" style={{ color: "var(--mote-text-secondary)" }}>
                      {pct}%
                    </span>
                    <MoteButton
                      size="sm"
                      variant="ghost"
                      disabled={cancelling}
                      onClick={() => void handleCancel(job.id)}
                    >
                      {cancelling ? "取消中" : "取消"}
                    </MoteButton>
                  </div>
                )}

                {job.status === "succeeded" && job.outputPath && (
                  <div className="flex flex-col gap-1.5">
                    <div
                      className="flex min-w-0 items-center gap-1.5 text-[11px]"
                      style={{ color: "var(--mote-success)" }}
                    >
                      <CheckCircle2 size={12} className="shrink-0" />
                      <span className="min-w-0 flex-1 truncate font-mono" title={job.outputPath}>
                        {job.outputPath}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {nativeBackend && (
                        <>
                          <button
                            type="button"
                            data-testid={`job-reveal-${job.id}`}
                            onClick={() => void handleShowInFolder(job.outputPath)}
                            className="mote-focus-ring inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[6px] border px-2 text-[11px] font-medium transition-colors hover:bg-[var(--mote-surface)]"
                            style={{
                              borderColor: "var(--mote-border)",
                              color: "var(--mote-text-secondary)",
                            }}
                          >
                            <FolderOpen size={11} className="shrink-0" />
                            <span>定位目录</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`job-open-${job.id}`}
                            onClick={() => void handleOpenPath(job.outputPath)}
                            className="mote-focus-ring inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[6px] border px-2 text-[11px] font-medium transition-colors hover:bg-[var(--mote-surface)]"
                            style={{
                              borderColor: "var(--mote-border)",
                              color: "var(--mote-text-secondary)",
                            }}
                          >
                            <ExternalLink size={11} className="shrink-0" />
                            <span>打开</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        data-testid={`job-copy-path-${job.id}`}
                        onClick={() => void handleCopyText(job.outputPath, `path:${job.id}`)}
                        className="mote-focus-ring inline-flex h-6 min-w-[72px] shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-[6px] border px-2 text-[11px] font-medium transition-colors hover:bg-[var(--mote-surface)]"
                        style={{
                          borderColor:
                            copiedKey === `path:${job.id}` ? "var(--mote-success)" : "var(--mote-border)",
                          color:
                            copiedKey === `path:${job.id}`
                              ? "var(--mote-success)"
                              : "var(--mote-text-secondary)",
                        }}
                      >
                        {copiedKey === `path:${job.id}` ? (
                          <Check size={11} className="shrink-0" />
                        ) : (
                          <Copy size={11} className="shrink-0" />
                        )}
                        <span>{copiedKey === `path:${job.id}` ? "已复制" : "复制路径"}</span>
                      </button>
                    </div>
                  </div>
                )}

                {(job.status === "failed" || job.status === "cancelled") && (() => {
                  const displayError =
                    job.errorMessage?.trim() ||
                    (job.status === "cancelled" ? "任务已取消" : "任务执行失败，未返回详细原因");
                  const isCopied = copiedKey === `err:${job.id}`;
                  return (
                    <div className="flex flex-col gap-1.5">
                      <div
                        className="flex min-w-0 items-start gap-1.5 text-[11px]"
                        style={{
                          color: job.status === "failed" ? "var(--mote-danger)" : "var(--mote-warning)",
                        }}
                      >
                        <XCircle size={12} className="mt-0.5 shrink-0" />
                        <span className="min-w-0 flex-1 break-words">{displayError}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`job-copy-error-${job.id}`}
                          onClick={() => void handleCopyText(displayError, `err:${job.id}`)}
                          className="mote-focus-ring inline-flex h-6 min-w-[72px] shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-[6px] border px-2 text-[11px] font-medium transition-colors hover:bg-[var(--mote-surface)]"
                          style={{
                            borderColor: isCopied ? "var(--mote-success)" : "var(--mote-border)",
                            color: isCopied ? "var(--mote-success)" : "var(--mote-text-secondary)",
                          }}
                        >
                          {isCopied ? (
                            <Check size={11} className="shrink-0" />
                          ) : (
                            <Copy size={11} className="shrink-0" />
                          )}
                          <span>{isCopied ? "已复制" : "复制报错"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}
    </MoteDrawer>
  );
};
