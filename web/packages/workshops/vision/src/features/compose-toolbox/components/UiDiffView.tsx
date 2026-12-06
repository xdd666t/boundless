import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Copy,
  Diff,
  Layers,
  Loader2,
  Save,
  SlidersHorizontal,
} from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { EmptyDropState } from '../../../shared/ui';
import { cn, extractErrorMessage } from '../../../shared/utils';
import { computeDualImageDiff } from '../services/diffPlaceholderService';
import type { DualImageDiffResult, UiDiffViewMode } from '../types';

export interface UiDiffViewProps {
  assets: ImageAsset[];
  inspectorCollapsed?: boolean;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onOpenOnlineSearch?: () => void;
  onLoadDemoSample?: () => void;
  onSaveBytes: (bytes: Uint8Array, name: string, ext: string, opts?: { successToast?: string }) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mime: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const VIEW_MODES: ReadonlyArray<{ id: UiDiffViewMode; label: string }> = [
  { id: 'heatmap', label: '热力差异' },
  { id: 'overlay', label: '叠层透视' },
  { id: 'split', label: '卷帘分屏' },
];

function isTextInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

function useSpaceFlashToggle(enabled: boolean): boolean {
  const [holding, setHolding] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setHolding(false);
      return;
    }
    const onDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTextInputTarget(e.target) && (e.target as HTMLInputElement).type !== 'range') return;
      e.preventDefault();
      setHolding(true);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setHolding(false);
    };
    const onBlur = () => setHolding(false);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [enabled]);
  return holding;
}

const DiffStageCanvas: React.FC<{
  assetA: ImageAsset | null;
  assetB: ImageAsset | null;
  viewMode: UiDiffViewMode;
  diffRes: DualImageDiffResult | null;
  overlayOpacity: number;
  spaceHolding: boolean;
  splitPct: number;
  onChangeSplitPct: (v: number) => void;
}> = ({ assetA, assetB, viewMode, diffRes, overlayOpacity, spaceHolding, splitPct, onChangeSplitPct }) => {
  const mediaRef = useRef<HTMLDivElement | null>(null);
  const clipBRef = useRef<HTMLDivElement | null>(null);
  const dividerRef = useRef<HTMLDivElement | null>(null);
  const sliderRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const latestPctRef = useRef(splitPct);
  if (!draggingRef.current) latestPctRef.current = splitPct;
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => dragCleanupRef.current?.(), []);

  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const box = mediaRef.current;
    if (!box) return;
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    dragCleanupRef.current?.();
    const rect = box.getBoundingClientRect();
    const rectLeft = rect.left;
    const rectW = Math.max(1, rect.width);
    let rafId: number | null = null;
    let pendingX = e.clientX;
    draggingRef.current = true;
    const applyClientX = (cx: number) => {
      if (!Number.isFinite(cx)) return;
      const next = Math.max(2, Math.min(98, ((cx - rectLeft) / rectW) * 100));
      latestPctRef.current = next;
      const splitPx = Math.round((next / 100) * rectW);
      if (clipBRef.current) clipBRef.current.style.clipPath = `inset(0 0 0 ${splitPx}px)`;
      if (dividerRef.current) dividerRef.current.style.transform = `translate3d(${splitPx}px, 0, 0)`;
      if (sliderRef.current) sliderRef.current.setAttribute('aria-valuenow', String(Math.round(next)));
    };
    applyClientX(e.clientX);
    const onMove = (ev: PointerEvent) => {
      if (!Number.isFinite(ev.clientX)) return;
      pendingX = ev.clientX;
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => { rafId = null; applyClientX(pendingX); });
    };
    const cleanup = () => {
      if (rafId !== null) { window.cancelAnimationFrame(rafId); rafId = null; applyClientX(pendingX); }
      draggingRef.current = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    const onUp = () => {
      cleanup();
      dragCleanupRef.current = null;
      onChangeSplitPct(latestPctRef.current);
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (!assetA || !assetB) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-ink-muted">
        <Diff className="mb-2 h-7 w-7 text-ink-subtle" />
        <p className="font-semibold text-ink">请至少导入 2 张图片以进行双图 UI 走查对比</p>
      </div>
    );
  }

  if (viewMode === 'heatmap') {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
        {diffRes ? (
          <img
            src={diffRes.heatmapUrl}
            alt="差异热力图"
            className="max-h-full max-w-full rounded-lg border border-line/80 object-contain shadow-soft"
          />
        ) : (
          <div className="text-center text-xs text-ink-muted">
            <Diff className="mx-auto mb-2 h-7 w-7 text-accent-ink/80" />
            <p className="font-semibold text-ink">点击右侧「运行像素差异对比」生成热力图</p>
            <p className="mt-1 text-2xs text-ink-subtle">或直接切换上方「叠层透视 / 卷帘分屏」即时肉眼走查</p>
          </div>
        )}
      </div>
    );
  }

  const maxW = Math.max(assetA.width || 1, assetB.width || 1);
  const maxH = Math.max(assetA.height || 1, assetB.height || 1);
  const effOpacity = spaceHolding ? (overlayOpacity >= 50 ? 0 : 100) : overlayOpacity;

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
      <div
        ref={mediaRef}
        style={{ aspectRatio: `${maxW} / ${maxH}` }}
        className="relative max-h-full max-w-full overflow-hidden rounded-lg border border-line/80 shadow-soft"
      >
        <img
          src={assetA.originalUrl}
          alt={`基准图 A: ${assetA.name}`}
          draggable={false}
          className="block h-full w-full object-contain object-left-top select-none"
        />

        {viewMode === 'overlay' ? (
          <>
            <img
              src={assetB.originalUrl}
              alt={`对比图 B: ${assetB.name}`}
              draggable={false}
              style={{ opacity: effOpacity / 100 }}
              className="pointer-events-none absolute inset-0 h-full w-full object-contain object-left-top select-none"
            />
            <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-full bg-slate-950/75 px-2.5 py-0.5 font-mono text-3xs font-semibold text-white">
              {spaceHolding ? (effOpacity === 0 ? '闪切：纯 A 图' : '闪切：纯 B 图') : `B 透明度 ${effOpacity}% · 按住 Space 闪切`}
            </span>
          </>
        ) : (
          <>
            <div
              ref={clipBRef}
              style={{ clipPath: `inset(0 0 0 ${latestPctRef.current}%)` }}
              className="pointer-events-none absolute inset-0"
            >
              <img
                src={assetB.originalUrl}
                alt={`对比图 B: ${assetB.name}`}
                draggable={false}
                className="h-full w-full object-contain object-left-top select-none"
              />
            </div>
            <span className="pointer-events-none absolute left-2.5 top-2.5 rounded bg-slate-950/75 px-1.5 py-0.5 font-mono text-3xs font-semibold text-white">
              A · 基准
            </span>
            <span className="pointer-events-none absolute right-2.5 top-2.5 rounded bg-slate-950/75 px-1.5 py-0.5 font-mono text-3xs font-semibold text-white">
              B · 对比
            </span>
            <div
              ref={dividerRef}
              style={{ transform: `translate3d(${latestPctRef.current}%, 0, 0)` }}
              className="pointer-events-none absolute inset-0 z-10"
            >
              <div
                ref={sliderRef}
                role="slider"
                tabIndex={0}
                aria-label="卷帘对比滑杆"
                aria-valuemin={2}
                aria-valuemax={98}
                aria-valuenow={Math.round(splitPct)}
                onPointerDown={handleSplitPointerDown}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft') { e.preventDefault(); onChangeSplitPct(Math.max(2, splitPct - 2)); }
                  if (e.key === 'ArrowRight') { e.preventDefault(); onChangeSplitPct(Math.min(98, splitPct + 2)); }
                }}
                className="pointer-events-auto absolute inset-y-0 left-0 w-6 -translate-x-1/2 touch-none cursor-ew-resize"
              >
                <div className="mx-auto h-full w-[2px] bg-white shadow-[0_0_6px_rgba(0,0,0,0.6)]" />
                <div className="absolute left-1/2 top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/80 bg-slate-950/80 text-white shadow-soft">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export const UiDiffView: React.FC<UiDiffViewProps> = (p) => {
  const [assetAId, setAssetAId] = useState<string>(p.assets[0]?.id ?? '');
  const [assetBId, setAssetBId] = useState<string>(p.assets[1]?.id ?? p.assets[0]?.id ?? '');
  const [viewMode, setViewMode] = useState<UiDiffViewMode>('heatmap');
  const [threshold, setThreshold] = useState(0.1);
  const [overlayOpacity, setOverlayOpacity] = useState(50);
  const [splitPct, setSplitPct] = useState(50);
  const [diffBusy, setDiffBusy] = useState(false);
  const [diffRes, setDiffRes] = useState<DualImageDiffResult | null>(null);
  const heatmapUrlRef = useRef<string | null>(null);

  const spaceHolding = useSpaceFlashToggle(viewMode === 'overlay');

  useEffect(() => {
    return () => {
      if (heatmapUrlRef.current?.startsWith('blob:')) URL.revokeObjectURL(heatmapUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!p.assets.some((a) => a.id === assetAId)) setAssetAId(p.assets[0]?.id ?? '');
    if (!p.assets.some((a) => a.id === assetBId)) {
      setAssetBId(p.assets[1]?.id ?? p.assets[0]?.id ?? '');
    }
  }, [p.assets, assetAId, assetBId]);

  const assetA = p.assets.find((a) => a.id === assetAId) ?? null;
  const assetB = p.assets.find((a) => a.id === assetBId) ?? null;
  const isSameAsset = Boolean(assetA && assetB && assetA.id === assetB.id);
  const cannotCompare = p.assets.length < 2 || !assetA || !assetB || isSameAsset;
  const sizeMismatch = Boolean(
    assetA && assetB && (assetA.width !== assetB.width || assetA.height !== assetB.height)
  );

  const handleRunDiff = async () => {
    if (cannotCompare || diffBusy || !assetA || !assetB) return;
    setDiffBusy(true);
    try {
      const res = await computeDualImageDiff(assetA, assetB, threshold);
      if (heatmapUrlRef.current?.startsWith('blob:')) URL.revokeObjectURL(heatmapUrlRef.current);
      heatmapUrlRef.current = res.heatmapUrl;
      setDiffRes(res);
      setViewMode('heatmap');
      p.onPushToast(
        `差异对比完成：差异像素 ${res.diffPixels.toLocaleString()} (${(res.diffRatio * 100).toFixed(2)}%)`,
        'success'
      );
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '像素对比失败'), 'error');
    } finally {
      setDiffBusy(false);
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
      {/* Main walk-through stage */}
      <div className="upm-checkerboard flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line/75 bg-surface/95 px-3 py-2">
          <div className="inline-flex rounded-lg bg-surface-muted/85 p-0.5">
            {VIEW_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className={cn(
                  'whitespace-nowrap rounded-md px-2.5 py-1 text-2xs font-medium transition',
                  viewMode === m.id ? 'bg-surface font-semibold text-accent-ink shadow-soft' : 'text-ink-muted hover:text-ink'
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          {viewMode === 'overlay' && (
            <label className="flex items-center gap-2 text-2xs text-ink-muted">
              <Layers className="h-3.5 w-3.5 text-accent-ink" />
              <span>透视透明度</span>
              <input
                type="range"
                min={0}
                max={100}
                value={overlayOpacity}
                onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                className="h-1.5 w-28 accent-accent"
              />
              <span className="w-8 font-mono text-ink tabular-nums">{overlayOpacity}%</span>
            </label>
          )}

          {diffRes && viewMode === 'heatmap' && (
            <span className="font-mono text-2xs font-semibold text-danger tabular-nums">
              差异 {diffRes.diffPixels.toLocaleString()} px ({(diffRes.diffRatio * 100).toFixed(2)}%) · {diffRes.width}×{diffRes.height}
            </span>
          )}
        </div>

        {sizeMismatch && assetA && assetB && (
          <div
            data-testid="diff-size-mismatch-banner"
            className="flex shrink-0 items-center gap-1.5 border-b border-warning/35 bg-warning/15 px-3 py-1.5 text-2xs font-medium text-warning"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              尺寸差异：A ({assetA.width}×{assetA.height}) vs B ({assetB.width}×{assetB.height})，已左上对齐扩展对比
            </span>
          </div>
        )}

        <DiffStageCanvas
          assetA={assetA}
          assetB={assetB}
          viewMode={viewMode}
          diffRes={diffRes}
          overlayOpacity={overlayOpacity}
          spaceHolding={spaceHolding}
          splitPct={splitPct}
          onChangeSplitPct={setSplitPct}
        />
      </div>

      {/* Right inspector */}
      {!p.inspectorCollapsed && (
      <aside className="flex w-[236px] min-[960px]:w-[264px] shrink-0 flex-col overflow-hidden border-l border-line/80 bg-sidebar/45">
        <div className="nm-scroll-stable min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <div className="space-y-2 rounded-xl border border-line bg-surface/80 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-2xs font-bold text-ink">对比图选择</span>
              <button
                type="button"
                disabled={p.assets.length < 2}
                onClick={() => {
                  const prevA = assetAId;
                  setAssetAId(assetBId);
                  setAssetBId(prevA);
                }}
                title="互换基准图 A 与对比图 B"
                className="upm-btn-secondary px-2 py-0.5 text-3xs"
              >
                <ArrowLeftRight className="h-3 w-3" />
                互换
              </button>
            </div>
            <label className="block space-y-1 text-3xs text-ink-muted">
              <span>基准图 A</span>
              <select aria-label="基准图 A" value={assetAId} onChange={(e) => setAssetAId(e.target.value)} className="w-full rounded-lg border border-line bg-canvas px-2 py-1.5 text-2xs text-ink outline-none focus:border-accent">
                {p.assets.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.width}×{a.height})</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-3xs text-ink-muted">
              <span>对比图 B</span>
              <select aria-label="对比图 B" value={assetBId} onChange={(e) => setAssetBId(e.target.value)} className="w-full rounded-lg border border-line bg-canvas px-2 py-1.5 text-2xs text-ink outline-none focus:border-accent">
                {p.assets.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.width}×{a.height})</option>)}
              </select>
            </label>
            {cannotCompare && (
              <div data-testid="diff-guard-tip" className="rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-3xs font-medium text-warning">
                {p.assets.length < 2 ? '请至少导入 2 张图片后再执行对比' : '基准图 A 与对比图 B 相同，请选择两张不同图片'}
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-surface/80 p-2.5">
            <label className="block space-y-1 text-3xs text-ink-muted">
              <div className="flex justify-between"><span>色差敏感度阈值</span><span className="font-mono text-ink">{threshold.toFixed(2)}</span></div>
              <input type="range" min={0} max={0.6} step={0.02} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="h-1.5 w-full accent-accent" />
            </label>
            <p className="text-3xs text-ink-subtle">数值越小越敏感，0.10 适合日常 UI 像素级走查。</p>
          </div>
        </div>

        <div className="shrink-0 space-y-1.5 border-t border-line/80 bg-sidebar/95 p-3">
          <button type="button" disabled={cannotCompare || diffBusy} onClick={() => void handleRunDiff()} className="upm-btn-primary w-full py-1.5 text-xs">
            {diffBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Diff className="h-3.5 w-3.5" />}
            运行像素差异对比
          </button>
          {diffRes && (
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => void p.onCopyBytes(diffRes.heatmapBytes, 'image/png')} className="upm-btn-secondary py-1 text-3xs">
                <Copy className="h-3 w-3" />
                复制热力图
              </button>
              <button type="button" onClick={() => void p.onSaveBytes(diffRes.heatmapBytes, 'ui_diff_heatmap.png', 'png')} className="upm-btn-secondary py-1 text-3xs">
                <Save className="h-3 w-3" />
                另存热力图
              </button>
            </div>
          )}
        </div>
      </aside>
      )}
    </div>
  );
};
