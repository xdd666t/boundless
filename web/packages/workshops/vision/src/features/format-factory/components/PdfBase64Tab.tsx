import React, { useMemo, useState } from 'react';
import { Code2, Copy, FileDown, FileText, GripVertical, Loader2, Sparkles } from 'lucide-react';
import type { ImageAsset } from '../../../business';
import { EmptyDropState } from '../../../shared/ui';
import { cn, formatBytes, useDragReorder } from '../../../shared/utils';
import {
  buildBase64Snippets,
  buildPdfFromAssets,
  type Base64Snippets,
} from '../services/pdfAndBase64Service';
import { DEFAULT_PDF_OPTIONS, type PdfBuildOptions, type PdfPagePreset } from '../types';

export interface PdfBase64TabProps {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onOpenOnlineSearch?: () => void;
  onLoadDemoSample?: () => void;
  onGoCompress?: () => void;
  onReorderAssets: (draggedId: string, targetId: string, position: 'before' | 'after') => void;
  onSaveBytes: (
    bytes: Uint8Array,
    fileName: string,
    ext: string,
    opts?: { successToast?: string }
  ) => Promise<boolean>;
  onCopyText: (text: string) => Promise<void>;
  onImportDataUrl: (dataUrl: string, fileName?: string) => Promise<ImageAsset | null>;
  onImportSvgCode: (svg: string, fileName?: string) => Promise<ImageAsset | null>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const Base64StudioSection: React.FC<{
  snippets: Base64Snippets | null;
  decodeInput: string;
  decoding: boolean;
  onChangeInput: (v: string) => void;
  onReverseImport: () => void;
  onCopyText: (text: string) => Promise<void>;
  onPushToast: PdfBase64TabProps['onPushToast'];
  onGoCompress?: () => void;
}> = (s) => (
  <section className="nm-scroll-stable flex min-h-0 flex-col space-y-3 overflow-y-auto rounded-xl border border-line bg-sidebar/45 p-3.5">
    <div className="flex flex-wrap items-center justify-between gap-1.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
        <Code2 className="h-4 w-4 text-accent-ink" />
        <span>Base64 & SVG 双向代码工坊</span>
      </div>
      {s.snippets && (
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-2xs text-ink-subtle tabular-nums">
            {s.snippets.charLength.toLocaleString()} 字符
          </span>
          {s.snippets.charLength > 100_000 && s.onGoCompress && (
            <button
              type="button"
              onClick={s.onGoCompress}
              className="inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-3xs font-semibold text-warning transition hover:bg-warning/20"
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              体积偏大，去压缩瘦身 →
            </button>
          )}
        </div>
      )}
    </div>

    {s.snippets ? (
      <div className="grid grid-cols-2 gap-1.5">
        {(
          [
            { label: '复制 Data URI', val: s.snippets.dataUri },
            { label: '复制 CSS 背景', val: s.snippets.cssBg },
            { label: '复制 Markdown', val: s.snippets.markdown },
            { label: '复制 HTML <img>', val: s.snippets.htmlImg },
          ] as const
        ).map((btn) => (
          <button
            key={btn.label}
            type="button"
            onClick={() => {
              void s.onCopyText(btn.val);
              s.onPushToast(`已${btn.label}`, 'success');
            }}
            className="upm-btn-secondary justify-start px-2.5 py-1.5 text-2xs"
          >
            <Copy className="h-3 w-3 text-accent-ink" />
            {btn.label}
          </button>
        ))}
      </div>
    ) : (
      <div className="rounded-lg border border-dashed border-line p-4 text-center text-2xs text-ink-subtle">
        选中队列中任意图片即可一键生成 Data URI / CSS / Markdown
      </div>
    )}

    <div className="flex flex-1 flex-col space-y-2 border-t border-line/70 pt-3">
      <span className="text-2xs font-semibold text-ink">逆向解码 Base64 / SVG 入队</span>
      <textarea
        rows={5}
        value={s.decodeInput}
        onChange={(e) => s.onChangeInput(e.target.value)}
        placeholder="在此粘贴 data:image/png;base64,... 或 <svg>...</svg> 源码"
        className="upm-input flex-1 resize-none font-mono text-2xs"
      />
      <button
        type="button"
        disabled={!s.decodeInput.trim() || s.decoding}
        onClick={s.onReverseImport}
        className="upm-btn-primary w-full py-1.5 text-xs"
      >
        {s.decoding && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {s.decoding ? '正在解码入队...' : '逆向解码并加入队列'}
      </button>
    </div>
  </section>
);

export const PdfBase64Tab: React.FC<PdfBase64TabProps> = (p) => {
  const [pdfOpts, setPdfOpts] = useState<PdfBuildOptions>(DEFAULT_PDF_OPTIONS);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [decodeInput, setDecodeInput] = useState('');
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set());

  const snippets = useMemo(
    () => (p.activeAsset ? buildBase64Snippets(p.activeAsset) : null),
    [p.activeAsset]
  );
  const includedAssets = useMemo(
    () => p.assets.filter((a) => !excludedIds.has(a.id)),
    [p.assets, excludedIds]
  );

  const dnd = useDragReorder({
    ids: p.assets.map((a) => a.id),
    mimeType: 'application/x-upm-pdf-page-order',
    onReorder: (_nextIds, meta) => p.onReorderAssets(meta.draggedId, meta.targetId, meta.position),
  });

  const handleExportPdf = async () => {
    if (includedAssets.length === 0 || pdfBusy) return;
    setPdfBusy(true);
    try {
      const pdfBytes = await buildPdfFromAssets(includedAssets, pdfOpts);
      await p.onSaveBytes(pdfBytes, `picture-album-${Date.now()}.pdf`, 'pdf', {
        successToast: `已将 ${includedAssets.length} 张图片合并导出为高清 PDF (${formatBytes(pdfBytes.byteLength)})`,
      });
    } catch (err) {
      p.onPushToast(err instanceof Error ? err.message : 'PDF 生成失败', 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleReverseImport = async () => {
    const trimmed = decodeInput.trim();
    if (!trimmed || decoding) return;
    setDecoding(true);
    try {
      if (trimmed.startsWith('data:image/')) {
        const asset = await p.onImportDataUrl(trimmed);
        if (asset) {
          setDecodeInput('');
          p.onPushToast(`已逆向解码 Base64 入队「${asset.name}」`, 'success');
          return;
        }
      } else if (/<svg[\s>]/i.test(trimmed)) {
        const asset = await p.onImportSvgCode(trimmed);
        if (asset) {
          setDecodeInput('');
          p.onPushToast(`已导入 SVG 矢量图「${asset.name}」`, 'success');
          return;
        }
      }
      p.onPushToast('未检测到合法的 data:image/...;base64, 或 <svg> 代码', 'warning');
    } finally {
      setDecoding(false);
    }
  };

  const toggleExclude = (id: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  let pageNumber = 0;

  return (
    <div className="nm-scroll-stable grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
      <section className="flex min-h-0 flex-col space-y-3 rounded-xl border border-line bg-sidebar/45 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <FileText className="h-4 w-4 text-accent-ink" />
            <span>多图合集转 PDF</span>
          </div>
          <span className="font-mono text-2xs text-ink-subtle">
            已选 {includedAssets.length}/{p.assets.length} 页 · 拖拽排序
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'fit', label: '自适应原图' },
              { id: 'a4', label: 'A4 纵向' },
              { id: 'letter', label: 'Letter 美标' },
            ] as Array<{ id: PdfPagePreset; label: string }>
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setPdfOpts((o) => ({ ...o, pagePreset: preset.id }))}
              className={cn(
                'rounded-lg border py-1.5 text-2xs font-medium transition',
                pdfOpts.pagePreset === preset.id
                  ? 'border-accent bg-accent-soft text-accent-ink'
                  : 'border-line bg-surface text-ink-muted hover:text-ink'
              )}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-2xs">
          <label className="space-y-1">
            <div className="flex justify-between text-ink-muted">
              <span>页边距</span>
              <span className="font-mono">{pdfOpts.marginPt} pt</span>
            </div>
            <input
              type="range"
              aria-label="PDF 页边距"
              min={0}
              max={72}
              step={4}
              value={pdfOpts.marginPt}
              onChange={(e) => setPdfOpts((o) => ({ ...o, marginPt: Number(e.target.value) }))}
              className="h-1.5 w-full cursor-pointer accent-accent"
            />
          </label>
          <label className="space-y-1">
            <div className="flex justify-between text-ink-muted">
              <span>嵌入质量</span>
              <span className="font-mono">{pdfOpts.quality}</span>
            </div>
            <input
              type="range"
              aria-label="PDF 图像质量"
              min={40}
              max={100}
              value={pdfOpts.quality}
              onChange={(e) => setPdfOpts((o) => ({ ...o, quality: Number(e.target.value) }))}
              className="h-1.5 w-full cursor-pointer accent-accent"
            />
          </label>
        </div>

        <div
          {...dnd.containerHandlers}
          className="nm-scroll-stable min-h-[160px] flex-1 space-y-1 overflow-y-auto rounded-lg border border-line bg-surface/80 p-2"
        >
          {p.assets.length === 0 ? (
            <EmptyDropState
              title="导入多张图片，拖拽排页并合并 PDF"
              description="支持拖拽或 Alt+↑/↓ 调整页面顺序"
              onImportFiles={p.onImportFiles}
              onPasteClipboard={p.onPasteClipboard}
              onOpenOnlineSearch={p.onOpenOnlineSearch}
              onLoadDemoSample={p.onLoadDemoSample}
              className="p-2"
            />
          ) : (
            p.assets.map((asset) => {
              const excluded = excludedIds.has(asset.id);
              const pageNo = excluded ? null : ++pageNumber;
              const dropPos = dnd.getDropIndicator(asset.id);
              return (
                <div
                  key={asset.id}
                  tabIndex={0}
                  data-testid={`pdf-page-item-${asset.id}`}
                  {...dnd.getDragHandlers(asset.id)}
                  className={cn(
                    'relative flex items-center gap-2 rounded-lg border border-line/70 bg-canvas/85 px-2 py-1 text-2xs transition hover:border-accent/40 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
                    dnd.draggingId === asset.id && 'opacity-45',
                    excluded && 'opacity-50'
                  )}
                >
                  {dropPos === 'before' && (
                    <span aria-hidden="true" className="pointer-events-none absolute inset-x-1.5 -top-[3px] z-10 h-[2px] rounded-full bg-accent" />
                  )}
                  {dropPos === 'after' && (
                    <span aria-hidden="true" className="pointer-events-none absolute inset-x-1.5 -bottom-[3px] z-10 h-[2px] rounded-full bg-accent" />
                  )}
                  <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-ink-subtle active:cursor-grabbing" />
                  <input
                    type="checkbox"
                    checked={!excluded}
                    aria-label={`包含页面 ${asset.name}`}
                    onChange={() => toggleExclude(asset.id)}
                    className="h-3.5 w-3.5 shrink-0 accent-accent"
                  />
                  <div className="flex h-[38px] w-[30px] shrink-0 items-center justify-center overflow-hidden rounded-[3px] border border-line-strong/75 bg-white p-[2px] shadow-soft">
                    {asset.originalUrl ? (
                      <img src={asset.originalUrl} alt="" className="max-h-full max-w-full object-contain" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-ink">{asset.name}</div>
                    <div className="font-mono text-3xs text-ink-subtle tabular-nums">
                      {pageNo ? `#${pageNo}` : '已排除'} · {asset.width}×{asset.height}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <button
          type="button"
          disabled={includedAssets.length === 0 || pdfBusy}
          onClick={() => void handleExportPdf()}
          className="upm-btn-primary w-full py-1.5 text-xs"
        >
          {pdfBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
          {pdfBusy ? '生成高清 PDF 中...' : `合并导出 PDF (${includedAssets.length} 张)`}
        </button>
      </section>

      <Base64StudioSection
        snippets={snippets}
        decodeInput={decodeInput}
        decoding={decoding}
        onChangeInput={setDecodeInput}
        onReverseImport={() => void handleReverseImport()}
        onCopyText={p.onCopyText}
        onPushToast={p.onPushToast}
        onGoCompress={p.onGoCompress}
      />
    </div>
  );
};
