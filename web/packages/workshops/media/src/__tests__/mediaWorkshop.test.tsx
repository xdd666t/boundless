import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppEnvironmentProvider, type AppEnvironment } from "@boundless/workshop-sdk";
import type { LocalFileRef } from "@boundless/workshop-sdk";
import { MediaTraceDefaults } from "../generated/traceKeys";

const mockTraceStore = new Map<string, string>();
const mockTraceListeners = new Set<() => void>();
const mockBackendCall = vi.fn();
const mockRegisterLocalFiles = vi.fn();
const mockStageFile = vi.fn();
let mockNativeAvailable = true;
const mockSubscribers = new Map<string, Set<(payload: unknown) => void>>();
const mockNavigate = vi.fn();
const mockOpenJobDrawer = vi.fn();
const mockAddToFileTray = vi.fn();
let mockCanOpenFileTray = true;
const mockConsumeRelay = vi.fn();
const mockToast = vi.fn();

function createMockEnv(): AppEnvironment {
  return {
    backend: {
      call: mockBackendCall,
      registerLocalFiles: mockRegisterLocalFiles,
      stageFile: mockStageFile,
      isNativeBackendAvailable: () => mockNativeAvailable,
      subscribeNativeState: () => () => {},
      resolveStreamUrl: (ref: LocalFileRef) =>
        ref.streamUrl || `http://127.0.0.1:18180/api/local-file/${ref.token}`,
      subscribe: (topic: string, fn: (payload: unknown) => void) => {
        if (!mockSubscribers.has(topic)) mockSubscribers.set(topic, new Set());
        mockSubscribers.get(topic)!.add(fn);
        return () => mockSubscribers.get(topic)?.delete(fn);
      },
    },
    traceManager: {
      get: (key: string) =>
        mockTraceStore.get(key) ?? (MediaTraceDefaults as Record<string, string>)[key] ?? "",
      set: (key: string, value: string) => {
        mockTraceStore.set(key, value);
        mockTraceListeners.forEach((fn) => fn());
      },
      subscribe: (fn: () => void) => {
        mockTraceListeners.add(fn);
        return () => {
          mockTraceListeners.delete(fn);
        };
      },
    },
  } as unknown as AppEnvironment;
}

function renderMediaPage() {
  return render(
    <AppEnvironmentProvider value={createMockEnv()}>
      <MediaPage />
    </AppEnvironmentProvider>,
  );
}

vi.mock("@boundless/workshop-sdk", async () => {
  const actual = await vi.importActual<typeof import("@boundless/workshop-sdk")>("@boundless/workshop-sdk");
  return {
    ...actual,
    MainRouteIds: { ...actual.MainRouteIds, engines: "engines", media: "media" },
    useMoteNavigation: () => ({
      navigate: mockNavigate,
      openJobDrawer: mockOpenJobDrawer,
      canOpenFileTray: mockCanOpenFileTray,
      addToFileTray: mockAddToFileTray,
      consumeRelay: mockConsumeRelay,
      relayToWorkshop: vi.fn(),
      pendingRelay: null,
    }),
    showMoteToast: (...args: unknown[]) => mockToast(...args),
  };
});

import { FFmpegStudioTab } from "../FFmpegStudioTab";
import { MediaPage } from "../MediaPage";
import { SherpaStudioTab } from "../SherpaStudioTab";
import { formatMediaDuration, formatPreciseTime, isAudioOnlyExt } from "../mediaTypes";

function makeRef(name: string, token = `tok-${name}`, path = `D:\\videos\\${name}`): LocalFileRef {
  return {
    token,
    name,
    path,
    ext: name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "",
    mimeType: name.endsWith(".mp3") ? "audio/mpeg" : "video/mp4",
    sizeBytes: 2_500_000,
    streamUrl: `http://127.0.0.1:18180/api/local-file/${token}`,
    addedAt: Date.now(),
  };
}

function emitBackendEvent(topic: string, payload: unknown) {
  mockSubscribers.get(topic)?.forEach((fn) => fn(payload));
}

describe("MediaPage & 音视频工坊核心流程", () => {
  beforeEach(() => {
    mockTraceStore.clear();
    mockTraceListeners.clear();
    mockBackendCall.mockReset();
    mockRegisterLocalFiles.mockReset();
    mockStageFile.mockReset();
    mockNativeAvailable = true;
    mockSubscribers.clear();
    mockNavigate.mockReset();
    mockOpenJobDrawer.mockReset();
    mockAddToFileTray.mockReset();
    mockCanOpenFileTray = true;
    mockConsumeRelay.mockReset();
    mockToast.mockReset();

    mockConsumeRelay.mockReturnValue(null);
    mockBackendCall.mockImplementation(async (method: string) => {
      if (method === "media.availability") {
        return {
          ffmpegReady: true,
          ffmpegPath: "C:\\ffmpeg\\ffmpeg.exe",
          ffprobePath: "C:\\ffmpeg\\ffprobe.exe",
          hwEncoders: [],
          ytdlpReady: true,
          ytdlpPath: "C:\\yt-dlp\\yt-dlp.exe",
          sherpaReady: true,
          sherpaPath: "C:\\sherpa\\sherpa-onnx-offline.exe",
          senseVoiceReady: true,
          senseVoiceDir: "C:\\sherpa\\models",
          sileroVadReady: false,
          sileroVadPath: "",
        };
      }
      if (method === "media.probe") {
        return {
          path: "D:\\videos\\clip.mp4",
          fileName: "clip.mp4",
          formatName: "mov,mp4",
          durationSec: 40,
          sizeBytes: 2_500_000,
          bitrateKbps: 1800,
          width: 1920,
          height: 1080,
          fps: 30,
          videoCodec: "h264",
          audioCodec: "aac",
          sampleRate: 48000,
          channels: 2,
          audioTracks: [{ index: 1, type: "audio", codec: "aac", language: "zh", title: "" }],
          subtitleTracks: [],
        };
      }
      if (method === "media.extractTimeline") {
        return { path: "D:\\videos\\clip.mp4", durationSec: 40, frames: [], waveform: [0.2, 0.8, 0.5] };
      }
      return {};
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("格式化辅助函数与纯音频扩展名识别准确", () => {
    expect(formatMediaDuration(0)).toBe("00:00");
    expect(formatMediaDuration(3665)).toBe("1:01:05");
    expect(formatPreciseTime(12.34)).toBe("00:12.3");
    expect(isAudioOnlyExt("song.MP3")).toBe(true);
    expect(isAudioOnlyExt("demo.mp4")).toBe(false);
  });

  it("纯音频转码预设隐藏视频参数并展示音频码率与提交 audioBitrate", async () => {
    const clip = makeRef("clip.mp4");
    mockConsumeRelay.mockReturnValueOnce({ files: [clip], subTab: "ffmpeg" });

    renderMediaPage();
    await waitFor(() => expect(mockBackendCall).toHaveBeenCalledWith("media.probe", { path: clip.path }));

    fireEvent.click(screen.getByText("GPU 压制"));
    const presetSelect = screen.getByLabelText("封装与编码预设");
    fireEvent.click(presetSelect);
    fireEvent.click(screen.getByText("提取纯音频 MP3"));

    expect(screen.getByLabelText("音频码率")).toBeInTheDocument();
    expect(screen.queryByText("剥离音轨（静音输出）")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("音频码率"));
    fireEvent.click(screen.getByText("320 kbps（极限音质）"));
    const submitBtn = await waitFor(() => screen.getByRole("button", { name: /开始压制/ }));
    fireEvent.click(submitBtn);

    await waitFor(() =>
      expect(mockBackendCall).toHaveBeenCalledWith(
        "media.transcode",
        expect.objectContaining({
          preset: "mp3",
          audioBitrate: 320,
          muteAudio: false,
          scaleHeight: 0,
        }),
      ),
    );
  });

  it("yt-dlp 选中纯音频流时传递 formatHasVideo=false 且改 URL 自动清除旧流 ID", async () => {
    mockTraceStore.set("media.active_tab", "ytdlp");
    mockBackendCall.mockImplementation(async (method: string) => {
      if (method === "media.availability") {
        return {
          ffmpegReady: true,
          hwEncoders: [],
          ytdlpReady: true,
          sherpaReady: false,
          senseVoiceReady: false,
        };
      }
      if (method === "media.probeYTDLP") {
        return {
          url: "https://example.com/video-1",
          title: "示例视频",
          uploader: "测试UP",
          durationSec: 120,
          thumbnail: "https://example.com/t.jpg",
          webpageUrl: "https://example.com/video-1",
          isPlaylist: false,
          formats: [
            { formatId: "137", ext: "mp4", resolution: "1080p", height: 1080, fps: 60, vcodec: "avc1", acodec: "none", filesizeBytes: 10000000, tbr: 3200, note: "", hasVideo: true, hasAudio: false },
            { formatId: "140", ext: "m4a", resolution: "纯音频", height: 0, fps: 0, vcodec: "none", acodec: "mp4a", filesizeBytes: 2000000, tbr: 128, note: "", hasVideo: false, hasAudio: true },
          ],
          subtitles: ["zh"],
          playlistEntries: [],
        };
      }
      return {};
    });

    renderMediaPage();
    const probeBtn = screen.getByRole("button", { name: /探测格式列表/ });
    await waitFor(() => expect(probeBtn).not.toBeDisabled());
    const input = screen.getByPlaceholderText(/粘贴 YouTube/);
    fireEvent.change(input, { target: { value: "https://example.com/video-1" } });
    fireEvent.click(probeBtn);

    await waitFor(() => expect(screen.getByText("示例视频")).toBeInTheDocument());
    fireEvent.click(screen.getByText(/纯音频流/));
    fireEvent.click(screen.getByText("140"));
    expect(screen.getByRole("button", { name: "下载流 140" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "下载流 140" }));
    await waitFor(() =>
      expect(mockBackendCall).toHaveBeenCalledWith(
        "media.downloadYTDLP",
        expect.objectContaining({
          mode: "custom_format",
          formatId: "140",
          formatHasVideo: false,
          formatHasAudio: true,
        }),
      ),
    );

    // 切换新链接后自动清除旧流 ID，防止跨视频错用 formatId
    fireEvent.change(input, { target: { value: "https://example.com/video-2" } });
    expect(screen.getByRole("button", { name: "加入本地下载队列" })).toBeInTheDocument();
  });

  it("Sherpa-ONNX 重复转写同一文件生成同名 SRT 时自动刷新字幕且支持安全时间偏移", async () => {
    mockTraceStore.set("media.active_tab", "sherpa");
    let readCount = 0;
    mockBackendCall.mockImplementation(async (method: string) => {
      if (method === "media.availability") {
        return { ffmpegReady: true, hwEncoders: [], ytdlpReady: false, sherpaReady: true, senseVoiceReady: true };
      }
      if (method === "media.readTranscript") {
        readCount += 1;
        return {
          sourcePath: "D:\\videos\\clip.mp4",
          srtPath: "D:\\videos\\clip.srt",
          jsonPath: "",
          segments: [{ index: 1, startSec: 0.2, endSec: 0.4, text: `第 ${readCount} 次识别结果` }],
          plainText: `第 ${readCount} 次识别结果`,
        };
      }
      if (method === "media.exportTranscript") {
        return { outputPath: "D:\\videos\\clip_edited.srt" };
      }
      return {};
    });
    mockRegisterLocalFiles.mockResolvedValue([makeRef("clip.srt", "tok-srt", "D:\\videos\\clip.srt")]);

    renderMediaPage();
    act(() => {
      emitBackendEvent("jobs.updated", {
        job: { id: "job-1", kind: "media.transcribe", title: "离线转写", status: "succeeded", outputPath: "D:\\videos\\clip.srt", errorMessage: "" },
      });
    });
    await waitFor(() => expect(screen.getByDisplayValue("第 1 次识别结果")).toBeInTheDocument());

    // 同一路径但新 jobId 必须重新加载新转写结果
    act(() => {
      emitBackendEvent("jobs.updated", {
        job: { id: "job-2", kind: "media.transcribe", title: "离线转写", status: "succeeded", outputPath: "D:\\videos\\clip.srt", errorMessage: "" },
      });
    });
    await waitFor(() => expect(screen.getByDisplayValue("第 2 次识别结果")).toBeInTheDocument());

    // 向前偏移 -0.5s 不会产生负时间或倒挂，且支持导出
    fireEvent.click(screen.getByRole("button", { name: "-0.5s" }));
    fireEvent.click(screen.getByRole("button", { name: "导出 .srt" }));
    await waitFor(() =>
      expect(mockBackendCall).toHaveBeenCalledWith(
        "media.exportTranscript",
        expect.objectContaining({
          format: "srt",
          segments: [expect.objectContaining({ startSec: 0, endSec: 0.1 })],
        }),
      ),
    );
  });

  it("多段拼接支持同一片段重复添加且移除互不误删", async () => {
    mockTraceStore.set("media.active_tab", "concat_gif");
    mockTraceStore.set("media.concat_submode", "concat");
    const dup = makeRef("intro.mp4", "tok-same");
    mockBackendCall.mockImplementation(async (method: string) => {
      if (method === "media.availability") {
        return { ffmpegReady: true, hwEncoders: [], ytdlpReady: false, sherpaReady: false, senseVoiceReady: false };
      }
      if (method === "host.pickFiles") {
        return { paths: [dup.path, dup.path] };
      }
      return {};
    });
    mockRegisterLocalFiles.mockResolvedValue([dup, dup]);

    renderMediaPage();
    fireEvent.click(screen.getByRole("button", { name: "追加片段" }));

    await waitFor(() => expect(screen.getAllByText("intro.mp4")).toHaveLength(2));
    // 移除第一条，第二条必须保留
    const removeBtns = screen.getAllByTitle("移除");
    fireEvent.click(removeBtns[0]!);
    expect(screen.getAllByText("intro.mp4")).toHaveLength(1);
  });

  it("窄窗 (<880px) 顶栏保持单行且参数面板默认折叠为可开关抽屉", async () => {
    const prevWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { value: 800, configurable: true, writable: true });
    try {
      renderMediaPage();
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });

      const topbar = screen.getByTestId("media-topbar");
      expect(topbar.className).toContain("flex-nowrap");
      expect(topbar.className).toContain("h-12");

      const toggle = await screen.findByTestId("ffmpeg-params-toggle");
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByTestId("media-params-drawer")).not.toBeInTheDocument();

      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByTestId("media-params-drawer")).toBeInTheDocument();

      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByTestId("media-params-drawer")).not.toBeInTheDocument();
      });
    } finally {
      Object.defineProperty(window, "innerWidth", { value: prevWidth, configurable: true, writable: true });
    }
  });

  it("R3-P1-02 & R3-P0-01: FFmpegStudioTab 缺 FFmpeg 提供可点跳转按钮，且 saveFileAs/showInFolder 返回成功或失败提示", async () => {
    mockTraceStore.set("media.active_tab", "ffmpeg");
    mockBackendCall.mockImplementation(async (method: string) => {
      if (method === "media.availability") {
        return { ffmpegReady: false, hwEncoders: [], ytdlpReady: false, sherpaReady: false, senseVoiceReady: false };
      }
      if (method === "host.saveFileAs") {
        return { savedPath: "D:\\saved\\clip.mp4" };
      }
      if (method === "host.showInFolder") {
        throw new Error("打开目录失败");
      }
      return {};
    });
    mockRegisterLocalFiles.mockResolvedValue([makeRef("clip.mp4", "tok-clip", "D:\\out\\clip.mp4")]);

    renderMediaPage();
    const installBtn = await screen.findByTestId("media-ffmpeg-install-btn");
    expect(installBtn.textContent).toContain("前往引擎中心安装 FFmpeg");
    fireEvent.click(installBtn);
    expect(mockNavigate).toHaveBeenCalledWith("engines", { highlightEngineId: "ffmpeg" });

    // 触发一次产物就绪以展示 OutputActionBar
    act(() => {
      emitBackendEvent("jobs.updated", {
        job: { id: "j-out", kind: "media.trim", title: "裁剪", status: "succeeded", outputPath: "D:\\out\\clip.mp4", errorMessage: "" },
      });
    });
    const saveBtn = await screen.findByRole("button", { name: "另存为" });
    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith("已另存至 D:\\saved\\clip.mp4", { tone: "success" });
    });

    fireEvent.click(screen.getByRole("button", { name: "定位目录" }));
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith("打开目录失败", { tone: "error" });
    });
  });

  it("R4-P2-01: SherpaStudioTab 缺引擎按钮文案统一为「前往引擎中心安装 Sherpa-ONNX」", async () => {
    mockTraceStore.set("media.active_tab", "sherpa");
    mockBackendCall.mockImplementation(async (method: string) => {
      if (method === "media.availability") {
        return { ffmpegReady: true, hwEncoders: [], ytdlpReady: false, sherpaReady: false, senseVoiceReady: false };
      }
      return {};
    });

    renderMediaPage();
    const sherpaBtn = await screen.findByRole("button", { name: "前往引擎中心安装 Sherpa-ONNX" });
    expect(sherpaBtn).toBeInTheDocument();
    fireEvent.click(sherpaBtn);
    expect(mockNavigate).toHaveBeenCalledWith("engines", { highlightEngineId: "sherpa-onnx" });
  });

  it("R5-P1-01 & R5-DEF-01: MediaPage 原生拖入音视频按 canOpenFileTray 守卫暂存箱同步，纯 Web 模式给明确提示", async () => {
    mockTraceStore.set("media.active_tab", "ffmpeg");
    mockCanOpenFileTray = false;
    mockStageFile.mockResolvedValue(makeRef("drop.mp4", "tok-drop", "D:\\staged\\drop.mp4"));

    const { unmount } = renderMediaPage();
    const root = await screen.findByTestId("media-page-root");

    // 验证 dragenter 显示覆盖层、dragend 取消拖拽复位覆盖层
    const enterEv = new Event("dragenter", { bubbles: true, cancelable: true }) as Event & {
      dataTransfer: { types: string[] };
    };
    Object.defineProperty(enterEv, "dataTransfer", { value: { types: ["Files"] } });
    fireEvent(root, enterEv);
    expect(screen.getByText("松开即可导入本地音视频文件")).toBeInTheDocument();
    fireEvent(window, new Event("dragend"));
    expect(screen.queryByText("松开即可导入本地音视频文件")).not.toBeInTheDocument();

    const videoFile = new File(["video"], "drop.mp4", { type: "video/mp4" });
    const txtFile = new File(["text"], "note.txt", { type: "text/plain" });
    const dropEv = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
      dataTransfer: { types: string[]; files: File[] };
    };
    Object.defineProperty(dropEv, "dataTransfer", {
      value: { types: ["Files"], files: [videoFile, txtFile] },
    });
    fireEvent(root, dropEv);
    expect(dropEv.defaultPrevented).toBe(true);
    await waitFor(() => {
      expect(mockStageFile).toHaveBeenCalledTimes(1);
      expect(mockStageFile).toHaveBeenCalledWith(videoFile);
      expect(mockToast).toHaveBeenCalledTimes(1);
      expect(mockToast).toHaveBeenCalledWith(
        "已拖入导入 1 个音视频文件，跳过 1 个不支持文件",
        { tone: "warning" },
      );
    });
    expect(mockAddToFileTray).not.toHaveBeenCalled();
    unmount();

    // canOpenFileTray: true 时仍正常同步至全局暂存箱
    mockCanOpenFileTray = true;
    mockStageFile.mockClear();
    mockToast.mockClear();
    mockAddToFileTray.mockClear();
    const { unmount: unmountEnabled } = renderMediaPage();
    const trayRoot = await screen.findByTestId("media-page-root");
    const trayDrop = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
      dataTransfer: { types: string[]; files: File[] };
    };
    Object.defineProperty(trayDrop, "dataTransfer", {
      value: { types: ["Files"], files: [videoFile] },
    });
    fireEvent(trayRoot, trayDrop);
    await waitFor(() => {
      expect(mockAddToFileTray).toHaveBeenCalledTimes(1);
      expect(mockToast).toHaveBeenCalledWith("已拖入导入 1 个音视频文件", { tone: "success" });
    });
    unmountEnabled();

    // 纯 Web 模式拖入：拦截跳转并明确提示连接本地引擎，绝不调用 stageFile
    mockNativeAvailable = false;
    mockStageFile.mockClear();
    mockToast.mockClear();
    renderMediaPage();
    const webRoot = await screen.findByTestId("media-page-root");
    const webDrop = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
      dataTransfer: { types: string[]; files: File[] };
    };
    Object.defineProperty(webDrop, "dataTransfer", {
      value: { types: ["Files"], files: [videoFile] },
    });
    fireEvent(webRoot, webDrop);
    expect(webDrop.defaultPrevented).toBe(true);
    expect(mockStageFile).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(
      "纯 Web 模式无法直接处理本地音视频，请连接本地引擎",
      { tone: "warning" },
    );
  });

  it("R6-P2-01: FFmpegStudioTab 未安装 FFmpeg 时跳过 media.probe，就绪后自动补探", async () => {
    const clip = makeRef("sample.mp4", "tok-sample", "D:\\videos\\sample.mp4");
    mockBackendCall.mockImplementation(async (method: string) => {
      if (method === "media.probe") {
        return {
          path: clip.path,
          fileName: clip.name,
          formatName: "mp4",
          durationSec: 12,
          sizeBytes: 2_500_000,
          bitrateKbps: 1600,
          width: 1280,
          height: 720,
          fps: 30,
          videoCodec: "h264",
          audioCodec: "aac",
          sampleRate: 48000,
          channels: 2,
          audioTracks: [],
          subtitleTracks: [],
        };
      }
      if (method === "media.extractTimeline") {
        return { path: clip.path, durationSec: 12, frames: [], waveform: [] };
      }
      return {};
    });

    const env = createMockEnv();
    const baseAvail = {
      ffmpegReady: false,
      ffmpegPath: "",
      ffprobePath: "",
      hwEncoders: [],
      ytdlpReady: false,
      ytdlpPath: "",
      sherpaReady: false,
      sherpaPath: "",
      senseVoiceReady: false,
      senseVoiceDir: "",
      sileroVadReady: false,
      sileroVadPath: "",
    };

    const { rerender } = render(
      <AppEnvironmentProvider value={env}>
        <FFmpegStudioTab
          nativeBackend
          avail={baseAvail}
          files={[clip]}
          activeIndex={0}
          lastOutput={null}
          onSelectIndex={vi.fn()}
          onAddFiles={vi.fn()}
          onRemoveFile={vi.fn()}
        />
      </AppEnvironmentProvider>,
    );

    await Promise.resolve();
    expect(mockBackendCall).not.toHaveBeenCalledWith("media.probe", expect.anything());
    expect(mockBackendCall).not.toHaveBeenCalledWith("media.extractTimeline", expect.anything());
    expect(screen.queryByText(/媒体信息探测未完成/)).not.toBeInTheDocument();

    rerender(
      <AppEnvironmentProvider value={env}>
        <FFmpegStudioTab
          nativeBackend
          avail={{ ...baseAvail, ffmpegReady: true }}
          files={[clip]}
          activeIndex={0}
          lastOutput={null}
          onSelectIndex={vi.fn()}
          onRemoveFile={vi.fn()}
          onAddFiles={vi.fn()}
        />
      </AppEnvironmentProvider>,
    );

    await waitFor(() => {
      expect(mockBackendCall).toHaveBeenCalledWith("media.probe", { path: clip.path });
      expect(mockBackendCall).toHaveBeenCalledWith("media.extractTimeline", { path: clip.path });
    });
  });

  it("R5-ROUND5: YtdlpStudioTab 改 URL 清空旧解析并防乱序；MediaPage yt-dlp 完成回执与拖拽 Promise.allSettled；Sherpa 切视频清旧 loadedSrtPath", async () => {
    // 1. YtdlpStudioTab 改 URL 清空旧 probe 并丢弃乱序响应
    mockTraceStore.set("media.active_tab", "ytdlp");
    let resolveSlowProbe!: (v: unknown) => void;
    let probeCalls = 0;
    mockBackendCall.mockImplementation(async (method: string) => {
      if (method === "media.availability") {
        return { ffmpegReady: true, hwEncoders: [], ytdlpReady: true, sherpaReady: false, senseVoiceReady: false };
      }
      if (method === "media.probeYTDLP") {
        probeCalls += 1;
        if (probeCalls === 1) {
          return {
            url: "https://example.com/v1",
            title: "旧视频标题",
            uploader: "UP",
            durationSec: 60,
            thumbnail: "",
            webpageUrl: "https://example.com/v1",
            isPlaylist: false,
            formats: [{ formatId: "137", ext: "mp4", resolution: "1080p", fps: 30, vcodec: "avc1", acodec: "none", filesizeBytes: 1000, tbr: 2000, note: "", hasVideo: true, hasAudio: false }],
            subtitles: [],
            playlistEntries: [],
          };
        }
        return new Promise((resolve) => {
          resolveSlowProbe = resolve;
        });
      }
      return {};
    });

    const { unmount: u1 } = renderMediaPage();
    const urlInput = await screen.findByPlaceholderText(/粘贴 YouTube/);
    const probeBtn = screen.getByRole("button", { name: "探测格式列表" });
    await waitFor(() => expect(probeBtn).not.toBeDisabled());
    fireEvent.change(urlInput, { target: { value: "https://example.com/v1" } });
    fireEvent.click(probeBtn);
    expect(await screen.findByText("旧视频标题")).toBeInTheDocument();

    // 改 URL -> 立即清空旧视频结果
    fireEvent.change(urlInput, { target: { value: "https://example.com/v2" } });
    expect(screen.queryByText("旧视频标题")).not.toBeInTheDocument();

    // 发起慢探测后再次改 URL -> 慢探测落地不得覆写新 URL
    fireEvent.click(screen.getByRole("button", { name: "探测格式列表" }));
    await waitFor(() => expect(resolveSlowProbe).toBeDefined());
    fireEvent.change(urlInput, { target: { value: "https://example.com/v3" } });
    await act(async () => {
      resolveSlowProbe({
        url: "https://example.com/v2",
        title: "过期视频标题",
        uploader: "UP",
        durationSec: 10,
        thumbnail: "",
        webpageUrl: "https://example.com/v2",
        isPlaylist: false,
        formats: [],
        subtitles: [],
        playlistEntries: [],
      });
    });
    expect(screen.queryByText("过期视频标题")).not.toBeInTheDocument();

    // 2. MediaPage yt-dlp succeeded 弹完成 Toast & 拖拽 Promise.allSettled 保留成功项
    act(() => {
      emitBackendEvent("jobs.updated", {
        job: { id: "j-yt", kind: "media.ytdlp", title: "下载", status: "succeeded", outputPath: "D:\\Downloads\\v.mp4", errorMessage: "" },
      });
    });
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith("下载完成，已保存至 D:\\Downloads\\v.mp4", { tone: "success" });
    });

    mockStageFile.mockImplementation(async (f: File) => {
      if (f.name === "bad.mp4") throw new Error("暂存失败");
      return makeRef(f.name, "tok-good-drop", `D:\\staged\\${f.name}`);
    });
    const root = screen.getByTestId("media-page-root");
    const dropEv = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
      dataTransfer: { types: string[]; files: File[] };
    };
    Object.defineProperty(dropEv, "dataTransfer", {
      value: {
        types: ["Files"],
        files: [
          new File(["ok"], "good.mp4", { type: "video/mp4" }),
          new File(["bad"], "bad.mp4", { type: "video/mp4" }),
        ],
      },
    });
    fireEvent(root, dropEv);
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith("已拖入导入 1 个音视频文件，跳过 1 个失败文件", { tone: "warning" });
    });
    u1();

    // 3. SherpaStudioTab 切视频后清理旧 loadedSrtPath，导出不沿用旧视频基名，且烧录使用去重后实际路径
    const env = createMockEnv();
    mockBackendCall.mockImplementation(async (method: string) => {
      if (method === "media.readTranscript") {
        return {
          sourcePath: "D:\\videos\\first.mp4",
          srtPath: "D:\\videos\\first.srt",
          jsonPath: "",
          segments: [{ index: 1, startSec: 0, endSec: 1, text: "字幕内容" }],
          plainText: "字幕内容",
        };
      }
      if (method === "media.exportTranscript") {
        return { outputPath: "D:\\videos\\second_edited_1.srt" };
      }
      return {};
    });
    const avail = {
      ffmpegReady: true,
      ffmpegPath: "ffmpeg",
      ffprobePath: "ffprobe",
      hwEncoders: [],
      ytdlpReady: false,
      ytdlpPath: "",
      sherpaReady: true,
      sherpaPath: "sherpa",
      senseVoiceReady: true,
      senseVoiceDir: "D:\\models",
      sileroVadReady: false,
      sileroVadPath: "",
    };
    const fileA = makeRef("foo_2.mp4", "tok-a", "D:\\videos\\foo_2.mp4");
    const fileB = makeRef("foo.mp4", "tok-b", "D:\\videos\\foo.mp4");
    mockBackendCall.mockImplementation(async (method: string) => {
      if (method === "media.readTranscript") {
        return {
          sourcePath: "D:\\videos\\foo_2.mp4",
          srtPath: "D:\\videos\\foo_2.srt",
          jsonPath: "",
          segments: [{ index: 1, startSec: 0, endSec: 1, text: "字幕内容" }],
          plainText: "字幕内容",
        };
      }
      if (method === "media.exportTranscript") {
        return { outputPath: "D:\\videos\\foo_edited_1.srt" };
      }
      return {};
    });
    const { rerender } = render(
      <AppEnvironmentProvider value={env}>
        <SherpaStudioTab
          nativeBackend
          avail={avail}
          activeFile={fileA}
          latestSrtEvent={{ path: "D:\\videos\\foo_2.srt", jobId: "j-a" }}
          lastOutput={null}
          onOutputReady={vi.fn()}
          onPickMedia={vi.fn()}
        />
      </AppEnvironmentProvider>,
    );
    await waitFor(() => expect(screen.getByDisplayValue("字幕内容")).toBeInTheDocument());

    rerender(
      <AppEnvironmentProvider value={env}>
        <SherpaStudioTab
          nativeBackend
          avail={avail}
          activeFile={fileB}
          latestSrtEvent={{ path: "D:\\videos\\foo_2.srt", jobId: "j-a" }}
          lastOutput={null}
          onOutputReady={vi.fn()}
          onPickMedia={vi.fn()}
        />
      </AppEnvironmentProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "导出 .srt" }));
    await waitFor(() => {
      expect(mockBackendCall).toHaveBeenCalledWith(
        "media.exportTranscript",
        expect.objectContaining({ outputPath: "D:\\videos\\foo_edited.srt" }),
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "烧录进视频" }));
    await waitFor(() => {
      expect(mockBackendCall).toHaveBeenCalledWith(
        "media.burnSubtitle",
        expect.objectContaining({ subtitlePath: "D:\\videos\\foo_edited_1.srt" }),
      );
    });
  });

  it("R6-POLISH: authRequired={true} 时 MediaPage 中央空态卡同步显示鉴权说明且不含纯 Web 模式文案", async () => {
    mockTraceStore.set("media.active_tab", "ffmpeg");
    mockNativeAvailable = false;
    render(
      <AppEnvironmentProvider value={createMockEnv()}>
        <MediaPage authRequired />
      </AppEnvironmentProvider>,
    );
    expect(await screen.findByText("本地引擎已启用令牌鉴权")).toBeInTheDocument();
    expect(screen.getByText(/请通过宿主挂载并传入会话令牌，或开发联调时附带 --dev-no-token 启动/)).toBeInTheDocument();
    expect(screen.queryByText(/当前为纯 Web 模式/)).not.toBeInTheDocument();
  });
});
