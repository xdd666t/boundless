import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppEnvironmentProvider, moteToast, type AppEnvironment } from "@boundless/workshop-sdk";
import { MoteThemeProvider } from "@boundless/workshop-sdk";
import { MainRouteIds, NavigationProvider, type NavigationContextValue } from "@boundless/workshop-sdk";
import type { EngineHubSnapshot } from "@boundless/workshop-sdk";
import { EnginesPage } from "../EnginesPage";

afterEach(() => {
  cleanup();
});

function buildFixtureSnapshot(overrides?: Partial<EngineHubSnapshot>): EngineHubSnapshot {
  return {
    platformKey: "windows/amd64",
    enginesDir: "C:\\Users\\test\\AppData\\Local\\Mote\\engines",
    totalDiskBytes: 120 * 1024 * 1024,
    readyCount: 2,
    totalCount: 5,
    engines: [
      {
        spec: {
          id: "pdfcpu-builtin",
          name: "pdfcpu (内置纯 Go 引擎)",
          category: "doc",
          tier: "builtin",
          license: "Apache-2.0",
          summary: "纯 Go PDF 核心",
          repoUrl: "https://github.com/pdfcpu/pdfcpu",
          approxSizeMB: 0,
        },
        status: "builtin",
        source: "builtin",
        binaryPath: "",
        versionText: "已内置",
        diskBytes: 0,
        canUninstall: false,
        canInstallAuto: false,
      },
      {
        spec: {
          id: "ffmpeg",
          name: "FFmpeg",
          category: "media",
          tier: "sidecar",
          license: "LGPL / GPL",
          summary: "音视频处理内核",
          repoUrl: "https://github.com/BtbN/FFmpeg-Builds",
          approxSizeMB: 85,
        },
        status: "not_installed",
        source: "",
        binaryPath: "",
        versionText: "",
        diskBytes: 0,
        canUninstall: false,
        canInstallAuto: true,
      },
      {
        spec: {
          id: "ripgrep",
          name: "ripgrep (rg)",
          category: "system",
          tier: "sidecar",
          license: "MIT",
          summary: "全文搜索引擎",
          repoUrl: "https://github.com/BurntSushi/ripgrep",
          approxSizeMB: 5,
        },
        status: "ready",
        source: "managed",
        binaryPath: "C:\\Users\\test\\AppData\\Local\\Mote\\engines\\ripgrep\\rg.exe",
        versionText: "ripgrep 16.0.0",
        diskBytes: 5 * 1024 * 1024,
        canUninstall: true,
        canInstallAuto: true,
      },
      {
        spec: {
          id: "libreoffice",
          name: "LibreOffice (本机探测)",
          category: "doc",
          tier: "system_probe",
          license: "MPL-2.0",
          summary: "探测复用本机 LibreOffice",
          repoUrl: "https://www.libreoffice.org",
          approxSizeMB: 0,
        },
        status: "not_installed",
        source: "",
        binaryPath: "",
        versionText: "",
        diskBytes: 0,
        canUninstall: false,
        canInstallAuto: false,
      },
      {
        spec: {
          id: "upscayl-ncnn",
          name: "Real-ESRGAN / Upscayl NCNN",
          category: "vision",
          tier: "sidecar",
          license: "MIT",
          summary: "GPU 图像超分引擎",
          repoUrl: "https://github.com/upscayl/upscayl-ncnn",
          approxSizeMB: 55,
        },
        status: "installing",
        source: "",
        binaryPath: "",
        versionText: "",
        diskBytes: 0,
        installJobId: "job_upscayl_1",
        canUninstall: false,
        canInstallAuto: true,
      },
    ],
    models: [
      {
        spec: {
          id: "sherpa-sensevoice-zh-en",
          name: "SenseVoice-Small (中英日韩粤 INT8)",
          engineId: "sherpa-onnx",
          category: "media",
          summary: "离线语音识别模型",
          license: "Apache-2.0",
          approxSizeMB: 158,
          downloadUrl: "https://example.com/sensevoice.tar.bz2",
          archiveName: "sensevoice.tar.bz2",
          requiredFiles: ["model.int8.onnx", "tokens.txt"],
        },
        status: "ready",
        modelDir: "C:\\Users\\test\\AppData\\Local\\Mote\\engines\\_models\\sherpa-sensevoice-zh-en",
        diskBytes: 115 * 1024 * 1024,
        canUninstall: true,
      },
    ],
    ...overrides,
  };
}

function createEnginesTestHarness(opts?: {
  snapshot?: EngineHubSnapshot;
  failInitialLoad?: boolean;
  initialCategory?: string;
  initialKeyword?: string;
  highlightEngineId?: string | null;
}) {
  let currentSnap = opts?.snapshot ?? buildFixtureSnapshot();
  let failOnce = Boolean(opts?.failInitialLoad);

  const traceMap = new Map<string, string>();
  if (opts?.initialCategory) traceMap.set("engines.active_category", opts.initialCategory);
  if (opts?.initialKeyword) traceMap.set("engines.search_keyword", opts.initialKeyword);
  const traceListeners = new Set<() => void>();
  const topicHandlers = new Map<string, Set<(payload: unknown) => void>>();

  const emitTopic = (topic: string, payload: unknown) => {
    topicHandlers.get(topic)?.forEach((fn) => fn(payload));
  };

  const callSpy = vi.fn(async (method: string, params?: Record<string, unknown>) => {
    switch (method) {
      case "engines.snapshot":
        if (failOnce) {
          failOnce = false;
          throw new Error("后端暂不可用");
        }
        return currentSnap;
      case "engines.rescan":
        return currentSnap;
      case "engines.install":
        return { id: "job_install_1", status: "queued" };
      case "engines.installModel":
        return { id: "job_model_1", status: "queued" };
      case "engines.uninstall": {
        const id = String(params?.engineId ?? "");
        currentSnap = {
          ...currentSnap,
          engines: currentSnap.engines.map((e) =>
            e.spec.id === id
              ? { ...e, status: "not_installed", source: "", binaryPath: "", canUninstall: false }
              : e,
          ),
        };
        return currentSnap;
      }
      case "engines.uninstallModel": {
        const id = String(params?.modelId ?? "");
        currentSnap = {
          ...currentSnap,
          models: (currentSnap.models ?? []).map((m) =>
            m.spec.id === id
              ? { ...m, status: "not_installed", modelDir: "", diskBytes: 0, canUninstall: false }
              : m,
          ),
        };
        return currentSnap;
      }
      case "engines.bindCustomPath": {
        const id = String(params?.engineId ?? "");
        const binaryPath = String(params?.binaryPath ?? "");
        currentSnap = {
          ...currentSnap,
          engines: currentSnap.engines.map((e) =>
            e.spec.id === id
              ? {
                  ...e,
                  status: binaryPath ? "ready" : "not_installed",
                  source: binaryPath ? "custom_path" : "",
                  binaryPath,
                }
              : e,
          ),
        };
        return currentSnap;
      }
      case "host.pickFile":
        return { path: "D:\\Tools\\ffmpeg.exe" };
      default:
        return { ok: true };
    }
  });

  const env = {
    backend: {
      call: callSpy,
      subscribe: vi.fn((topic: string, handler: (payload: unknown) => void) => {
        if (!topicHandlers.has(topic)) topicHandlers.set(topic, new Set());
        topicHandlers.get(topic)!.add(handler);
        return () => {
          topicHandlers.get(topic)?.delete(handler);
        };
      }),
    },
    traceManager: {
      get: (key: string) => traceMap.get(key) ?? "",
      set: (key: string, value: string) => {
        traceMap.set(key, value);
        traceListeners.forEach((fn) => fn());
      },
      subscribe: (fn: () => void) => {
        traceListeners.add(fn);
        return () => {
          traceListeners.delete(fn);
        };
      },
    },
  } as unknown as AppEnvironment;

  const openJobDrawer = vi.fn();
  const navValue: NavigationContextValue = {
    activeRoute: MainRouteIds.engines,
    navigate: vi.fn(),
    highlightEngineId: opts?.highlightEngineId ?? null,
    clearHighlightEngine: vi.fn(),
    openJobDrawer,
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

  const renderPage = () =>
    render(
      <MoteThemeProvider>
        <AppEnvironmentProvider value={env}>
          <NavigationProvider value={navValue}>
            <EnginesPage />
          </NavigationProvider>
        </AppEnvironmentProvider>
      </MoteThemeProvider>,
    );

  return { renderPage, callSpy, openJobDrawer, emitTopic };
}

describe("EnginesPage", () => {
  it("filters both engines and models by category/keyword and shows empty state with reset", async () => {
    const { renderPage } = createEnginesTestHarness();
    renderPage();

    expect(await screen.findByTestId("engine-card-ffmpeg")).toBeTruthy();
    expect(screen.getByTestId("model-card-sherpa-sensevoice-zh-en")).toBeTruthy();
    expect(screen.getByTestId("engines-summary-pill").textContent).toContain("已装 2/5");
    expect(screen.getByTestId("engines-summary-pill").textContent).toContain("占用");
    expect(screen.getByRole("button", { name: "探测" })).toBeTruthy();

    // 切到“系统极客”分类：应只保留 ripgrep，隐藏 media 模型
    fireEvent.click(screen.getByRole("button", { name: /系统极客/ }));
    expect(screen.getByTestId("engine-card-ripgrep")).toBeTruthy();
    expect(screen.queryByTestId("engine-card-ffmpeg")).toBeNull();
    expect(screen.queryByTestId("engines-models-section")).toBeNull();

    // 输入无匹配关键词应展示空态并支持一键清空
    const searchInput = screen.getByLabelText("筛选开源引擎与模型");
    fireEvent.change(searchInput, { target: { value: "non-existent-xyz" } });
    expect(await screen.findByTestId("engines-empty-state")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "清空筛选条件" }));
    expect(await screen.findByTestId("engine-card-ffmpeg")).toBeTruthy();
    expect(screen.getByTestId("model-card-sherpa-sensevoice-zh-en")).toBeTruthy();
    expect(screen.getByTestId("engines-summary-pill").textContent).toContain("已装 2/5");
    expect(screen.getByTestId("engines-summary-pill").textContent).toContain("占用");
    expect(screen.getByRole("button", { name: "探测" })).toBeTruthy();
  });

  it("auto-clears conflicting filters when highlightEngineId targets a hidden engine", async () => {
    const { renderPage } = createEnginesTestHarness({
      initialCategory: "doc",
      initialKeyword: "pdf",
      highlightEngineId: "ffmpeg",
    });
    renderPage();

    const ffmpegCard = await screen.findByTestId("engine-card-ffmpeg");
    expect(ffmpegCard.getAttribute("data-highlighted")).toBe("true");
  });

  it("requires confirmation dialog before uninstalling managed engine or model", async () => {
    const { renderPage, callSpy } = createEnginesTestHarness();
    renderPage();

    await screen.findByTestId("model-card-sherpa-sensevoice-zh-en");

    // 点击卸载模型必须先弹出带模型名的确认窗，不可直接调用 RPC
    fireEvent.click(screen.getByLabelText("卸载模型 SenseVoice-Small (中英日韩粤 INT8)"));
    expect(await screen.findByText(/卸载离线模型「SenseVoice-Small/)).toBeTruthy();
    expect(callSpy).not.toHaveBeenCalledWith("engines.uninstallModel", expect.anything());

    fireEvent.click(screen.getByRole("button", { name: "确认卸载" }));
    await waitFor(() => {
      expect(callSpy).toHaveBeenCalledWith("engines.uninstallModel", {
        modelId: "sherpa-sensevoice-zh-en",
      });
    });
  });

  it("handles bind custom path modal without prefilling managed path and supports clear", async () => {
    const { renderPage, callSpy } = createEnginesTestHarness();
    renderPage();

    await screen.findByTestId("engine-card-ripgrep");
    fireEvent.click(screen.getByLabelText("绑定 ripgrep (rg) 本机自定义路径"));

    // ripgrep 当前为 managed，输入框不应预填受管目录，而是展示提示
    const input = (await screen.findByLabelText("引擎可执行文件路径")) as HTMLInputElement;
    expect(input.value).toBe("");
    expect(screen.getByText(/当前自动探测路径/)).toBeTruthy();

    // 点击浏览自动填入并回车保存
    fireEvent.click(screen.getByRole("button", { name: "浏览" }));
    await waitFor(() => {
      expect(input.value).toBe("D:\\Tools\\ffmpeg.exe");
    });

    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(callSpy).toHaveBeenCalledWith("engines.bindCustomPath", {
        engineId: "ripgrep",
        binaryPath: "D:\\Tools\\ffmpeg.exe",
      });
    });
  });

  it("displays bind error inside modal without closing and shows dynamic placeholder", async () => {
    const { renderPage, callSpy } = createEnginesTestHarness();
    callSpy.mockImplementationOnce(async () => buildFixtureSnapshot());
    renderPage();

    await screen.findByTestId("engine-card-ffmpeg");
    fireEvent.click(screen.getByLabelText("绑定 FFmpeg 本机自定义路径"));
    const input = (await screen.findByLabelText("引擎可执行文件路径")) as HTMLInputElement;
    expect(input.placeholder).toContain("FFmpeg");

    const origImpl = callSpy.getMockImplementation();
    callSpy.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
      if (method === "engines.bindCustomPath") {
        throw new Error("指定的引擎可执行文件不存在：C:\\missing.exe");
      }
      return origImpl ? origImpl(method, params) : { ok: true };
    });

    fireEvent.change(input, { target: { value: "C:\\missing.exe" } });
    fireEvent.click(screen.getByRole("button", { name: "保存验证" }));

    expect((await screen.findByTestId("engines-bind-error")).textContent).toContain(
      "指定的引擎可执行文件不存在",
    );
  });

  it("shows inline job progress, cancels installing engine via jobs.cancel, opens drawer via queue button, and avoids false SHA-256 toast", async () => {
    const infoSpy = vi.spyOn(moteToast, "info").mockImplementation(() => "i1");
    const { renderPage, openJobDrawer, emitTopic, callSpy } = createEnginesTestHarness({
      failInitialLoad: true,
    });
    renderPage();

    // 首次加载失败应展示错误态并支持重试
    expect(await screen.findByTestId("engines-load-error")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
    expect(await screen.findByTestId("engine-card-upscayl-ncnn")).toBeTruthy();

    // 推送运行中任务进度后，卡片原地展示进度条、stage/detail 与百分比
    emitTopic("jobs.updated", {
      job: {
        id: "job_upscayl_1",
        kind: "engine.install",
        title: "安装引擎 · Real-ESRGAN",
        status: "running",
        progress: 42,
        stage: "下载中",
        detail: "21.0 / 50.0 MB",
        outputPath: "",
        errorMessage: "",
        createdAt: 1,
        updatedAt: 2,
      },
    });
    const progressEl = await screen.findByTestId("engine-progress-upscayl-ncnn");
    expect(progressEl.textContent).toContain("下载中");
    expect(progressEl.textContent).toContain("42%");
    expect(progressEl.textContent).toContain("21.0 / 50.0 MB");

    // 点击「队列」可打开任务抽屉
    fireEvent.click(screen.getByRole("button", { name: "队列" }));
    expect(openJobDrawer).toHaveBeenCalledTimes(1);

    // 点击「取消」调用 jobs.cancel
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await waitFor(() => {
      expect(callSpy).toHaveBeenCalledWith("jobs.cancel", { jobId: "job_upscayl_1" });
    });

    // 安装按钮提交提示不得虚标 SHA-256 校验
    fireEvent.click(screen.getByRole("button", { name: "安装" }));
    await waitFor(() => {
      expect(infoSpy).toHaveBeenCalledWith("已提交后台下载任务", expect.anything());
    });
    expect(infoSpy.mock.calls.some(([msg]) => String(msg).includes("SHA-256"))).toBe(false);

    // 对应后台安装任务被取消时，应自动触发兜底 rescan 同步状态
    emitTopic("jobs.updated", {
      job: { id: "job_upscayl_1", kind: "engine.install", status: "cancelled" },
    });
    await waitFor(() => {
      expect(callSpy).toHaveBeenCalledWith("engines.rescan", {});
    });

    infoSpy.mockRestore();
  });

  it("reports engine-specific probe feedback for LibreOffice when missing and when detected", async () => {
    const warnSpy = vi.spyOn(moteToast, "warning").mockImplementation(() => "w1");
    const successSpy = vi.spyOn(moteToast, "success").mockImplementation(() => "s1");

    const { renderPage, callSpy } = createEnginesTestHarness();
    renderPage();

    await screen.findByTestId("engine-card-libreoffice");

    // 1) 未检测到本机 LibreOffice
    fireEvent.click(screen.getByRole("button", { name: "探测" }));
    await waitFor(() => {
      expect(warnSpy).toHaveBeenCalledWith(
        "未在本机检测到 LibreOffice，可手动绑定路径",
        expect.anything(),
      );
    });

    // 2) 探测到本机 LibreOffice
    const origImpl = callSpy.getMockImplementation();
    callSpy.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
      if (method === "engines.rescan") {
        const snap = buildFixtureSnapshot();
        return {
          ...snap,
          engines: snap.engines.map((e) =>
            e.spec.id === "libreoffice"
              ? {
                  ...e,
                  status: "ready",
                  source: "system",
                  binaryPath: "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
                }
              : e,
          ),
        };
      }
      return origImpl ? origImpl(method, params) : { ok: true };
    });

    fireEvent.click(screen.getByRole("button", { name: "探测" }));
    await waitFor(() => {
      expect(successSpy).toHaveBeenCalledWith(
        "已检测到本机 LibreOffice：C:\\Program Files\\LibreOffice\\program\\soffice.exe",
        expect.anything(),
      );
    });

    warnSpy.mockRestore();
    successSpy.mockRestore();
  });
});
