import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { moteToast, useMoteNavigation } from "@boundless/workshop-sdk";
import { WorkshopRuntimeApp } from "../WorkshopRuntimeApp";

vi.mock("@boundless/workshop-vision", () => {
  const MockVisionPage: React.FC = () => {
    const [draft, setDraft] = React.useState("");
    const nav = useMoteNavigation();
    return (
      <div data-testid="mock-vision-page">
        <input
          data-testid="mock-draft-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <span data-testid="tray-count">{nav.fileTray.length}</span>
        <button type="button" data-testid="btn-open-tray" onClick={() => nav.openFileTray()}>
          打开暂存箱
        </button>
        <button
          type="button"
          data-testid="btn-add-tray"
          onClick={() =>
            nav.addToFileTray(
              [
                {
                  token: "t-1",
                  path: "D:\\a.png",
                  name: "a.png",
                  ext: "png",
                  sizeBytes: 12,
                  mimeType: "image/png",
                  streamUrl: "http://127.0.0.1:18280/api/local-file/t-1",
                  addedAt: 1,
                },
              ],
              "视觉工坊",
            )
          }
        >
          加入暂存箱
        </button>
        <button
          type="button"
          data-testid="btn-relay-doc"
          onClick={() =>
            nav.relayToWorkshop({
              targetRoute: "doc",
              files: [],
              sourceLabel: "视觉工坊",
            })
          }
        >
          接力到文档
        </button>
      </div>
    );
  };
  return { VisionPage: MockVisionPage };
});

class MockEventSource {
  public static readonly CONNECTING = 0;
  public static readonly OPEN = 1;
  public static readonly CLOSED = 2;
  public static instances: MockEventSource[] = [];

  public readonly url: string;
  public readyState = MockEventSource.OPEN;
  public onopen: ((ev: Event) => void) | null = null;
  public onmessage: ((ev: MessageEvent) => void) | null = null;
  public onerror: ((ev: Event) => void) | null = null;

  public constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  public close(): void {
    this.readyState = MockEventSource.CLOSED;
  }
}

describe("WorkshopRuntimeApp", () => {
  const originalParentDesc = Object.getOwnPropertyDescriptor(window, "parent");
  const originalMatchMedia = window.matchMedia;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    MockEventSource.instances = [];
    vi.stubGlobal("EventSource", MockEventSource);
    window.history.replaceState({}, "", "/?workshop=vision");
    document.documentElement.dataset.theme = "light";
    document.documentElement.classList.remove("dark");
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: false,
        media: "(prefers-color-scheme: dark)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    if (originalParentDesc) {
      Object.defineProperty(window, "parent", originalParentDesc);
    }
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("独立模式接力给出明确提示，且未启用 fileTray 时不发出假成功", async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 404,
      json: async () => ({}),
    })) as unknown as typeof fetch;

    render(<WorkshopRuntimeApp />);
    expect(await screen.findByTestId("mock-vision-page")).toBeTruthy();

    fireEvent.click(screen.getByTestId("btn-relay-doc"));
    await waitFor(() => {
      expect(document.body.textContent).toContain("独立页面暂不支持跨工坊直传，请切换到对应工坊导入");
    });

    fireEvent.click(screen.getByTestId("btn-open-tray"));
    await waitFor(() => {
      expect(document.body.textContent).toContain("当前宿主未启用全局暂存箱，文件已保留在本工坊");
    });
  });

  it("嵌入态同步 resolvedDark、按 fileTray 分流、响应 boundless:open-job-drawer、并在 SSE 重连后防竞态校准 jobs.snapshot", async () => {
    window.history.replaceState({}, "", "/?workshop=vision&embedded=1&channel=ch-rt-1");
    const postMessageSpy = vi.fn();
    const fakeParent = { postMessage: postMessageSpy } as unknown as Window;
    Object.defineProperty(window, "parent", {
      value: fakeParent,
      configurable: true,
    });

    let resolveSnapshot1!: (val: Response) => void;
    let snapshotCallCount = 0;
    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (body.method === "jobs.snapshot") {
        snapshotCallCount += 1;
        if (snapshotCallCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveSnapshot1 = resolve;
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            result: { jobs: [{ id: "j2", status: "running" }], activeCount: 3 },
          }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: {} }),
      } as Response);
    }) as unknown as typeof fetch;

    render(<WorkshopRuntimeApp />);
    expect(await screen.findByTestId("mock-vision-page")).toBeTruthy();

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: fakeParent,
          data: {
            type: "boundless:init",
            protocolVersion: "1.0",
            channel: "ch-rt-1",
            apiBaseUrl: "http://127.0.0.1:18280",
            nativeBackend: true,
            active: true,
            theme: {
              themeMode: "system",
              resolvedDark: true,
              accentColor: "#2563EB",
              fontSize: 14,
              uiScale: 100,
            },
            hostCapabilities: {
              fileTray: false,
              hostToast: true,
              nativeDialogs: false,
              commandPalette: true,
              settingsRoute: false,
            },
          },
        }),
      );
    });

    // 1. system 模式下仍应严格应用宿主显式 resolvedDark: true
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
    });

    // 2. fileTray=false 时加入暂存箱仅保留本地并提示，绝不 emit boundless:add-to-file-tray
    fireEvent.click(screen.getByTestId("btn-add-tray"));
    expect(screen.getByTestId("tray-count").textContent).toBe("1");
    expect(
      postMessageSpy.mock.calls.some((c) => c[0]?.type === "boundless:add-to-file-tray"),
    ).toBe(false);
    expect(postMessageSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "boundless:toast",
        message: "当前宿主未启用全局暂存箱，文件已保留在本工坊",
      }),
      "http://127.0.0.1:18280",
    );

    // 3. 在首个 jobs.snapshot 挂起期间收到较新的 jobs.updated(activeCount=2)，随后旧快照返回 activeCount=9 必须被丢弃
    await waitFor(() => {
      expect(snapshotCallCount).toBe(1);
      expect(MockEventSource.instances.length).toBeGreaterThanOrEqual(1);
    });
    const es = MockEventSource.instances[0]!;
    // 模拟首次建连 open（不应重复拉取快照）
    act(() => {
      es.onopen?.(new Event("open"));
    });
    expect(snapshotCallCount).toBe(1);

    act(() => {
      es.onmessage?.(
        new MessageEvent("message", {
          data: JSON.stringify({ topic: "jobs.updated", payload: { activeCount: 2 } }),
        }),
      );
    });
    await waitFor(() => {
      expect(postMessageSpy).toHaveBeenCalledWith(
        expect.objectContaining({ type: "boundless:job-status", activeCount: 2 }),
        "http://127.0.0.1:18280",
      );
    });

    postMessageSpy.mockClear();
    await act(async () => {
      resolveSnapshot1({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: { jobs: [], activeCount: 9 } }),
      } as Response);
    });
    expect(
      postMessageSpy.mock.calls.some(
        (c) => c[0]?.type === "boundless:job-status" && c[0]?.activeCount === 9,
      ),
    ).toBe(false);

    // 4. SSE 断线后重连 onopen 应重新拉取 jobs.snapshot 并上报 activeCount=3
    act(() => {
      es.onerror?.(new Event("error"));
      es.onopen?.(new Event("open"));
    });
    await waitFor(() => {
      expect(postMessageSpy).toHaveBeenCalledWith(
        expect.objectContaining({ type: "boundless:job-status", activeCount: 3 }),
        "http://127.0.0.1:18280",
      );
    });

    // 5. boundless:open-job-drawer 打开任务队列抽屉
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: fakeParent,
          data: { type: "boundless:open-job-drawer", channel: "ch-rt-1" },
        }),
      );
    });
    expect(await screen.findByTestId("job-queue-drawer")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText("正在读取任务列表...")).toBeNull();
    });

    // 6. fileTray=true 时加入暂存箱应真正发送 boundless:add-to-file-tray
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: fakeParent,
          data: {
            type: "boundless:init",
            protocolVersion: "1.0",
            channel: "ch-rt-1",
            apiBaseUrl: "http://127.0.0.1:18280",
            nativeBackend: true,
            active: true,
            theme: {
              themeMode: "system",
              resolvedDark: true,
              accentColor: "#2563EB",
              fontSize: 14,
              uiScale: 100,
            },
            hostCapabilities: {
              fileTray: true,
              hostToast: true,
              nativeDialogs: false,
              commandPalette: true,
              settingsRoute: false,
            },
          },
        }),
      );
    });
    postMessageSpy.mockClear();
    fireEvent.click(screen.getByTestId("btn-add-tray"));
    expect(
      postMessageSpy.mock.calls.some((c) => c[0]?.type === "boundless:add-to-file-tray"),
    ).toBe(true);

    // 7. boundless:reconnect 无损轻重连：保留组件草稿、重建 SSE、且即便随后触发 onopen 也严格仅拉取 1 次 jobs.snapshot
    const draftInput = screen.getByTestId("mock-draft-input") as HTMLInputElement;
    fireEvent.change(draftInput, { target: { value: "unsaved-json-draft" } });
    const prevEs = MockEventSource.instances[MockEventSource.instances.length - 1]!;
    const snapshotCallsBeforeReconnect = snapshotCallCount;
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: fakeParent,
          data: { type: "boundless:reconnect", channel: "ch-rt-1" },
        }),
      );
    });
    await waitFor(() => {
      expect(prevEs.readyState).toBe(MockEventSource.CLOSED);
      expect(snapshotCallCount).toBe(snapshotCallsBeforeReconnect + 1);
    });
    const newEs = MockEventSource.instances[MockEventSource.instances.length - 1]!;
    act(() => {
      newEs.onopen?.(new Event("open"));
    });
    expect(snapshotCallCount).toBe(snapshotCallsBeforeReconnect + 1);
    expect((screen.getByTestId("mock-draft-input") as HTMLInputElement).value).toBe(
      "unsaved-json-draft",
    );

    // 8. boundless:close-job-drawer 可关闭已打开的任务队列抽屉
    expect(screen.getByTestId("job-queue-drawer")).toBeTruthy();
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: fakeParent,
          data: { type: "boundless:close-job-drawer", channel: "ch-rt-1" },
        }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId("job-queue-drawer")).toBeNull();
    });

    // 9. visibility active=false 挂起 SSE，切回 active=true 重建连接且仅触发 1 次 jobs.snapshot
    const activeEs = MockEventSource.instances[MockEventSource.instances.length - 1]!;
    const snapBeforeSwitch = snapshotCallCount;
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: fakeParent,
          data: { type: "boundless:visibility", channel: "ch-rt-1", active: false },
        }),
      );
    });
    await waitFor(() => {
      expect(activeEs.readyState).toBe(MockEventSource.CLOSED);
    });
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: fakeParent,
          data: { type: "boundless:visibility", channel: "ch-rt-1", active: true },
        }),
      );
    });
    await waitFor(() => {
      expect(snapshotCallCount).toBe(snapBeforeSwitch + 1);
    });
    const reactivatedEs = MockEventSource.instances[MockEventSource.instances.length - 1]!;
    act(() => {
      reactivatedEs.onopen?.(new Event("open"));
    });
    expect(snapshotCallCount).toBe(snapBeforeSwitch + 1);
  });

  it("R5-P1-01: 根容器兜底拦截未消费原生文件拖放并提示，已消费拖放不重复提示", async () => {
    const infoSpy = vi.spyOn(moteToast, "info").mockImplementation(() => "i");
    try {
      render(<WorkshopRuntimeApp />);
      const root = await screen.findByTestId("workshop-runtime-root");

      // 1. 未消费的文件 dragover 与 drop 都被拦截并给出温和提示
      const overEv = new Event("dragover", { bubbles: true, cancelable: true }) as Event & {
        dataTransfer: { types: string[]; dropEffect: string };
      };
      Object.defineProperty(overEv, "dataTransfer", {
        value: { types: ["Files"], dropEffect: "" },
      });
      fireEvent(root, overEv);
      expect(overEv.defaultPrevented).toBe(true);

      const dropEv = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
        dataTransfer: { types: string[]; files: File[] };
      };
      Object.defineProperty(dropEv, "dataTransfer", {
        value: { types: ["Files"], files: [new File(["x"], "a.bin")] },
      });
      fireEvent(root, dropEv);
      expect(dropEv.defaultPrevented).toBe(true);
      expect(infoSpy).toHaveBeenCalledWith(
        "当前区域不支持直接拖入文件，请点击选择按钮或切到对应工坊导入",
        expect.anything(),
      );

      // 2. 子工坊已消费（preventDefault）的 drop 不得误弹提示
      infoSpy.mockClear();
      const consumedDrop = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
        dataTransfer: { types: string[]; files: File[] };
      };
      Object.defineProperty(consumedDrop, "dataTransfer", {
        value: { types: ["Files"], files: [new File(["x"], "a.png")] },
      });
      consumedDrop.preventDefault();
      fireEvent(root, consumedDrop);
      expect(infoSpy).not.toHaveBeenCalled();
    } finally {
      infoSpy.mockRestore();
    }
  });
});
