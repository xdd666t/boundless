import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppEnvironmentProvider, BackendClient, type AppEnvironment } from "@boundless/workshop-sdk";
import { NavigationProvider, type NavigationContextValue } from "@boundless/workshop-sdk";
import { DocPage } from "../DocPage";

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
});
