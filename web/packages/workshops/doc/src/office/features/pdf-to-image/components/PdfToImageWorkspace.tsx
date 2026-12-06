import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, FileText, Lock, RefreshCw, X } from 'lucide-react';
import {
  createOfficeFileFromBytes,
  createOfficeFileFromNativeFile,
  FileDropZone,
  formatRejectedFilesNotice,
  getCompatibleToolsForExtension,
  useConsumePendingFiles,
  useToolPreferences,
  useWorkflowRuntime,
  type OfficeFileItem,
} from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { ProgressBar } from '../../../shared/ui';
import { cn, formatFileSize, getFileExtension } from '../../../shared/utils';
import type { PdfToImageWorkspaceProps } from '../contracts';
import { usePdfToImageExport, usePdfToImageSource } from '../hooks/usePdfToImageState';
import { estimateLongImageSize } from '../services/longImageStitcher';
import type {
  DpiPreset,
  ExportMode,
  ImageExportFormat,
  LongImageBackground,
} from '../types';
import { ExportControlsPanel } from './ExportControlsPanel';
import { PageSelectionGrid } from './PageSelectionGrid';
import { RenderedResultsGallery } from './RenderedResultsGallery';

function isNativeFileDrag(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files');
}

const PdfLoadErrorCard: React.FC<{
  code: 'password' | 'corrupt' | 'unknown';
  message: string;
  onUnlock?: () => void;
  onReselect: () => void;
}> = ({ code, message, onUnlock, onReselect }) => (
  <section className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-danger/35 bg-danger/5 px-6 py-8 text-center">
    <AlertTriangle className="h-8 w-8 text-danger" />
    <div className="space-y-1">
      <h2 className="text-sm font-bold text-ink">
        {code === 'password' ? '该 PDF 已加密保护' : '无法解析此 PDF 文档'}
      </h2>
      <p className="max-w-md text-xs text-ink-muted">{message}</p>
    </div>
    <div className="flex flex-wrap items-center justify-center gap-2">
      {code === 'password' && onUnlock && (
        <button type="button" onClick={onUnlock} className="om-btn-primary px-3.5 py-1.5 text-xs">
          <Lock className="h-3.5 w-3.5" />
          前往 PDF 安全锁解密
        </button>
      )}
      <button type="button" onClick={onReselect} className="om-btn-secondary px-3.5 py-1.5 text-xs">
        重新选择 PDF
      </button>
    </div>
  </section>
);

interface PdfToImagePersistedPrefs extends Record<string, unknown> {
  mode: ExportMode;
  format: ImageExportFormat;
  quality: number;
  longBg: LongImageBackground;
  longGapPx: number;
}

const DEFAULT_PDF_TO_IMAGE_PREFS: PdfToImagePersistedPrefs = {
  mode: 'per-page',
  format: 'png',
  quality: 90,
  longBg: '#f1f5f9',
  longGapPx: 12,
};

function sanitizePdfToImagePrefs(
  raw: Record<string, unknown>,
  defaults: PdfToImagePersistedPrefs
): PdfToImagePersistedPrefs {
  const mode = raw.mode === 'per-page' || raw.mode === 'long-image' || raw.mode === 'extract-images' ? raw.mode : defaults.mode;
  const format = raw.format === 'png' || raw.format === 'jpeg' || raw.format === 'webp' ? raw.format : defaults.format;
  const longBg = raw.longBg === '#f1f5f9' || raw.longBg === '#ffffff' || raw.longBg === 'transparent' ? raw.longBg : defaults.longBg;
  const quality = typeof raw.quality === 'number' && Number.isFinite(raw.quality) ? Math.min(100, Math.max(50, Math.round(raw.quality))) : defaults.quality;
  const longGapPx = typeof raw.longGapPx === 'number' && Number.isFinite(raw.longGapPx) ? Math.min(64, Math.max(0, Math.round(raw.longGapPx))) : defaults.longGapPx;
  return { mode, format, quality, longBg, longGapPx };
}

async function classifyDroppedReplacementFiles(
  files: readonly File[],
  canSmartRoute: boolean
): Promise<{ pdf: OfficeFileItem | null; routable: OfficeFileItem[]; unsupported: string[] }> {
  const pdfFile = files.find((f) => getFileExtension(f.name) === 'pdf');
  const routable: OfficeFileItem[] = [];
  const unsupported: string[] = [];
  for (const f of files) {
    if (f === pdfFile) continue;
    const ext = getFileExtension(f.name);
    if (ext === 'pdf') continue;
    if (canSmartRoute && getCompatibleToolsForExtension(ext, 'pdf-to-image').length > 0) {
      routable.push(await createOfficeFileFromNativeFile(f, 'local'));
    } else {
      unsupported.push(f.name);
    }
  }
  const pdf = pdfFile ? await createOfficeFileFromNativeFile(pdfFile, 'local') : null;
  return { pdf, routable, unsupported };
}

export const PdfToImageWorkspace: React.FC<PdfToImageWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
  workflowPrefs,
}) => {
  const bridge = usePlatform();
  const { onSmartRouteFiles } = useWorkflowRuntime();
  const defaultDpi: DpiPreset = workflowPrefs?.defaultImageDpi ?? 144;
  const [prefs, updatePrefs] = useToolPreferences('pdf-to-image', DEFAULT_PDF_TO_IMAGE_PREFS, sanitizePdfToImagePrefs);
  const { mode, format, quality, longBg, longGapPx } = prefs;
  const [dpi, setDpi] = useState<DpiPreset>(defaultDpi);
  const userCustomizedDpiRef = useRef(false);
  const [replaceDragOver, setReplaceDragOver] = useState(false);

  useEffect(() => {
    if (!userCustomizedDpiRef.current) setDpi(defaultDpi);
  }, [defaultDpi]);

  const src = usePdfToImageSource(onToast);
  const exp = usePdfToImageExport({
    sourceFile: src.sourceFile,
    selectedPages: src.selectedPages,
    rangeError: src.rangeError,
    options: { format, dpi, quality, mode, longBg, longGapPx },
    onRecordHistory,
    onToast,
  });

  const loadNewPdf = useCallback(
    (pdf: OfficeFileItem) => {
      exp.clearResults();
      src.loadSourcePdf(pdf);
    },
    [exp.clearResults, src.loadSourcePdf]
  );

  const handleIncomingPdfs = useCallback(
    (files: OfficeFileItem[]) => {
      const pdf = files.find((f) => f.extension === 'pdf');
      if (pdf) loadNewPdf(pdf);
    },
    [loadNewPdf]
  );

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, handleIncomingPdfs);

  const routeOrRejectNonPdf = (item: OfficeFileItem) => {
    const ext = getFileExtension(item.name);
    if (onSmartRouteFiles && getCompatibleToolsForExtension(ext, 'pdf-to-image').length > 0) {
      onSmartRouteFiles([item], 'wrong-format');
    } else {
      onToast(formatRejectedFilesNotice('PDF', [item.name]), 'warning');
    }
  };

  const handleBrowseReplacementPdf = async () => {
    const picked = await bridge.openFileDialog({
      title: '选择新的 PDF 文档',
      multiple: false,
      binary: true,
      filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
    });
    const first = picked[0];
    if (!first?.bytes) return;
    const item = createOfficeFileFromBytes({ name: first.fileName, bytes: first.bytes, sourceToolId: 'local' });
    if (first.extension !== 'pdf') {
      routeOrRejectNonPdf(item);
      return;
    }
    loadNewPdf(item);
  };

  const handleDropReplacementPdf = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setReplaceDragOver(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length === 0) return;
    const { pdf, routable, unsupported } = await classifyDroppedReplacementFiles(files, Boolean(onSmartRouteFiles));
    if (pdf) loadNewPdf(pdf);
    if (routable.length > 0) onSmartRouteFiles?.(routable, 'wrong-format');
    if (unsupported.length > 0) onToast(formatRejectedFilesNotice('PDF', unsupported), 'warning');
  };

  const estimatedLongSize = useMemo(() => {
    if (mode !== 'long-image' || src.selectedPages.length === 0) return null;
    const thumbMap = new Map(src.thumbnails.map((t) => [t.pageNumber, t]));
    const fallbackSize = src.thumbnails[0] ?? { widthPt: 595.28, heightPt: 841.89 };
    const selectedDims = src.selectedPages.map((p) => {
      const t = thumbMap.get(p);
      return t ? { widthPt: t.widthPt, heightPt: t.heightPt } : fallbackSize;
    });
    return estimateLongImageSize(selectedDims, dpi, longGapPx);
  }, [mode, src.selectedPages, src.thumbnails, dpi, longGapPx]);

  if (!src.sourceFile) {
    return (
      <FileDropZone
        acceptedExtensions={['pdf']}
        multiple={false}
        title="拖入 PDF 文档，一键高清转图片、拼超长图或提取内嵌原图"
        subtitle="支持 PNG / JPEG / WebP · 最高 300 DPI · 超长图安全分段 · 一键复制发微信"
        trayFiles={trayFiles}
        onFilesSelected={(files) => { if (files[0]) loadNewPdf(files[0]); }}
        onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('PDF', names), 'warning')}
      />
    );
  }

  const allPages = Array.from({ length: src.totalPages }, (_, i) => i + 1);

  return (
    <div className="space-y-4">
      <div
        onDragEnter={(e) => { if (isNativeFileDrag(e)) { e.preventDefault(); setReplaceDragOver(true); } }}
        onDragOver={(e) => { if (isNativeFileDrag(e)) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setReplaceDragOver(false); }}
        onDrop={(e) => void handleDropReplacementPdf(e)}
        className={cn(
          'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 transition-colors',
          replaceDragOver
            ? 'border-accent bg-accent-soft/55 ring-2 ring-accent/40'
            : 'border-line bg-sidebar/50'
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <FileText className="h-4 w-4 shrink-0 text-accent-ink" />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-ink">
              {replaceDragOver ? '松手替换为新 PDF 文档' : src.sourceFile.name}
            </div>
            <div className="font-mono text-2xs text-ink-subtle tabular-nums">
              {formatFileSize(src.sourceFile.size)}
              {src.loadError ? ' · 解析受阻' : ` · 共 ${src.totalPages} 页 · 可直接拖入新 PDF 秒换`}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void handleBrowseReplacementPdf()}
            className="om-btn-secondary px-2.5 py-1 text-2xs"
          >
            <RefreshCw className="h-3 w-3" />
            更换 PDF
          </button>
          <button
            type="button"
            onClick={() => { exp.clearResults(); src.resetSource(); }}
            className="om-icon-btn h-7 w-7"
            title="清除当前 PDF"
            aria-label="清除当前 PDF"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {src.loadError ? (
        <PdfLoadErrorCard
          code={src.loadError.code}
          message={src.loadError.message}
          onUnlock={() => onRelayToTool('pdf-security', [src.sourceFile!])}
          onReselect={() => void handleBrowseReplacementPdf()}
        />
      ) : (
        <>
          <PageSelectionGrid
            totalPages={src.totalPages}
            thumbnails={src.thumbnails}
            selectedPages={src.selectedPages}
            rangeText={src.rangeText}
            rangeError={src.rangeError}
            loadingThumbs={src.loadingThumbs}
            onRangeTextChange={src.handleRangeInput}
            onTogglePage={(p) =>
              src.applySelection(
                src.selectedPages.includes(p)
                  ? src.selectedPages.filter((x) => x !== p)
                  : [...src.selectedPages, p]
              )
            }
            onSelectSinglePage={(p) => src.applySelection([p])}
            onSelectAll={() => src.applySelection(allPages)}
            onClearSelection={() => src.applySelection([])}
            onInvertSelection={() => src.applySelection(allPages.filter((p) => !src.selectedPages.includes(p)))}
            onSelectOdd={() => src.applySelection(allPages.filter((p) => p % 2 === 1))}
            onSelectEven={() => src.applySelection(allPages.filter((p) => p % 2 === 0))}
          />

          <ExportControlsPanel
            mode={mode}
            format={format}
            dpi={dpi}
            quality={quality}
            longBg={longBg}
            longGapPx={longGapPx}
            selectedCount={src.selectedPages.length}
            hasRangeError={Boolean(src.rangeError)}
            estimatedLongSize={estimatedLongSize}
            exporting={exp.exporting}
            onChangeMode={(m) => { updatePrefs({ mode: m }); exp.clearResults(); }}
            onChangeFormat={(f) => updatePrefs({ format: f })}
            onChangeDpi={(next) => { userCustomizedDpiRef.current = true; setDpi(next); }}
            onChangeQuality={(q) => updatePrefs({ quality: q }, { immediate: false })}
            onChangeLongBg={(bg) => updatePrefs({ longBg: bg })}
            onChangeLongGapPx={(gap) => updatePrefs({ longGapPx: gap }, { immediate: false })}
            onStartExport={() => void exp.startExport()}
            onCancelExport={exp.cancelExport}
          />

          {exp.progress && (
            <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
              <ProgressBar
                value={exp.progress.total > 0 ? (exp.progress.current / exp.progress.total) * 100 : 0}
                label={exp.progress.stage}
                detail={`${exp.progress.current} / ${exp.progress.total}`}
              />
            </div>
          )}

          <RenderedResultsGallery
            results={exp.results}
            autoSegmented={exp.autoSegmented}
            emptyExtract={exp.emptyExtract}
            sourceName={src.sourceFile.name}
            onSwitchToPerPage={() => { updatePrefs({ mode: 'per-page' }); exp.clearResults(); }}
            onAddToTray={onAddToTray}
            onRelayToTool={onRelayToTool}
            onToast={onToast}
          />
        </>
      )}
    </div>
  );
};
