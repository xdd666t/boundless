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
});
