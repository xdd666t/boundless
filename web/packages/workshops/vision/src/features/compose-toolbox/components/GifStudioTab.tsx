import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Film, FolderPlus, Loader2, Play, Save } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { EmptyDropState } from '../../../shared/ui';
import { cn, extractErrorMessage, formatBytes, formatPercentDelta } from '../../../shared/utils';
import { encodeImageData } from '../../../shared/wasm';
import {
  composeAssetsToGif,
  decodeGifFrames,
  encodeRgbaFramesToGif,
  packGifFramesToZip,
  subsampleGifFrames,
} from '../services/gifStudioService';
import type { DecodedGifFrame, GifFitMode, GifFrameKeepStride } from '../types';
import { GifComposeFrameList } from './GifComposeFrameList';
import { GifInspectFrameGrid } from './GifInspectFrameGrid';

export interface GifStudioTabProps {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  inspectorCollapsed?: boolean;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onOpenOnlineSearch?: () => void;
  onLoadDemoSample?: () => void;
  onImportGeneratedBytes: (bytes: Uint8Array, name: string, mime: string) => Promise<ImageAsset | null>;
  onSaveBytes: (bytes: Uint8Array, name: string, ext: string, opts?: { successToast?: string }) => Promise<boolean>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const STRIDE_OPTS: ReadonlyArray<{ value: GifFrameKeepStride; label: string }> = [
  { value: 1, label: '保留全帧' },
  { value: 2, label: '抽 1/2' },
  { value: 3, label: '抽 1/3' },
];

const GIF_BG_SWATCHES: ReadonlyArray<{ id: string; label: string; cls: string }> = [
  { id: 'transparent', label: '透明底色', cls: 'upm-checker-dot border-line-strong' },
  { id: '#ffffff', label: '纯白底色', cls: 'bg-white border-line-strong' },
  { id: '#000000', label: '纯黑底色', cls: 'bg-black border-line-strong' },
];

function revokeFramePreviews(list: readonly DecodedGifFrame[]): void {
  for (const f of list) {
    if (f.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(f.previewUrl);
  }
}

const GifResultBanner: React.FC<{
  bytes: Uint8Array;
  blobUrl: string;
  originalSize?: number;
  importing: boolean;
  onEnqueue: () => void;
  onSave: () => void;
}> = ({ bytes, blobUrl, originalSize, importing, onEnqueue, onSave }) => {
  const newSize = bytes.byteLength;
  const hasOrigin = typeof originalSize === 'number' && originalSize > 0;
  const bigger = hasOrigin && newSize > originalSize;
  const smaller = hasOrigin && newSize < originalSize;

  return (
    <div className="mb-4 flex flex-col items-center rounded-xl border border-line bg-surface/80 p-3">
      <div className="mb-2 flex w-full flex-wrap items-center justify-between gap-2 text-2xs">
        <div className="flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
          <span className="font-semibold text-ink">动态 GIF 预览</span>
          {hasOrigin ? (
            <>
              <span className="text-ink-subtle">{formatBytes(originalSize)} →</span>
              <span className={cn('font-semibold', bigger ? 'text-warning' : smaller ? 'text-success' : 'text-ink')}>
                {formatBytes(newSize)} ({formatPercentDelta(originalSize, newSize)})
              </span>
            </>
          ) : (
            <span className="text-ink-muted">({formatBytes(newSize)})</span>
          )}
        </div>
        <div className="flex gap-1">
          <button type="button" disabled={importing} onClick={onEnqueue} className="upm-btn-secondary px-2 py-0.5 text-3xs">
            {importing ? <Loader2 className="h-3 w-3 animate-spin" /> : <FolderPlus className="h-3 w-3" />}
            入队
          </button>
          <button type="button" onClick={onSave} className="upm-btn-primary px-2 py-0.5 text-3xs">
            <Save className="h-3 w-3" />
            保存 GIF
          </button>
        </div>
      </div>
      <div className="upm-checkerboard-sm rounded-lg border border-line/70 p-1">
        <img src={blobUrl} alt="GIF 动态预览" className="max-h-[240px] rounded shadow-soft" />
      </div>
    </div>
  );
};

interface GifSidebarProps {
  subMode: 'inspect' | 'compose';
  onChangeMode: (m: 'inspect' | 'compose') => void;
  speed: number;
  onChangeSpeed: (v: number) => void;
  reverse: boolean;
  onChangeReverse: (v: boolean) => void;
  stride: GifFrameKeepStride;
  onChangeStride: (v: GifFrameKeepStride) => void;
  fps: number;
  onChangeFps: (v: number) => void;
  targetWidth: number;
  onChangeTargetWidth: (v: number) => void;
  repeat: number;
  onChangeRepeat: (v: number) => void;
  fitMode: GifFitMode;
  onChangeFitMode: (v: GifFitMode) => void;
  bgColor: string;
  onChangeBgColor: (v: string) => void;
  maxColors: number;
  onChangeMaxColors: (v: number) => void;
  effectiveInspectCount: number;
  activeComposeCount: number;
  busy: boolean;
  onReencode: () => void;
  onCompose: () => void;
}

const GifInspectorSidebar: React.FC<GifSidebarProps> = (s) => (
  <aside className="flex w-[236px] min-[960px]:w-[260px] shrink-0 flex-col overflow-hidden border-l border-line/80 bg-sidebar/45">
    <div className="shrink-0 border-b border-line/80 p-2">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-muted/80 p-0.5">
        <button type="button" onClick={() => s.onChangeMode('inspect')} className={cn('whitespace-nowrap rounded-md px-1 py-1.5 text-2xs font-medium transition', s.subMode === 'inspect' ? 'bg-surface font-semibold text-accent-ink shadow-soft' : 'text-ink-muted')}>拆帧优化</button>
        <button type="button" onClick={() => s.onChangeMode('compose')} className={cn('whitespace-nowrap rounded-md px-1 py-1.5 text-2xs font-medium transition', s.subMode === 'compose' ? 'bg-surface font-semibold text-accent-ink shadow-soft' : 'text-ink-muted')}>多图合成</button>
      </div>
    </div>

    <div className="nm-scroll-stable min-h-0 flex-1 space-y-3 overflow-y-auto p-2.5">
      {s.subMode === 'inspect' ? (
        <div className="space-y-2.5 rounded-xl border border-line bg-surface/75 p-2.5">
          <label className="block space-y-1 text-3xs text-ink-muted">
            <div className="flex justify-between"><span>播放倍速</span><span className="font-mono font-semibold text-accent-ink">{s.speed.toFixed(1)}×</span></div>
            <input type="range" min={0.5} max={3} step={0.1} value={s.speed} onChange={(e) => s.onChangeSpeed(Number(e.target.value))} className="h-1.5 w-full accent-accent" />
          </label>
          <div className="space-y-1 text-3xs text-ink-muted">
            <div>智能抽帧瘦身（自动保速）</div>
            <div className="grid grid-cols-3 gap-1">
              {STRIDE_OPTS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => s.onChangeStride(opt.value)}
                  className={cn(
                    'whitespace-nowrap rounded-md border py-1 text-3xs transition',
                    s.stride === opt.value ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-line bg-canvas text-ink-muted'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <label className="flex cursor-pointer items-center justify-between text-2xs text-ink">
            <span>倒放动画帧序</span>
            <input type="checkbox" checked={s.reverse} onChange={(e) => s.onChangeReverse(e.target.checked)} className="h-3.5 w-3.5 accent-accent" />
          </label>
        </div>
      ) : (
        <div className="space-y-2.5 rounded-xl border border-line bg-surface/75 p-2.5">
          <div className="space-y-1 text-3xs text-ink-muted">
            <div>画面适配方式</div>
            <div className="grid grid-cols-2 gap-1">
              {([{ id: 'contain', label: '等比居中' }, { id: 'cover', label: '居中裁满' }] as const).map((m) => (
                <button key={m.id} type="button" onClick={() => s.onChangeFitMode(m.id)} className={cn('whitespace-nowrap rounded-md border py-1 text-3xs transition', s.fitMode === m.id ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-line bg-canvas text-ink-muted')}>
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between text-3xs text-ink-muted">
            <span>画布底色</span>
            <div className="flex items-center gap-1.5">
              {GIF_BG_SWATCHES.map((sw) => (
                <button key={sw.id} type="button" title={sw.label} aria-label={sw.label} onClick={() => s.onChangeBgColor(sw.id)} className={cn('h-4 w-4 rounded-full border transition', sw.cls, s.bgColor.toLowerCase() === sw.id && 'scale-110 ring-2 ring-accent')} />
              ))}
              <input type="color" aria-label="自定义 GIF 画布底色" value={s.bgColor === 'transparent' ? '#ffffff' : s.bgColor} onChange={(e) => s.onChangeBgColor(e.target.value)} className="h-5 w-6 cursor-pointer rounded border border-line" />
            </div>
          </div>
          <label className="block space-y-1 text-3xs text-ink-muted">
            <div className="flex justify-between"><span>帧率 FPS</span><span className="font-mono font-semibold text-accent-ink">{s.fps} fps</span></div>
            <input type="range" min={1} max={24} value={s.fps} onChange={(e) => s.onChangeFps(Number(e.target.value))} className="h-1.5 w-full accent-accent" />
          </label>
          <label className="block space-y-1 text-3xs text-ink-muted">
            <div className="flex justify-between"><span>输出宽度</span><span className="font-mono">{s.targetWidth}px</span></div>
            <input type="range" min={120} max={960} step={20} value={s.targetWidth} onChange={(e) => s.onChangeTargetWidth(Number(e.target.value))} className="h-1.5 w-full accent-accent" />
          </label>
          <label className="block space-y-1 text-3xs text-ink-muted">
            <div className="flex justify-between"><span>循环次数 (0=无限)</span><span className="font-mono">{s.repeat}</span></div>
            <input type="range" min={0} max={10} value={s.repeat} onChange={(e) => s.onChangeRepeat(Number(e.target.value))} className="h-1.5 w-full accent-accent" />
          </label>
        </div>
      )}

      <div className="space-y-1.5 rounded-xl border border-line bg-surface/75 p-2.5">
        <div className="text-2xs font-semibold text-ink">调色板色数压缩</div>
        <div className="grid grid-cols-4 gap-1">
          {[32, 64, 128, 256].map((c) => (
            <button key={c} type="button" onClick={() => s.onChangeMaxColors(c)} className={cn('rounded-md border py-1 font-mono text-3xs transition', s.maxColors === c ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-line bg-canvas text-ink-muted')}>{c}色</button>
          ))}
        </div>
      </div>
    </div>

    <div className="shrink-0 border-t border-line/80 bg-sidebar/95 p-3">
      {s.subMode === 'inspect' ? (
        <button type="button" disabled={s.effectiveInspectCount === 0 || s.busy} onClick={s.onReencode} className="upm-btn-primary w-full py-1.5 text-xs">
          {s.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
          生成优化后 GIF ({s.effectiveInspectCount} 帧)
        </button>
      ) : (
        <button type="button" disabled={s.activeComposeCount < 2 || s.busy} onClick={s.onCompose} className="upm-btn-primary w-full py-1.5 text-xs">
          {s.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          合成已选 {s.activeComposeCount} 帧为 GIF
        </button>
      )}
    </div>
  </aside>
);

function useDecodedGifFrames(
  activeAsset: ImageAsset | null,
  onError: (msg: string) => void
) {
  const [frames, setFrames] = useState<DecodedGifFrame[]>([]);
  const [excludedInspect, setExcludedInspect] = useState<Set<number>>(() => new Set());
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    let cancelled = false;
    let decodedList: DecodedGifFrame[] = [];
    setFrames([]);
    setExcludedInspect(new Set());
    if (!activeAsset || activeAsset.format.toLowerCase() !== 'gif') return;
    void decodeGifFrames(activeAsset.originalBytes)
      .then((list) => {
        if (cancelled) {
          revokeFramePreviews(list);
          return;
        }
        decodedList = list;
        setFrames(list);
      })
      .catch((err) => {
        if (!cancelled) onErrorRef.current(extractErrorMessage(err, 'GIF 拆帧失败'));
      });
    return () => {
      cancelled = true;
      revokeFramePreviews(decodedList);
    };
  }, [activeAsset?.id, activeAsset?.originalBytes]);

  return { frames, setFrames, excludedInspect, setExcludedInspect };
}

export const GifStudioTab: React.FC<GifStudioTabProps> = (p) => {
  const isActiveGif = p.activeAsset?.format.toLowerCase() === 'gif';
  const [subMode, setSubMode] = useState<'inspect' | 'compose'>(() =>
    isActiveGif ? 'inspect' : p.assets.length >= 2 ? 'compose' : 'inspect'
  );
  const { frames, setFrames, excludedInspect, setExcludedInspect } = useDecodedGifFrames(
    p.activeAsset,
    (msg) => p.onPushToast(msg, 'error')
  );
  const [composeOrderIds, setComposeOrderIds] = useState<string[]>(() => p.assets.map((a) => a.id));
  const [excludedComposeIds, setExcludedComposeIds] = useState<Set<string>>(() => new Set());
  const [speed, setSpeed] = useState(1);
  const [reverse, setReverse] = useState(false);
  const [stride, setStride] = useState<GifFrameKeepStride>(1);
  const [maxColors, setMaxColors] = useState(128);
  const [fps, setFps] = useState(4);
  const [targetWidth, setTargetWidth] = useState(480);
  const [repeat, setRepeat] = useState(0);
  const [fitMode, setFitMode] = useState<GifFitMode>('contain');
  const [bgColor, setBgColor] = useState('transparent');
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [previewGif, setPreviewGif] = useState<{ bytes: Uint8Array; blobUrl: string; sourceSize?: number } | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (isActiveGif) setSubMode('inspect');
    else if (p.assets.length >= 2) setSubMode('compose');
  }, [p.activeAsset?.id, isActiveGif, p.assets.length]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current?.startsWith('blob:')) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  useEffect(() => {
    const valid = new Set(p.assets.map((a) => a.id));
    setComposeOrderIds((prev) => {
      const kept = prev.filter((id) => valid.has(id));
      return [...kept, ...p.assets.map((a) => a.id).filter((id) => !kept.includes(id))];
    });
    setExcludedComposeIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [p.assets]);

  const orderedComposeAssets = useMemo(
    () => composeOrderIds.map((id) => p.assets.find((a) => a.id === id)).filter((a): a is ImageAsset => Boolean(a)),
    [composeOrderIds, p.assets]
  );
  const activeComposeAssets = useMemo(
    () => orderedComposeAssets.filter((a) => !excludedComposeIds.has(a.id)),
    [orderedComposeAssets, excludedComposeIds]
  );
  const keptInspectFrames = useMemo(() => {
    const kept = frames.filter((f) => !excludedInspect.has(f.index));
    return subsampleGifFrames(kept, stride);
  }, [frames, excludedInspect, stride]);

  const updatePreview = (next: { bytes: Uint8Array; blobUrl: string; sourceSize?: number }) => {
    if (previewUrlRef.current?.startsWith('blob:')) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = next.blobUrl;
    setPreviewGif(next);
  };

  const handleReencodeGif = () => {
    if (keptInspectFrames.length === 0 || busy) return;
    setBusy(true);
    try {
      const res = encodeRgbaFramesToGif(keptInspectFrames, { speedMultiplier: speed, reverse, maxColors, repeat });
      updatePreview({ bytes: res.bytes, blobUrl: res.blobUrl, sourceSize: p.activeAsset?.originalSize });
      p.onPushToast(`GIF 优化完成（${keptInspectFrames.length} 帧 · ${formatBytes(res.bytes.byteLength)}）`, 'success');
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, 'GIF 重编码失败'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleComposeGif = async () => {
    if (activeComposeAssets.length < 2 || busy) return;
    setBusy(true);
    try {
      const res = await composeAssetsToGif(activeComposeAssets, {
        targetWidth, fps, maxColors, repeat, fitMode, backgroundColor: bgColor,
      });
      updatePreview({ bytes: res.bytes, blobUrl: res.blobUrl });
      p.onPushToast(`已用 ${activeComposeAssets.length} 张图合成 GIF（${formatBytes(res.bytes.byteLength)}）`, 'success');
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, 'GIF 合成失败'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportSingleFrame = async (frame: DecodedGifFrame) => {
    if (busy) return;
    setBusy(true);
    try {
      const encoded = await encodeImageData(frame.imageData, { format: 'png', pngLossy: false, oxipngLevel: 2 });
      await p.onSaveBytes(encoded.bytes, `gif_frame_${frame.index + 1}.png`, 'png');
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '导出单帧失败'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportAllFramesZip = async () => {
    if (frames.length === 0 || busy) return;
    setBusy(true);
    try {
      const pkg = await packGifFramesToZip(frames, p.activeAsset?.name ?? 'gif');
      await p.onSaveBytes(pkg.zipBytes, pkg.fileName, 'zip');
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '导出全帧 ZIP 失败'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleEnqueuePreview = async () => {
    if (!previewGif || importing) return;
    setImporting(true);
    try {
      const added = await p.onImportGeneratedBytes(previewGif.bytes, `animated_${Date.now()}.gif`, 'image/gif');
      if (added) p.onPushToast('已将 GIF 加入队列', 'success');
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, 'GIF 入队失败'), 'error');
    } finally {
      setImporting(false);
    }
  };

  if (p.assets.length === 0) {
    return (
      <EmptyDropState
        onImportFiles={p.onImportFiles}
        onPasteClipboard={p.onPasteClipboard}
        onOpenOnlineSearch={p.onOpenOnlineSearch}
        onLoadDemoSample={p.onLoadDemoSample}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div className="nm-scroll-stable flex min-w-0 flex-1 flex-col overflow-y-auto p-4">
        {previewGif && (
          <GifResultBanner
            bytes={previewGif.bytes}
            blobUrl={previewGif.blobUrl}
            originalSize={previewGif.sourceSize}
            importing={importing}
            onEnqueue={() => void handleEnqueuePreview()}
            onSave={() => void p.onSaveBytes(previewGif.bytes, 'output.gif', 'gif')}
          />
        )}

        {subMode === 'inspect' ? (
          <GifInspectFrameGrid
            frames={frames}
            excludedIndices={excludedInspect}
            stride={stride}
            busy={busy}
            canCompose={p.assets.length >= 2}
            onSwitchToCompose={() => setSubMode('compose')}
            onReorderIndices={(nextKeys) => {
              const map = new Map(frames.map((f) => [String(f.index), f]));
              setFrames(nextKeys.map((k) => map.get(k)).filter((f): f is DecodedGifFrame => Boolean(f)));
            }}
            onToggleExclude={(idx) =>
              setExcludedInspect((prev) => {
                const next = new Set(prev);
                if (next.has(idx)) next.delete(idx);
                else next.add(idx);
                return next;
              })
            }
            onExportSingleFrame={(f) => void handleExportSingleFrame(f)}
            onExportAllZip={() => void handleExportAllFramesZip()}
          />
        ) : (
          <GifComposeFrameList
            orderedAssets={orderedComposeAssets}
            excludedIds={excludedComposeIds}
            onReorderIds={setComposeOrderIds}
            onToggleExclude={(id) =>
              setExcludedComposeIds((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
          />
        )}
      </div>

      {!p.inspectorCollapsed && (
        <GifInspectorSidebar
          subMode={subMode}
          onChangeMode={setSubMode}
          speed={speed}
          onChangeSpeed={setSpeed}
          reverse={reverse}
          onChangeReverse={setReverse}
          stride={stride}
          onChangeStride={setStride}
          fps={fps}
          onChangeFps={setFps}
          targetWidth={targetWidth}
          onChangeTargetWidth={setTargetWidth}
          repeat={repeat}
          onChangeRepeat={setRepeat}
          fitMode={fitMode}
          onChangeFitMode={setFitMode}
          bgColor={bgColor}
          onChangeBgColor={setBgColor}
          maxColors={maxColors}
          onChangeMaxColors={setMaxColors}
          effectiveInspectCount={keptInspectFrames.length}
          activeComposeCount={activeComposeAssets.length}
          busy={busy}
          onReencode={handleReencodeGif}
          onCompose={() => void handleComposeGif()}
        />
      )}
    </div>
  );
};
