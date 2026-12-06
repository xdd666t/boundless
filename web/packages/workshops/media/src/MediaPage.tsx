import React, { useEffect, useState } from "react";
import { Cpu, Download, Film, Layers, Mic } from "lucide-react";
import { useAppEnvironment, useAvailabilityQuery, useTraceState } from "@boundless/workshop-sdk";
import { MediaTraceKeys } from "./generated/traceKeys";
import type { LocalFileRef } from "@boundless/workshop-sdk";
import { MainRouteIds, useMoteNavigation } from "@boundless/workshop-sdk";
import type { JobRecord } from "@boundless/workshop-sdk";
import { MoteBadge, MoteSegmentedTabs, showMoteToast } from "@boundless/workshop-sdk";
import { ConcatGifTab } from "./ConcatGifTab";
import { FFmpegStudioTab } from "./FFmpegStudioTab";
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
      showMoteToast("请直接将音视频文件拖入窗口");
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
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-2"
        style={{ backgroundColor: "var(--mote-surface)", borderBottom: "1px solid var(--mote-border)" }}
      >
        <MoteSegmentedTabs
          variant="subtle"
          value={tab}
          onChange={setTab}
          items={[
            { id: "ffmpeg", label: "剪辑与 GPU 压制", icon: <Film size={13} />, testId: "media-tab-ffmpeg" },
            { id: "concat_gif", label: "拼接与动图", icon: <Layers size={13} />, testId: "media-tab-concat-gif" },
            { id: "ytdlp", label: "yt-dlp 下载", icon: <Download size={13} />, testId: "media-tab-ytdlp" },
            { id: "sherpa", label: "离线转写 & 字幕", icon: <Mic size={13} />, testId: "media-tab-sherpa" },
          ]}
        />

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {avail.hwEncoders.length > 0 && (
            <MoteBadge tone="success" dot>
              <span className="inline-flex items-center gap-1">
                <Cpu size={10} /> GPU {avail.hwEncoders[0]?.split("_")[1]?.toUpperCase()}
              </span>
            </MoteBadge>
          )}
          {engineBadges.map((eng) => (
            <button
              key={eng.id}
              type="button"
              onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: eng.id })}
              className="mote-focus-ring inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium cursor-pointer transition-colors hover:bg-[var(--mote-surface-hover)]"
              style={{
                backgroundColor: "var(--mote-surface-subtle)",
                color: eng.ready ? "var(--mote-text-primary)" : "var(--mote-text-tertiary)",
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: eng.ready ? "var(--mote-success)" : "var(--mote-warning)" }}
              />
              <span>{eng.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        {tab === "ffmpeg" && (
          <FFmpegStudioTab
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
            ffmpegReady={avail.ffmpegReady}
            files={files}
            activeIndex={activeIndex}
            lastOutput={lastOutput}
            onSelectIndex={setActiveIndex}
            onAddFiles={() => void handleAddMediaFiles()}
          />
        )}
        {tab === "ytdlp" && <YtdlpStudioTab avail={avail} initialUrl={ytInitialUrl} />}
        {tab === "sherpa" && (
          <SherpaStudioTab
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
