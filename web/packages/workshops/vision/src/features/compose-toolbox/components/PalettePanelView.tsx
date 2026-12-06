import React, { useEffect, useRef, useState } from 'react';
import { Copy, FolderPlus, Loader2, Palette, Save, Sparkles } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { EmptyDropState } from '../../../shared/ui';
import { cn, extractErrorMessage, formatBytes } from '../../../shared/utils';
import { decodeImageToImageData } from '../../../shared/wasm';
import { generatePaletteCardPng } from '../services/paletteCardService';
import {
  buildPaletteCssVariables,
  buildPaletteTailwindSnippet,
  extractDominantPalette,
} from '../services/paletteQrService';
import type { PaletteColorItem, PaletteCopyFormat } from '../types';

export interface PalettePanelViewProps {
  activeAsset: ImageAsset | null;
  inspectorCollapsed?: boolean;
  initialCopyFmt?: PaletteCopyFormat;
  onRememberCopyFmt?: (fmt: PaletteCopyFormat) => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onOpenOnlineSearch?: () => void;
  onLoadDemoSample?: () => void;
  onImportGeneratedBytes: (bytes: Uint8Array, name: string, mime: string) => Promise<ImageAsset | null>;
  onSaveBytes: (bytes: Uint8Array, name: string, ext: string, opts?: { successToast?: string }) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mime: string) => Promise<void>;
  onCopyText: (text: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const FORMAT_TABS: ReadonlyArray<{ id: PaletteCopyFormat; label: string }> = [
  { id: 'hex', label: 'HEX' },
  { id: 'rgb', label: 'RGB' },
  { id: 'hsl', label: 'HSL' },
];

function getFormattedColor(color: PaletteColorItem, fmt: PaletteCopyFormat): string {
  if (fmt === 'rgb') return color.rgb;
  if (fmt === 'hsl') return color.hsl;
  return color.hex.toUpperCase();
}

export const PalettePanelView: React.FC<PalettePanelViewProps> = (p) => {
  const [colors, setColors] = useState<PaletteColorItem[]>([]);
  const [copyFmt, setCopyFmt] = useState<PaletteCopyFormat>(p.initialCopyFmt ?? 'hex');
  const fmtTouchedRef = useRef(false);
  const [cardBusy, setCardBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [cardResult, setCardResult] = useState<{
    bytes: Uint8Array;
    blobUrl: string;
    width: number;
    height: number;
  } | null>(null);
  const cardUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!fmtTouchedRef.current && p.initialCopyFmt) setCopyFmt(p.initialCopyFmt);
  }, [p.initialCopyFmt]);

  const handleChangeCopyFmt = (next: PaletteCopyFormat) => {
    fmtTouchedRef.current = true;
    setCopyFmt(next);
    p.onRememberCopyFmt?.(next);
  };

  useEffect(() => {
    return () => {
      if (cardUrlRef.current?.startsWith('blob:')) URL.revokeObjectURL(cardUrlRef.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setColors([]);
    if (cardUrlRef.current?.startsWith('blob:')) {
      URL.revokeObjectURL(cardUrlRef.current);
      cardUrlRef.current = null;
    }
    setCardResult(null);
    if (!p.activeAsset) return;
    void decodeImageToImageData(
      p.activeAsset.originalBytes,
      p.activeAsset.format,
      p.activeAsset.mimeType
    )
      .then((dec) => {
        if (!cancelled) setColors(extractDominantPalette(dec.imageData, 8));
      })
      .catch(() => {
        if (!cancelled) setColors([]);
      });
    return () => {
      cancelled = true;
    };
  }, [p.activeAsset?.id, p.activeAsset?.originalBytes]);

  const copyWithToast = (val: string, label: string) =>
    void p.onCopyText(val).then(() => p.onPushToast(`已复制 ${label}`, 'info'));

  const handleBuildCard = async () => {
    if (!p.activeAsset || colors.length === 0 || cardBusy) return;
    setCardBusy(true);
    try {
      const res = await generatePaletteCardPng(p.activeAsset, colors);
      if (cardUrlRef.current?.startsWith('blob:')) URL.revokeObjectURL(cardUrlRef.current);
      cardUrlRef.current = res.blobUrl;
      setCardResult(res);
      p.onPushToast(`色卡图已生成：${res.width}×${res.height}（${formatBytes(res.bytes.byteLength)}）`, 'success');
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '生成色卡图失败'), 'error');
    } finally {
      setCardBusy(false);
    }
  };

  const handleEnqueueCard = async () => {
    if (!cardResult || importing) return;
    setImporting(true);
    try {
      const added = await p.onImportGeneratedBytes(
        cardResult.bytes,
        `palette_card_${Date.now()}.png`,
        'image/png'
      );
      if (added) p.onPushToast('色卡图已加入处理队列', 'success');
    } catch (err) {
      p.onPushToast(extractErrorMessage(err, '色卡图入队失败'), 'error');
    } finally {
      setImporting(false);
    }
  };

  if (!p.activeAsset) {
    return (
      <EmptyDropState
        onImportFiles={p.onImportFiles}
        onPasteClipboard={p.onPasteClipboard}
        onOpenOnlineSearch={p.onOpenOnlineSearch}
        onLoadDemoSample={p.onLoadDemoSample}
      />
    );
  }

  const totalPct = colors.reduce((acc, c) => acc + Math.max(0.1, c.percent), 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 md:flex-row">
      {/* Left stage: source / generated color card preview + proportion strip */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-hidden">
        <div className="upm-checkerboard flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl border border-line/80 p-3">
          <img
            src={cardResult?.blobUrl || p.activeAsset.originalUrl}
            alt={cardResult ? '配色色卡图预览' : p.activeAsset.name}
            className="max-h-full max-w-full rounded-lg object-contain shadow-soft"
          />
        </div>

        {colors.length > 0 && (
          <div className="shrink-0 space-y-1.5 rounded-xl border border-line bg-surface/80 p-2.5">
            <div className="flex items-center justify-between text-3xs text-ink-muted">
              <span className="font-semibold text-ink">整图主色占比色带</span>
              <span>点击下方任意色卡即可快速复制</span>
            </div>
            <div
              data-testid="palette-proportion-strip"
              className="flex h-3.5 w-full overflow-hidden rounded-full border border-line/80"
            >
              {colors.map((c, idx) => (
                <button
                  key={`${c.hex}-strip-${idx}`}
                  type="button"
                  title={`${c.hex.toUpperCase()} (${c.percent}%) · 点击复制`}
                  onClick={() => copyWithToast(getFormattedColor(c, copyFmt), getFormattedColor(c, copyFmt))}
                  style={{
                    width: `${(Math.max(0.1, c.percent) / totalPct) * 100}%`,
                    backgroundColor: c.hex,
                  }}
                  className="h-full transition-opacity hover:opacity-85"
                />
              ))}
            </div>
          </div>
        )}

        {cardResult && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/35 bg-accent-soft/35 px-3 py-2 text-2xs">
            <span className="font-mono text-ink tabular-nums">
              色卡图 {cardResult.width}×{cardResult.height} · {formatBytes(cardResult.bytes.byteLength)}
            </span>
            <div className="flex items-center gap-1.5">
              <button type="button" disabled={importing} onClick={() => void handleEnqueueCard()} className="upm-btn-secondary px-2 py-0.5 text-3xs">
                {importing ? <Loader2 className="h-3 w-3 animate-spin" /> : <FolderPlus className="h-3 w-3" />}
                入队
              </button>
              <button type="button" onClick={() => void p.onCopyBytes(cardResult.bytes, 'image/png')} className="upm-btn-secondary px-2 py-0.5 text-3xs">
                <Copy className="h-3 w-3" />
                复制
              </button>
              <button type="button" onClick={() => void p.onSaveBytes(cardResult.bytes, 'palette_card.png', 'png')} className="upm-btn-primary px-2 py-0.5 text-3xs">
                <Save className="h-3 w-3" />
                另存
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Right panel: unified format switcher + click-to-copy color rows */}
      {!p.inspectorCollapsed && (
      <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-surface/80 md:w-[244px] lg:w-[264px]">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-line/80 px-3 py-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
            <Palette className="h-4 w-4 text-accent-ink" />
            8 阶主色调板
          </div>
          <div className="inline-flex rounded-lg bg-surface-muted/85 p-0.5">
            {FORMAT_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleChangeCopyFmt(t.id)}
                className={cn(
                  'rounded-md px-2 py-0.5 font-mono text-3xs font-medium transition',
                  copyFmt === t.id ? 'bg-surface font-semibold text-accent-ink shadow-soft' : 'text-ink-muted hover:text-ink'
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="nm-scroll-stable min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
          {colors.map((c, idx) => {
            const copyVal = getFormattedColor(c, copyFmt);
            return (
              <button
                key={`${c.hex}-${idx}`}
                type="button"
                onClick={() => copyWithToast(copyVal, copyVal)}
                className="group flex w-full items-center gap-2.5 rounded-lg border border-line/75 bg-canvas/80 px-2.5 py-1.5 text-left text-2xs transition hover:border-accent hover:bg-accent-soft/30"
              >
                <span style={{ backgroundColor: c.hex }} className="h-7 w-7 shrink-0 rounded-md border border-line/80 shadow-sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-mono font-bold text-ink">{copyVal}</span>
                    <span className="shrink-0 font-mono text-3xs text-ink-subtle tabular-nums">{c.percent}%</span>
                  </div>
                  <div className="truncate font-mono text-3xs text-ink-muted">
                    {copyFmt === 'hex' ? c.rgb : c.hex.toUpperCase()}
                  </div>
                </div>
                <Copy className="h-3.5 w-3.5 shrink-0 text-ink-subtle opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100" />
              </button>
            );
          })}
        </div>

        <div className="shrink-0 space-y-1.5 border-t border-line/80 bg-sidebar/60 p-2.5">
          <button
            type="button"
            disabled={colors.length === 0 || cardBusy}
            onClick={() => void handleBuildCard()}
            className="upm-btn-primary w-full py-1.5 text-xs"
          >
            {cardBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            生成色卡图 PNG
          </button>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" disabled={colors.length === 0} onClick={() => copyWithToast(buildPaletteCssVariables(colors), 'CSS 变量')} className="upm-btn-secondary py-1 text-3xs">
              复制 CSS 变量
            </button>
            <button type="button" disabled={colors.length === 0} onClick={() => copyWithToast(buildPaletteTailwindSnippet(colors), 'Tailwind 色表')} className="upm-btn-secondary py-1 text-3xs">
              复制 Tailwind
            </button>
          </div>
        </div>
      </aside>
      )}
    </div>
  );
};
