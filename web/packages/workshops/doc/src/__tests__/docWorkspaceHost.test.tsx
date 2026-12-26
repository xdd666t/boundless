import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppEnvironmentProvider, BackendClient, moteToast, type AppEnvironment } from "@boundless/workshop-sdk";
import { NavigationProvider, type NavigationContextValue } from "@boundless/workshop-sdk";
import { DocPage } from "../DocPage";
import { useDocWorkspaceController } from "../host/useDocWorkspaceController";
import { createOfficeFileFromBytes } from "../office/business";

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true, writable: true });
  fireEvent(window, new Event("resize"));
}

function createMockEnv(initialTrace?: Record<string, string>): AppEnvironment {
  const trace = new Map<string, string>(Object.entries(initialTrace ?? {}));
  const backend = {
    call: vi.fn(async (method: string) => {
      if (method === "doc.availability") {
        return {
          pdfcpuBuiltin: true,
          paddleOcrReady: true,
          pandocReady: true,
          typstReady: false,
          libreOfficeReady: true,
        };
      }
      return {};
    }),
    isUsingNativeIPC: () => false,
    resolveStreamUrl: (ref: { token: string }) => `/api/local-file/${ref.token}`,
    registerLocalFiles: vi.fn(async () => []),
    stageFile: vi.fn(async () => ({
      token: "tok-1",
      path: "/tmp/file.pdf",
      name: "file.pdf",
      ext: "pdf",
      sizeBytes: 12,
      streamUrl: "/api/local-file/tok-1",
    })),
  };
  const traceManager = {
    get: (k: string) => trace.get(k) ?? "",
    set: (k: string, v: string) => {
      trace.set(k, v);
    },
  };
  return {
    backend: backend as unknown as AppEnvironment["backend"],
    traceManager: traceManager as unknown as AppEnvironment["traceManager"],
  };
}

function createMockNav(): NavigationContextValue {
  return {
    activeRoute: "doc",
    navigate: vi.fn(),
    highlightEngineId: null,
    clearHighlightEngine: vi.fn(),
    openJobDrawer: vi.fn(),
    openCommandPalette: vi.fn(),
    openFileTray: vi.fn(),
    fileTray: [],
    addToFileTray: vi.fn(),
    removeFromFileTray: vi.fn(),
    clearFileTray: vi.fn(),
    pendingRelay: null,
    relayToWorkshop: vi.fn(),
    consumeRelay: vi.fn(() => null),
  };
}

describe("DocPage immersive 15-workshop host with twin sidebar", () => {
  afterEach(() => {
    setViewportWidth(1280);
  });

  it("renders expanded left sidebar on wide viewport, filters spaces, switches tools, and preserves 3-slot LRU keep-alive", async () => {
    window.localStorage?.clear?.();
    setViewportWidth(1280);
    const env = createMockEnv();
    const nav = createMockNav();

    const { container } = render(
      <AppEnvironmentProvider value={env}>
        <NavigationProvider value={nav}>
          <DocPage />
        </NavigationProvider>
      </AppEnvironmentProvider>,
    );

    const host = screen.getByTestId("doc-workspace-host");
    expect(host.getAttribute("data-mote-local-drop-zone")).toBe("true");
    expect(screen.getByTestId("doc-sidebar")).toBeTruthy();
    expect(screen.getByTestId("doc-sidebar-brand-title").textContent).toBe("文档工坊");
    expect(screen.getByTestId("doc-active-tool-title").textContent).toBe("PDF 页面工坊");
    // 侧栏展开时顶栏不重复展示下拉切换器
    expect(screen.queryByTestId("doc-tool-switcher-trigger")).toBeNull();

    // 侧栏分类筛选：切到「引擎」仅展示 2 项
    fireEvent.click(screen.getByTestId("doc-sidebar-space-native"));
    expect(screen.getByTestId("doc-sidebar-tool-doc-ocr")).toBeTruthy();
    expect(screen.getByTestId("doc-sidebar-tool-doc-engine-convert")).toBeTruthy();
    expect(screen.queryByTestId("doc-sidebar-tool-word-studio")).toBeNull();

    // 通过侧栏底栏打开 15 工坊全景目录抽屉
    fireEvent.click(screen.getByTestId("doc-catalog-trigger"));
    expect(await screen.findByTestId("doc-catalog-drawer")).toBeTruthy();
    expect(screen.getByTestId("doc-catalog-card-pdf-watermark-stamp")).toBeTruthy();
    expect(screen.getByTestId("doc-catalog-card-doc-ocr")).toBeTruthy();
    expect(screen.getByTestId("doc-catalog-card-doc-engine-convert")).toBeTruthy();

    // 切至第 2 个工坊：离线 OCR 识别
    fireEvent.click(screen.getByTestId("doc-catalog-card-doc-ocr"));
    await waitFor(() => {
      expect(screen.getByTestId("doc-active-tool-title").textContent).toBe("离线 OCR 识别");
    });

    // 切回「全部」并通过侧栏依次切至 Word 工坊 -> 差异比对（验证 LRU 3 槽自动淘汰最早的 pdf-pages）
    fireEvent.click(screen.getByTestId("doc-sidebar-space-all"));
    fireEvent.click(screen.getByTestId("doc-sidebar-tool-word-studio"));
    await waitFor(() => {
      expect(screen.getByTestId("doc-active-tool-title").textContent).toBe("Word 文档工坊");
    });

    fireEvent.click(screen.getByTestId("doc-sidebar-tool-doc-diff"));
    await waitFor(() => {
      expect(screen.getByTestId("doc-active-tool-title").textContent).toBe("合同与文档差异比对");
    });

    const slots = Array.from(container.querySelectorAll("[data-workspace-slot]")).map((el) =>
      el.getAttribute("data-workspace-slot"),
    );
    expect(slots).toEqual(["doc-ocr", "word-studio", "doc-diff"]);

    // 键盘 Alt+ArrowDown 重排侧栏导航顺序并持久化
    const firstItem = screen.getByTestId("doc-sidebar-tool-pdf-pages");
    fireEvent.keyDown(firstItem, { key: "ArrowDown", altKey: true });
    const reorderedItems = Array.from(container.querySelectorAll("[data-nav-item]")).map((el) =>
      el.getAttribute("data-nav-item"),
    );
    expect(reorderedItems[0]).toBe("pdf-to-image");
    expect(reorderedItems[1]).toBe("pdf-pages");
  });

  it("collapses sidebar with toggle button & Ctrl+B and exposes header tool switcher when collapsed", async () => {
    window.localStorage?.clear?.();
    setViewportWidth(1280);
    const env = createMockEnv();
    const nav = createMockNav();

    render(
      <AppEnvironmentProvider value={env}>
        <NavigationProvider value={nav}>
          <DocPage />
        </NavigationProvider>
      </AppEnvironmentProvider>,
    );

    expect(screen.getByTestId("doc-sidebar")).toBeTruthy();

    // 点击折叠按钮收起侧栏
    fireEvent.click(screen.getByTestId("doc-sidebar-toggle"));
    expect(screen.queryByTestId("doc-sidebar")).toBeNull();
    expect(screen.getByTestId("doc-sidebar-edge-peek-zone")).toBeTruthy();
    expect(env.traceManager.get("doc.sidebar_collapsed")).toBe("true");

    // 侧栏收起后顶栏自动露出工具速切器
    const switcher = screen.getByTestId("doc-tool-switcher-trigger");
    expect(switcher.textContent).toContain("PDF 页面工坊");
    fireEvent.click(switcher);
    fireEvent.click(await screen.findByTestId("doc-switcher-item-pdf-security"));
    await waitFor(() => {
      expect(screen.getByTestId("doc-tool-switcher-trigger").textContent).toContain("PDF 加密与解密");
    });

    // Ctrl+B 快捷键重新展开侧栏
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(screen.getByTestId("doc-sidebar")).toBeTruthy();
    expect(env.traceManager.get("doc.sidebar_collapsed")).toBe("false");
  });

  it("uses overlay drawer on narrow viewports and auto-closes after selecting a tool", async () => {
    window.localStorage?.clear?.();
    setViewportWidth(820);
    const env = createMockEnv();
    const nav = createMockNav();

    render(
      <AppEnvironmentProvider value={env}>
        <NavigationProvider value={nav}>
          <DocPage />
        </NavigationProvider>
      </AppEnvironmentProvider>,
    );

    // 窄窗初始不占画布宽度，顶栏露出速切器
    expect(screen.queryByTestId("doc-sidebar")).toBeNull();
    expect(screen.getByTestId("doc-tool-switcher-trigger")).toBeTruthy();

    // 打开窄窗抽屉
    fireEvent.click(screen.getByTestId("doc-sidebar-toggle"));
    const drawer = screen.getByTestId("doc-sidebar");
    expect(drawer.getAttribute("data-overlay-mode")).toBe("true");
    expect(screen.getByTestId("doc-sidebar-drawer-backdrop")).toBeTruthy();

    // 选定工具后自动收起窄窗抽屉
    fireEvent.click(screen.getByTestId("doc-sidebar-tool-excel-studio"));
    await waitFor(() => {
      expect(screen.queryByTestId("doc-sidebar")).toBeNull();
      expect(screen.getByTestId("doc-tool-switcher-trigger").textContent).toContain("Excel / CSV 数据工坊");
    });
  });

  it("routes relayed markdown file to word-studio without dropping it", async () => {
    window.localStorage?.clear?.();
    setViewportWidth(1280);
    const mdBytes = new TextEncoder().encode("# Hello Boundless\n\nTest markdown.");
    const blobUrl = "blob:test-sample-md";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => mdBytes.buffer.slice(0),
    } as unknown as Response);

    const env = createMockEnv();
    env.backend.resolveStreamUrl = () => blobUrl;

    let consumed = false;
    const relay = {
      id: "relay-md-1",
      targetRoute: "doc",
      subTab: "word-studio",
      files: [
        {
          token: "tok-md-1",
          path: "sample.md",
          name: "sample.md",
          ext: "md",
          sizeBytes: mdBytes.byteLength,
          mimeType: "text/markdown",
          streamUrl: blobUrl,
          addedAt: Date.now(),
        },
      ],
      sourceLabel: "Demo 壳拖拽投递",
    };

    const nav: NavigationContextValue = {
      ...createMockNav(),
      pendingRelay: relay,
      consumeRelay: vi.fn((route: string) => {
        if (consumed || route !== "doc") return null;
        consumed = true;
        return relay;
      }),
    };

    render(
      <AppEnvironmentProvider value={env}>
        <NavigationProvider value={nav}>
          <DocPage />
        </NavigationProvider>
      </AppEnvironmentProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("doc-active-tool-title").textContent).toBe("Word 文档工坊");
    });
    expect(fetchMock).toHaveBeenCalledWith(blobUrl);
    fetchMock.mockRestore();
  });

  it("passes blob/data URLs through BackendClient.resolveStreamUrl and routes csv blob relay to excel-studio", async () => {
    const client = new BackendClient();
    client.setHttpBaseUrl("http://127.0.0.1:18280");
    expect(client.resolveStreamUrl({ token: "mem-1", path: "sample.csv", name: "sample.csv", ext: "csv", sizeBytes: 12, mimeType: "text/csv", streamUrl: "blob:csv-1", addedAt: 1 })).toBe("blob:csv-1");
    expect(client.resolveStreamUrl("data:text/plain;base64,YQ==")).toBe("data:text/plain;base64,YQ==");
    expect(client.resolveStreamUrl("tok-raw")).toBe("http://127.0.0.1:18280/api/local-file/tok-raw");

    window.localStorage?.clear?.();
    setViewportWidth(1280);
    const csvBytes = new TextEncoder().encode("a,b\n1,2\n");
    const blobUrl = "blob:test-sample-csv";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => csvBytes.buffer.slice(0),
    } as unknown as Response);

    const env = createMockEnv();
    env.backend.resolveStreamUrl = (ref) => client.resolveStreamUrl(ref);

    let consumed = false;
    const relay = {
      id: "relay-csv-1",
      targetRoute: "doc",
      subTab: "excel-studio",
      files: [
        {
          token: "mem-csv-1",
          path: "sample.csv",
          name: "sample.csv",
          ext: "csv",
          sizeBytes: csvBytes.byteLength,
          mimeType: "text/csv",
          streamUrl: blobUrl,
          addedAt: Date.now(),
        },
      ],
      sourceLabel: "拖拽投递",
    };

    const nav: NavigationContextValue = {
      ...createMockNav(),
      pendingRelay: relay,
      consumeRelay: vi.fn((route: string) => {
        if (consumed || route !== "doc") return null;
        consumed = true;
        return relay;
      }),
    };

    render(
      <AppEnvironmentProvider value={env}>
        <NavigationProvider value={nav}>
          <DocPage />
        </NavigationProvider>
      </AppEnvironmentProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("doc-active-tool-title").textContent).toBe("Excel / CSV 数据工坊");
    });
    expect(fetchMock).toHaveBeenCalledWith(blobUrl);
    fetchMock.mockRestore();
  });

  it("hides misleading global tray label when canOpenFileTray is false", async () => {
    const env = createMockEnv().backend;
    const appEnv = {
      backend: env,
      traceManager: {
        get: () => "",
        set: vi.fn(),
        subscribe: () => () => {},
      },
    } as unknown as AppEnvironment;
    const nav: NavigationContextValue = {
      ...createMockNav(),
      canOpenFileTray: false,
    };

    render(
      <AppEnvironmentProvider value={appEnv}>
        <NavigationProvider value={nav}>
          <DocPage />
        </NavigationProvider>
      </AppEnvironmentProvider>,
    );

    const trayBtn = await screen.findByTestId("doc-footer-tray-btn");
    expect(trayBtn.textContent).toContain("本工坊暂存 0");
    expect(trayBtn.textContent).not.toContain("全局暂存箱");
    expect(trayBtn.getAttribute("title")).not.toContain("全局");
  });

  it("R4-P1-02: relayToExternalAge catches stage failure and addToTray reports honest sync result", async () => {
    const warnSpy = vi.spyOn(moteToast, "warning").mockImplementation(() => "w");
    const errSpy = vi.spyOn(moteToast, "error").mockImplementation(() => "e");
    const msgSpy = vi.spyOn(moteToast, "message").mockImplementation(() => "m");
    const okSpy = vi.spyOn(moteToast, "success").mockImplementation(() => "s");

    const env = createMockEnv();
    const stageSpy = env.backend.stageFile as ReturnType<typeof vi.fn>;
    const nav = createMockNav();
    const sample = createOfficeFileFromBytes({
      name: "secret.pdf",
      bytes: new Uint8Array([37, 80, 68, 70]),
      mimeType: "application/pdf",
      sourceToolId: "pdf-pages",
      sourceLabel: "测试",
    });

    let ctrlRef: ReturnType<typeof useDocWorkspaceController> | null = null;
    const Harness = () => {
      ctrlRef = useDocWorkspaceController();
      return null;
    };

    try {
      render(
        <AppEnvironmentProvider value={env}>
          <NavigationProvider value={nav}>
            <Harness />
          </NavigationProvider>
        </AppEnvironmentProvider>,
      );

      // 1. relayToExternalAge 暂存失败：弹错误 Toast 且不抛未捕获拒绝
      stageSpy.mockRejectedValueOnce(new Error("暂存服务不可用"));
      await act(async () => {
        ctrlRef!.baseRuntime.onRelayToExternalAge?.([sample]);
      });
      await waitFor(() => {
        expect(errSpy).toHaveBeenCalledWith("暂存服务不可用", expect.anything());
      });

      // 2. addToTray 暂存失败：弹 warning，绝不弹出「已将 1 个文件存入暂存箱」
      stageSpy.mockRejectedValueOnce(new Error("写入失败"));
      await act(async () => {
        ctrlRef!.addToTray([sample], false);
      });
      await waitFor(() => {
        expect(warnSpy).toHaveBeenCalledWith(
          "已保留在本工坊暂存，同步至宿主暂存箱失败：写入失败",
          expect.anything(),
        );
      });
      expect(msgSpy).not.toHaveBeenCalled();
      expect(okSpy).not.toHaveBeenCalled();

      // 3. addToTray 暂存成功：调用 nav.addToFileTray 并弹成功回执
      stageSpy.mockResolvedValueOnce({
        token: "tok-ok",
        path: "/tmp/secret.pdf",
        name: "secret.pdf",
        ext: "pdf",
        sizeBytes: 4,
        streamUrl: "/api/local-file/tok-ok",
      });
      await act(async () => {
        ctrlRef!.addToTray([sample], false);
      });
      await waitFor(() => {
        expect(nav.addToFileTray).toHaveBeenCalledTimes(1);
        expect(msgSpy).toHaveBeenCalledWith("已将 1 个文件存入暂存箱", undefined);
      });
    } finally {
      warnSpy.mockRestore();
      errSpy.mockRestore();
      msgSpy.mockRestore();
      okSpy.mockRestore();
    }
  });

  it("R4-P1-06: 全局暂存箱读取失败允许重试且防并发重复拉取；跨工坊接力 Promise.allSettled 保留成功项并提示跳过数", async () => {
    const warnSpy = vi.spyOn(moteToast, "warning").mockImplementation(() => "w");
    const origFetch = globalThis.fetch;
    const mdBytes = new TextEncoder().encode("# Valid");

    try {
      // 1. 暂存箱首次读取失败 -> 令牌不得写入 loadedGlobalTokensRef，后续重渲染可重试成功
      let failAttempts = 0;
      let resolveRetry!: (res: Response) => void;
      const fetchMock = vi.fn(async (url: string) => {
        if (url.includes("tok-retry")) {
          failAttempts += 1;
          if (failAttempts === 1) {
            return { ok: false, status: 500, arrayBuffer: async () => new ArrayBuffer(0) } as unknown as Response;
          }
          return new Promise<Response>((resolve) => {
            resolveRetry = resolve;
          });
        }
        if (url.includes("tok-bad")) {
          return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) } as unknown as Response;
        }
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => mdBytes.buffer.slice(0),
        } as unknown as Response;
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const env = createMockEnv();
      const trayRef = {
        token: "tok-retry",
        path: "retry.md",
        name: "retry.md",
        ext: "md",
        sizeBytes: mdBytes.byteLength,
        mimeType: "text/markdown",
        streamUrl: "/api/local-file/tok-retry",
        addedAt: Date.now(),
      };
      let navState: NavigationContextValue = { ...createMockNav(), fileTray: [trayRef] };
      let ctrlRef: ReturnType<typeof useDocWorkspaceController> | null = null;
      const Harness = ({ nav }: { nav: NavigationContextValue }) => (
        <AppEnvironmentProvider value={env}>
          <NavigationProvider value={nav}>
            <CtrlGrabber onCtrl={(c) => { ctrlRef = c; }} />
          </NavigationProvider>
        </AppEnvironmentProvider>
      );
      const CtrlGrabber = ({ onCtrl }: { onCtrl: (c: ReturnType<typeof useDocWorkspaceController>) => void }) => {
        const c = useDocWorkspaceController();
        onCtrl(c);
        return null;
      };

      const view = render(<Harness nav={navState} />);
      await waitFor(() => expect(failAttempts).toBe(1));
      expect(ctrlRef!.localTrayItems.length).toBe(0);

      // 触发重渲染 -> 重试（进入 loadingGlobalTokensRef），再次重渲染不应并发重复 fetch
      navState = { ...navState, fileTray: [{ ...trayRef }] };
      view.rerender(<Harness nav={navState} />);
      await waitFor(() => expect(failAttempts).toBe(2));
      view.rerender(<Harness nav={{ ...navState, fileTray: [{ ...trayRef }] }} />);
      await Promise.resolve();
      expect(failAttempts).toBe(2);

      await act(async () => {
        resolveRetry({
          ok: true,
          status: 200,
          arrayBuffer: async () => mdBytes.buffer.slice(0),
        } as unknown as Response);
      });
      await waitFor(() => {
        expect(ctrlRef!.localTrayItems.length).toBe(1);
        expect(ctrlRef!.localTrayItems[0]?.name).toBe("retry.md");
      });

      // 2. 跨工坊接力含 1 个失效文件 + 1 个有效文件 -> 保留有效项进入 word-studio 并弹跳过提示
      let consumed = false;
      const relay = {
        id: "relay-partial-1",
        targetRoute: "doc",
        subTab: "word-studio",
        files: [
          {
            token: "tok-bad",
            path: "missing.md",
            name: "missing.md",
            ext: "md",
            sizeBytes: 10,
            mimeType: "text/markdown",
            streamUrl: "/api/local-file/tok-bad",
            addedAt: Date.now(),
          },
          {
            token: "tok-good",
            path: "good.md",
            name: "good.md",
            ext: "md",
            sizeBytes: mdBytes.byteLength,
            mimeType: "text/markdown",
            streamUrl: "/api/local-file/tok-good",
            addedAt: Date.now(),
          },
        ],
        sourceLabel: "测试投递",
      };
      const relayNav: NavigationContextValue = {
        ...navState,
        pendingRelay: relay,
        consumeRelay: vi.fn((route: string) => {
          if (consumed || route !== "doc") return null;
          consumed = true;
          return relay;
        }),
      };
      view.rerender(<Harness nav={relayNav} />);
      await waitFor(() => {
        expect(warnSpy).toHaveBeenCalledWith("已跳过 1 个无法读取的文件", expect.anything());
        expect(ctrlRef!.activeToolId).toBe("word-studio");
      });
      expect(ctrlRef!.toolInputs["word-studio"]?.map((f) => f.name)).toEqual(["good.md"]);
    } finally {
      globalThis.fetch = origFetch;
      warnSpy.mockRestore();
    }
  });
});
