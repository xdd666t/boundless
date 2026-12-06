import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatPagesToRangeText,
  parsePageRanges,
  type OfficeFileItem,
} from '../../../business';
import { useDeferredUnmount } from '../../../shared/hooks';
import type { PdfToImageWorkspaceProps } from '../contracts';
import {
  classifyPdfLoadError,
  exportPdfToImages,
  loadPdfThumbnails,
  type PdfToImageProgress,
} from '../services/pdfToImageEngine';
import type {
  DpiPreset,
  ExportMode,
  ImageExportFormat,
  LongImageBackground,
  PageThumbnailItem,
  PdfLoadErrorInfo,
  RenderedImageResult,
} from '../types';

function revokeUrls(urls: readonly string[]): void {
  for (const url of urls) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
}

export interface PdfToImageExportParams {
  sourceFile: OfficeFileItem | null;
  selectedPages: number[];
  rangeError: string | null;
  options: {
    format: ImageExportFormat;
    dpi: DpiPreset;
    quality: number;
    mode: ExportMode;
    longBg: LongImageBackground;
    longGapPx: number;
  };
  onRecordHistory: PdfToImageWorkspaceProps['onRecordHistory'];
  onToast: PdfToImageWorkspaceProps['onToast'];
}

interface ExportRunContext {
  params: PdfToImageExportParams;
  signal: AbortSignal;
  onProgress: (progress: PdfToImageProgress) => void;
  onSuccess: (results: RenderedImageResult[], autoSegmented: boolean, emptyExtract: boolean) => void;
}

async function runPdfToImageExport(ctx: ExportRunContext): Promise<void> {
  const { params } = ctx;
  if (!params.sourceFile) return;
  try {
    const outcome = await exportPdfToImages({
      sourceName: params.sourceFile.name,
      bytes: params.sourceFile.bytes,
      options: { selectedPages: params.selectedPages, ...params.options },
      onProgress: ctx.onProgress,
      signal: ctx.signal,
    });
    ctx.onSuccess(outcome.results, outcome.autoSegmented, Boolean(outcome.emptyExtract));
    if (outcome.emptyExtract) {
      params.onToast('所选页面未检测到独立内嵌位图，可切回逐页渲染导出', 'info');
      return;
    }
    const modeSummary =
      params.options.mode === 'extract-images'
        ? `提取内嵌原图 ${outcome.results.length} 张`
        : `${params.options.mode === 'long-image' ? '合成超长图' : '逐页导出'} ${outcome.results.length} 张 (${params.options.dpi} DPI)`;
    params.onRecordHistory({
      toolId: 'pdf-to-image',
      toolName: 'PDF 转图片与提取',
      inputNames: [params.sourceFile.name],
      outputNames: outcome.results.map((r) => r.file.name),
      summary: modeSummary,
      status: 'success',
    });
    params.onToast(
      outcome.autoSegmented
        ? `已智能分段生成 ${outcome.segmentCount} 张安全高度超长图`
        : params.options.mode === 'extract-images'
          ? `已无损提取 ${outcome.results.length} 张内嵌原图`
          : `导出完成，共生成 ${outcome.results.length} 张图片`,
      'success'
    );
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') params.onToast('已取消导出任务', 'info');
    else params.onToast(err instanceof Error ? err.message : 'PDF 转图片失败', 'error');
  }
}

interface ExportState {
  exporting: boolean;
  progress: PdfToImageProgress | null;
  results: RenderedImageResult[];
  autoSegmented: boolean;
  emptyExtract: boolean;
}

const IDLE_EXPORT: ExportState = {
  exporting: false,
  progress: null,
  results: [],
  autoSegmented: false,
  emptyExtract: false,
};

export function usePdfToImageExport(params: PdfToImageExportParams) {
  const [state, setState] = useState<ExportState>(IDLE_EXPORT);
  const abortRef = useRef<AbortController | null>(null);
  const urlsRef = useRef<string[]>([]);

  const releaseActiveResources = useCallback(() => {
    abortRef.current?.abort();
    revokeUrls(urlsRef.current);
    urlsRef.current = [];
  }, []);

  const clearResults = useCallback(() => {
    releaseActiveResources();
    setState(IDLE_EXPORT);
  }, [releaseActiveResources]);

  useDeferredUnmount(releaseActiveResources);

  const startExport = async () => {
    if (!params.sourceFile || params.selectedPages.length === 0 || params.rangeError || state.exporting) return;
    clearResults();
    const stage = params.options.mode === 'extract-images' ? '正在扫描内嵌图片对象...' : '正在初始化渲染引擎...';
    setState({ ...IDLE_EXPORT, exporting: true, progress: { current: 0, total: params.selectedPages.length, stage } });
    const controller = new AbortController();
    abortRef.current = controller;
    const isStale = () => controller.signal.aborted || abortRef.current !== controller;
    try {
      await runPdfToImageExport({
        params,
        signal: controller.signal,
        onProgress: (progress) => { if (!isStale()) setState((s) => ({ ...s, progress })); },
        onSuccess: (results, autoSegmented, emptyExtract) => {
          if (isStale()) { revokeUrls(results.map((r) => r.previewUrl)); return; }
          urlsRef.current = results.map((r) => r.previewUrl);
          setState((s) => ({ ...s, results, autoSegmented, emptyExtract }));
        },
      });
    } finally {
      if (abortRef.current === controller) setState((s) => ({ ...s, exporting: false, progress: null }));
    }
  };

  return { ...state, startExport, cancelExport: () => abortRef.current?.abort(), clearResults };
}

interface ThumbLoadContext {
  file: OfficeFileItem;
  signal: AbortSignal;
  onPageCount: (count: number) => void;
  onThumb: (thumb: PageThumbnailItem) => void;
  onError: (info: PdfLoadErrorInfo) => void;
  onFinally: () => void;
}

function startThumbnailLoad(ctx: ThumbLoadContext): void {
  void loadPdfThumbnails({
    bytes: ctx.file.bytes,
    signal: ctx.signal,
    onPageCount: ctx.onPageCount,
    onThumbnail: ctx.onThumb,
  })
    .catch((err) => {
      if ((err as Error)?.name !== 'AbortError') {
        ctx.onError(classifyPdfLoadError(err));
      }
    })
    .finally(ctx.onFinally);
}

interface SourceState {
  sourceFile: OfficeFileItem | null;
  totalPages: number;
  thumbnails: PageThumbnailItem[];
  loadingThumbs: boolean;
  loadError: PdfLoadErrorInfo | null;
  selectedPages: number[];
  rangeText: string;
  rangeError: string | null;
}

const EMPTY_SOURCE: SourceState = {
  sourceFile: null,
  totalPages: 0,
  thumbnails: [],
  loadingThumbs: false,
  loadError: null,
  selectedPages: [],
  rangeText: '',
  rangeError: null,
};

function useLoadSourceThumbnailsEffect(
  file: OfficeFileItem | null,
  thumbUrlsRef: React.MutableRefObject<string[]>,
  setState: React.Dispatch<React.SetStateAction<SourceState>>,
  onToast: PdfToImageWorkspaceProps['onToast']
): void {
  useEffect(() => {
    if (!file) return;
    const controller = new AbortController();
    const pendingThumbs: PageThumbnailItem[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const flushThumbs = () => {
      if (flushTimer !== null) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (pendingThumbs.length === 0) return;
      const batch = pendingThumbs.splice(0, pendingThumbs.length);
      if (controller.signal.aborted) {
        revokeUrls(batch.map((t) => t.thumbUrl));
        return;
      }
      setState((s) => ({ ...s, thumbnails: [...s.thumbnails, ...batch] }));
    };

    setState((s) => ({ ...s, loadingThumbs: true, loadError: null, thumbnails: [] }));
    startThumbnailLoad({
      file,
      signal: controller.signal,
      onPageCount: (count) => {
        if (controller.signal.aborted) return;
        const all = Array.from({ length: count }, (_, i) => i + 1);
        setState((s) => ({ ...s, totalPages: count, selectedPages: all, rangeText: formatPagesToRangeText(all) }));
      },
      onThumb: (thumb) => {
        if (controller.signal.aborted) {
          revokeUrls([thumb.thumbUrl]);
          return;
        }
        thumbUrlsRef.current.push(thumb.thumbUrl);
        pendingThumbs.push(thumb);
        if (pendingThumbs.length >= 4) flushThumbs();
        else if (flushTimer === null) flushTimer = setTimeout(flushThumbs, 80);
      },
      onError: (info) => {
        flushThumbs();
        if (controller.signal.aborted) return;
        setState((s) => ({ ...s, loadError: info, loadingThumbs: false }));
        onToast(info.message, 'error');
      },
      onFinally: () => {
        flushThumbs();
        if (!controller.signal.aborted) setState((s) => ({ ...s, loadingThumbs: false }));
      },
    });
    return () => {
      controller.abort();
      if (flushTimer !== null) clearTimeout(flushTimer);
      if (pendingThumbs.length > 0) {
        revokeUrls(pendingThumbs.map((t) => t.thumbUrl));
        pendingThumbs.length = 0;
      }
    };
  }, [file, thumbUrlsRef, setState, onToast]);
}

export function usePdfToImageSource(onToast: PdfToImageWorkspaceProps['onToast']) {
  const [state, setState] = useState<SourceState>(EMPTY_SOURCE);
  const thumbUrlsRef = useRef<string[]>([]);

  const resetSource = useCallback(() => {
    revokeUrls(thumbUrlsRef.current);
    thumbUrlsRef.current = [];
    setState(EMPTY_SOURCE);
  }, []);

  useDeferredUnmount(() => {
    revokeUrls(thumbUrlsRef.current);
    thumbUrlsRef.current = [];
  });

  useLoadSourceThumbnailsEffect(state.sourceFile, thumbUrlsRef, setState, onToast);

  const loadSourcePdf = useCallback((file: OfficeFileItem) => {
    revokeUrls(thumbUrlsRef.current);
    thumbUrlsRef.current = [];
    setState({ ...EMPTY_SOURCE, sourceFile: file, loadingThumbs: true });
  }, []);

  const applySelection = (pages: number[]) => {
    const sorted = Array.from(new Set(pages)).sort((a, b) => a - b);
    setState((s) => ({ ...s, selectedPages: sorted, rangeText: formatPagesToRangeText(sorted), rangeError: null }));
  };

  const handleRangeInput = (text: string) => {
    const parsed = parsePageRanges(text, state.totalPages);
    setState((s) => ({ ...s, rangeText: text, rangeError: parsed.error, selectedPages: parsed.error ? s.selectedPages : parsed.pages }));
  };

  return { ...state, loadSourcePdf, resetSource, applySelection, handleRangeInput };
}
