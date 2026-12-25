import React, { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Cpu, Download, Film, Layers, Mic } from "lucide-react";
import { useAppEnvironment, useAvailabilityQuery, useTraceState } from "@boundless/workshop-sdk";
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

export const MediaPage: React.FC = () => {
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
      if (j.kind !== "media.ytdlp") {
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

  const handleAddMediaFiles = async () => {
    if (!nativeBackend) {
      showMoteToast("当前为纯 Web 模式，该操作需连接本地引擎后使用");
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
          const seen = new Set(files.map((f) => f.token));
          const added = refs.filter((f) => !seen.has(f.token));
          const next = [...files, ...added];
          setFiles(next);
          if (files.length === 0) {
            setActiveIndex(0);
          } else if (added.length > 0) {
            setActiveIndex(files.length);
          }
          nav.addToFileTray(refs, "音视频工坊");
        }
      }
    } catch {
      showMoteToast("未能打开本地文件选择器，请重试或拖入音视频文件");
    }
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
    <div className="flex h-full w-full flex-col overflow-hidden">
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
            ffmpegReady={avail.ffmpegReady}
            files={files}
            activeIndex={activeIndex}
            lastOutput={lastOutput}
            onSelectIndex={setActiveIndex}
            onAddFiles={() => void handleAddMediaFiles()}
          />
        )}
        {tab === "ytdlp" && <YtdlpStudioTab nativeBackend={nativeBackend} avail={avail} initialUrl={ytInitialUrl} />}
        {tab === "sherpa" && (
          <SherpaStudioTab
            nativeBackend={nativeBackend}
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
