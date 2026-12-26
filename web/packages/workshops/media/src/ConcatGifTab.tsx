import React, { useEffect, useRef, useState } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Cpu, Film, Layers, Plus, Sparkles, Trash2 } from "lucide-react";
import { useAppEnvironment, useTraceBool, useTraceNumber, useTraceState } from "@boundless/workshop-sdk";
import { MediaTraceKeys } from "./generated/traceKeys";
import { formatBytes, type LocalFileRef } from "@boundless/workshop-sdk";
import { MainRouteIds, useMoteNavigation } from "@boundless/workshop-sdk";
import {
  MoteButton,
  MoteCard,
  MoteFilterPills,
  MoteIconButton,
  MoteInput,
  MoteSelect,
  MoteSwitch,
  OutputActionBar,
  showMoteToast,
} from "@boundless/workshop-sdk";
import { MediaCollapsibleWorkbench } from "./MediaParamPanel";
import { MediaPlayerTimeline } from "./MediaPlayerTimeline";
import { isAudioOnlyExt, type MediaProbe, type TimelinePreview } from "./mediaTypes";

interface ConcatClipEntry {
  readonly uid: string;
  readonly file: LocalFileRef;
}

const SortableClipRow: React.FC<{
  readonly entry: ConcatClipEntry;
  readonly index: number;
  readonly onRemove: () => void;
}> = ({ entry, index, onRemove }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: entry.uid });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className="flex items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-xs cursor-grab active:cursor-grabbing"
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.65 : 1,
        backgroundColor: "var(--mote-surface-subtle)",
      }}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="font-mono text-[11px] font-bold" style={{ color: "var(--mote-accent-text)" }}>#{index + 1}</span>
        <span className="truncate font-mono" title={entry.file.path}>{entry.file.name}</span>
        <span className="shrink-0 font-mono text-[10px]" style={{ color: "var(--mote-text-tertiary)" }}>{formatBytes(entry.file.sizeBytes)}</span>
      </div>
      <div onPointerDown={(e) => e.stopPropagation()}>
        <MoteIconButton size="sm" variant="danger" title="移除" onClick={onRemove}>
          <Trash2 size={12} />
        </MoteIconButton>
      </div>
    </div>
  );
};

const normalizeConcatMode = (raw: string): "gif" | "concat" => (raw === "concat" ? "concat" : "gif");

export const ConcatGifTab: React.FC<{
  readonly nativeBackend?: boolean;
  readonly authRequired?: boolean;
  readonly ffmpegReady: boolean;
  readonly files: readonly LocalFileRef[];
  readonly activeIndex: number;
  readonly lastOutput: LocalFileRef | null;
  readonly onSelectIndex: (idx: number) => void;
  readonly onAddFiles: () => void;
}> = ({ nativeBackend = true, authRequired = false, ffmpegReady, files, activeIndex, lastOutput, onSelectIndex, onAddFiles }) => {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();
  const clipSeqRef = useRef(1);
  const toEntries = (list: readonly LocalFileRef[]): ConcatClipEntry[] =>
    list.map((file) => ({ uid: `${file.token}::${clipSeqRef.current++}`, file }));

  const [subMode, setSubMode] = useTraceState<"gif" | "concat">(MediaTraceKeys.mediaConcatSubmode, normalizeConcatMode);

  // GIF 制作状态
  const activeVideo = files[activeIndex] ?? files[0] ?? null;
  const [probe, setProbe] = useState<MediaProbe | null>(null);
  const [timeline, setTimeline] = useState<TimelinePreview | null>(null);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(6);
  const [gifFps, setGifFps] = useTraceNumber(MediaTraceKeys.mediaConcatGifFps, 5, 30);
  const [gifWidth, setGifWidth] = useTraceNumber(MediaTraceKeys.mediaConcatGifWidth, 160, 1280);

  // 多段拼接状态（每项带独立 uid，支持同一片段重复拼接且拖拽/删除无冲突）
  const [clips, setClips] = useState<ConcatClipEntry[]>(() => toEntries(files));
  const [reencode, setReencode] = useTraceBool(MediaTraceKeys.mediaConcatReencode);
  const [busy, setBusy] = useState(false);

  const activeIsAudioOnly = probe
    ? !probe.videoCodec && Boolean(probe.audioCodec)
    : activeVideo
      ? isAudioOnlyExt(activeVideo.ext || activeVideo.name)
      : false;

  useEffect(() => {
    if (files.length > 0 && clips.length === 0) {
      setClips(toEntries(files));
    }
  }, [files]);

  useEffect(() => {
    if (!activeVideo || subMode !== "gif" || !ffmpegReady) {
      if (!activeVideo || !ffmpegReady) {
        setProbe(null);
        setTimeline(null);
        setLoadingTimeline(false);
      }
      return;
    }
    let dead = false;
    setTimeline(null);
    void env.backend
      .call("media.probe", { path: activeVideo.path })
      .then((res) => {
        if (dead) return;
        const p = res as unknown as MediaProbe;
        setProbe(p);
        setStartSec(0);
        setEndSec(Math.min(8, p.durationSec > 0 ? Math.round(p.durationSec * 10) / 10 : 6));
      })
      .catch(() => {
        if (!dead) setProbe(null);
      });
    setLoadingTimeline(true);
    void env.backend
      .call("media.extractTimeline", { path: activeVideo.path })
      .then((res) => {
        if (!dead) setTimeline(res as unknown as TimelinePreview);
      })
      .catch(() => {})
      .finally(() => {
        if (!dead) setLoadingTimeline(false);
      });
    return () => {
      dead = true;
    };
  }, [activeVideo?.path, subMode, ffmpegReady, env]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const handleClipDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setClips((prev) => {
      const oldIdx = prev.findIndex((c) => c.uid === active.id);
      const newIdx = prev.findIndex((c) => c.uid === over.id);
      if (oldIdx < 0 || newIdx < 0) return prev;
      return arrayMove(prev, oldIdx, newIdx);
    });
  };

  const addClipsForConcat = async () => {
    try {
      const res = await env.backend.call("host.pickFiles", {
        title: "选择多个待拼接的视频或音频片段",
        extensions: ["mp4", "mkv", "mov", "webm", "ts", "mp3", "wav", "m4a", "flac"],
      });
      if (res.paths.length > 0) {
        const refs = await env.backend.registerLocalFiles(res.paths);
        if (refs.length > 0) {
          setClips((prev) => [...prev, ...toEntries(refs)]);
        }
      }
    } catch {
      showMoteToast("请直接将媒体片段拖入窗口添加");
    }
  };

  const submitGIF = async () => {
    if (!activeVideo) {
      showMoteToast("请先添加源视频文件");
      return;
    }
    if (activeIsAudioOnly) {
      showMoteToast("纯音频文件无法制作 GIF，请选择包含画面的视频文件");
      return;
    }
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || (endSec > 0 && endSec <= startSec)) {
      showMoteToast("请设置有效的 GIF 起止时间");
      return;
    }
    const clampedFps = Math.max(5, Math.min(30, Math.round(gifFps || 12)));
    const clampedWidth = Math.max(160, Math.min(1280, Math.round(gifWidth || 640)));
    setBusy(true);
    try {
      await env.backend.call("media.makeGIF", {
        inputPath: activeVideo.path,
        startSec,
        endSec,
        fps: clampedFps,
        width: clampedWidth,
      });
      showMoteToast("已提交两遍最优调色板 GIF 导出任务");
      nav.openJobDrawer();
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const submitConcat = async () => {
    if (clips.length < 2) {
      showMoteToast("请至少添加 2 个视频/音频片段进行拼接");
      return;
    }
    setBusy(true);
    try {
      await env.backend.call("media.concatVideos", {
        inputPaths: clips.map((c) => c.file.path),
        reencode,
      });
      showMoteToast(`已提交 ${clips.length} 段媒体拼接任务`);
      nav.openJobDrawer();
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <MediaCollapsibleWorkbench
      sidebarWidthClass="w-[252px] lg:w-[290px]"
      paramLabel="拼接与动图参数"
      testId="concat-params-toggle"
      sidebar={
        <div className="flex h-full flex-col justify-between gap-4 p-3.5 text-xs">
          <div className="flex flex-col gap-3.5">
            <MoteFilterPills
              value={subMode}
              onChange={setSubMode}
              items={[
                { id: "gif", label: "调色板 GIF", icon: <Sparkles size={12} /> },
                { id: "concat", label: "多段拼接", icon: <Layers size={12} /> },
              ]}
            />

            {subMode === "gif" ? (
              <div className="flex flex-col gap-3">
                {files.length > 1 && (
                  <label className="flex flex-col gap-1">
                    <span style={{ color: "var(--mote-text-secondary)" }}>当前制作源视频</span>
                    <MoteSelect
                      compact
                      value={Math.min(activeIndex, files.length - 1)}
                      onChange={(e) => onSelectIndex(Number(e.target.value))}
                      className="w-full"
                    >
                      {files.map((f, idx) => (
                        <option key={f.token} value={idx}>{f.name}</option>
                      ))}
                    </MoteSelect>
                  </label>
                )}
                {activeIsAudioOnly && (
                  <div className="rounded-[9px] px-2.5 py-2 text-[11px]" style={{ backgroundColor: "var(--mote-warning-soft, rgba(245,158,11,0.12))", color: "var(--mote-warning)" }}>
                    当前选中的是纯音频文件，无法导出 GIF，请切换或添加视频文件。
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span style={{ color: "var(--mote-text-secondary)" }}>起始秒 (In)</span>
                    <MoteInput
                      type="number"
                      step={0.1}
                      min={0}
                      value={startSec}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0) setStartSec(v);
                      }}
                      className="h-8 text-xs font-mono"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span style={{ color: "var(--mote-text-secondary)" }}>结束秒 (Out)</span>
                    <MoteInput
                      type="number"
                      step={0.1}
                      min={0}
                      value={endSec}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0) setEndSec(v);
                      }}
                      className="h-8 text-xs font-mono"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span style={{ color: "var(--mote-text-secondary)" }}>帧率 FPS (5-30)</span>
                    <MoteInput
                      type="number"
                      min={5}
                      max={30}
                      value={gifFps}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v > 0) setGifFps(v);
                      }}
                      className="h-8 text-xs font-mono"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span style={{ color: "var(--mote-text-secondary)" }}>宽度 px (160-1280)</span>
                    <MoteInput
                      type="number"
                      min={160}
                      max={1280}
                      step={40}
                      value={gifWidth}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v > 0) setGifWidth(v);
                      }}
                      className="h-8 text-xs font-mono"
                    />
                  </label>
                </div>
                <p className="rounded-[9px] p-2.5 text-[11px] leading-5" style={{ backgroundColor: "var(--mote-surface-subtle)", color: "var(--mote-text-secondary)" }}>
                  优化调色板与画质细节，生成更清晰紧凑的 GIF。
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <MoteButton size="sm" variant="secondary" icon={<Plus size={12} />} onClick={() => void addClipsForConcat()}>
                  添加拼接片段 ({clips.length})
                </MoteButton>
                <div className="flex items-center justify-between rounded-[9px] px-2.5 py-2" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
                  <div>
                    <div className="font-medium">统一重编码合并</div>
                    <div className="text-[10px]" style={{ color: "var(--mote-text-tertiary)" }}>
                      不同分辨率/编码/帧率片段请开启
                    </div>
                  </div>
                  <MoteSwitch checked={reencode} onChange={setReencode} ariaLabel="统一重编码合并" />
                </div>
              </div>
            )}
          </div>

          <div className="pt-2.5" style={{ borderTop: "1px solid var(--mote-border)" }}>
            {!nativeBackend ? (
              <MoteButton
                variant="soft"
                className="w-full"
                icon={<Cpu size={13} />}
                onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "ffmpeg" })}
              >
                {authRequired ? "本地引擎已启用令牌鉴权" : "未连接本地引擎"}
              </MoteButton>
            ) : !ffmpegReady ? (
              <MoteButton
                variant="soft"
                className="w-full"
                icon={<Cpu size={13} />}
                onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "ffmpeg" })}
              >
                前往引擎中心安装 FFmpeg
              </MoteButton>
            ) : subMode === "gif" ? (
              <MoteButton
                variant="primary"
                className="w-full"
                icon={<Sparkles size={13} />}
                disabled={busy || !activeVideo || activeIsAudioOnly}
                onClick={() => void submitGIF()}
              >
                {busy ? "提交中..." : "导出高画质 GIF"}
              </MoteButton>
            ) : (
              <MoteButton
                variant="primary"
                className="w-full"
                icon={<Layers size={13} />}
                disabled={busy || clips.length < 2}
                onClick={() => void submitConcat()}
              >
                {busy ? "提交中..." : `合并 ${clips.length} 段媒体`}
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
          />
        ) : undefined
      }
    >
      <div className="p-4">
        {subMode === "gif" ? (
          activeVideo ? (
            <MediaPlayerTimeline
              streamUrl={env.backend.resolveStreamUrl(activeVideo)}
              fileName={activeVideo.name}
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
          ) : (
            <MoteCard className="flex h-[340px] flex-col items-center justify-center gap-3 text-center">
              <Film size={24} style={{ color: "var(--mote-text-tertiary)" }} />
              <div className="text-xs font-semibold">
                {nativeBackend
                  ? "添加视频后即可拖动时间轴精确截取 GIF"
                  : authRequired
                    ? "本地引擎已启用令牌鉴权，请通过宿主挂载并传入会话令牌，或开发联调时附带 --dev-no-token 启动"
                    : "未连接本地引擎，连接后即可制作动图"}
              </div>
              <MoteButton size="sm" variant="primary" disabled={!nativeBackend} icon={<Plus size={12} />} onClick={onAddFiles}>
                选择视频文件
              </MoteButton>
            </MoteCard>
          )
        ) : (
          <MoteCard className="flex flex-col gap-2.5 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">拼接顺序清单（支持拖拽排序，从上到下依次合并）</span>
              <div className="flex items-center gap-1.5">
                {clips.length > 0 && (
                  <MoteButton size="sm" variant="ghost" onClick={() => setClips([])}>
                    清空
                  </MoteButton>
                )}
                <MoteButton size="sm" variant="secondary" icon={<Plus size={12} />} onClick={() => void addClipsForConcat()}>
                  追加片段
                </MoteButton>
              </div>
            </div>
            {clips.length === 0 ? (
              <div className="py-14 text-center text-xs" style={{ color: "var(--mote-text-tertiary)" }}>
                点击「追加片段」选择 2 个以上视频或音频文件
              </div>
            ) : (
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleClipDragEnd}>
                <SortableContext items={clips.map((c) => c.uid)} strategy={verticalListSortingStrategy}>
                  <div className="flex flex-col gap-1.5">
                    {clips.map((entry, idx) => (
                      <SortableClipRow
                        key={entry.uid}
                        entry={entry}
                        index={idx}
                        onRemove={() => setClips((prev) => prev.filter((item) => item.uid !== entry.uid))}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            )}
          </MoteCard>
        )}
      </div>
    </MediaCollapsibleWorkbench>
  );
};
