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
  readonly externalSnapshot?: { readonly seq: number; readonly jobs: readonly JobRecord[] } | null;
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
  const [cancellingIds, setCancellingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [clearing, setClearing] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapshotSeqRef = useRef(0);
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
      return;
    }
    const seq = ++snapshotSeqRef.current;
    setLoading(true);
    try {
      const res = (await backend.call("jobs.snapshot", {})) as unknown as {
        jobs?: JobRecord[];
      };
      if (unmountedRef.current || seq !== snapshotSeqRef.current) return;
      if (Array.isArray(res?.jobs)) {
        setJobs(res.jobs);
      }
    } catch (err) {
      if (unmountedRef.current || seq !== snapshotSeqRef.current) return;
      showMoteToast(err instanceof Error ? err.message : "读取任务队列失败", { tone: "error" });
    } finally {
      if (!unmountedRef.current && seq === snapshotSeqRef.current) {
        setLoading(false);
      }
    }
  }, [backend, nativeBackend]);

  useEffect(() => {
    if (!open || !nativeBackend) {
      if (!nativeBackend) setJobs([]);
      return;
    }
    void fetchSnapshot();
    const unsubUpdate = backend.subscribe("jobs.updated", (payload) => {
      snapshotSeqRef.current += 1;
      const nextJob = (payload as { job?: JobRecord } | null)?.job;
      if (!nextJob?.id) return;
      setJobs((prev) => {
        const idx = prev.findIndex((j) => j.id === nextJob.id);
        if (idx < 0) return [nextJob, ...prev];
        const copy = prev.slice();
        copy[idx] = nextJob;
        return copy;
      });
    });
    const unsubSnapshot = backend.subscribe("jobs.snapshot", (payload) => {
      snapshotSeqRef.current += 1;
      const list = (payload as { jobs?: JobRecord[] } | null)?.jobs;
      if (Array.isArray(list)) {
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
      unsubUpdate();
      unsubSnapshot();
      unsubOpen();
    };
  }, [backend, disableAutoReconnectFetch, fetchSnapshot, nativeBackend, open]);

  useEffect(() => {
    if (!open || !externalSnapshot) return;
    snapshotSeqRef.current += 1;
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
      await backend.call("jobs.cancel", { jobId });
      showMoteToast("已发送取消请求", { tone: "info" });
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
