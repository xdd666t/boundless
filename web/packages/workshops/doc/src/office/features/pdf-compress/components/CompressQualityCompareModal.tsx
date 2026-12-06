import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, Loader2, Maximize2, ZoomIn } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import { MoteDialogFrame } from '@boundless/workshop-sdk';
import { loadPdfJsEngine } from '../../../shared/office-engines';
import { FileSizeDiffBadge } from '../../../shared/ui';
import { cn, formatFileSize } from '../../../shared/utils';
import type { CompressFileResult } from '../types';

export interface CompressQualityCompareModalProps {
  item: CompressFileResult | null;
  onClose: () => void;
}

type CompareZoomMode = 'fit' | 'detail';

async function renderPageObjectUrl(doc: PDFDocumentProxy, pageNum: number, scale: number): Promise<string> {
  const { renderPdfPageToCanvas } = await loadPdfJsEngine();
  const page = await doc.getPage(Math.min(pageNum, doc.numPages));
  const canvas = await renderPdfPageToCanvas(page, { scale, background: '#ffffff' });
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('对比图渲染失败'))), 'image/png');
  });
  canvas.width = 0;
  canvas.height = 0;
  page.cleanup();
  return URL.createObjectURL(blob);
}

interface CompareDocsHandle {
  orig: PDFDocumentProxy;
  comp: PDFDocumentProxy;
  id: string;
}

async function destroyCompareDocs(ref: React.MutableRefObject<CompareDocsHandle | null>): Promise<void> {
  if (!ref.current) return;
  const cur = ref.current;
  ref.current = null;
  await Promise.allSettled([cur.orig.destroy(), cur.comp.destroy()]);
}

function revokeUrlPair(ref: React.MutableRefObject<{ orig: string; comp: string } | null>): void {
  if (!ref.current) return;
  URL.revokeObjectURL(ref.current.orig);
  URL.revokeObjectURL(ref.current.comp);
  ref.current = null;
}

async function ensureCompareDocs(
  item: CompressFileResult,
  docsRef: React.MutableRefObject<CompareDocsHandle | null>,
  isCancelled: () => boolean
): Promise<CompareDocsHandle | null> {
  if (docsRef.current && docsRef.current.id === item.outputFile.id) return docsRef.current;
  await destroyCompareDocs(docsRef);
  const { openPdfJsDocument } = await loadPdfJsEngine();
  const [orig, comp] = await Promise.all([
    openPdfJsDocument(item.sourceBytes),
    openPdfJsDocument(item.outputFile.bytes),
  ]);
  if (isCancelled()) {
    await Promise.allSettled([orig.destroy(), comp.destroy()]);
    return null;
  }
  docsRef.current = { orig, comp, id: item.outputFile.id };
  return docsRef.current;
}

function useComparePagePair(item: CompressFileResult | null, pageNum: number, zoom: CompareZoomMode) {
  const [totalPages, setTotalPages] = useState(1);
  const [urls, setUrls] = useState<{ orig: string; comp: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const docsRef = useRef<CompareDocsHandle | null>(null);
  const urlsRef = useRef<{ orig: string; comp: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!item) {
      revokeUrlPair(urlsRef);
      setUrls(null);
      setError(null);
      void destroyCompareDocs(docsRef);
      return () => { cancelled = true; };
    }
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const docs = await ensureCompareDocs(item, docsRef, () => cancelled);
        if (!docs) return;
        setTotalPages(Math.max(1, Math.min(docs.orig.numPages, docs.comp.numPages)));
        const scale = zoom === 'detail' ? 2.4 : 1.35;
        const [origUrl, compUrl] = await Promise.all([
          renderPageObjectUrl(docs.orig, pageNum, scale),
          renderPageObjectUrl(docs.comp, pageNum, scale),
        ]);
        if (cancelled) { URL.revokeObjectURL(origUrl); URL.revokeObjectURL(compUrl); return; }
        revokeUrlPair(urlsRef);
        urlsRef.current = { orig: origUrl, comp: compUrl };
        setUrls({ orig: origUrl, comp: compUrl });
      } catch {
        if (!cancelled) setError('画质对比渲染失败，请确认文档未损坏');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => { cancelled = true; };
  }, [item, pageNum, zoom]);

  useEffect(() => () => { revokeUrlPair(urlsRef); void destroyCompareDocs(docsRef); }, []);

  return { totalPages, urls, loading, error };
}

export const CompressQualityCompareModal: React.FC<CompressQualityCompareModalProps> = ({
  item,
  onClose,
}) => {
  const [pageNum, setPageNum] = useState(1);
  const [zoom, setZoom] = useState<CompareZoomMode>('fit');
  const leftScrollRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef(false);

  useEffect(() => {
    setPageNum(1);
    setZoom('fit');
  }, [item?.outputFile.id]);

  const { totalPages, urls, loading, error } = useComparePagePair(item, pageNum, zoom);

  const syncScroll = (source: 'left' | 'right') => {
    if (syncingRef.current || zoom !== 'detail') return;
    const fromEl = source === 'left' ? leftScrollRef.current : rightScrollRef.current;
    const toEl = source === 'left' ? rightScrollRef.current : leftScrollRef.current;
    if (!fromEl || !toEl) return;
    syncingRef.current = true;
    toEl.scrollTop = fromEl.scrollTop;
    toEl.scrollLeft = fromEl.scrollLeft;
    requestAnimationFrame(() => { syncingRef.current = false; });
  };

  return (
    <MoteDialogFrame
      open={Boolean(item)}
      onClose={onClose}
      title={item ? `画质验货镜 · ${item.sourceName}` : '画质验货镜'}
      subtitle="左右并排检查公章、小号正文与表格线条清晰度（200% 细节模式下双侧同步滚动）"
      icon={<Eye className="h-4 w-4" />}
      maxWidth="min(1024px, 95vw)"
      fixedHeight="min(86vh, 760px)"
      scrollable={false}
      bodyClassName="flex min-h-0 flex-1 flex-col gap-3 p-4"
      footer={
        item ? (
          <div className="flex w-full flex-wrap items-center gap-2 text-2xs text-ink-muted">
            <FileSizeDiffBadge beforeBytes={item.beforeBytes} afterBytes={item.afterBytes} />
            {item.matchedStepLabel && (
              <span className="rounded bg-accent-soft px-1.5 py-0.5 font-medium text-accent-ink">
                {item.matchedStepLabel}
              </span>
            )}
            {item.note && <span className="truncate" title={item.note}>{item.note}</span>}
          </div>
        ) : undefined
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-sidebar/55 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={pageNum <= 1 || loading}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            className="om-btn-secondary px-2 py-1 text-2xs disabled:opacity-40"
            aria-label="上一页"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            上一页
          </button>
          <span className="px-2 font-mono text-xs font-semibold text-ink tabular-nums">
            第 {pageNum} / {totalPages} 页
          </span>
          <button
            type="button"
            disabled={pageNum >= totalPages || loading}
            onClick={() => setPageNum((p) => Math.min(totalPages, p + 1))}
            className="om-btn-secondary px-2 py-1 text-2xs disabled:opacity-40"
            aria-label="下一页"
          >
            下一页
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
          <button
            type="button"
            onClick={() => setZoom('fit')}
            className={cn(
              'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-2xs font-medium transition-colors',
              zoom === 'fit' ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
            )}
          >
            <Maximize2 className="h-3 w-3" />
            100% 适应
          </button>
          <button
            type="button"
            onClick={() => setZoom('detail')}
            className={cn(
              'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-2xs font-medium transition-colors',
              zoom === 'detail' ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
            )}
          >
            <ZoomIn className="h-3 w-3" />
            200% 细节放大
          </button>
        </div>
      </div>

      {error ? (
        <div className="flex flex-1 items-center justify-center rounded-xl border border-danger/35 bg-danger/10 p-6 text-xs text-danger">
          {error}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
          {([
            { key: 'left' as const, title: '压前原版', size: item?.beforeBytes ?? 0, url: urls?.orig, ref: leftScrollRef },
            { key: 'right' as const, title: '压后结果', size: item?.afterBytes ?? 0, url: urls?.comp, ref: rightScrollRef },
          ]).map((pane) => (
            <div key={pane.key} className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-sidebar/45">
              <div className="flex items-center justify-between border-b border-line/80 bg-surface px-3 py-1.5 text-2xs">
                <span className="font-semibold text-ink">{pane.title}</span>
                <span className="font-mono text-ink-muted tabular-nums">{formatFileSize(pane.size)}</span>
              </div>
              <div
                ref={pane.ref}
                onScroll={() => syncScroll(pane.key)}
                className={cn(
                  'om-scroll-stable relative min-h-0 flex-1 bg-slate-200/60 p-2 dark:bg-slate-900/60',
                  zoom === 'detail' ? 'overflow-auto' : 'flex items-center justify-center overflow-hidden'
                )}
              >
                {loading || !pane.url ? (
                  <div className="flex h-full min-h-[220px] items-center justify-center gap-2 text-xs text-ink-muted">
                    <Loader2 className="h-4 w-4 animate-spin text-accent-ink" />
                    正在渲染高清页面...
                  </div>
                ) : (
                  <img
                    src={pane.url}
                    alt={`${pane.title} 第 ${pageNum} 页`}
                    className={cn(
                      'rounded bg-white shadow',
                      zoom === 'detail' ? 'block w-[185%] max-w-none' : 'max-h-full max-w-full object-contain'
                    )}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </MoteDialogFrame>
  );
};
