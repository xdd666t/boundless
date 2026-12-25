import React, { useEffect, useRef, useState } from "react";
import { Pause, Play, Repeat, Scissors, Volume2, VolumeX } from "lucide-react";
import { MoteButton, MoteIconButton } from "@boundless/workshop-sdk";
import { formatPreciseTime, type TimelinePreview } from "./mediaTypes";

export interface MediaPlayerTimelineProps {
  readonly streamUrl: string;
  readonly fileName: string;
  readonly isAudioOnly: boolean;
  readonly durationSec: number;
  readonly startSec: number;
  readonly endSec: number;
  readonly timeline: TimelinePreview | null;
  readonly loadingTimeline?: boolean;
  readonly externalSeekSec?: number | null;
  readonly onChangeRange: (start: number, end: number) => void;
}

export const MediaPlayerTimeline: React.FC<MediaPlayerTimelineProps> = ({
  streamUrl,
  fileName,
  isAudioOnly,
  durationSec,
  startSec,
  endSec,
  timeline,
  loadingTimeline = false,
  externalSeekSec,
  onChangeRange,
}) => {
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [loopClip, setLoopClip] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaDur, setMediaDur] = useState(0);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<"start" | "end" | "playhead" | null>(null);

  const effectiveDur = Math.max(durationSec || 0, mediaDur || 0, 0.1);
  const safeStart = Math.max(0, Math.min(startSec, effectiveDur));
  const safeEnd = Math.max(safeStart, Math.min(endSec > 0 ? endSec : effectiveDur, effectiveDur));

  const dragCtxRef = useRef({ effectiveDur, safeStart, safeEnd, onChangeRange });
  dragCtxRef.current = { effectiveDur, safeStart, safeEnd, onChangeRange };

  useEffect(() => {
    setCurrentTime(0);
    setPlaying(false);
    setMediaDur(0);
    setPlaybackError(null);
  }, [streamUrl]);

  useEffect(() => {
    if (externalSeekSec !== undefined && externalSeekSec !== null && mediaRef.current) {
      mediaRef.current.currentTime = Math.max(0, Math.min(externalSeekSec, effectiveDur));
      setCurrentTime(mediaRef.current.currentTime);
    }
  }, [externalSeekSec, effectiveDur]);

  const seekTo = (sec: number) => {
    const clamped = Math.max(0, Math.min(sec, effectiveDur));
    if (mediaRef.current) {
      mediaRef.current.currentTime = clamped;
    }
    setCurrentTime(clamped);
  };

  const togglePlay = () => {
    const el = mediaRef.current;
    if (!el) return;
    if (el.paused) {
      if (loopClip && (el.currentTime < safeStart || el.currentTime >= safeEnd - 0.05)) {
        el.currentTime = safeStart;
      }
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  useEffect(() => {
    if (!draggingHandle) return;
    const onMove = (e: PointerEvent) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const { effectiveDur: dur, safeStart: curStart, safeEnd: curEnd, onChangeRange: emit } = dragCtxRef.current;
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const sec = Math.round(ratio * dur * 10) / 10;
      const clampSeek = (t: number) => {
        const clamped = Math.max(0, Math.min(t, dur));
        if (mediaRef.current) {
          mediaRef.current.currentTime = clamped;
        }
        setCurrentTime(clamped);
      };
      if (draggingHandle === "start") {
        const nextStart = Math.min(sec, Math.max(0, curEnd - 0.2));
        emit(nextStart, curEnd);
        clampSeek(nextStart);
      } else if (draggingHandle === "end") {
        const nextEnd = Math.max(sec, Math.min(dur, curStart + 0.2));
        emit(curStart, nextEnd);
        clampSeek(nextEnd);
      } else {
        clampSeek(sec);
      }
    };
    const onUp = () => setDraggingHandle(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [draggingHandle]);

  const startPct = (safeStart / effectiveDur) * 100;
  const endPct = (safeEnd / effectiveDur) * 100;
  const curPct = Math.max(0, Math.min(100, (currentTime / effectiveDur) * 100));

  return (
    <div
      className="flex flex-col gap-3 rounded-[14px] p-3.5"
      style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).tagName === "INPUT") return;
        if (e.code === "Space") {
          e.preventDefault();
          togglePlay();
        } else if (e.key.toLowerCase() === "i") {
          onChangeRange(Math.min(Math.round(currentTime * 10) / 10, Math.max(0, safeEnd - 0.2)), safeEnd);
        } else if (e.key.toLowerCase() === "o") {
          onChangeRange(safeStart, Math.max(Math.round(currentTime * 10) / 10, safeStart + 0.2));
        }
      }}
    >
      {/* 媒体播放器画布 */}
      <div
        className="relative flex items-center justify-center overflow-hidden rounded-[11px]"
        style={{
          height: isAudioOnly ? "110px" : "300px",
          backgroundColor: "#0b0f17",
          border: "1px solid var(--mote-border)",
        }}
      >
        <video
          ref={mediaRef}
          src={streamUrl}
          muted={muted}
          playsInline
          preload="metadata"
          className={isAudioOnly ? "h-0 w-0 opacity-0" : "max-h-full max-w-full object-contain"}
          onClick={togglePlay}
          onLoadedMetadata={(e) => {
            setPlaybackError(null);
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setMediaDur(d);
          }}
          onError={() => {
            setPlaying(false);
            setPlaybackError("当前媒体格式不支持浏览器直接解码预览，仍可正常通过时间轴与 FFmpeg 执行剪辑或转码。");
          }}
          onEnded={(e) => {
            if (loopClip && safeEnd > safeStart) {
              e.currentTarget.currentTime = safeStart;
              void e.currentTarget.play().catch(() => setPlaying(false));
            } else {
              setPlaying(false);
            }
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            setCurrentTime(t);
            if (loopClip && !e.currentTarget.paused && safeEnd > safeStart && t >= safeEnd) {
              e.currentTarget.currentTime = safeStart;
            }
          }}
        />
        {playbackError && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#0b0f17]/90 px-6 text-center">
            <span className="font-mono text-xs font-semibold text-slate-200">{fileName}</span>
            <span className="max-w-[380px] text-[11px] leading-5 text-slate-400">{playbackError}</span>
          </div>
        )}
        {isAudioOnly && !playbackError && (
          <div className="flex flex-col items-center gap-1.5 text-center">
            <span className="font-mono text-xs font-semibold text-slate-200">{fileName}</span>
            <span className="font-mono text-[11px] text-slate-400">
              {formatPreciseTime(currentTime)} / {formatPreciseTime(effectiveDur)}
            </span>
          </div>
        )}
      </div>

      {/* 播放与快捷键控制条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <MoteIconButton size="sm" variant="primary" title="播放 / 暂停 (Space)" onClick={togglePlay}>
            {playing ? <Pause size={13} /> : <Play size={13} />}
          </MoteIconButton>
          <MoteIconButton size="sm" title={muted ? "取消静音" : "静音"} onClick={() => setMuted((m) => !m)}>
            {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </MoteIconButton>
          <MoteIconButton
            size="sm"
            active={loopClip}
            title="仅循环播放选定裁剪区间"
            onClick={() => setLoopClip((v) => !v)}
          >
            <Repeat size={13} />
          </MoteIconButton>
          <span className="ml-1 font-mono text-[11px] font-semibold tabular-nums">
            {formatPreciseTime(currentTime)}
            <span style={{ color: "var(--mote-text-tertiary)" }}> / {formatPreciseTime(effectiveDur)}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <MoteButton
            size="sm"
            variant="secondary"
            icon={<Scissors size={11} />}
            onClick={() => onChangeRange(Math.min(Math.round(currentTime * 10) / 10, Math.max(0, safeEnd - 0.2)), safeEnd)}
          >
            设入点 (I)
          </MoteButton>
          <MoteButton
            size="sm"
            variant="secondary"
            icon={<Scissors size={11} />}
            onClick={() => onChangeRange(safeStart, Math.max(Math.round(currentTime * 10) / 10, safeStart + 0.2))}
          >
            设出点 (O)
          </MoteButton>
          <span
            className="rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
            style={{ backgroundColor: "var(--mote-accent-soft)", color: "var(--mote-accent-text)" }}
          >
            选区 {formatPreciseTime(Math.max(0, safeEnd - safeStart))}
          </span>
        </div>
      </div>

      {/* 可视化胶片缩略图 + 音频波形 + 双柄时间轴裁剪器 */}
      <div
        ref={trackRef}
        className="relative h-[68px] w-full select-none overflow-hidden rounded-[10px] cursor-pointer"
        style={{ backgroundColor: "var(--mote-surface-subtle)", border: "1px solid var(--mote-border)" }}
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          seekTo(ratio * effectiveDur);
          setDraggingHandle("playhead");
        }}
      >
        {/* 底层：视频缩略图胶片条 */}
        {timeline && timeline.frames.length > 0 && (
          <div className="pointer-events-none absolute inset-0 flex">
            {timeline.frames.map((src, idx) => (
              <img key={idx} src={src} alt="" className="h-full flex-1 object-cover opacity-75" draggable={false} />
            ))}
          </div>
        )}

        {/* 中层：音频波形振幅条 */}
        {timeline && timeline.waveform.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[34px] items-end gap-[2px] px-1 pb-1">
            {timeline.waveform.map((v, i) => (
              <div
                key={i}
                className="flex-1 rounded-t-[2px]"
                style={{
                  height: `${Math.max(10, Math.round(v * 100))}%`,
                  backgroundColor: "rgba(37, 99, 235, 0.52)",
                }}
              />
            ))}
          </div>
        )}

        {loadingTimeline && (!timeline || (timeline.frames.length === 0 && timeline.waveform.length === 0)) && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>
            正在抽取缩略图胶片与波形...
          </div>
        )}

        {/* 裁剪区外暗角遮罩 */}
        <div
          className="pointer-events-none absolute inset-y-0 left-0"
          style={{ width: `${startPct}%`, backgroundColor: "rgba(10, 14, 24, 0.58)" }}
        />
        <div
          className="pointer-events-none absolute inset-y-0 right-0"
          style={{ width: `${Math.max(0, 100 - endPct)}%`, backgroundColor: "rgba(10, 14, 24, 0.58)" }}
        />

        {/* 高亮选区边框 */}
        <div
          className="pointer-events-none absolute inset-y-0"
          style={{
            left: `${startPct}%`,
            width: `${Math.max(0, endPct - startPct)}%`,
            borderTop: "2px solid var(--mote-accent)",
            borderBottom: "2px solid var(--mote-accent)",
            backgroundColor: "rgba(37, 99, 235, 0.08)",
          }}
        />

        {/* 播放头 */}
        <div
          className="pointer-events-none absolute inset-y-0 w-[2px]"
          style={{ left: `${curPct}%`, backgroundColor: "#ffffff", boxShadow: "0 0 6px rgba(0,0,0,0.8)" }}
        />

        {/* 左拖拽柄 (入点) */}
        <div
          role="slider"
          aria-label="裁剪起始点"
          aria-valuenow={safeStart}
          onPointerDown={(e) => {
            e.stopPropagation();
            setDraggingHandle("start");
          }}
          className="absolute inset-y-0 z-10 flex w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-l-[5px]"
          style={{ left: `clamp(7px, ${startPct}%, calc(100% - 7px))`, backgroundColor: "var(--mote-accent)" }}
        >
          <span className="h-5 w-[2px] rounded-full bg-white/90" />
        </div>

        {/* 右拖拽柄 (出点) */}
        <div
          role="slider"
          aria-label="裁剪结束点"
          aria-valuenow={safeEnd}
          onPointerDown={(e) => {
            e.stopPropagation();
            setDraggingHandle("end");
          }}
          className="absolute inset-y-0 z-10 flex w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-r-[5px]"
          style={{ left: `clamp(7px, ${endPct}%, calc(100% - 7px))`, backgroundColor: "var(--mote-accent)" }}
        >
          <span className="h-5 w-[2px] rounded-full bg-white/90" />
        </div>
      </div>

      {/* 底部精确数值微调 */}
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]" style={{ color: "var(--mote-text-secondary)" }}>
        <span>入点：{formatPreciseTime(safeStart)}</span>
        <span style={{ color: "var(--mote-text-tertiary)" }}>快捷键：Space 播放 · I 设入点 · O 设出点</span>
        <span>出点：{formatPreciseTime(safeEnd)}</span>
      </div>
    </div>
  );
};
