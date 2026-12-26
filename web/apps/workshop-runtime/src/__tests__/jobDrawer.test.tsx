import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MoteOverlayProvider,
  MoteThemeProvider,
  type BackendClient,
  type JobRecord,
} from "@boundless/workshop-sdk";
import { JobQueueDrawer } from "../JobQueueDrawer";

afterEach(() => {
  cleanup();
});

function createMockBackend(initialJobs: JobRecord[]) {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const openListeners = new Set<(info: { isReconnect: boolean }) => void>();
  const call = vi.fn(async (method: string, params?: Record<string, unknown>) => {
    if (method === "jobs.snapshot") {
      return { jobs: initialJobs, activeCount: initialJobs.filter((j) => j.status === "running").length };
    }
    if (method === "jobs.cancel") {
      return { cancelled: true, jobId: params?.jobId };
    }
    if (method === "jobs.clearCompleted") {
      return { removed: initialJobs.filter((j) => j.status === "succeeded").length };
    }
    if (method === "host.showInFolder" || method === "host.openPath" || method === "host.writeClipboard") {
      return { ok: true };
    }
    return {};
  });
  const subscribe = vi.fn((topic: string, cb: (payload: unknown) => void) => {
    let set = listeners.get(topic);
    if (!set) {
      set = new Set();
      listeners.set(topic, set);
    }
    set.add(cb);
    return () => {
      set?.delete(cb);
    };
  });
  const subscribeEventStreamOpen = vi.fn((cb: (info: { isReconnect: boolean }) => void) => {
    openListeners.add(cb);
    return () => {
      openListeners.delete(cb);
    };
  });
  const emit = (topic: string, payload: unknown) => {
    listeners.get(topic)?.forEach((cb) => cb(payload));
  };
  const emitOpen = (isReconnect: boolean) => {
    openListeners.forEach((cb) => cb({ isReconnect }));
  };
  return {
    backend: { call, subscribe, subscribeEventStreamOpen } as unknown as BackendClient,
    call,
    emit,
    emitOpen,
  };
}

describe("JobQueueDrawer", () => {
  it("loads snapshot, reacts to jobs.updated SSE, cancels active job and clears completed jobs", async () => {
    const mock = createMockBackend([
      {
        id: "job-active",
        kind: "engine.install",
        title: "安装引擎 · FFmpeg",
        status: "running",
        progress: 35,
        stage: "下载中",
        detail: "10 / 30 MB",
        outputPath: "",
        errorMessage: "",
        createdAt: 100,
        updatedAt: 100,
      },
      {
        id: "job-done",
        kind: "engine.install",
        title: "安装引擎 · Ripgrep",
        status: "succeeded",
        progress: 100,
        stage: "已完成",
        detail: "",
        outputPath: "D:\\engines\\rg.exe",
        errorMessage: "",
        createdAt: 90,
        updatedAt: 95,
      },
    ]);

    render(
      <MoteThemeProvider>
        <MoteOverlayProvider>
          <JobQueueDrawer open onClose={vi.fn()} backend={mock.backend} nativeBackend />
        </MoteOverlayProvider>
      </MoteThemeProvider>,
    );

    expect(await screen.findByTestId("job-queue-drawer")).toBeTruthy();
    expect(await screen.findByTestId("job-item-job-active")).toBeTruthy();
    expect(screen.getByTestId("job-item-job-done")).toBeTruthy();

    act(() => {
      mock.emit("jobs.updated", {
        job: {
          id: "job-active",
          kind: "engine.install",
          title: "安装引擎 · FFmpeg",
          status: "running",
          progress: 78,
          stage: "解压中",
          detail: "23 / 30 MB",
          outputPath: "",
          errorMessage: "",
          createdAt: 100,
          updatedAt: 120,
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("job-item-job-active").textContent).toContain("78%");
      expect(screen.getByTestId("job-item-job-active").textContent).toContain("解压中");
    });

    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await waitFor(() => {
      expect(mock.call).toHaveBeenCalledWith("jobs.cancel", { jobId: "job-active" });
    });

    fireEvent.click(screen.getByRole("button", { name: "清理已完成 (1)" }));
    await waitFor(() => {
      expect(mock.call).toHaveBeenCalledWith("jobs.clearCompleted", {});
      expect(screen.queryByTestId("job-item-job-done")).toBeNull();
    });
  });

  it("renders pure-Web disconnected message without firing RPCs", () => {
    const mock = createMockBackend([]);
    render(
      <MoteThemeProvider>
        <MoteOverlayProvider>
          <JobQueueDrawer open onClose={vi.fn()} backend={mock.backend} nativeBackend={false} />
        </MoteOverlayProvider>
      </MoteThemeProvider>,
    );
    expect(screen.getByText(/后台任务队列仅在连接本地引擎后可用/)).toBeTruthy();
    expect(mock.call).not.toHaveBeenCalled();
  });

  it("supports reveal/open/copy path for succeeded jobs, fallback text + copy error for failed/cancelled, and reloads on SSE reconnect", async () => {
    const mock = createMockBackend([
      {
        id: "job-ok",
        kind: "media.export",
        title: "导出视频",
        status: "succeeded",
        progress: 100,
        stage: "已完成",
        detail: "",
        outputPath: "D:\\out\\video.mp4",
        errorMessage: "",
        createdAt: 10,
        updatedAt: 20,
      },
      {
        id: "job-fail-empty",
        kind: "doc.convert",
        title: "转换文档",
        status: "failed",
        progress: 20,
        stage: "转换失败",
        detail: "",
        outputPath: "",
        errorMessage: "",
        createdAt: 11,
        updatedAt: 21,
      },
      {
        id: "job-cancel-empty",
        kind: "vision.upscale",
        title: "图片放大",
        status: "cancelled",
        progress: 40,
        stage: "已取消",
        detail: "",
        outputPath: "",
        errorMessage: "",
        createdAt: 12,
        updatedAt: 22,
      },
    ]);

    render(
      <MoteThemeProvider>
        <MoteOverlayProvider>
          <JobQueueDrawer open onClose={vi.fn()} backend={mock.backend} nativeBackend />
        </MoteOverlayProvider>
      </MoteThemeProvider>,
    );

    expect(await screen.findByTestId("job-item-job-ok")).toBeTruthy();
    expect(screen.getByTestId("job-item-job-fail-empty").textContent).toContain(
      "任务执行失败，未返回详细原因",
    );
    expect(screen.getByTestId("job-item-job-cancel-empty").textContent).toContain("任务已取消");

    fireEvent.click(screen.getByTestId("job-reveal-job-ok"));
    fireEvent.click(screen.getByTestId("job-open-job-ok"));
    fireEvent.click(screen.getByTestId("job-copy-path-job-ok"));
    await waitFor(() => {
      expect(mock.call).toHaveBeenCalledWith("host.showInFolder", { path: "D:\\out\\video.mp4" });
      expect(mock.call).toHaveBeenCalledWith("host.openPath", { path: "D:\\out\\video.mp4" });
      expect(mock.call).toHaveBeenCalledWith("host.writeClipboard", { text: "D:\\out\\video.mp4" });
      expect(screen.getByTestId("job-copy-path-job-ok").textContent).toContain("已复制");
    });

    fireEvent.click(screen.getByTestId("job-copy-error-job-fail-empty"));
    await waitFor(() => {
      expect(mock.call).toHaveBeenCalledWith("host.writeClipboard", {
        text: "任务执行失败，未返回详细原因",
      });
    });

    // SSE 重连后应重新拉取 jobs.snapshot
    const callsBefore = mock.call.mock.calls.filter((c) => c[0] === "jobs.snapshot").length;
    act(() => {
      mock.emitOpen(true);
    });
    await waitFor(() => {
      const callsAfter = mock.call.mock.calls.filter((c) => c[0] === "jobs.snapshot").length;
      expect(callsAfter).toBe(callsBefore + 1);
    });
  });

  it("R2-P0-01: 打开抽屉时陈旧 externalSnapshot 不作废在途 fetchSnapshot()；支持 loadError 重试与 cancelled:false 刷新", async () => {
    const staleJob: JobRecord = {
      id: "job-stale",
      kind: "engine.install",
      title: "陈旧任务",
      status: "running",
      progress: 10,
      stage: "排队中",
      detail: "",
      outputPath: "",
      errorMessage: "",
      createdAt: 1,
      updatedAt: 1,
    };
    const freshJob: JobRecord = {
      id: "job-fresh",
      kind: "engine.install",
      title: "最新任务",
      status: "running",
      progress: 80,
      stage: "校验中",
      detail: "",
      outputPath: "",
      errorMessage: "",
      createdAt: 2,
      updatedAt: 2,
    };

    let mode: "deferred" | "fail" | "ok" = "deferred";
    let resolveDeferred!: (val: { jobs: JobRecord[]; activeCount: number }) => void;
    const listeners = new Map<string, Set<(payload: unknown) => void>>();
    const call = vi.fn(async (method: string) => {
      if (method === "jobs.snapshot") {
        if (mode === "deferred") {
          return new Promise((resolve) => {
            resolveDeferred = resolve;
          });
        }
        if (mode === "fail") {
          throw new Error("模拟读取失败");
        }
        return { jobs: [freshJob], activeCount: 1 };
      }
      if (method === "jobs.cancel") {
        return { cancelled: false };
      }
      return {};
    });
    const subscribe = vi.fn((topic: string, cb: (payload: unknown) => void) => {
      let set = listeners.get(topic);
      if (!set) {
        set = new Set();
        listeners.set(topic, set);
      }
      set.add(cb);
      return () => set?.delete(cb);
    });
    const backend = {
      call,
      subscribe,
      subscribeEventStreamOpen: vi.fn(() => () => {}),
    } as unknown as BackendClient;

    // 1. 打开抽屉时带着旧 externalSnapshot(seq:1) -> 不得作废刚发出的 fetchSnapshot()
    const { rerender } = render(
      <MoteThemeProvider>
        <MoteOverlayProvider>
          <JobQueueDrawer
            open
            onClose={vi.fn()}
            backend={backend}
            nativeBackend
            externalSnapshot={{ seq: 1, jobs: [staleJob] }}
            disableAutoReconnectFetch
          />
        </MoteOverlayProvider>
      </MoteThemeProvider>,
    );

    await act(async () => {
      resolveDeferred({ jobs: [freshJob], activeCount: 1 });
    });
    expect(await screen.findByTestId("job-item-job-fresh")).toBeTruthy();
    expect(screen.queryByTestId("job-item-job-stale")).toBeNull();

    // 2. 打开状态下收到严格更大 seq:2 的 externalSnapshot -> 立即更新
    rerender(
      <MoteThemeProvider>
        <MoteOverlayProvider>
          <JobQueueDrawer
            open
            onClose={vi.fn()}
            backend={backend}
            nativeBackend
            externalSnapshot={{ seq: 2, jobs: [{ ...freshJob, progress: 95 }] }}
            disableAutoReconnectFetch
          />
        </MoteOverlayProvider>
      </MoteThemeProvider>,
    );
    expect(screen.getByTestId("job-item-job-fresh").textContent).toContain("95%");

    // 3. jobs.cancel 返回 cancelled: false -> 提示「任务已结束或无法取消」并立即刷新快照
    mode = "ok";
    const snapBeforeCancel = call.mock.calls.filter((c) => c[0] === "jobs.snapshot").length;
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await waitFor(() => {
      expect(document.body.textContent).toContain("任务已结束或无法取消");
      expect(call.mock.calls.filter((c) => c[0] === "jobs.snapshot").length).toBe(
        snapBeforeCancel + 1,
      );
    });

    // 4. 读取失败且列表为空 -> 展示明确错误态 + 「重试」按钮，点击后恢复
    cleanup();
    mode = "fail";
    render(
      <MoteThemeProvider>
        <MoteOverlayProvider>
          <JobQueueDrawer
            open
            onClose={vi.fn()}
            backend={backend}
            nativeBackend
            disableAutoReconnectFetch
          />
        </MoteOverlayProvider>
      </MoteThemeProvider>,
    );
    expect(await screen.findByTestId("job-queue-error")).toBeTruthy();
    expect(screen.getByTestId("job-queue-error").textContent).toContain("模拟读取失败");
    expect(screen.queryByText("当前暂无后台任务")).toBeNull();

    mode = "ok";
    fireEvent.click(screen.getByTestId("job-queue-retry-btn"));
    expect(await screen.findByTestId("job-item-job-fresh")).toBeTruthy();
  });

  it("R2-REWORK-P1-01: fetchSnapshot() 在途时收到单条 jobs.updated(J5) 与 delta externalSnapshot 不作废全量快照且不卡死 loading", async () => {
    const mkJob = (id: string, title: string, progress: number, updatedAt: number): JobRecord => ({
      id,
      kind: "engine.install",
      title,
      status: "running",
      progress,
      stage: "下载中",
      detail: "",
      outputPath: "",
      errorMessage: "",
      createdAt: 1,
      updatedAt,
    });
    const j1 = mkJob("j1", "任务1", 10, 100);
    const j2 = mkJob("j2", "任务2", 20, 100);
    const j5Old = mkJob("j5", "任务5", 30, 100);
    const j5New = mkJob("j5", "任务5", 88, 200);
    const j5Delta = mkJob("j5", "任务5", 92, 250);

    let resolveSnap!: (val: { jobs: JobRecord[]; activeCount: number }) => void;
    const listeners = new Map<string, Set<(payload: unknown) => void>>();
    const backend = {
      call: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveSnap = resolve;
          }),
      ),
      subscribe: vi.fn((topic: string, cb: (payload: unknown) => void) => {
        let set = listeners.get(topic);
        if (!set) {
          set = new Set();
          listeners.set(topic, set);
        }
        set.add(cb);
        return () => set?.delete(cb);
      }),
      subscribeEventStreamOpen: vi.fn(() => () => {}),
    } as unknown as BackendClient;

    const { rerender } = render(
      <MoteThemeProvider>
        <MoteOverlayProvider>
          <JobQueueDrawer
            open
            onClose={vi.fn()}
            backend={backend}
            nativeBackend
            externalSnapshot={{ seq: 1, jobs: [], kind: "snapshot" }}
            disableAutoReconnectFetch
          />
        </MoteOverlayProvider>
      </MoteThemeProvider>,
    );

    // 1. fetchSnapshot() 尚在途中 -> 收到单条 jobs.updated(j5New)
    act(() => {
      listeners.get("jobs.updated")?.forEach((cb) => cb({ job: j5New, activeCount: 1 }));
    });
    expect(await screen.findByTestId("job-item-j5")).toBeTruthy();
    expect(screen.getByTestId("job-item-j5").textContent).toContain("88%");

    // 2. 同时收到 delta externalSnapshot(j5Delta) 也不得作废在途 fetchSnapshot()
    rerender(
      <MoteThemeProvider>
        <MoteOverlayProvider>
          <JobQueueDrawer
            open
            onClose={vi.fn()}
            backend={backend}
            nativeBackend
            externalSnapshot={{ seq: 2, jobs: [j5Delta], kind: "delta", deltaJob: j5Delta }}
            disableAutoReconnectFetch
          />
        </MoteOverlayProvider>
      </MoteThemeProvider>,
    );
    expect(screen.getByTestId("job-item-j5").textContent).toContain("92%");

    // 3. 在途 fetchSnapshot() 返回旧全量 [j1, j2, j5Old] -> 保留 j1/j2 并合并保留较新的 j5Delta(92%)
    await act(async () => {
      resolveSnap({ jobs: [j1, j2, j5Old], activeCount: 3 });
    });
    expect(await screen.findByTestId("job-item-j1")).toBeTruthy();
    expect(screen.getByTestId("job-item-j2")).toBeTruthy();
    expect(screen.getByTestId("job-item-j5").textContent).toContain("92%");
    expect(screen.queryByText("正在读取任务列表...")).toBeNull();
  });
});
