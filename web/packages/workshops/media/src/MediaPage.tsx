import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Cpu, Download, Film, Layers, Mic } from "lucide-react";
import {
  classifyFileExt,
  isNativeFileDrag,
  useAppEnvironment,
  useAvailabilityQuery,
  useTraceState,
} from "@boundless/workshop-sdk";
import { MediaTraceKeys } from "./generated/traceKeys";
import type { LocalFileRef } from "@boundless/workshop-sdk";
import { MainRouteIds, useMoteNavigation } from "@boundless/workshop-sdk";
import type { JobRecord } from "@boundless/workshop-sdk";
import { MoteBadge, MoteSegmentedTabs, showMoteToast } from "@boundless/workshop-sdk";
import { ConcatGifTab } from "./ConcatGifTab";
import { FFmpegStudioTab } from "./FFmpegStudioTab";
import { useMediaNarrowViewport } from "./MediaParamPanel";
import type { MediaAvailability } from "./mediaTypes";
import { SherpaStudioTab } from "./SherpaStudioTab";
import { YtdlpStudioTab } from "./YtdlpStudioTab";

type MediaTab = "ffmpeg" | "concat_gif" | "ytdlp" | "sherpa";

const normalizeMediaTab = (raw: string): MediaTab =>
  raw === "concat_gif" || raw === "ytdlp" || raw === "sherpa" ? raw : "ffmpeg";

const DEFAULT_AVAIL: MediaAvailability = {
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

export const MediaPage: React.FC<{ readonly authRequired?: boolean }> = ({
  authRequired = false,
}) => {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();

  const subscribeNative = useCallback(
    (listener: () => void) =>
      typeof env.backend.subscribeNativeState === "function"
        ? env.backend.subscribeNativeState(listener)
        : () => {},
    [env.backend],
  );
  const getNativeSnapshot = useCallback(
    () =>
      typeof env.backend.isNativeBackendAvailable === "function"
        ? env.backend.isNativeBackendAvailable()
        : true,
    [env.backend],
  );
  const nativeBackend = useSyncExternalStore(subscribeNative, getNativeSnapshot, getNativeSnapshot);
  const isNarrow = useMediaNarrowViewport();

  const [tab, setTab] = useTraceState<MediaTab>(MediaTraceKeys.mediaActiveTab, normalizeMediaTab);
  const availQuery = useAvailabilityQuery("media.availability", {
    select: (res): MediaAvailability => {
      const r = res as Partial<MediaAvailability>;
      return {
        ...DEFAULT_AVAIL,
        ...r,
        hwEncoders: r.hwEncoders ?? [],
      };
    },
  });
  const avail = availQuery.data ?? DEFAULT_AVAIL;
  const [files, setFiles] = useState<LocalFileRef[]>([]);
  const filesRef = useRef<LocalFileRef[]>([]);
  filesRef.current = files;
  const dragDepthRef = useRef(0);
  const [dropActive, setDropActive] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [lastOutput, setLastOutput] = useState<LocalFileRef | null>(null);
  const [ytInitialUrl, setYtInitialUrl] = useState("");
  const [latestSrtEvent, setLatestSrtEvent] = useState<{ path: string; jobId: string } | null>(null);

  const registerOutputFile = (path: string) => {
    if (!path) return;
    void env.backend
      .registerLocalFiles([path])
      .then((refs) => {
        if (refs[0]) setLastOutput(refs[0]);
      })
      .catch(() => {});
  };

  useEffect(() => {
    const unsubJobs = env.backend.subscribe("jobs.updated", (payload) => {
      const data = payload as { job?: JobRecord };
      const j = data.job;
      if (!j || !j.kind.startsWith("media.")) return;
      if (j.status === "failed") {
        showMoteToast(j.errorMessage || `${j.title} 执行失败`);
        return;
      }
      if (j.status !== "succeeded" || !j.outputPath) return;
      if (j.kind === "media.transcribe" && j.outputPath.toLowerCase().endsWith(".srt")) {
        setLatestSrtEvent({ path: j.outputPath, jobId: j.id });
      }
      if (j.kind === "media.ytdlp") {
        showMoteToast(`下载完成，已保存至 ${j.outputPath}`, { tone: "success" });
      } else {
        registerOutputFile(j.outputPath);
      }
    });
    return () => {
      unsubJobs();
    };
  }, [env]);

  // 接收全局拖放、文件暂存箱或智能嗅探器接力送入的媒体文件 / 视频链接
  useEffect(() => {
    const relay = nav.consumeRelay("media");
    if (!relay) return;
    if (relay.subTab === "ytdlp" || relay.subTab === "sherpa" || relay.subTab === "concat_gif" || relay.subTab === "ffmpeg") {
      setTab(relay.subTab);
    }
    if (relay.textPayload && /^https?:\/\//i.test(relay.textPayload)) {
      setYtInitialUrl(relay.textPayload);
      setTab("ytdlp");
    }
    if (relay.files.length > 0) {
      const seen = new Set(files.map((f) => f.token));
      const added = relay.files.filter((f) => !seen.has(f.token));
      const merged = [...files, ...added];
      const targetToken = relay.files[0]?.token;
      const targetIdx = targetToken ? merged.findIndex((f) => f.token === targetToken) : 0;
      setFiles(merged);
      setActiveIndex(targetIdx >= 0 ? targetIdx : 0);
    }
  }, [nav, nav.pendingRelay, files]);

  const appendMediaRefs = useCallback(
    (refs: readonly LocalFileRef[]) => {
      if (refs.length === 0) return;
      const cur = filesRef.current;
      const seen = new Set(cur.map((f) => f.token));
      const added = refs.filter((f) => !seen.has(f.token));
      const next = [...cur, ...added];
      filesRef.current = next;
      setFiles(next);
      if (cur.length === 0) {
        setActiveIndex(0);
      } else if (added.length > 0) {
        setActiveIndex(cur.length);
      }
      if (nav.canOpenFileTray !== false) {
        nav.addToFileTray(refs, "音视频工坊");
      }
    },
    [nav],
  );

  useEffect(() => {
    if (!dropActive) return;
    const resetDrop = () => {
      dragDepthRef.current = 0;
      setDropActive(false);
    };
    window.addEventListener("dragend", resetDrop);
    window.addEventListener("drop", resetDrop);
    return () => {
      window.removeEventListener("dragend", resetDrop);
      window.removeEventListener("drop", resetDrop);
    };
  }, [dropActive]);

  const handleAddMediaFiles = async () => {
    if (!nativeBackend) {
      showMoteToast(
        authRequired
          ? "本地引擎已启用令牌鉴权，请通过宿主挂载并传入会话令牌，或开发联调时附带 --dev-no-token 启动"
          : "当前为纯 Web 模式，该操作需连接本地引擎后使用",
      );
      return;
    }
    try {
      const res = await env.backend.call("host.pickFiles", {
        title: "选择本地音视频文件（支持多选批处理）",
        extensions: ["mp4", "mkv", "mov", "webm", "avi", "flv", "ts", "mp3", "m4a", "wav", "flac", "ogg"],
      });
      if (res.paths.length > 0) {
        const refs = await env.backend.registerLocalFiles(res.paths);
        if (refs.length > 0) {
          appendMediaRefs(refs);
        }
      }
    } catch {
      showMoteToast("未能打开本地文件选择器，请重试或拖入音视频文件");
    }
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e) || e.defaultPrevented) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDropActive(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e) || e.defaultPrevented) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = nativeBackend ? "copy" : "none";
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDropActive(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || !isNativeFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setDropActive(false);
    if (!nativeBackend) {
      showMoteToast(
        authRequired
          ? "本地引擎已启用令牌鉴权，请通过宿主挂载并传入会话令牌"
          : "纯 Web 模式无法直接处理本地音视频，请连接本地引擎",
        { tone: "warning" },
      );
      return;
    }
    const dropped = Array.from(e.dataTransfer?.files ?? []);
    if (dropped.length === 0) return;
    const supported = dropped.filter((f) => {
      const kind = classifyFileExt(f.name);
      return kind === "video" || kind === "audio";
    });
    const skipped = dropped.length - supported.length;
    if (supported.length === 0) {
      showMoteToast("未检测到支持的音视频文件（如 MP4/MKV/MOV/MP3/WAV）", { tone: "warning" });
      return;
    }
    void Promise.allSettled(supported.map((f) => env.backend.stageFile(f))).then((settled) => {
      const refs: LocalFileRef[] = [];
      let failedCount = 0;
      for (const s of settled) {
        if (s.status === "fulfilled") refs.push(s.value);
        else failedCount += 1;
      }
      if (refs.length > 0) appendMediaRefs(refs);
      const totalSkipped = skipped + failedCount;
      if (refs.length === 0) {
        showMoteToast("拖入音视频文件失败，请重试", { tone: "error" });
      } else if (failedCount > 0 && skipped > 0) {
        showMoteToast(`已拖入导入 ${refs.length} 个音视频文件，跳过 ${totalSkipped} 个不支持或失败文件`, {
          tone: "warning",
        });
      } else if (failedCount > 0) {
        showMoteToast(`已拖入导入 ${refs.length} 个音视频文件，跳过 ${failedCount} 个失败文件`, {
          tone: "warning",
        });
      } else if (skipped > 0) {
        showMoteToast(`已拖入导入 ${refs.length} 个音视频文件，跳过 ${skipped} 个不支持文件`, {
          tone: "warning",
        });
      } else {
        showMoteToast(`已拖入导入 ${refs.length} 个音视频文件`, { tone: "success" });
      }
    });
  };

  const removeFile = (token: string) => {
    const removedIdx = files.findIndex((f) => f.token === token);
    if (removedIdx < 0) return;
    const next = files.filter((f) => f.token !== token);
    setFiles(next);
    if (next.length === 0) {
      setActiveIndex(0);
    } else if (removedIdx < activeIndex) {
      setActiveIndex(activeIndex - 1);
    } else if (activeIndex >= next.length) {
      setActiveIndex(next.length - 1);
    }
  };

  const engineBadges = [
    { id: "ffmpeg", label: "FFmpeg", ready: avail.ffmpegReady },
    { id: "yt-dlp", label: "yt-dlp", ready: avail.ytdlpReady },
    { id: "sherpa-onnx", label: "Sherpa", ready: avail.sherpaReady },
  ];

  return (
    <div
      data-testid="media-page-root"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex h-full w-full flex-col overflow-hidden"
    >
      {dropActive && (
        <div
          className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed text-xs font-medium backdrop-blur-[1px]"
          style={{
            borderColor: nativeBackend ? "var(--mote-accent)" : "var(--mote-warning)",
            backgroundColor: nativeBackend ? "var(--mote-accent-soft)" : "var(--mote-warning-soft)",
            color: nativeBackend ? "var(--mote-accent-text)" : "var(--mote-text-primary)",
          }}
        >
          {nativeBackend
            ? "松开即可导入本地音视频文件"
            : authRequired
              ? "本地引擎已启用令牌鉴权，请通过宿主挂载并传入会话令牌"
              : "纯 Web 模式无法直接处理本地音视频，请连接本地引擎"}
        </div>
      )}
      <div
        data-testid="media-topbar"
        className="flex h-12 shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto px-3 sm:px-4"
        style={{ backgroundColor: "var(--mote-surface)", borderBottom: "1px solid var(--mote-border)" }}
      >
        <div className="shrink-0">
          <MoteSegmentedTabs
            variant="subtle"
            className="flex-nowrap"
            value={tab}
            onChange={setTab}
            items={[
              { id: "ffmpeg", label: "剪辑与 GPU 压制", icon: <Film size={13} />, testId: "media-tab-ffmpeg" },
              { id: "concat_gif", label: "拼接与动图", icon: <Layers size={13} />, testId: "media-tab-concat-gif" },
              { id: "ytdlp", label: "yt-dlp 下载", icon: <Download size={13} />, testId: "media-tab-ytdlp" },
              { id: "sherpa", label: "离线转写 & 字幕", icon: <Mic size={13} />, testId: "media-tab-sherpa" },
            ]}
          />
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
          {avail.hwEncoders.length > 0 && !isNarrow && (
            <MoteBadge tone="success" dot>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Cpu size={10} /> GPU {avail.hwEncoders[0]?.split("_")[1]?.toUpperCase()}
              </span>
            </MoteBadge>
          )}
          {engineBadges.map((eng) => (
            <button
              key={eng.id}
              type="button"
              title={`${eng.label}：${eng.ready ? "已就绪" : "未安装"}`}
              aria-label={`${eng.label}${eng.ready ? "已就绪" : "未安装"}`}
              onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: eng.id })}
              className="mote-focus-ring inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[11px] font-medium cursor-pointer transition-colors hover:bg-[var(--mote-surface-hover)] sm:px-2.5"
              style={{
                backgroundColor: "var(--mote-surface-subtle)",
                color: eng.ready ? "var(--mote-text-primary)" : "var(--mote-text-tertiary)",
              }}
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: eng.ready ? "var(--mote-success)" : "var(--mote-warning)" }}
              />
              {!isNarrow && <span>{eng.label}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        {tab === "ffmpeg" && (
          <FFmpegStudioTab
            nativeBackend={nativeBackend}
            authRequired={authRequired}
            avail={avail}
            files={files}
            activeIndex={activeIndex}
            lastOutput={lastOutput}
            onSelectIndex={setActiveIndex}
            onAddFiles={() => void handleAddMediaFiles()}
            onRemoveFile={removeFile}
          />
        )}
        {tab === "concat_gif" && (
          <ConcatGifTab
            nativeBackend={nativeBackend}
            authRequired={authRequired}
            ffmpegReady={avail.ffmpegReady}
            files={files}
            activeIndex={activeIndex}
            lastOutput={lastOutput}
            onSelectIndex={setActiveIndex}
            onAddFiles={() => void handleAddMediaFiles()}
          />
        )}
        {tab === "ytdlp" && (
          <YtdlpStudioTab
            nativeBackend={nativeBackend}
            authRequired={authRequired}
            avail={avail}
            initialUrl={ytInitialUrl}
          />
        )}
        {tab === "sherpa" && (
          <SherpaStudioTab
            nativeBackend={nativeBackend}
            authRequired={authRequired}
            avail={avail}
            activeFile={files[activeIndex] ?? files[0] ?? null}
            latestSrtEvent={latestSrtEvent}
            lastOutput={lastOutput}
            onOutputReady={registerOutputFile}
            onPickMedia={() => void handleAddMediaFiles()}
          />
        )}
      </div>
    </div>
  );
};
