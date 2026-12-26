import React, { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Check, Cpu, Download, FolderOpen, Globe, ListVideo } from "lucide-react";
import { useAppEnvironment, useTraceBool, useTraceState, useTraceString } from "@boundless/workshop-sdk";
import { MediaTraceKeys } from "./generated/traceKeys";
import { formatBytes } from "@boundless/workshop-sdk";
import { MainRouteIds, useMoteNavigation } from "@boundless/workshop-sdk";
import {
  MoteBadge,
  MoteButton,
  MoteCard,
  MoteFilterPills,
  MoteInput,
  MoteSelect,
  MoteSwitch,
  showMoteToast,
} from "@boundless/workshop-sdk";
import { MediaCollapsibleWorkbench } from "./MediaParamPanel";
import { formatMediaDuration, type MediaAvailability, type YTDLPProbe } from "./mediaTypes";

type YtdlpMode = "1080p" | "best_video" | "720p" | "audio_mp3" | "audio_flac" | "custom_format";

const normalizeYtdlpMode = (raw: string): YtdlpMode =>
  raw === "best_video" || raw === "720p" || raw === "audio_mp3" || raw === "audio_flac" || raw === "custom_format"
    ? raw
    : "1080p";

const normalizeFormatFilter = (raw: string): "video" | "audio" => (raw === "audio" ? "audio" : "video");

export const YtdlpStudioTab: React.FC<{
  readonly nativeBackend?: boolean;
  readonly authRequired?: boolean;
  readonly avail: MediaAvailability;
  readonly initialUrl?: string;
}> = ({ nativeBackend = true, authRequired = false, avail, initialUrl }) => {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();

  const [url, setUrl] = useState(initialUrl ?? "");
  const [cookiesBrowser, setCookiesBrowser] = useTraceString(MediaTraceKeys.mediaYtdlpCookies);
  const [proxyUrl, setProxyUrl] = useTraceString(MediaTraceKeys.mediaYtdlpProxy);
  const [outputDir, setOutputDir] = useTraceString(MediaTraceKeys.mediaYtdlpOutputDir);
  const [mode, setMode] = useTraceState<YtdlpMode>(MediaTraceKeys.mediaYtdlpMode, normalizeYtdlpMode);
  const [selectedFormatId, setSelectedFormatId] = useState("");
  const [subtitles, setSubtitles] = useTraceBool(MediaTraceKeys.mediaYtdlpSubtitles);
  const [embedThumb, setEmbedThumb] = useTraceBool(MediaTraceKeys.mediaYtdlpEmbedThumb);

  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<YTDLPProbe | null>(null);
  const [thumbBroken, setThumbBroken] = useState(false);
  const probeSeqRef = useRef(0);
  const [formatFilter, setFormatFilter] = useTraceState<"video" | "audio">(
    MediaTraceKeys.mediaYtdlpFormatFilter,
    normalizeFormatFilter,
  );
  const [selectedEntries, setSelectedEntries] = useState<Set<number>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (initialUrl && initialUrl !== url) {
      probeSeqRef.current += 1;
      setUrl(initialUrl);
      setProbe(null);
      setSelectedFormatId("");
      setSelectedEntries(new Set());
      setThumbBroken(false);
      setProbing(false);
    }
  }, [initialUrl]);

  const handleUrlChange = (nextUrl: string) => {
    setUrl(nextUrl);
    const trimmed = nextUrl.trim();
    if (trimmed === "" || trimmed !== probe?.url) {
      probeSeqRef.current += 1;
      setProbe(null);
      setSelectedFormatId("");
      setSelectedEntries(new Set());
      setThumbBroken(false);
      setProbing(false);
    }
  };

  const handleProbe = async () => {
    if (!url.trim()) {
      showMoteToast("请输入视频或播放列表链接");
      return;
    }
    const reqSeq = ++probeSeqRef.current;
    setProbing(true);
    setThumbBroken(false);
    try {
      const res = (await env.backend.call("media.probeYTDLP", {
        url: url.trim(),
        cookiesBrowser,
        proxyUrl: proxyUrl.trim(),
      })) as unknown as YTDLPProbe;
      if (reqSeq !== probeSeqRef.current) return;
      setProbe(res);
      setSelectedFormatId("");
      setSelectedEntries(new Set((res.playlistEntries ?? []).slice(0, 10).map((e) => e.index)));
      showMoteToast(`解析成功：${res.title || "视频信息"} (${res.formats?.length ?? 0} 种可用流)`);
    } catch (err) {
      if (reqSeq !== probeSeqRef.current) return;
      showMoteToast(err instanceof Error ? err.message : String(err));
      setProbe(null);
    } finally {
      if (reqSeq === probeSeqRef.current) setProbing(false);
    }
  };

  const visibleFormats = useMemo(() => {
    const list = probe?.formats ?? [];
    return list.filter((f) => (formatFilter === "video" ? f.hasVideo : !f.hasVideo && f.hasAudio)).slice(0, 32);
  }, [probe, formatFilter]);

  const handleDownload = async () => {
    const trimmed = url.trim();
    if (!trimmed) {
      showMoteToast("请先输入视频页面链接");
      return;
    }
    const matchesProbed = probe && probe.url === trimmed;
    if (matchesProbed && probe.isPlaylist && probe.playlistEntries.length > 0 && selectedEntries.size === 0) {
      showMoteToast("请至少勾选 1 个播放列表分集");
      return;
    }
    const activeFormat = matchesProbed && selectedFormatId
      ? probe.formats.find((f) => f.formatId === selectedFormatId)
      : undefined;
    const effectiveFormatId = activeFormat ? activeFormat.formatId : "";

    setSubmitting(true);
    try {
      const playlistItems =
        matchesProbed && probe.isPlaylist && selectedEntries.size > 0
          ? Array.from(selectedEntries)
              .sort((a, b) => a - b)
              .join(",")
          : "";
      await env.backend.call("media.downloadYTDLP", {
        url: trimmed,
        outputDir: outputDir.trim(),
        mode: effectiveFormatId ? "custom_format" : mode,
        formatId: effectiveFormatId,
        formatHasVideo: activeFormat ? activeFormat.hasVideo : undefined,
        formatHasAudio: activeFormat ? activeFormat.hasAudio : undefined,
        playlistItems,
        cookiesBrowser,
        proxyUrl: proxyUrl.trim(),
        subtitles,
        embedThumbnail: embedThumb,
      });
      showMoteToast("已加入 yt-dlp 本地下载队列");
      nav.openJobDrawer();
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MediaCollapsibleWorkbench
      sidebarWidthClass="w-[252px] lg:w-[300px] xl:w-[320px]"
      paramLabel="下载参数"
      testId="ytdlp-params-toggle"
      sidebar={
        <div className="flex h-full flex-col justify-between gap-4 p-3.5 text-xs">
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-medium" style={{ color: "var(--mote-text-secondary)" }}>画质策略</span>
              <MoteSelect
                value={selectedFormatId ? "custom_format" : mode}
                onChange={(e) => {
                  const v = e.target.value as typeof mode;
                  setMode(v);
                  if (v !== "custom_format") setSelectedFormatId("");
                }}
                className="w-full"
              >
                <option value="1080p">1080p 高清 MP4（推荐）</option>
                <option value="best_video">原画最高分辨率（4K/8K 自动混流）</option>
                <option value="720p">720p 省流 MP4</option>
                <option value="audio_mp3">仅提取高码率 MP3 音频</option>
                <option value="audio_flac">仅提取无损 FLAC 音频</option>
                {selectedFormatId && <option value="custom_format">已选指定流 ID: {selectedFormatId}</option>}
              </MoteSelect>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium" style={{ color: "var(--mote-text-secondary)" }}>
                浏览器 Cookie（解锁高码率）
              </span>
              <MoteSelect value={cookiesBrowser} onChange={(e) => setCookiesBrowser(e.target.value)} className="w-full">
                <option value="">不使用 Cookie（匿名直连）</option>
                <option value="edge">Microsoft Edge</option>
                <option value="chrome">Google Chrome</option>
                <option value="firefox">Mozilla Firefox</option>
              </MoteSelect>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium" style={{ color: "var(--mote-text-secondary)" }}>代理地址（可选）</span>
              <MoteInput
                value={proxyUrl}
                onChange={(e) => setProxyUrl(e.target.value)}
                placeholder="例如 http://127.0.0.1:7890"
                className="h-8 text-xs font-mono"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-medium" style={{ color: "var(--mote-text-secondary)" }}>保存目录</span>
              <div className="flex gap-1.5">
                <MoteInput value={outputDir} onChange={(e) => setOutputDir(e.target.value)} placeholder="默认 Downloads" className="h-8 text-xs" />
                <MoteButton
                  size="sm"
                  variant="secondary"
                  icon={<FolderOpen size={12} />}
                  onClick={async () => {
                    try {
                      const r = await env.backend.call("host.pickDirectory", { title: "选择下载保存目录" });
                      if (r.path) setOutputDir(r.path);
                    } catch {
                      showMoteToast("请直接输入保存目录路径");
                    }
                  }}
                />
              </div>
            </label>

            <div className="flex items-center justify-between rounded-[9px] px-2.5 py-2" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
              <span>同步下载中英字幕</span>
              <MoteSwitch checked={subtitles} onChange={setSubtitles} ariaLabel="同步下载字幕" />
            </div>
            <div className="flex items-center justify-between rounded-[9px] px-2.5 py-2" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
              <span>内嵌视频封面图</span>
              <MoteSwitch checked={embedThumb} onChange={setEmbedThumb} ariaLabel="内嵌封面" />
            </div>

            {avail.ytdlpReady && !avail.ffmpegReady && (
              <div className="flex flex-col gap-1.5 rounded-[9px] p-2.5 text-[11px]" style={{ backgroundColor: "var(--mote-surface-subtle)", color: "var(--mote-text-secondary)" }}>
                <span>未安装 FFmpeg：高码率音视频合流、MP3/FLAC 提取与内嵌封面功能受限。</span>
                <button
                  type="button"
                  onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "ffmpeg" })}
                  className="self-start font-medium cursor-pointer"
                  style={{ color: "var(--mote-accent-text)" }}
                >
                  前往引擎中心安装 FFmpeg
                </button>
              </div>
            )}
          </div>

          <div className="pt-2.5" style={{ borderTop: "1px solid var(--mote-border)" }}>
            {!nativeBackend ? (
              <MoteButton
                variant="soft"
                className="w-full"
                icon={<Cpu size={13} />}
                onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "yt-dlp" })}
              >
                {authRequired ? "本地引擎已启用令牌鉴权" : "未连接本地引擎"}
              </MoteButton>
            ) : !avail.ytdlpReady ? (
              <MoteButton
                variant="soft"
                className="w-full"
                icon={<Cpu size={13} />}
                onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "yt-dlp" })}
              >
                前往引擎中心安装 yt-dlp
              </MoteButton>
            ) : (
              <MoteButton variant="primary" className="w-full" icon={<Download size={13} />} disabled={submitting || !url.trim()} onClick={() => void handleDownload()}>
                {submitting ? "提交中..." : selectedFormatId ? `下载流 ${selectedFormatId}` : "加入本地下载队列"}
              </MoteButton>
            )}
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3.5 p-4">
        {/* 链接解析条 */}
        <MoteCard className="flex flex-wrap items-center gap-2 p-3">
          <Globe size={15} style={{ color: "var(--mote-accent-text)" }} className="shrink-0" />
          <div className="min-w-[240px] flex-1">
            <MoteInput
              value={url}
              onChange={(e) => handleUrlChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !probing && avail.ytdlpReady) {
                  e.preventDefault();
                  void handleProbe();
                }
              }}
              placeholder="粘贴 YouTube / Bilibili / 播客 / 播放列表链接..."
              className="h-8 text-xs"
            />
          </div>
          <MoteButton size="sm" variant="primary" icon={<Activity size={13} />} disabled={probing || !avail.ytdlpReady} onClick={() => void handleProbe()}>
            {probing ? "解析真实格式..." : "探测格式列表"}
          </MoteButton>
        </MoteCard>

        {probe ? (
          <>
            {/* 封面与视频元信息卡 */}
            <MoteCard className="flex flex-col gap-3 p-4 sm:flex-row">
              {probe.thumbnail && !thumbBroken && (
                <img
                  src={probe.thumbnail}
                  alt={probe.title}
                  referrerPolicy="no-referrer"
                  onError={() => setThumbBroken(true)}
                  className="h-[108px] w-[192px] shrink-0 rounded-[10px] object-cover"
                  style={{ backgroundColor: "var(--mote-surface-subtle)" }}
                />
              )}
              <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                <div>
                  <div className="line-clamp-2 text-[14px] font-semibold">{probe.title}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs" style={{ color: "var(--mote-text-secondary)" }}>
                    <span>作者：{probe.uploader || "未知"}</span>
                    <span>·</span>
                    <span className="font-mono">时长：{formatMediaDuration(probe.durationSec)}</span>
                    {probe.isPlaylist && <MoteBadge tone="accent">播放列表 · {probe.playlistEntries.length} 集</MoteBadge>}
                  </div>
                </div>
                {probe.subtitles && probe.subtitles.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 text-[11px]">
                    <span style={{ color: "var(--mote-text-tertiary)" }}>可用字幕：</span>
                    {probe.subtitles.slice(0, 8).map((lang) => (
                      <MoteBadge key={lang} tone="neutral">{lang}</MoteBadge>
                    ))}
                  </div>
                )}
              </div>
            </MoteCard>

            {/* 播放列表分集选择 */}
            {probe.isPlaylist && probe.playlistEntries.length > 0 && (
              <MoteCard className="flex flex-col gap-2 p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <ListVideo size={14} style={{ color: "var(--mote-accent-text)" }} />
                    勾选要下载的播放列表分集 ({selectedEntries.size}/{probe.playlistEntries.length})
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedEntries(new Set(probe.playlistEntries.map((e) => e.index)))}
                      className="cursor-pointer font-medium"
                      style={{ color: "var(--mote-accent-text)" }}
                    >
                      全选
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedEntries(new Set())}
                      className="cursor-pointer"
                      style={{ color: "var(--mote-text-tertiary)" }}
                    >
                      清空
                    </button>
                  </div>
                </div>
                <div className="flex max-h-[160px] flex-col gap-1 overflow-y-auto">
                  {probe.playlistEntries.map((ent) => {
                    const checked = selectedEntries.has(ent.index);
                    return (
                      <div
                        key={ent.index}
                        onClick={() =>
                          setSelectedEntries((prev) => {
                            const next = new Set(prev);
                            if (next.has(ent.index)) next.delete(ent.index);
                            else next.add(ent.index);
                            return next;
                          })
                        }
                        className="flex items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-xs cursor-pointer"
                        style={{ backgroundColor: checked ? "var(--mote-accent-soft)" : "var(--mote-surface-subtle)" }}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-mono text-[11px] font-bold">#{ent.index}</span>
                          <span className="truncate">{ent.title}</span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>
                          {formatMediaDuration(ent.durationSec)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </MoteCard>
            )}

            {/* 真实流格式矩阵表 */}
            {probe.formats.length > 0 && (
              <MoteCard className="flex flex-col gap-2.5 p-3.5">
                <div className="flex items-center justify-between">
                  <MoteFilterPills
                    value={formatFilter}
                    onChange={setFormatFilter}
                    items={[
                      { id: "video", label: `视频流 (${probe.formats.filter((f) => f.hasVideo).length})` },
                      { id: "audio", label: `纯音频流 (${probe.formats.filter((f) => !f.hasVideo && f.hasAudio).length})` },
                    ]}
                  />
                  {selectedFormatId && (
                    <button
                      type="button"
                      onClick={() => setSelectedFormatId("")}
                      className="text-xs cursor-pointer"
                      style={{ color: "var(--mote-accent-text)" }}
                    >
                      清除指定流 ({selectedFormatId})
                    </button>
                  )}
                </div>
                <div className="max-h-[260px] overflow-y-auto rounded-[10px]" style={{ border: "1px solid var(--mote-border)" }}>
                  <table className="w-full text-left text-xs">
                    <thead style={{ backgroundColor: "var(--mote-surface-subtle)", color: "var(--mote-text-tertiary)" }}>
                      <tr>
                        <th className="px-3 py-2 font-medium">流 ID</th>
                        <th className="px-3 py-2 font-medium">清晰度 / FPS</th>
                        <th className="px-3 py-2 font-medium">容器 / 编码</th>
                        <th className="px-3 py-2 font-medium">码率</th>
                        <th className="px-3 py-2 text-right font-medium">估算体积</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleFormats.map((f) => {
                        const active = selectedFormatId === f.formatId;
                        return (
                          <tr
                            key={f.formatId}
                            onClick={() => setSelectedFormatId(active ? "" : f.formatId)}
                            className="cursor-pointer transition-colors hover:bg-[var(--mote-surface-subtle)]"
                            style={{
                              borderTop: "1px solid var(--mote-border)",
                              backgroundColor: active ? "var(--mote-accent-soft)" : "transparent",
                            }}
                          >
                            <td className="px-3 py-1.5 font-mono font-semibold">
                              <span className="inline-flex items-center gap-1">
                                {active && <Check size={11} style={{ color: "var(--mote-accent-text)" }} />}
                                {f.formatId}
                              </span>
                            </td>
                            <td className="px-3 py-1.5 font-mono">
                              {f.resolution} {f.fps > 0 ? `@${Math.round(f.fps)}` : ""}
                            </td>
                            <td className="px-3 py-1.5 font-mono" style={{ color: "var(--mote-text-secondary)" }}>
                              {f.ext.toUpperCase()} · {(f.hasVideo ? f.vcodec : f.acodec).split(".")[0]}
                            </td>
                            <td className="px-3 py-1.5 font-mono tabular-nums" style={{ color: "var(--mote-text-tertiary)" }}>
                              {f.tbr > 0 ? `${Math.round(f.tbr)}k` : "-"}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                              {f.filesizeBytes > 0 ? formatBytes(f.filesizeBytes) : "-"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </MoteCard>
            )}
          </>
        ) : (
          <MoteCard className="flex h-[320px] flex-col items-center justify-center gap-2 text-center">
            <Globe size={24} style={{ color: "var(--mote-text-tertiary)" }} />
            <div className="text-xs font-semibold">输入链接并点击「探测格式列表」</div>
            <p className="max-w-[380px] text-[11px] leading-5" style={{ color: "var(--mote-text-tertiary)" }}>
              支持读取浏览器 Cookie 解锁高码率流，精确挑选视频流 ID 并自动合成音视频与播放列表多选下载。
            </p>
          </MoteCard>
        )}
      </div>
    </MediaCollapsibleWorkbench>
  );
};
