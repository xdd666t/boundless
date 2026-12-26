import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AppEnvironmentProvider,
  MoteThemeProvider,
  NavigationProvider,
  type AppEnvironment,
  type NavigationContextValue,
} from "@boundless/workshop-sdk";
import { createOfficeFileFromBytes, WorkflowRuntimeProvider } from "../office/business";
import { DocOcrWorkspace } from "../office/features/doc-ocr/components/DocOcrWorkspace";
import { runOfflineOcrPipeline } from "../office/features/doc-ocr/services/ocrPipeline";
import { EngineBatchConvertTab } from "../office/features/doc-engine-convert/components/EngineBatchConvertTab";
import { saveDocBlob } from "../office/shared/platform";

vi.mock("../office/shared/office-engines/pdfjs", () => ({
  openPdfJsDocument: vi.fn(async () => ({
    numPages: 2,
    getPage: vi.fn(async (p: number) => ({ pageNumber: p })),
    destroy: vi.fn(async () => {}),
  })),
  renderPdfPageToBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
}));

afterEach(() => {
  cleanup();
});

function createBaseNav(): NavigationContextValue {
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

describe("Doc Round 4: OCR dirty guard, monotonic progress, batch convert & saveDocBlob", () => {
  it("keeps overall OCR progress monotonically non-decreasing across [2-page PDF, 1 image] and reaches 100%", async () => {
    const origImage = globalThis.Image;
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:ocr-preview");
    URL.revokeObjectURL = vi.fn();
    globalThis.Image = class {
      naturalWidth = 100;
      naturalHeight = 80;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;

    try {
      const env = {
        backend: {
          stageFile: vi.fn(async (f: File) => ({
            token: "t",
            path: `/tmp/${f.name}`,
            name: f.name,
            ext: "png",
            sizeBytes: f.size,
            mimeType: "image/png",
            streamUrl: "blob:staged",
            addedAt: Date.now(),
          })),
          call: vi.fn(async () => ({ plainText: "hi", markdown: "hi", blocks: [], elapsedMs: 5 })),
        },
        traceManager: { get: () => "", set: vi.fn() },
      } as unknown as AppEnvironment;

      const pdfFile = createOfficeFileFromBytes({
        name: "scan.pdf",
        bytes: new Uint8Array([37, 80, 68, 70]),
        mimeType: "application/pdf",
        sourceLabel: "test",
      });
      const imgFile = createOfficeFileFromBytes({
        name: "shot.png",
        bytes: new Uint8Array([137, 80, 78, 71]),
        mimeType: "image/png",
        sourceLabel: "test",
      });

      const ticks: Array<{ current: number; total: number }> = [];
      const results = await runOfflineOcrPipeline({
        env,
        files: [pdfFile, imgFile],
        pdfDpi: 144,
        signal: new AbortController().signal,
        onProgress: (info) => ticks.push({ current: info.current, total: info.total }),
      });
      expect(results.length).toBe(3);
      expect(ticks.length).toBeGreaterThanOrEqual(4);
      for (let i = 0; i < ticks.length; i += 1) {
        expect(ticks[i]!.total).toBe(100);
        if (i > 0) expect(ticks[i]!.current).toBeGreaterThanOrEqual(ticks[i - 1]!.current);
      }
      expect(ticks[ticks.length - 1]!.current).toBe(100);
    } finally {
      globalThis.Image = origImage;
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it("protects manual OCR edits with confirm dialog on format switch and guides pure-web users", async () => {
    const origImage = globalThis.Image;
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:ocr-ui");
    URL.revokeObjectURL = vi.fn();
    globalThis.Image = class {
      naturalWidth = 120;
      naturalHeight = 90;
      onload: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;

    try {
      const onToast = vi.fn();
      const onOpenEngines = vi.fn();
      const imgFile = createOfficeFileFromBytes({
        name: "page.png",
        bytes: new Uint8Array([137, 80, 78, 71]),
        localPath: "C:\\tmp\\page.png",
        mimeType: "image/png",
        sourceLabel: "test",
      });

      // 1. 纯 Web 态点击「连接本地引擎」给出明确指引 toast
      const webEnv = {
        backend: {
          isNativeBackendAvailable: () => false,
          call: vi.fn(),
        },
        traceManager: { get: () => "", set: vi.fn() },
      } as unknown as AppEnvironment;
      const webView = render(
        <MoteThemeProvider>
          <AppEnvironmentProvider value={webEnv}>
            <NavigationProvider value={createBaseNav()}>
              <WorkflowRuntimeProvider value={{ onOpenEngines, docAvailability: { pdfcpuBuiltin: true, paddleOcrReady: false, pandocReady: false, typstReady: false, libreOfficeReady: false } }}>
                <DocOcrWorkspace
                  toolId="doc-ocr"
                  pendingFiles={[]}
                  onConsumePendingFiles={vi.fn()}
                  trayFiles={[]}
                  onAddToTray={vi.fn()}
                  onRelayToTool={vi.fn()}
                  onRecordHistory={vi.fn()}
                  onToast={onToast}
                />
              </WorkflowRuntimeProvider>
            </NavigationProvider>
          </AppEnvironmentProvider>
        </MoteThemeProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: "连接本地引擎" }));
      expect(onToast).toHaveBeenCalledWith(expect.stringContaining("纯 Web 模式"), "info");
      expect(onOpenEngines).not.toHaveBeenCalled();
      webView.unmount();

      // 2. 手工修改 OCR 文本后切换格式必须弹确认框，取消保留修改，确认覆盖并切换
      const nativeEnv = {
        backend: {
          isNativeBackendAvailable: () => true,
          call: vi.fn(async () => ({
            plainText: "line1\nline2",
            markdown: "line1\n\nline2",
            blocks: [{ text: "line1", score: 0.99 }],
            elapsedMs: 12,
          })),
          stageFile: vi.fn(),
        },
        traceManager: { get: () => "", set: vi.fn() },
      } as unknown as AppEnvironment;

      render(
        <MoteThemeProvider>
          <AppEnvironmentProvider value={nativeEnv}>
            <NavigationProvider value={createBaseNav()}>
              <WorkflowRuntimeProvider value={{ onOpenEngines, docAvailability: { pdfcpuBuiltin: true, paddleOcrReady: true, pandocReady: false, typstReady: false, libreOfficeReady: false } }}>
                <DocOcrWorkspace
                  toolId="doc-ocr"
                  pendingFiles={[imgFile]}
                  onConsumePendingFiles={vi.fn()}
                  trayFiles={[]}
                  onAddToTray={vi.fn()}
                  onRelayToTool={vi.fn()}
                  onRecordHistory={vi.fn()}
                  onToast={onToast}
                />
              </WorkflowRuntimeProvider>
            </NavigationProvider>
          </AppEnvironmentProvider>
        </MoteThemeProvider>,
      );

      fireEvent.click(await screen.findByRole("button", { name: /开始离线 OCR/ }));
      const textarea = (await screen.findByPlaceholderText(/离线 OCR 识别正文/)) as HTMLTextAreaElement;
      await waitFor(() => expect(textarea.value).toBe("line1\n\nline2"));

      fireEvent.change(textarea, { target: { value: "用户手工精校内容" } });
      fireEvent.click(screen.getByRole("button", { name: "紧凑纯文本" }));
      expect(await screen.findByText(/切换格式将用原始识别结果覆盖当前手工修改/)).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "保留当前修改" }));
      await waitFor(() => expect(screen.queryByText(/切换格式将用原始识别结果覆盖当前手工修改/)).toBeNull());
      expect(textarea.value).toBe("用户手工精校内容");

      fireEvent.click(screen.getByRole("button", { name: "紧凑纯文本" }));
      fireEvent.click(await screen.findByRole("button", { name: "覆盖并切换" }));
      await waitFor(() => expect(textarea.value).toBe("line1\nline2"));
    } finally {
      cleanup();
      globalThis.Image = origImage;
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it("disables batch convert when allMissing, keeps partial outputs on error, and supports cancel", async () => {
    const onToast = vi.fn();
    const onOpenEngines = vi.fn();
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new TextEncoder().encode("%PDF-1.4").buffer.slice(0),
    })) as unknown as typeof fetch;

    const mkDoc = (name: string) =>
      createOfficeFileFromBytes({
        name,
        bytes: new TextEncoder().encode("hello"),
        localPath: `C:\\docs\\${name}`,
        mimeType: "text/markdown",
        sourceLabel: "test",
      });

    try {
      const queue = [mkDoc("a.md"), mkDoc("b.md"), mkDoc("c.md")];
      const missingEnv = {
        backend: { call: vi.fn(), registerLocalFiles: vi.fn(), resolveStreamUrl: () => "/api/local-file/t" },
        traceManager: { get: () => "", set: vi.fn() },
      } as unknown as AppEnvironment;

      // 1. allMissing 禁用开始按钮并直引前往引擎中心
      const v1 = render(
        <MoteThemeProvider>
          <AppEnvironmentProvider value={missingEnv}>
            <NavigationProvider value={createBaseNav()}>
              <WorkflowRuntimeProvider value={{ onOpenEngines, docAvailability: { pdfcpuBuiltin: true, paddleOcrReady: false, pandocReady: false, typstReady: false, libreOfficeReady: false } }}>
                <EngineBatchConvertTab
                  queue={queue}
                  onAddFiles={vi.fn()}
                  onRemoveFile={vi.fn()}
                  onClearQueue={vi.fn()}
                  trayFiles={[]}
                  onAddToTray={vi.fn()}
                  onRelayToTool={vi.fn()}
                  onRecordHistory={vi.fn()}
                  onToast={onToast}
                />
              </WorkflowRuntimeProvider>
            </NavigationProvider>
          </AppEnvironmentProvider>
        </MoteThemeProvider>,
      );
      expect((screen.getByRole("button", { name: /开始批量转换/ }) as HTMLButtonElement).disabled).toBe(true);
      const goBtns = screen.getAllByRole("button", { name: "前往引擎中心" });
      fireEvent.click(goBtns[goBtns.length - 1]!);
      expect(onOpenEngines).toHaveBeenCalledWith("pandoc");
      v1.unmount();

      // 2. 第 2 份失败仍保留第 1、3 份产物并汇总成功/失败
      const callMock = vi.fn(async (_m: string, params: { inputPath: string }) => {
        if (params.inputPath.includes("b.md")) throw new Error("b.md 转换报错");
        return { outputPath: `${params.inputPath}.pdf`, engineUsed: "Pandoc" };
      });
      const env = {
        backend: {
          call: callMock,
          registerLocalFiles: vi.fn(async (paths: string[]) => [
            { token: paths[0]!, path: paths[0]!, name: paths[0]!.split("\\").pop()!, ext: "pdf", sizeBytes: 8, streamUrl: "/api/local-file/x" },
          ]),
          resolveStreamUrl: (ref: { token: string }) => ref.token,
        },
        traceManager: { get: () => "", set: vi.fn() },
      } as unknown as AppEnvironment;

      const v2 = render(
        <MoteThemeProvider>
          <AppEnvironmentProvider value={env}>
            <NavigationProvider value={createBaseNav()}>
              <WorkflowRuntimeProvider value={{ onOpenEngines, docAvailability: { pdfcpuBuiltin: true, paddleOcrReady: false, pandocReady: true, typstReady: false, libreOfficeReady: false } }}>
                <EngineBatchConvertTab
                  queue={queue}
                  onAddFiles={vi.fn()}
                  onRemoveFile={vi.fn()}
                  onClearQueue={vi.fn()}
                  trayFiles={[]}
                  onAddToTray={vi.fn()}
                  onRelayToTool={vi.fn()}
                  onRecordHistory={vi.fn()}
                  onToast={onToast}
                />
              </WorkflowRuntimeProvider>
            </NavigationProvider>
          </AppEnvironmentProvider>
        </MoteThemeProvider>,
      );

      fireEvent.click(screen.getByRole("button", { name: /开始批量转换/ }));
      await waitFor(() => {
        expect(onToast).toHaveBeenCalledWith(expect.stringContaining("成功 2 / 失败 1"), "warning");
        expect(screen.getByText(/已生成 2 份离线转换产物/)).toBeTruthy();
      });
      v2.unmount();

      // 3. 运行中点击「取消」中止后续队列项并保留已完成产物
      let resolveSecond!: (v: { outputPath: string; engineUsed: string }) => void;
      callMock.mockReset();
      callMock.mockImplementation(async (_m: string, params: { inputPath: string }) => {
        if (params.inputPath.includes("b.md")) {
          return new Promise((resolve) => {
            resolveSecond = resolve;
          });
        }
        return { outputPath: `${params.inputPath}.pdf`, engineUsed: "Pandoc" };
      });
      onToast.mockClear();
      render(
        <MoteThemeProvider>
          <AppEnvironmentProvider value={env}>
            <NavigationProvider value={createBaseNav()}>
              <WorkflowRuntimeProvider value={{ onOpenEngines, docAvailability: { pdfcpuBuiltin: true, paddleOcrReady: false, pandocReady: true, typstReady: false, libreOfficeReady: false } }}>
                <EngineBatchConvertTab
                  queue={queue}
                  onAddFiles={vi.fn()}
                  onRemoveFile={vi.fn()}
                  onClearQueue={vi.fn()}
                  trayFiles={[]}
                  onAddToTray={vi.fn()}
                  onRelayToTool={vi.fn()}
                  onRecordHistory={vi.fn()}
                  onToast={onToast}
                />
              </WorkflowRuntimeProvider>
            </NavigationProvider>
          </AppEnvironmentProvider>
        </MoteThemeProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: /开始批量转换/ }));
      const cancelBtn = await screen.findByRole("button", { name: "取消" });
      await waitFor(() => expect(resolveSecond).toBeDefined());
      fireEvent.click(cancelBtn);
      await act(async () => {
        resolveSecond({ outputPath: "C:\\docs\\b.md.pdf", engineUsed: "Pandoc" });
      });
      await waitFor(() => {
        expect(onToast).toHaveBeenCalledWith("已取消后续转换，保留已完成的 1 份产物", "info");
      });
      expect(callMock).toHaveBeenCalledTimes(2);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("R4-REWORK-P2-01: runOfflineOcrPipeline aborts cleanly if cancelled during last OCR call and revokes previewUrl", async () => {
    const origImage = globalThis.Image;
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const revokeSpy = vi.fn();
    URL.createObjectURL = vi.fn(() => "blob:ocr-abort-last");
    URL.revokeObjectURL = revokeSpy;
    globalThis.Image = class {
      naturalWidth = 100;
      naturalHeight = 80;
      onload: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;

    try {
      const controller = new AbortController();
      let resolveOcr!: (v: { plainText: string; markdown: string; blocks: []; elapsedMs: number }) => void;
      const env = {
        backend: {
          stageFile: vi.fn(async (f: File) => ({
            token: "t",
            path: `/tmp/${f.name}`,
            name: f.name,
            ext: "png",
            sizeBytes: f.size,
            mimeType: "image/png",
            streamUrl: "blob:staged",
            addedAt: Date.now(),
          })),
          call: vi.fn(
            async () =>
              new Promise((resolve) => {
                resolveOcr = resolve;
              }),
          ),
        },
        traceManager: { get: () => "", set: vi.fn() },
      } as unknown as AppEnvironment;

      const imgFile = createOfficeFileFromBytes({
        name: "last.png",
        bytes: new Uint8Array([137, 80, 78, 71]),
        localPath: "C:\\tmp\\last.png",
        mimeType: "image/png",
        sourceLabel: "test",
      });

      const ticks: Array<{ current: number; total: number }> = [];
      const runPromise = runOfflineOcrPipeline({
        env,
        files: [imgFile],
        pdfDpi: 144,
        signal: controller.signal,
        onProgress: (info) => ticks.push({ current: info.current, total: info.total }),
      });

      await waitFor(() => expect(resolveOcr).toBeDefined());
      controller.abort();
      resolveOcr({ plainText: "done", markdown: "done", blocks: [], elapsedMs: 1 });

      await expect(runPromise).rejects.toMatchObject({ name: "AbortError" });
      expect(revokeSpy).toHaveBeenCalledWith("blob:ocr-abort-last");
      expect(ticks.some((t) => t.current === 100)).toBe(false);
    } finally {
      globalThis.Image = origImage;
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it("saveDocBlob prefers POST /api/doc/write-file and falls back to doc.saveBlob for small 404 responses", async () => {
    const fetchBinaryResponse = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, result: { path: "D:\\out\\a.pdf", fileName: "a.pdf", sizeBytes: 4 } }),
    }));
    const call = vi.fn(async () => ({ path: "D:\\fallback\\a.pdf", fileName: "a.pdf", sizeBytes: 4 }));
    const env = { backend: { fetchBinaryResponse, call } } as unknown as AppEnvironment;

    const ok = await saveDocBlob(env, {
      bytes: new Uint8Array([37, 80, 68, 70]),
      fileName: "a.pdf",
      outputDir: "D:\\out",
    });
    expect(ok.path).toBe("D:\\out\\a.pdf");
    expect(fetchBinaryResponse).toHaveBeenCalledWith(
      "/api/doc/write-file",
      expect.objectContaining({ method: "POST" }),
    );
    expect(call).not.toHaveBeenCalled();

    fetchBinaryResponse.mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) });
    const fb = await saveDocBlob(env, { bytes: new Uint8Array([1, 2, 3, 4]), fileName: "a.pdf" });
    expect(fb.path).toBe("D:\\fallback\\a.pdf");
    expect(call).toHaveBeenCalledWith("doc.saveBlob", expect.objectContaining({ fileName: "a.pdf" }));
  });
});
