import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  Plus,
  ScanSearch,
  Scissors,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { TOOL_IDS, TOOL_META_MAP, type ToolId } from '../../../business';
import type { OnlineImageBinaryResult, PlatformBridge } from '../../../shared/platform';
import { MoteAnchoredSurface, MoteLightbox, useRetainedValue } from '@boundless/workshop-sdk';
import { OVERLAY_Z } from '../../../shared/ui';
import { cn, formatBytes } from '../../../shared/utils';
import { inspectImageBytesAlpha } from '../services/alphaInspector';
import {
  PROVIDER_LABEL_MAP,
  type AlphaInspectionResult,
  type OnlineImageItem,
} from '../types';

type BackdropMode = 'checker' | 'light' | 'dark';

export function resolveDefaultLightboxBackdrop(item: OnlineImageItem | null): BackdropMode {
  if (!item) return 'dark';
  const fmt = (item.format || '').toLowerCase();
  if (item.isTransparentHint || fmt === 'png' || fmt === 'svg' || fmt === 'webp') {
    return 'checker';
  }
  return 'dark';
}

export interface ImageLightboxModalProps {
  items: readonly OnlineImageItem[];
  activeIndex: number;
  bridge: PlatformBridge;
  enqueuedMap: Readonly<Record<string, string>>;
  orderedToolIds?: readonly ToolId[];
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
  onResolvedOriginal?: (itemId: string, bin: OnlineImageBinaryResult) => void;
  onEnqueue: (item: OnlineImageItem, preloaded?: OnlineImageBinaryResult | null) => void;
  onCopy: (item: OnlineImageItem, preloaded?: OnlineImageBinaryResult | null) => void;
  onSave: (item: OnlineImageItem, preloaded?: OnlineImageBinaryResult | null) => void;
  onSearchSimilar?: (item: OnlineImageItem, preloaded?: OnlineImageBinaryResult | null) => void;
  onSendToTool: (
    item: OnlineImageItem,
    toolId: ToolId,
    subTab?: string,
    preloaded?: OnlineImageBinaryResult | null
  ) => void;
}

function createBinaryObjectUrl(res: OnlineImageBinaryResult): string | null {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const copy = new Uint8Array(res.bytes.byteLength);
  copy.set(res.bytes);
  return URL.createObjectURL(new Blob([copy.buffer], { type: res.mimeType }));
}

function useLightboxAssetLoader(
  item: OnlineImageItem | null,
  bridge: PlatformBridge,
  onResolvedOriginal?: (itemId: string, bin: OnlineImageBinaryResult) => void
) {
  const [binary, setBinary] = useState<OnlineImageBinaryResult | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loadingOrig, setLoadingOrig] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [alphaResult, setAlphaResult] = useState<AlphaInspectionResult | null>(null);
  const resolvedCbRef = useRef(onResolvedOriginal);
  resolvedCbRef.current = onResolvedOriginal;

  useEffect(() => {
    if (!item) return;
    let alive = true;
    let createdUrl: string | null = null;
    setBinary(null); setObjectUrl(null); setLoadError(null); setAlphaResult(null); setLoadingOrig(true);

    void bridge
      .fetchOnlineImageBinary({ assetToken: item.assetToken })
      .then(async (res) => {
        if (!alive) return;
        createdUrl = createBinaryObjectUrl(res);
        setBinary(res); setObjectUrl(createdUrl); setLoadingOrig(false);
        if (!res.degradedToThumb && res.size > 0) resolvedCbRef.current?.(item.id, res);
        try {
          const inspection = await inspectImageBytesAlpha(res.bytes, res.mimeType);
          if (alive) setAlphaResult(inspection);
        } catch { /* non-fatal */ }
      })
      .catch((err) => {
        if (!alive) return;
        setLoadingOrig(false);
        setLoadError(err instanceof Error ? err.message : '原图拉取失败');
      });

    return () => {
      alive = false;
      if (createdUrl && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(createdUrl);
    };
  }, [item?.id, item?.assetToken, bridge]);

  return { binary, objectUrl, loadingOrig, loadError, alphaResult };
}

const AlphaBadgeAndRescue: React.FC<{
  alpha: AlphaInspectionResult | null;
  degraded: boolean;
  onTrimWhiteBg: () => void;
  onCropFakeChecker: () => void;
}> = ({ alpha, degraded, onTrimWhiteBg, onCropFakeChecker }) => (
  <div className="flex flex-wrap items-center gap-1.5">
    {degraded && (
      <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-2 py-0.5 text-2xs font-semibold text-amber-300">
        <AlertTriangle className="h-3 w-3 shrink-0" />
        已降级预览图
      </span>
    )}
    {alpha?.verdict === 'true-alpha' && (
      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-0.5 text-2xs font-semibold text-emerald-300">
        <Check className="h-3 w-3 shrink-0" />
        真透明通道 ({alpha.transparentPercent}%)
      </span>
    )}
    {alpha?.verdict === 'solid-white-bg' && (
      <>
        <span className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 text-2xs font-medium text-slate-200">
          纯白背景图
        </span>
        <button
          type="button"
          onClick={onTrimWhiteBg}
          className="inline-flex items-center gap-1 rounded-md bg-accent px-2 py-0.5 text-2xs font-semibold text-accent-contrast transition hover:bg-accent-hover"
        >
          <Sparkles className="h-3 w-3 shrink-0" />
          去智能裁白边 →
        </button>
      </>
    )}
    {alpha?.verdict === 'fake-checkerboard' && (
      <>
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-2 py-0.5 text-2xs font-semibold text-amber-300">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          疑似伪透明棋盘图
        </span>
        <button
          type="button"
          onClick={onCropFakeChecker}
          className="inline-flex items-center gap-1 rounded-md bg-amber-500/90 px-2 py-0.5 text-2xs font-semibold text-slate-950 transition hover:bg-amber-400"
        >
          <Scissors className="h-3 w-3 shrink-0" />
          进裁剪裁切 →
        </button>
      </>
    )}
  </div>
);

const LightboxFooterBar: React.FC<{
  item: OnlineImageItem;
  binary: OnlineImageBinaryResult | null;
  loadingOrig: boolean;
  loadError: string | null;
  alphaResult: AlphaInspectionResult | null;
  isEnqueued: boolean;
  toolMenuOpen: boolean;
  toolBtnRef: React.RefObject<HTMLButtonElement | null>;
  onToggleToolMenu: () => void;
  onCopy: () => void;
  onSave: () => void;
  onEnqueue: () => void;
  onSearchSimilar?: () => void;
  onTrimWhiteBg: () => void;
  onCropFakeChecker: () => void;
}> = (f) => {
  const { item, binary, loadingOrig, loadError } = f;
  const degraded = Boolean(binary?.degradedToThumb);
  const displayW = !degraded && binary?.width ? binary.width : item.width || binary?.width || 0;
  const displayH = !degraded && binary?.height ? binary.height : item.height || binary?.height || 0;
  const origSize = !degraded ? binary?.size || item.fileSize || 0 : 0;
  const displayFmt = ((!degraded ? binary?.ext : '') || item.format || binary?.ext || 'IMG').toUpperCase();

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-slate-900/95 px-4 py-2.5">
      <div className="flex min-w-0 flex-col gap-1">
        <div
          data-testid="lightbox-original-meta"
          className="flex flex-wrap items-center gap-2 font-mono text-2xs text-slate-300 tabular-nums"
        >
          <span>
            {displayW > 0 && displayH > 0 ? `原图 ${displayW}×${displayH}` : '原图尺寸加载中'}
          </span>
          {degraded && binary ? (
            <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
              <span>·</span>
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span>预览图 {formatBytes(binary.size)}（原图受限）</span>
            </span>
          ) : origSize > 0 ? (
            <span className="font-semibold text-emerald-300">
              · 原图体积 {formatBytes(origSize)}
            </span>
          ) : loadingOrig ? (
            <span className="text-sky-300">· 正在获取原图与体积…</span>
          ) : null}
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-3xs font-semibold text-white">
            {displayFmt}
          </span>
          <span
            title="检索图片版权归原站点或原作者所有，商用请核实授权"
            className="text-slate-400"
          >
            来源：{PROVIDER_LABEL_MAP[item.provider]}
            {item.license ? ` · ${item.license}` : ' · 版权归原站所有'}
          </span>
          {loadError && <span className="text-rose-300">({loadError})</span>}
        </div>

        <AlphaBadgeAndRescue
          alpha={f.alphaResult}
          degraded={degraded}
          onTrimWhiteBg={f.onTrimWhiteBg}
          onCropFakeChecker={f.onCropFakeChecker}
        />
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {f.onSearchSimilar && (
          <button
            type="button"
            onClick={f.onSearchSimilar}
            title="以当前图片查找高清原图与相似图"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 text-xs font-medium text-white transition hover:bg-white/20"
          >
            <ScanSearch className="h-3.5 w-3.5 text-sky-300" />
            搜相似
          </button>
        )}
        <button
          type="button"
          onClick={f.onCopy}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 text-xs font-medium text-white transition hover:bg-white/20"
        >
          <Copy className="h-3.5 w-3.5" />
          复制原图
        </button>
        <button
          type="button"
          onClick={f.onSave}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 text-xs font-medium text-white transition hover:bg-white/20"
        >
          <Download className="h-3.5 w-3.5" />
          另存原图
        </button>
        <button
          type="button"
          onClick={f.onEnqueue}
          className={cn(
            'inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold transition',
            f.isEnqueued
              ? 'bg-emerald-600 text-white hover:bg-emerald-500'
              : 'border border-white/20 bg-white/15 text-white hover:bg-white/25'
          )}
        >
          {f.isEnqueued ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          {f.isEnqueued ? '已加入队列' : '加入队列'}
        </button>
        <button
          ref={f.toolBtnRef}
          type="button"
          onClick={f.onToggleToolMenu}
          aria-expanded={f.toolMenuOpen}
          className="upm-btn-primary h-8 px-3 text-xs"
        >
          <Zap className="h-3.5 w-3.5" />
          送入工坊
          <ChevronDown className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
};

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = (p) => {
  const open = p.activeIndex >= 0 && p.activeIndex < p.items.length;
  const rawItem = open ? p.items[p.activeIndex] : null;
  const item = useRetainedValue(rawItem, open);
  const displayIndex = useRetainedValue(p.activeIndex, open);
  const [backdrop, setBackdrop] = useState<BackdropMode>(() => resolveDefaultLightboxBackdrop(item));
  const [toolMenuOpen, setToolMenuOpen] = useState(false);
  const toolBtnRef = useRef<HTMLButtonElement | null>(null);
  const { binary, objectUrl, loadingOrig, loadError, alphaResult } = useLightboxAssetLoader(
    item,
    p.bridge,
    p.onResolvedOriginal
  );

  useEffect(() => {
    if (!open) setToolMenuOpen(false);
  }, [open]);

  useEffect(() => {
    setBackdrop(resolveDefaultLightboxBackdrop(item));
  }, [item?.id, item?.format, item?.isTransparentHint]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (p.activeIndex > 0) p.onChangeIndex(p.activeIndex - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (p.activeIndex < p.items.length - 1) p.onChangeIndex(p.activeIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, p.activeIndex, p.items.length, p.onChangeIndex]);

  if (!item) return null;

  const isEnqueued = Boolean(p.enqueuedMap[item.id]);

  return (
    <MoteLightbox open={open} onClose={p.onClose} ariaLabel="高清图片预览与透明底预览" overlayClassName="p-4">
      <div
        data-testid="online-lightbox-dialog"
        className="flex h-full max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-slate-950/95 text-white shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 whitespace-nowrap rounded bg-white/10 px-1.5 py-0.5 font-mono text-3xs text-slate-200 tabular-nums">
              {displayIndex + 1} / {p.items.length}
            </span>
            <h3 className="truncate text-xs font-semibold text-white">
              {item.title || `${PROVIDER_LABEL_MAP[item.provider]} 素材`}
            </h3>
            {loadingOrig && (
              <span className="inline-flex shrink-0 items-center gap-1 text-3xs text-sky-300">
                <Loader2 className="h-3 w-3 animate-spin" />
                正在获取原图与体积…
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-2 py-1" title="切换预览画布底色">
              {(
                [
                  { id: 'checker' as const, label: '棋盘格底色', cls: 'upm-checker-dot border-white/75' },
                  { id: 'light' as const, label: '浅灰底色', cls: 'bg-slate-200 border-white/70' },
                  { id: 'dark' as const, label: '深黑底色', cls: 'bg-slate-950 border-white/45' },
                ] as const
              ).map((dot) => (
                <button
                  key={dot.id}
                  type="button"
                  aria-label={dot.label}
                  onClick={() => setBackdrop(dot.id)}
                  className={cn(
                    'h-3.5 w-3.5 rounded-full border transition',
                    dot.cls,
                    backdrop === dot.id && 'scale-110 ring-2 ring-accent'
                  )}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={p.onClose}
              aria-label="关闭预览"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Center stage */}
        <div
          data-testid="lightbox-preview-stage"
          data-backdrop={backdrop}
          className={cn(
            'relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-5',
            backdrop === 'checker'
              ? 'upm-checkerboard'
              : backdrop === 'light'
                ? 'bg-slate-200'
                : 'bg-slate-950'
          )}
        >
          <button
            type="button"
            disabled={p.activeIndex <= 0}
            onClick={() => p.onChangeIndex(p.activeIndex - 1)}
            aria-label="上一张"
            className="absolute left-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/65 text-white transition hover:bg-slate-900 disabled:opacity-25"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <img
            src={objectUrl || item.thumbUrl}
            alt={item.title || '预览图'}
            referrerPolicy="no-referrer"
            className="max-h-full max-w-full rounded object-contain shadow-modal"
          />

          <button
            type="button"
            disabled={p.activeIndex >= p.items.length - 1}
            onClick={() => p.onChangeIndex(p.activeIndex + 1)}
            aria-label="下一张"
            className="absolute right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/65 text-white transition hover:bg-slate-900 disabled:opacity-25"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        <LightboxFooterBar
          item={item}
          binary={binary}
          loadingOrig={loadingOrig}
          loadError={loadError}
          alphaResult={alphaResult}
          isEnqueued={isEnqueued}
          toolMenuOpen={toolMenuOpen}
          toolBtnRef={toolBtnRef}
          onToggleToolMenu={() => setToolMenuOpen((v) => !v)}
          onCopy={() => p.onCopy(item, binary)}
          onSave={() => p.onSave(item, binary)}
          onEnqueue={() => p.onEnqueue(item, binary)}
          onSearchSimilar={
            p.onSearchSimilar
              ? () => {
                  p.onClose();
                  p.onSearchSimilar?.(item, binary);
                }
              : undefined
          }
          onTrimWhiteBg={() => {
            p.onClose();
            p.onSendToTool(item, 'crop', 'trim', binary);
          }}
          onCropFakeChecker={() => {
            p.onClose();
            p.onSendToTool(item, 'crop', 'crop', binary);
          }}
        />
      </div>

      <MoteAnchoredSurface
        open={toolMenuOpen}
        anchor={toolBtnRef.current}
        ignoreOutsideRefs={[toolBtnRef]}
        onClose={() => setToolMenuOpen(false)}
        side="top"
        align="end"
        sideOffset={6}
        role="menu"
        ariaLabel="选择目标工坊"
        className={cn(OVERLAY_Z.lightboxPopover, 'w-[124px] rounded-xl border border-line bg-surface p-1 shadow-popover')}
      >
        {(p.orderedToolIds && p.orderedToolIds.length > 0 ? p.orderedToolIds : TOOL_IDS).map(
          (toolId) => (
            <button
              key={toolId}
              type="button"
              role="menuitem"
              onClick={() => {
                setToolMenuOpen(false);
                p.onClose();
                p.onSendToTool(item, toolId, undefined, binary);
              }}
              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs text-ink transition hover:bg-surface-hover"
            >
              <span className="truncate">{TOOL_META_MAP[toolId].label}</span>
            </button>
          )
        )}
      </MoteAnchoredSurface>
    </MoteLightbox>
  );
};
