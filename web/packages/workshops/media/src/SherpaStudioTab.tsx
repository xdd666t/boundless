import React, { useEffect, useRef, useState } from "react";
import {
  Clock,
  Copy,
  Cpu,
  Download,
  FileText,
  FolderOpen,
  Mic,
  Play,
  Subtitles,
  Trash2,
} from "lucide-react";
import { useAppEnvironment, useTraceBool, useTraceNumber, useTraceString } from "@boundless/workshop-sdk";
import { MediaTraceKeys } from "./generated/traceKeys";
import type { LocalFileRef } from "@boundless/workshop-sdk";
import { MainRouteIds, useMoteNavigation } from "@boundless/workshop-sdk";
import {
  MoteBadge,
  MoteButton,
  MoteCard,
  MoteIconButton,
  MoteInput,
  MoteSearchInput,
  MoteSelect,
  MoteSwitch,
  OutputActionBar,
  showMoteToast,
} from "@boundless/workshop-sdk";
import { MediaCollapsibleWorkbench } from "./MediaParamPanel";
import {
  formatPreciseTime,
  isAudioOnlyExt,
  type MediaAvailability,
  type TranscriptDocument,
  type TranscriptSegment,
} from "./mediaTypes";

export const SherpaStudioTab: React.FC<{
  readonly nativeBackend?: boolean;
  readonly authRequired?: boolean;
  readonly avail: MediaAvailability;
  readonly activeFile: LocalFileRef | null;
  readonly latestSrtEvent?: { readonly path: string; readonly jobId: string } | null;
  readonly lastOutput: LocalFileRef | null;
  readonly onOutputReady: (path: string) => void;
  readonly onPickMedia: () => void;
}> = ({ nativeBackend = true, authRequired = false, avail, activeFile, latestSrtEvent, lastOutput, onOutputReady, onPickMedia }) => {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();
  const playerRef = useRef<HTMLVideoElement | null>(null);
  const lastLoadedJobIdRef = useRef<string>("");

  const [language, setLanguage] = useTraceString(MediaTraceKeys.mediaSherpaLanguage);
  const [chunkSec, setChunkSec] = useTraceNumber(MediaTraceKeys.mediaSherpaChunkSec, 8, 60);
  const [useItn, setUseItn] = useTraceBool(MediaTraceKeys.mediaSherpaUseItn);
  const [customModelDir, setCustomModelDir] = useTraceString(MediaTraceKeys.mediaSherpaModelDir);
  const [submitting, setSubmitting] = useState(false);
  const [burning, setBurning] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(() => customModelDir.trim().length > 0);

  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [loadedSrtPath, setLoadedSrtPath] = useState("");
  const activeFilePathRef = useRef<string>(activeFile?.path ?? "");
  activeFilePathRef.current = activeFile?.path ?? "";
  const loadedSrtForMediaRef = useRef<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [playbackSec, setPlaybackSec] = useState(0);

  useEffect(() => {
    const cur = activeFile?.path ?? "";
    if (loadedSrtPath && cur !== loadedSrtForMediaRef.current) {
      setLoadedSrtPath("");
      loadedSrtForMediaRef.current = "";
    }
  }, [activeFile?.path, loadedSrtPath]);

  const loadTranscriptFile = async (filePath: string) => {
    try {
      const boundMedia = activeFilePathRef.current;
      const doc = (await env.backend.call("media.readTranscript", { path: filePath })) as unknown as TranscriptDocument;
      setSegments([...(doc.segments ?? [])]);
      setLoadedSrtPath(doc.srtPath || filePath);
      loadedSrtForMediaRef.current = boundMedia;
      showMoteToast(`已载入 ${doc.segments?.length ?? 0} 条时间轴字幕`);
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "载入字幕失败");
    }
  };

  useEffect(() => {
    if (latestSrtEvent && latestSrtEvent.jobId !== lastLoadedJobIdRef.current) {
      lastLoadedJobIdRef.current = latestSrtEvent.jobId;
      void loadTranscriptFile(latestSrtEvent.path);
    }
  }, [latestSrtEvent]);

  const modelReady = avail.senseVoiceReady || customModelDir.trim().length > 0;

  const handleTranscribe = async () => {
    if (!activeFile) {
      showMoteToast("请先选择待转写的音频或视频文件");
      return;
    }
    if (!modelReady) {
      showMoteToast("请先点击「一键下载 SenseVoice 模型」或指定本地自定义模型目录");
      return;
    }
    setSubmitting(true);
    try {
      await env.backend.call("media.transcribeOffline", {
        inputPath: activeFile.path,
        modelDir: customModelDir.trim(),
        chunkSec: Math.max(8, Math.min(60, Math.round(chunkSec || 25))),
        language,
        useItn,
      });
      showMoteToast("已提交 Sherpa-ONNX 分段离线转写任务，完成后自动载入右侧编辑器");
      nav.openJobDrawer();
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleInstallSenseVoice = async () => {
    try {
      await env.backend.call("engines.installModel", { modelId: "sherpa-sensevoice-zh-en" });
      showMoteToast("已提交 SenseVoice (~158 MB) 下载任务");
      nav.openJobDrawer();
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "下载模型失败");
    }
  };

  const updateSegmentText = (idx: number, text: string) => {
    setSegments((prev) => prev.map((s, i) => (i === idx ? { ...s, text } : s)));
  };

  const removeSegment = (idx: number) => {
    setSegments((prev) => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, index: i + 1 })));
  };

  const shiftAllTimestamps = (deltaSec: number) => {
    setSegments((prev) =>
      prev.map((s) => {
        const nextStart = Math.max(0, Math.round((s.startSec + deltaSec) * 100) / 100);
        const rawEnd = Math.round((s.endSec + deltaSec) * 100) / 100;
        const nextEnd = Math.max(nextStart + 0.1, rawEnd);
        return { ...s, startSec: nextStart, endSec: nextEnd };
      }),
    );
    showMoteToast(`全部时间轴已偏移 ${deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`}`);
  };

  const exportFormat = async (format: "srt" | "vtt" | "txt" | "md") => {
    if (segments.length === 0) return;
    const base = loadedSrtPath
      ? loadedSrtPath.replace(/\.(srt|vtt|txt|md|json)$/i, "")
      : activeFile
        ? activeFile.path.replace(/\.[^.]+$/, "")
        : "transcript";
    const outPath = `${base}_edited.${format}`;
    try {
      const res = await env.backend.call("media.exportTranscript", {
        outputPath: outPath,
        format,
        segments,
      });
      onOutputReady(res.outputPath);
      showMoteToast(`已导出 ${format.toUpperCase()}：${res.outputPath}`);
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "导出字幕失败");
    }
  };

  const burnEditedSRT = async () => {
    if (!activeFile || segments.length === 0) return;
    if (!avail.ffmpegReady) {
      showMoteToast("硬烧录字幕需要 FFmpeg 引擎，请前往引擎中心安装");
      nav.navigate(MainRouteIds.engines, { highlightEngineId: "ffmpeg" });
      return;
    }
    const base = activeFile.path.replace(/\.[^.]+$/, "");
    const srtOut = `${base}_edited.srt`;
    setBurning(true);
    try {
      const exported = await env.backend.call("media.exportTranscript", { outputPath: srtOut, format: "srt", segments });
      const actualSrt = exported?.outputPath || srtOut;
      await env.backend.call("media.burnSubtitle", { videoPath: activeFile.path, subtitlePath: actualSrt, hardBurn: true });
      showMoteToast("已将校对后的字幕送往 FFmpeg 硬烧录进视频");
      nav.openJobDrawer();
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "字幕烧录失败");
    } finally {
      setBurning(false);
    }
  };

  const jumpPlay = (sec: number) => {
    if (!playerRef.current) return;
    playerRef.current.currentTime = Math.max(0, sec);
    void playerRef.current.play().catch(() => {});
  };

  const filtered = segments
    .map((seg, origIdx) => ({ seg, origIdx }))
    .filter(({ seg }) => !searchQuery.trim() || seg.text.toLowerCase().includes(searchQuery.trim().toLowerCase()));

  return (
    <MediaCollapsibleWorkbench
      sidebarWidthClass="w-[252px] lg:w-[300px] xl:w-[320px]"
      paramLabel="转写参数"
      testId="sherpa-params-toggle"
      sidebar={
        <div className="flex h-full flex-col justify-between gap-4 p-3.5 text-xs">
          <div className="flex flex-col gap-3">
            {/* 引擎与模型双状态检查 */}
            <div className="flex flex-col gap-2 rounded-[10px] p-3" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
              <div className="flex items-center justify-between">
                <span className="font-semibold">Sherpa-ONNX 引擎</span>
                <MoteBadge tone={avail.sherpaReady ? "success" : "warning"} dot>
                  {avail.sherpaReady ? "就绪" : "未安装"}
                </MoteBadge>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold">SenseVoice INT8 模型</span>
                <MoteBadge tone={avail.senseVoiceReady ? "success" : "warning"} dot>
                  {avail.senseVoiceReady ? "就绪" : "待下载"}
                </MoteBadge>
              </div>
              {!nativeBackend ? (
                <MoteButton
                  size="sm"
                  variant="secondary"
                  className="w-full"
                  icon={<Cpu size={12} />}
                  onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "sherpa-onnx" })}
                >
                  {authRequired ? "本地引擎已启用令牌鉴权" : "未连接本地引擎"}
                </MoteButton>
              ) : !avail.sherpaReady && (
                <MoteButton
                  size="sm"
                  variant="primary"
                  className="w-full"
                  icon={<Cpu size={12} />}
                  onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "sherpa-onnx" })}
                >
                  前往引擎中心安装 Sherpa-ONNX
                </MoteButton>
              )}
              {nativeBackend && !avail.senseVoiceReady && (
                <MoteButton
                  size="sm"
                  variant={avail.sherpaReady ? "primary" : "secondary"}
                  className="w-full max-w-full whitespace-normal text-center leading-tight"
                  title={!avail.sherpaReady ? "建议先安装 Sherpa-ONNX 引擎" : undefined}
                  icon={<Download size={12} />}
                  onClick={() => void handleInstallSenseVoice()}
                >
                  <span className="truncate">
                    {avail.sherpaReady ? "下载 SenseVoice (~158 MB)" : "预下载 SenseVoice 模型"}
                  </span>
                </MoteButton>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-medium" style={{ color: "var(--mote-text-secondary)" }}>待转写音视频</span>
              <div className="flex items-center gap-1.5">
                <div
                  className="min-w-0 flex-1 truncate rounded-[8px] px-2.5 py-2 font-mono text-[11px]"
                  style={{ backgroundColor: "var(--mote-surface-subtle)" }}
                >
                  {activeFile ? activeFile.name : "未选择媒体文件"}
                </div>
                <MoteButton size="sm" variant="secondary" disabled={!nativeBackend} icon={<FolderOpen size={12} />} onClick={onPickMedia}>
                  选择
                </MoteButton>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span style={{ color: "var(--mote-text-secondary)" }}>识别语种</span>
                <MoteSelect compact value={language} onChange={(e) => setLanguage(e.target.value)} className="w-full">
                  <option value="auto">自动检测</option>
                  <option value="zh">中文</option>
                  <option value="en">英文</option>
                  <option value="ja">日语</option>
                  <option value="ko">韩语</option>
                  <option value="yue">粤语</option>
                </MoteSelect>
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: "var(--mote-text-secondary)" }}>切片时长 (8-60秒)</span>
                <MoteInput
                  type="number"
                  min={8}
                  max={60}
                  value={chunkSec}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) setChunkSec(v);
                  }}
                  className="h-8 text-xs font-mono"
                />
              </label>
            </div>

            <div className="flex items-center justify-between rounded-[9px] px-2.5 py-2" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
              <span>智能标点与数字规范 (ITN)</span>
              <MoteSwitch checked={useItn} onChange={setUseItn} ariaLabel="智能标点" />
            </div>

            <details
              open={advancedOpen}
              onToggle={(e) => setAdvancedOpen((e.currentTarget as HTMLDetailsElement).open)}
              className="rounded-[9px] px-2.5 py-1.5"
              style={{ backgroundColor: "var(--mote-surface-subtle)" }}
            >
              <summary
                className="cursor-pointer select-none text-[11px] font-medium outline-none"
                style={{ color: "var(--mote-text-secondary)" }}
              >
                高级设置
              </summary>
              <label className="mt-2 flex flex-col gap-1 pb-1">
                <span style={{ color: "var(--mote-text-tertiary)" }}>自定义模型目录（留空用托管模型）</span>
                <div className="flex gap-1.5">
                  <MoteInput value={customModelDir} onChange={(e) => setCustomModelDir(e.target.value)} placeholder="留空自动托管" className="h-8 text-xs" />
                  <MoteButton
                    size="sm"
                    variant="secondary"
                    aria-label="选择自定义模型目录"
                    icon={<FolderOpen size={12} />}
                    onClick={async () => {
                      try {
                        const r = await env.backend.call("host.pickDirectory", { title: "选择 SenseVoice 模型目录" });
                        if (r.path) setCustomModelDir(r.path);
                      } catch {
                        showMoteToast("请直接输入模型目录路径");
                      }
                    }}
                  />
                </div>
              </label>
            </details>

            <MoteButton
              size="sm"
              variant="secondary"
              icon={<FileText size={12} />}
              onClick={async () => {
                try {
                  const r = await env.backend.call("host.pickFiles", {
                    title: "打开已有 .srt / .vtt / .transcript.json（兼容旧 .mote-transcript.json）",
                    extensions: ["srt", "vtt", "json"],
                  });
                  if (r.paths[0]) void loadTranscriptFile(r.paths[0]);
                } catch {
                  showMoteToast("当前环境无法打开本地文件选择器");
                }
              }}
            >
              打开已有 SRT 字幕校对
            </MoteButton>
          </div>

          <div className="pt-2.5" style={{ borderTop: "1px solid var(--mote-border)" }}>
            <MoteButton
              variant="primary"
              className="w-full"
              icon={<Mic size={13} />}
              disabled={submitting || !activeFile || !avail.sherpaReady || !modelReady}
              onClick={() => void handleTranscribe()}
            >
              {submitting ? "提交转写中..." : "开始离线转写"}
            </MoteButton>
          </div>
        </div>
      }
      footer={
        lastOutput ? (
          <OutputActionBar
            file={lastOutput}
            summary="最近导出/处理产物已就绪"
            onShowInFolder={() =>
              void env.backend.call("host.showInFolder", { path: lastOutput.path }).catch((err) => {
                showMoteToast(err instanceof Error ? err.message : "定位输出目录失败", { tone: "error" });
              })
            }
            onSaveAs={() =>
              void env.backend
                .call("host.saveFileAs", { sourcePath: lastOutput.path, title: "另存产物" })
                .then((res) => {
                  if (res?.savedPath) {
                    showMoteToast(`已另存至 ${res.savedPath}`, { tone: "success" });
                  }
                })
                .catch((err) => {
                  showMoteToast(err instanceof Error ? err.message : "另存产物失败", { tone: "error" });
                })
            }
            onPinToTray={
              nav.canOpenFileTray !== false
                ? () => {
                    nav.addToFileTray([lastOutput], "音视频工坊");
                    showMoteToast("已存入跨工坊暂存箱");
                  }
                : undefined
            }
          />
        ) : undefined
      }
    >
      <div className="flex h-full flex-col gap-3 p-4">
        {/* 联动播放器（点击任意字幕行秒跳对应时间点听音校对） */}
        {activeFile && (
          <div className="flex items-center gap-3 rounded-[12px] p-2.5" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
            <video
              ref={playerRef}
              src={env.backend.resolveStreamUrl(activeFile)}
              controls
              onTimeUpdate={(e) => setPlaybackSec(e.currentTarget.currentTime)}
              className={isAudioOnlyExt(activeFile.ext || activeFile.name) ? "h-10 w-full" : "h-[120px] w-[214px] rounded-[8px] bg-black object-contain"}
            />
            {!isAudioOnlyExt(activeFile.ext || activeFile.name) && (
              <div className="min-w-0 flex-1 text-xs">
                <div className="truncate font-semibold">{activeFile.name}</div>
                <div className="mt-1 text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>
                  点击下方任意时间戳即可跳转并播放对应语音，直接修改错别字后可导出 SRT/VTT/MD 或一键烧录进视频。
                </div>
              </div>
            )}
          </div>
        )}

        {/* 交互式时间轴字幕编辑器 */}
        <MoteCard className="flex min-h-0 flex-1 flex-col gap-2.5 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">时间轴字幕校对台 ({segments.length} 段)</span>
              <MoteSearchInput value={searchQuery} onChange={setSearchQuery} placeholder="搜索字幕关键词..." className="w-44" />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <MoteButton size="sm" variant="secondary" icon={<Clock size={11} />} disabled={segments.length === 0} onClick={() => shiftAllTimestamps(-0.5)}>
                -0.5s
              </MoteButton>
              <MoteButton size="sm" variant="secondary" icon={<Clock size={11} />} disabled={segments.length === 0} onClick={() => shiftAllTimestamps(0.5)}>
                +0.5s
              </MoteButton>
              <MoteButton
                size="sm"
                variant="secondary"
                icon={<Copy size={11} />}
                disabled={segments.length === 0}
                onClick={() => {
                  const full = segments.map((s) => s.text).join("\n");
                  void (async () => {
                    let copied = false;
                    try {
                      await env.backend.call("host.writeClipboard", { text: full });
                      copied = true;
                    } catch {
                      if (
                        typeof navigator !== "undefined" &&
                        typeof navigator.clipboard?.writeText === "function"
                      ) {
                        try {
                          await navigator.clipboard.writeText(full);
                          copied = true;
                        } catch {
                          copied = false;
                        }
                      }
                    }
                    if (copied) {
                      showMoteToast("已复制全文文本", { tone: "success" });
                    } else {
                      showMoteToast("复制剪贴板失败，请手动复制", { tone: "error" });
                    }
                  })();
                }}
              >
                复制全文
              </MoteButton>
              {(["srt", "vtt", "md"] as const).map((fmt) => (
                <MoteButton key={fmt} size="sm" variant="secondary" disabled={segments.length === 0} onClick={() => void exportFormat(fmt)}>
                  导出 .{fmt}
                </MoteButton>
              ))}
              {activeFile && !isAudioOnlyExt(activeFile.ext || activeFile.name) && (
                <MoteButton size="sm" variant="primary" icon={<Subtitles size={11} />} disabled={segments.length === 0 || burning} onClick={() => void burnEditedSRT()}>
                  {burning ? "提交中..." : "烧录进视频"}
                </MoteButton>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {filtered.length === 0 ? (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 text-center text-xs" style={{ color: "var(--mote-text-tertiary)" }}>
                <Mic size={22} />
                <span>执行离线转写或打开已有 SRT/VTT 字幕文件后，在此进行交互式听音校对与导出</span>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {filtered.map(({ seg, origIdx }) => {
                  const isActiveRow = playbackSec >= seg.startSec && playbackSec <= seg.endSec && playbackSec > 0;
                  return (
                    <div
                      key={origIdx}
                      className="flex items-start gap-2.5 rounded-[10px] p-2 transition-colors"
                      style={{
                        backgroundColor: isActiveRow ? "var(--mote-accent-soft)" : "var(--mote-surface-subtle)",
                        border: isActiveRow ? "1px solid var(--mote-accent)" : "1px solid transparent",
                      }}
                    >
                      <button
                        type="button"
                        title="点击跳转播放器至此时间点"
                        onClick={() => jumpPlay(seg.startSec)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-[7px] px-2 py-1 font-mono text-[11px] font-semibold cursor-pointer transition-colors hover:brightness-95"
                        style={{ backgroundColor: "var(--mote-accent-soft)", color: "var(--mote-accent-text)" }}
                      >
                        <Play size={10} />
                        <span>{formatPreciseTime(seg.startSec)}</span>
                      </button>
                      <textarea
                        value={seg.text}
                        onChange={(e) => updateSegmentText(origIdx, e.target.value)}
                        rows={2}
                        className="mote-focus-ring min-w-0 flex-1 resize-none rounded-[8px] px-2.5 py-1.5 text-xs leading-5 outline-none"
                        style={{
                          backgroundColor: "var(--mote-surface)",
                          border: "1px solid var(--mote-border)",
                          color: "var(--mote-text-primary)",
                        }}
                      />
                      <MoteIconButton size="sm" variant="danger" title="删除此段字幕" onClick={() => removeSegment(origIdx)}>
                        <Trash2 size={12} />
                      </MoteIconButton>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </MoteCard>
      </div>
    </MediaCollapsibleWorkbench>
  );
};
