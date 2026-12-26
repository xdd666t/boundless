import React, { useEffect, useState } from "react";
import {
  Cpu,
  Film,
  FolderOpen,
  Play,
  Plus,
  Scissors,
  SlidersHorizontal,
  Subtitles,
  Trash2,
} from "lucide-react";
import { useAppEnvironment, useTraceBool, useTraceNumber, useTraceState, useTraceString } from "@boundless/workshop-sdk";
import { MediaTraceKeys } from "./generated/traceKeys";
import { formatBytes, type LocalFileRef } from "@boundless/workshop-sdk";
import { MainRouteIds, useMoteNavigation } from "@boundless/workshop-sdk";
import {
  MoteButton,
  MoteCard,
  MoteFilterPills,
  MoteInput,
  MoteSelect,
  MoteSwitch,
  OutputActionBar,
  showMoteToast,
} from "@boundless/workshop-sdk";
import { MediaCollapsibleWorkbench } from "./MediaParamPanel";
import { MediaPlayerTimeline } from "./MediaPlayerTimeline";
import {
  formatMediaDuration,
  isAudioOnlyExt,
  type MediaAvailability,
  type MediaProbe,
  type TimelinePreview,
} from "./mediaTypes";

type StudioMode = "trim" | "transcode" | "subtitle";

const normalizeStudioMode = (raw: string): StudioMode =>
  raw === "transcode" || raw === "subtitle" ? raw : "trim";

export const FFmpegStudioTab: React.FC<{
  readonly nativeBackend?: boolean;
  readonly authRequired?: boolean;
  readonly avail: MediaAvailability;
  readonly files: readonly LocalFileRef[];
  readonly activeIndex: number;
  readonly lastOutput: LocalFileRef | null;
  readonly onSelectIndex: (idx: number) => void;
  readonly onAddFiles: () => void;
  readonly onRemoveFile: (token: string) => void;
}> = ({ nativeBackend = true, authRequired = false, avail, files, activeIndex, lastOutput, onSelectIndex, onAddFiles, onRemoveFile }) => {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();

  const activeFile = files[activeIndex] ?? files[0] ?? null;
  const [mode, setMode] = useTraceState<StudioMode>(MediaTraceKeys.mediaFfmpegMode, normalizeStudioMode);
  const [probe, setProbe] = useState<MediaProbe | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<TimelinePreview | null>(null);
  const [loadingTimeline, setLoadingTimeline] = useState(false);

  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(15);
  const [accurateTrim, setAccurateTrim] = useTraceBool(MediaTraceKeys.mediaFfmpegAccurateTrim);

  const [preset, setPreset] = useTraceString(MediaTraceKeys.mediaFfmpegPreset);
  const [encoder, setEncoder] = useTraceString(MediaTraceKeys.mediaFfmpegEncoder);
  const [crf, setCrf] = useTraceNumber(MediaTraceKeys.mediaFfmpegCrf, 0, 51);
  const [audioBitrate, setAudioBitrate] = useTraceNumber(MediaTraceKeys.mediaFfmpegAudioBitrate, 64, 320);
  const [targetSizeMB, setTargetSizeMB] = useState(0);
  const [scaleHeight, setScaleHeight] = useTraceNumber(MediaTraceKeys.mediaFfmpegScaleHeight, 0);
  const [fps, setFps] = useTraceNumber(MediaTraceKeys.mediaFfmpegFps, 0);
  const [speed, setSpeed] = useTraceNumber(MediaTraceKeys.mediaFfmpegSpeed, 0.25, 4);
  const [rotate, setRotate] = useTraceNumber(MediaTraceKeys.mediaFfmpegRotate, 0, 270);
  const [loudnorm, setLoudnorm] = useTraceBool(MediaTraceKeys.mediaFfmpegLoudnorm);
  const [muteAudio, setMuteAudio] = useTraceBool(MediaTraceKeys.mediaFfmpegMuteAudio);

  const [subPath, setSubPath] = useState("");
  const [hardBurn, setHardBurn] = useTraceBool(MediaTraceKeys.mediaFfmpegHardBurn);
  const [submitting, setSubmitting] = useState(false);

  const isAudioPreset = preset === "mp3" || preset === "aac" || preset === "flac" || preset === "wav_16k";
  const safeEncoder =
    encoder === "auto" || encoder === "cpu" || avail.hwEncoders.includes(encoder) ? encoder : "auto";
  const activeIsAudioOnly = probe
    ? !probe.videoCodec && Boolean(probe.audioCodec)
    : activeFile
      ? isAudioOnlyExt(activeFile.ext || activeFile.name)
      : false;

  useEffect(() => {
    if (!activeFile || !avail.ffmpegReady) {
      setProbe(null);
      setProbeError(null);
      setTimeline(null);
      setLoadingTimeline(false);
      return;
    }
    let cancelled = false;
    setTimeline(null);
    setProbeError(null);
    void env.backend
      .call("media.probe", { path: activeFile.path })
      .then((res) => {
        if (cancelled) return;
        const p = res as unknown as MediaProbe;
        setProbe(p);
        setStartSec(0);
        setEndSec(p.durationSec > 0 ? Math.round(p.durationSec * 10) / 10 : 15);
      })
      .catch((err) => {
        if (!cancelled) {
          setProbe(null);
          setProbeError(err instanceof Error ? err.message : String(err));
        }
      });

    setLoadingTimeline(true);
    void env.backend
      .call("media.extractTimeline", { path: activeFile.path })
      .then((res) => {
        if (!cancelled) setTimeline(res as unknown as TimelinePreview);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingTimeline(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeFile?.path, avail.ffmpegReady, env]);

  const submitJob = async () => {
    if (!activeFile) {
      showMoteToast("请先添加或拖入本地音视频文件");
      return;
    }
    if (mode === "trim") {
      if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec) {
        showMoteToast("请设置有效的起止时间（结束时间必须大于起始时间）");
        return;
      }
    }
    if (mode === "subtitle") {
      if (activeIsAudioOnly) {
        showMoteToast("当前选中的是纯音频文件，字幕压制仅支持视频文件");
        return;
      }
      if (!subPath.trim()) {
        showMoteToast("请先选择 .srt / .vtt / .ass 字幕文件");
        return;
      }
    }
    setSubmitting(true);
    try {
      if (mode === "trim") {
        await env.backend.call("media.trimLossless", {
          inputPath: activeFile.path,
          startSec,
          endSec,
          accurate: accurateTrim,
          encoder: safeEncoder,
        });
        showMoteToast(accurateTrim ? "已提交帧精准裁剪任务" : "已提交关键帧毫秒无损快剪任务");
      } else if (mode === "transcode") {
        await env.backend.call("media.transcode", {
          inputPaths: files.map((f) => f.path),
          preset,
          encoder: safeEncoder,
          crf,
          audioBitrate,
          targetSizeMB: isAudioPreset ? 0 : targetSizeMB,
          scaleHeight: isAudioPreset ? 0 : scaleHeight,
          fps: isAudioPreset ? 0 : fps,
          speed,
          rotate: isAudioPreset ? 0 : rotate,
          loudnorm,
          muteAudio: isAudioPreset ? false : muteAudio,
        });
        showMoteToast(`已提交 ${files.length} 个媒体文件的压制任务`);
      } else {
        await env.backend.call("media.burnSubtitle", {
          videoPath: activeFile.path,
          subtitlePath: subPath.trim(),
          hardBurn,
        });
        showMoteToast(hardBurn ? "已提交字幕硬烧录任务" : "已提交字幕软封装任务");
      }
      nav.openJobDrawer();
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const effectiveSpeed = speed >= 0.25 && speed <= 4 ? speed : 1;
  const effectiveDurationSec = probe && probe.durationSec > 0 ? probe.durationSec / effectiveSpeed : 0;
  const estimatedBitrateKbps =
    !isAudioPreset && targetSizeMB > 0 && effectiveDurationSec > 1
      ? Math.max(250, Math.round((targetSizeMB * 8192) / effectiveDurationSec - (muteAudio ? 0 : audioBitrate)))
      : 0;

  return (
    <MediaCollapsibleWorkbench
      sidebarWidthClass="w-[260px] lg:w-[300px] xl:w-[330px]"
      paramLabel="剪辑参数"
      testId="ffmpeg-params-toggle"
      sidebar={
        <div className="flex h-full flex-col justify-between gap-4 p-2.5 lg:p-3.5 text-xs">
          <div className="flex flex-col gap-3.5">
            <MoteFilterPills
              className="w-full flex-nowrap justify-between"
              value={mode}
              onChange={setMode}
              items={[
                { id: "trim", label: "快剪", icon: <Scissors size={12} /> },
                { id: "transcode", label: "GPU 压制", icon: <SlidersHorizontal size={12} /> },
                { id: "subtitle", label: "字幕", icon: <Subtitles size={12} /> },
              ]}
            />

            {/* 媒体文件队列 */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold" style={{ color: "var(--mote-text-secondary)" }}>
                  媒体队列 ({files.length})
                </span>
                <MoteButton size="sm" variant="secondary" disabled={!nativeBackend} icon={<Plus size={12} />} onClick={onAddFiles}>
                  添加文件
                </MoteButton>
              </div>
              {files.length === 0 ? (
                <div
                  className="rounded-[10px] px-3 py-3 text-center text-[11px] leading-relaxed"
                  style={{ backgroundColor: "var(--mote-surface-subtle)", border: "1px dashed var(--mote-border)", color: "var(--mote-text-tertiary)" }}
                >
                  {!nativeBackend
                    ? authRequired
                      ? "本地引擎已启用令牌鉴权，请挂载后传入令牌"
                      : "未连接本地引擎，连接后即可添加处理"
                    : avail.ffmpegReady
                      ? "拖入或点击右上角「添加文件」"
                      : "安装 FFmpeg 后即可添加处理"}
                </div>
              ) : (
                <div className="flex max-h-[124px] flex-col gap-1 overflow-y-auto">
                  {files.map((f, idx) => (
                    <div
                      key={f.token}
                      onClick={() => onSelectIndex(idx)}
                      className="flex items-center justify-between gap-1.5 rounded-[8px] px-2.5 py-1.5 cursor-pointer"
                      style={{
                        backgroundColor: idx === activeIndex ? "var(--mote-accent-soft)" : "var(--mote-surface-subtle)",
                        color: idx === activeIndex ? "var(--mote-accent-text)" : "var(--mote-text-primary)",
                      }}
                    >
                      <span className="truncate font-mono text-[11px]" title={f.path}>{f.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="font-mono text-[10px] opacity-75">{formatBytes(f.sizeBytes)}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveFile(f.token);
                          }}
                          className="opacity-60 hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {mode === "trim" && (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span style={{ color: "var(--mote-text-secondary)" }}>起始秒 (In)</span>
                    <MoteInput type="number" step={0.1} min={0} value={startSec} onChange={(e) => setStartSec(Number(e.target.value) || 0)} className="h-8 text-xs font-mono" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span style={{ color: "var(--mote-text-secondary)" }}>结束秒 (Out)</span>
                    <MoteInput type="number" step={0.1} min={0} value={endSec} onChange={(e) => setEndSec(Number(e.target.value) || 0)} className="h-8 text-xs font-mono" />
                  </label>
                </div>
                <div
                  className="flex items-center justify-between rounded-[10px] px-3 py-2"
                  style={{ backgroundColor: "var(--mote-surface-subtle)" }}
                >
                  <div>
                    <div className="font-medium">帧精准重编码模式</div>
                    <div className="text-[10px]" style={{ color: "var(--mote-text-tertiary)" }}>
                      关=快速无损裁剪 · 开=精准到帧不漂移
                    </div>
                  </div>
                  <MoteSwitch checked={accurateTrim} onChange={setAccurateTrim} ariaLabel="帧精准裁剪" />
                </div>
              </div>
            )}

            {mode === "transcode" && (
              <div className="flex flex-col gap-2.5">
                <label className="flex flex-col gap-1">
                  <span style={{ color: "var(--mote-text-secondary)" }}>封装与编码预设</span>
                  <MoteSelect value={preset} onChange={(e) => setPreset(e.target.value)} className="w-full">
                    <option value="mp4_h264">MP4 (H.264 通用兼容)</option>
                    <option value="mp4_hevc">MP4 (H.265 HEVC 高压缩)</option>
                    <option value="webm">WebM (VP9 + Opus)</option>
                    <option value="mp3">提取纯音频 MP3</option>
                    <option value="aac">提取纯音频 AAC (M4A)</option>
                    <option value="flac">提取无损 FLAC</option>
                    <option value="wav_16k">WAV 16kHz 语音识别</option>
                  </MoteSelect>
                </label>

                {isAudioPreset ? (
                  <>
                    {(preset === "mp3" || preset === "aac") ? (
                      <label className="flex flex-col gap-1">
                        <span style={{ color: "var(--mote-text-secondary)" }}>音频码率</span>
                        <MoteSelect value={audioBitrate} onChange={(e) => setAudioBitrate(Number(e.target.value))} className="w-full">
                          <option value={128}>128 kbps（标准体积）</option>
                          <option value={192}>192 kbps（均衡推荐）</option>
                          <option value={256}>256 kbps（高保真）</option>
                          <option value={320}>320 kbps（极限音质）</option>
                        </MoteSelect>
                      </label>
                    ) : (
                      <div className="rounded-[9px] px-2.5 py-2 text-[11px]" style={{ backgroundColor: "var(--mote-surface-subtle)", color: "var(--mote-text-secondary)" }}>
                        {preset === "flac" ? "无损 FLAC 压缩，保留原始采样率与位深。" : "单声道 16kHz PCM WAV，专为离线语音识别优化。"}
                      </div>
                    )}

                    <label className="flex flex-col gap-1">
                      <span style={{ color: "var(--mote-text-secondary)" }}>播放倍速</span>
                      <MoteSelect compact value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-full">
                        <option value={0.5}>0.5×</option>
                        <option value={0.75}>0.75×</option>
                        <option value={1}>1.0×</option>
                        <option value={1.25}>1.25×</option>
                        <option value={1.5}>1.5×</option>
                        <option value={2}>2.0×</option>
                        <option value={3}>3.0×</option>
                        <option value={4}>4.0×</option>
                      </MoteSelect>
                    </label>

                    <div
                      className="flex items-center justify-between rounded-[9px] px-2.5 py-2"
                      style={{ backgroundColor: "var(--mote-surface-subtle)" }}
                      title="自动平衡不同片段的音量大小（EBU R128 标准）"
                    >
                      <div>
                        <div>响度均衡</div>
                        <div className="text-[10px]" style={{ color: "var(--mote-text-tertiary)" }}>自动统一音量大小</div>
                      </div>
                      <MoteSwitch checked={loudnorm} onChange={setLoudnorm} ariaLabel="响度均衡" />
                    </div>
                  </>
                ) : (
                  <>
                    <label className="flex flex-col gap-1">
                      <span
                        style={{ color: "var(--mote-text-secondary)" }}
                        title="无可用 GPU 时自动使用 CPU 软编"
                      >
                        编码方式 {avail.hwEncoders.length > 0 ? `(可用 ${avail.hwEncoders.length} 项硬编)` : ""}
                      </span>
                      <MoteSelect value={safeEncoder} onChange={(e) => setEncoder(e.target.value)} className="w-full">
                        <option value="auto">自动优选（有 GPU 用硬编）</option>
                        <option value="cpu">CPU 软编（兼容最稳）</option>
                        {avail.hwEncoders.map((hw) => (
                          <option key={hw} value={hw}>{hw}（硬编）</option>
                        ))}
                      </MoteSelect>
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex flex-col gap-1">
                        <span style={{ color: "var(--mote-text-secondary)" }}>目标体积 MB (0 按 CRF)</span>
                        <MoteInput
                          type="number"
                          min={0}
                          step={5}
                          value={targetSizeMB}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setTargetSizeMB(Number.isFinite(v) && v >= 0 ? v : 0);
                          }}
                          className="h-8 text-xs font-mono"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span style={{ color: "var(--mote-text-secondary)" }}>缩放高度</span>
                        <MoteSelect compact value={scaleHeight} onChange={(e) => setScaleHeight(Number(e.target.value))} className="w-full">
                          <option value={0}>保持原分辨率</option>
                          <option value={2160}>4K (2160p)</option>
                          <option value={1080}>1080p</option>
                          <option value={720}>720p</option>
                          <option value={480}>480p</option>
                        </MoteSelect>
                      </label>
                    </div>

                    {estimatedBitrateKbps > 0 ? (
                      <div className="rounded-[8px] px-2.5 py-1.5 font-mono text-[11px]" style={{ backgroundColor: "var(--mote-accent-soft)", color: "var(--mote-accent-text)" }}>
                        自动反推目标视频码率：~{estimatedBitrateKbps} kbps
                      </div>
                    ) : (
                      <label className="flex flex-col gap-1">
                        <div className="flex justify-between">
                          <span
                            style={{ color: "var(--mote-text-secondary)" }}
                            title="恒定质量系数（CRF）：数值越小画质越高、体积越大，推荐 20–26"
                          >
                            画质系数 CRF（越小越清晰）
                          </span>
                          <span className="font-mono font-semibold" style={{ color: "var(--mote-accent-text)" }}>{crf}</span>
                        </div>
                        <input type="range" min={16} max={34} value={crf} onChange={(e) => setCrf(Number(e.target.value))} className="w-full cursor-pointer" />
                      </label>
                    )}

                    <div className="grid grid-cols-3 gap-1.5">
                      <label className="flex flex-col gap-1">
                        <span style={{ color: "var(--mote-text-tertiary)" }}>帧率</span>
                        <MoteSelect compact value={fps} onChange={(e) => setFps(Number(e.target.value))} className="w-full">
                          <option value={0}>原帧率</option>
                          <option value={24}>24</option>
                          <option value={30}>30</option>
                          <option value={60}>60</option>
                        </MoteSelect>
                      </label>
                      <label className="flex flex-col gap-1">
                        <span style={{ color: "var(--mote-text-tertiary)" }}>倍速</span>
                        <MoteSelect compact value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-full">
                          <option value={0.25}>0.25×</option>
                          <option value={0.5}>0.5×</option>
                          <option value={0.75}>0.75×</option>
                          <option value={1}>1.0×</option>
                          <option value={1.25}>1.25×</option>
                          <option value={1.5}>1.5×</option>
                          <option value={2}>2.0×</option>
                          <option value={3}>3.0×</option>
                          <option value={4}>4.0×</option>
                        </MoteSelect>
                      </label>
                      <label className="flex flex-col gap-1">
                        <span style={{ color: "var(--mote-text-tertiary)" }}>旋转</span>
                        <MoteSelect compact value={rotate} onChange={(e) => setRotate(Number(e.target.value))} className="w-full">
                          <option value={0}>0°</option>
                          <option value={90}>90°</option>
                          <option value={180}>180°</option>
                          <option value={270}>270°</option>
                        </MoteSelect>
                      </label>
                    </div>

                    <div
                      className="flex items-center justify-between rounded-[9px] px-2.5 py-2"
                      style={{ backgroundColor: "var(--mote-surface-subtle)" }}
                      title="自动平衡不同片段的音量大小（EBU R128 标准）"
                    >
                      <div>
                        <div>响度均衡</div>
                        <div className="text-[10px]" style={{ color: "var(--mote-text-tertiary)" }}>自动统一音量大小</div>
                      </div>
                      <MoteSwitch checked={loudnorm} onChange={setLoudnorm} ariaLabel="响度均衡" />
                    </div>
                    <div className="flex items-center justify-between rounded-[9px] px-2.5 py-2" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
                      <span>剥离音轨（静音输出）</span>
                      <MoteSwitch checked={muteAudio} onChange={setMuteAudio} ariaLabel="静音输出" />
                    </div>
                  </>
                )}
              </div>
            )}

            {mode === "subtitle" && (
              <div className="flex flex-col gap-2.5">
                {activeIsAudioOnly && (
                  <div className="rounded-[9px] px-2.5 py-2 text-[11px]" style={{ backgroundColor: "var(--mote-warning-soft, rgba(245,158,11,0.12))", color: "var(--mote-warning)" }}>
                    当前选中的是纯音频文件，字幕压制仅支持含画面的视频文件。
                  </div>
                )}
                <label className="flex flex-col gap-1">
                  <span style={{ color: "var(--mote-text-secondary)" }}>字幕文件 (.srt / .vtt / .ass)</span>
                  <div className="flex gap-1.5">
                    <MoteInput value={subPath} onChange={(e) => setSubPath(e.target.value)} placeholder="选择本地字幕路径..." className="h-8 text-xs" />
                    <MoteButton
                      size="sm"
                      variant="secondary"
                      icon={<FolderOpen size={12} />}
                      onClick={async () => {
                        try {
                          const r = await env.backend.call("host.pickFiles", {
                            title: "选择 SRT / VTT / ASS 字幕文件",
                            extensions: ["srt", "vtt", "ass", "ssa"],
                          });
                          if (r.paths[0]) setSubPath(r.paths[0]);
                        } catch {
                          showMoteToast("请直接粘贴或输入本地字幕路径");
                        }
                      }}
                    />
                  </div>
                </label>
                <div className="flex items-center justify-between rounded-[9px] px-2.5 py-2" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
                  <div>
                    <div className="font-medium">硬烧录进画面</div>
                    <div className="text-[10px]" style={{ color: "var(--mote-text-tertiary)" }}>关=无损软封装字幕轨</div>
                  </div>
                  <MoteSwitch checked={hardBurn} onChange={setHardBurn} ariaLabel="硬烧录字幕" />
                </div>
              </div>
            )}
          </div>

          <div className="pt-2.5" style={{ borderTop: "1px solid var(--mote-border)" }}>
            {!nativeBackend ? (
              <div
                className="rounded-[9px] px-2.5 py-2 text-center text-[11px]"
                style={{ backgroundColor: "var(--mote-surface-subtle)", color: "var(--mote-text-tertiary)" }}
              >
                {authRequired
                  ? "本地引擎已启用令牌鉴权，请通过宿主挂载并传入会话令牌"
                  : "未连接本地引擎，请先在宿主中连接后使用"}
              </div>
            ) : !avail.ffmpegReady ? (
              <MoteButton
                variant="soft"
                className="w-full"
                data-testid="media-ffmpeg-install-btn"
                icon={<Cpu size={13} />}
                onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "ffmpeg" })}
              >
                前往引擎中心安装 FFmpeg
              </MoteButton>
            ) : (
              <MoteButton
                variant="primary"
                className="w-full"
                icon={<Play size={13} />}
                disabled={submitting || !activeFile || (mode === "subtitle" && activeIsAudioOnly)}
                onClick={() => void submitJob()}
              >
                {submitting ? "提交中..." : mode === "trim" ? "执行时间轴裁剪" : mode === "transcode" ? `开始压制 (${files.length} 项)` : "开始压制字幕"}
              </MoteButton>
            )}
          </div>
        </div>
      }
      footer={
        lastOutput ? (
          <OutputActionBar
            file={lastOutput}
            summary="最近音视频处理产物已就绪"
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
            relayTargets={[
              {
                id: "relay-asr",
                label: "送往离线转写",
                onClick: () => nav.relayToWorkshop({ targetRoute: "media", subTab: "sherpa", files: [lastOutput], sourceLabel: "FFmpeg 产物" }),
              },
            ]}
          />
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3.5 p-4">
        {activeFile ? (
          <>
            <MediaPlayerTimeline
              streamUrl={env.backend.resolveStreamUrl(activeFile)}
              fileName={activeFile.name}
              isAudioOnly={activeIsAudioOnly}
              durationSec={probe?.durationSec ?? 0}
              startSec={startSec}
              endSec={endSec}
              timeline={timeline}
              loadingTimeline={loadingTimeline}
              onChangeRange={(s, e) => {
                setStartSec(s);
                setEndSec(e);
              }}
            />

            {probeError && (
              <div className="rounded-[10px] px-3 py-2 text-xs" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)", color: "var(--mote-text-secondary)" }}>
                媒体信息探测未完成：{probeError}
              </div>
            )}

            {probe && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
                {[
                  { k: "时长", v: formatMediaDuration(probe.durationSec) },
                  { k: "分辨率 / FPS", v: probe.width > 0 ? `${probe.width}×${probe.height} ${probe.fps ? `@${probe.fps}` : ""}` : "纯音频" },
                  { k: "视频编码", v: (probe.videoCodec || "-").toUpperCase() },
                  { k: "音频编码", v: `${(probe.audioCodec || "-").toUpperCase()} ${probe.sampleRate ? `${Math.round(probe.sampleRate / 1000)}k` : ""}` },
                  { k: "平均码率", v: `${probe.bitrateKbps || 0} kbps` },
                  { k: "体积 / 轨道", v: `${formatBytes(probe.sizeBytes)} · A${probe.audioTracks?.length ?? 0}/S${probe.subtitleTracks?.length ?? 0}` },
                ].map((c) => (
                  <MoteCard key={c.k} className="px-3 py-2">
                    <div className="text-[10px]" style={{ color: "var(--mote-text-tertiary)" }}>{c.k}</div>
                    <div className="mt-0.5 truncate font-mono text-xs font-bold tabular-nums">{c.v}</div>
                  </MoteCard>
                ))}
              </div>
            )}
          </>
        ) : (
          <div
            className="flex h-[420px] flex-col items-center justify-center gap-3 rounded-[14px] text-center"
            style={{ backgroundColor: "var(--mote-surface)", border: "1px dashed var(--mote-border-strong)" }}
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-[14px]" style={{ backgroundColor: "var(--mote-accent-soft)", color: "var(--mote-accent-text)" }}>
              <Film size={22} />
            </div>
            <div className="text-sm font-semibold">
              {nativeBackend
                ? "拖入或选择本地视频 / 音频开始剪辑"
                : authRequired
                  ? "本地引擎已启用令牌鉴权"
                  : "未连接本地引擎"}
            </div>
            <p className="max-w-[380px] text-xs leading-5" style={{ color: "var(--mote-text-tertiary)" }}>
              {nativeBackend
                ? "支持本地流畅预览、缩略图胶片与波形双柄裁剪、硬件加速批量压制、目标体积反推码率与字幕烧录。"
                : authRequired
                  ? "请通过宿主挂载并传入会话令牌，或开发联调时附带 --dev-no-token 启动。"
                  : "当前为纯 Web 模式，音视频剪辑、压制与转写需连接本地引擎后使用。"}
            </p>
            {!nativeBackend ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <MoteButton
                  variant="secondary"
                  icon={<Cpu size={14} />}
                  onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "ffmpeg" })}
                >
                  {authRequired ? "查看引擎状态" : "连接本地引擎后启用"}
                </MoteButton>
                <MoteButton variant="secondary" disabled icon={<Plus size={14} />} onClick={onAddFiles}>
                  选择本地文件
                </MoteButton>
              </div>
            ) : !avail.ffmpegReady ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <MoteButton
                  variant="primary"
                  icon={<Cpu size={14} />}
                  onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "ffmpeg" })}
                >
                  前往引擎中心安装 FFmpeg
                </MoteButton>
                <MoteButton variant="secondary" icon={<Plus size={14} />} onClick={onAddFiles}>
                  选择本地文件
                </MoteButton>
              </div>
            ) : (
              <MoteButton variant="primary" icon={<Plus size={14} />} onClick={onAddFiles}>
                选择本地音视频文件
              </MoteButton>
            )}
          </div>
        )}
      </div>
    </MediaCollapsibleWorkbench>
  );
};
