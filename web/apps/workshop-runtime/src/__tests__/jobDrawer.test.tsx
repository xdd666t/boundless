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
  const emit = (topic: string, payload: unknown) => {
    listeners.get(topic)?.forEach((cb) => cb(payload));
  };
  return {
    backend: { call, subscribe } as unknown as BackendClient,
    call,
    emit,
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
});
