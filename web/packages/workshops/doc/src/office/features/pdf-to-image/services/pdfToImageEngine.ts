import { createOfficeFileFromBytes } from '../../../business';
import { loadPdfJsEngine, loadPdfRenderWorkerClient } from '../../../shared/office-engines';
import { buildOutputFileName, toArrayBufferCopy } from '../../../shared/utils';
import type {
  ImageExportFormat,
  PageThumbnailItem,
  PdfLoadErrorInfo,
  PdfToImageExportOutcome,
  PdfToImageOptions,
  RenderedImageResult,
} from '../types';
import { stitchCanvasesToLongImages } from './longImageStitcher';

export interface PdfToImageProgress {
  current: number;
  total: number;
  stage: string;
}

export function classifyPdfLoadError(err: unknown): PdfLoadErrorInfo {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (name === 'PasswordException' || /password|encrypted/i.test(msg)) {
    return {
      code: 'password',
      message: '该 PDF 已设置打开密码，无法直接解析。请先送往「PDF 安全锁」解密后再转换。',
    };
  }
  if (name === 'InvalidPDFException' || /invalid pdf|corrupt|missing pdf|header/i.test(msg)) {
    return {
      code: 'corrupt',
      message: '无法解析该 PDF 文件：文件结构可能已损坏或并非标准 PDF 文档。',
    };
  }
  return {
    code: 'unknown',
    message: msg || 'PDF 解析失败，请更换文件重试',
  };
}

function resolveMime(format: ImageExportFormat): 'image/png' | 'image/jpeg' | 'image/webp' {
  if (format === 'jpeg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  return 'image/png';
}

function resolveExt(format: ImageExportFormat): string {
  return format === 'jpeg' ? 'jpg' : format;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('已取消导出任务', 'AbortError');
}

function createBlobPreviewUrl(bytes: Uint8Array, mime: string): string {
  return URL.createObjectURL(new Blob([toArrayBufferCopy(bytes)], { type: mime }));
}

function renderCanvasToBytes(
  canvas: HTMLCanvasElement,
  format: ImageExportFormat,
  quality: number
): Promise<Uint8Array> {
  const mime = resolveMime(format);
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (!b) return reject(new Error('图片编码失败'));
        void b.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      },
      mime,
      Math.max(0.5, Math.min(1, quality / 100))
    );
  });
}

function rgbaFingerprint(width: number, height: number, rgba: Uint8ClampedArray): string {
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(rgba.length / 2048));
  for (let i = 0; i < rgba.length; i += step) {
    hash ^= rgba[i];
    hash = Math.imul(hash, 16777619);
  }
  return `${width}x${height}:${rgba.length}:${(hash >>> 0).toString(16)}`;
}

async function encodeRgbaToPngBytes(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法初始化原图编码上下文');
    const safeRgba = new Uint8ClampedArray(rgba);
    ctx.putImageData(new ImageData(safeRgba, width, height), 0, 0);
    return await renderCanvasToBytes(canvas, 'png', 100);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function loadPdfThumbnails(params: {
  bytes: Uint8Array;
  onPageCount: (total: number) => void;
  onThumbnail: (item: PageThumbnailItem) => void;
  signal?: AbortSignal;
}): Promise<number> {
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    const res = await pdfRenderWorkerClient.call(
      'renderPagesBatch',
      {
        bytes: params.bytes,
        maxWidthPx: 220,
        maxScale: 0.45,
        format: 'image/jpeg',
        quality: 0.72,
        background: '#ffffff',
        streamPages: true,
        cMapConfig,
      },
      {
        signal: params.signal,
        onProgress: (evt: {
          kind?: string;
          totalPages?: number;
          item?: { pageNum: number; bytes: Uint8Array; widthPt: number; heightPt: number };
        }) => {
          if (evt.kind === 'meta' && typeof evt.totalPages === 'number') {
            params.onPageCount(evt.totalPages);
          } else if (evt.kind === 'page' && evt.item) {
            const blob = new Blob([toArrayBufferCopy(evt.item.bytes)], { type: 'image/jpeg' });
            params.onThumbnail({
              pageNumber: evt.item.pageNum,
              thumbUrl: URL.createObjectURL(blob),
              widthPt: evt.item.widthPt,
              heightPt: evt.item.heightPt,
            });
          }
        },
      }
    );
    return res.totalPages;
  }

  const { openPdfJsDocument, renderPdfPageToCanvas } = await loadPdfJsEngine();
  const doc = await openPdfJsDocument(params.bytes);
  try {
    params.onPageCount(doc.numPages);
    for (let p = 1; p <= doc.numPages; p += 1) {
      assertNotAborted(params.signal);
      const page = await doc.getPage(p);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min(0.45, 220 / Math.max(baseViewport.width, 1));
      const canvas = await renderPdfPageToCanvas(page, { scale, background: '#ffffff' });
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('缩略图编码失败'))), 'image/jpeg', 0.72);
      });
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
      params.onThumbnail({
        pageNumber: p,
        thumbUrl: URL.createObjectURL(blob),
        widthPt: baseViewport.width,
        heightPt: baseViewport.height,
      });
    }
    return doc.numPages;
  } finally {
    await doc.destroy();
  }
}

async function buildSinglePageResult(params: {
  canvas: HTMLCanvasElement;
  sourceName: string;
  pageNum: number;
  padWidth: number;
  format: ImageExportFormat;
  quality: number;
}): Promise<RenderedImageResult> {
  const mime = resolveMime(params.format);
  const ext = resolveExt(params.format);
  const imgBytes = await renderCanvasToBytes(params.canvas, params.format, params.quality);
  const fileName = buildOutputFileName(
    params.sourceName,
    `p${String(params.pageNum).padStart(params.padWidth, '0')}`,
    ext
  );
  const width = params.canvas.width;
  const height = params.canvas.height;
  params.canvas.width = 0;
  params.canvas.height = 0;
  return {
    file: createOfficeFileFromBytes({
      name: fileName,
      bytes: imgBytes,
      sourceToolId: 'pdf-to-image',
      sourceLabel: 'PDF 转图片',
      meta: { width, height },
    }),
    previewUrl: createBlobPreviewUrl(imgBytes, mime),
    width,
    height,
    label: `第 ${params.pageNum} 页`,
  };
}

async function buildLongImageOutcome(params: {
  canvases: readonly HTMLCanvasElement[];
  sourceName: string;
  options: PdfToImageOptions;
}): Promise<PdfToImageExportOutcome> {
  const mime = resolveMime(params.options.format);
  const ext = resolveExt(params.options.format);
  const stitched = await stitchCanvasesToLongImages({
    canvases: params.canvases,
    format: params.options.format,
    quality: params.options.quality,
    background: params.options.longBg,
    gapPx: params.options.longGapPx,
  });

  const results: RenderedImageResult[] = stitched.segments.map((seg, segIdx) => {
    const suffix = stitched.autoSegmented ? `long_part${segIdx + 1}` : 'long';
    const fileName = buildOutputFileName(params.sourceName, suffix, ext);
    return {
      file: createOfficeFileFromBytes({
        name: fileName,
        bytes: seg.bytes,
        sourceToolId: 'pdf-to-image',
        sourceLabel: 'PDF 转超长图',
        meta: { width: seg.width, height: seg.height },
      }),
      previewUrl: createBlobPreviewUrl(seg.bytes, mime),
      width: seg.width,
      height: seg.height,
      label: stitched.autoSegmented ? `超长图 分段 ${segIdx + 1}` : '完整超长图',
    };
  });

  return { results, autoSegmented: stitched.autoSegmented, segmentCount: stitched.segments.length };
}

async function buildEmbeddedImageResult(
  sourceName: string,
  pageNum: number,
  seq: number,
  img: { width: number; height: number; rgba: Uint8ClampedArray }
): Promise<RenderedImageResult> {
  const pngBytes = await encodeRgbaToPngBytes(img.rgba, img.width, img.height);
  return {
    file: createOfficeFileFromBytes({
      name: buildOutputFileName(sourceName, `img_${String(seq).padStart(2, '0')}`, 'png'),
      bytes: pngBytes,
      sourceToolId: 'pdf-to-image',
      sourceLabel: 'PDF 提取内嵌原图',
      meta: { width: img.width, height: img.height },
    }),
    previewUrl: createBlobPreviewUrl(pngBytes, 'image/png'),
    width: img.width,
    height: img.height,
    label: `第 ${pageNum} 页 · 原图 #${seq}`,
  };
}

async function extractEmbeddedImagesOutcome(params: {
  sourceName: string;
  bytes: Uint8Array;
  selectedPages: readonly number[];
  onProgress: (progress: PdfToImageProgress) => void;
  signal?: AbortSignal;
}): Promise<PdfToImageExportOutcome> {
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    const extracted = await pdfRenderWorkerClient.call(
      'extractPdfEmbeddedImages',
      { bytes: params.bytes, pageNumbers: [...params.selectedPages], cMapConfig },
      {
        signal: params.signal,
        onProgress: (p: { current: number; total: number; pageNum: number }) =>
          params.onProgress({
            current: p.current,
            total: p.total,
            stage: `正在扫描第 ${p.pageNum} 页内嵌原图 (${p.current}/${p.total})`,
          }),
      }
    );
    const results: RenderedImageResult[] = extracted.map((img, idx) => {
      const seq = idx + 1;
      return {
        file: createOfficeFileFromBytes({
          name: buildOutputFileName(params.sourceName, `img_${String(seq).padStart(2, '0')}`, 'png'),
          bytes: img.pngBytes,
          sourceToolId: 'pdf-to-image',
          sourceLabel: 'PDF 提取内嵌原图',
          meta: { width: img.width, height: img.height },
        }),
        previewUrl: createBlobPreviewUrl(img.pngBytes, 'image/png'),
        width: img.width,
        height: img.height,
        label: `第 ${img.pageNum} 页 · 原图 #${seq}`,
      };
    });
    return { results, autoSegmented: false, segmentCount: results.length, emptyExtract: results.length === 0 };
  }

  const { openPdfJsDocument, extractPdfEmbeddedImages } = await loadPdfJsEngine();
  const doc = await openPdfJsDocument(params.bytes);
  const seenHashes = new Set<string>();
  const results: RenderedImageResult[] = [];
  try {
    for (let idx = 0; idx < params.selectedPages.length; idx += 1) {
      assertNotAborted(params.signal);
      const pageNum = params.selectedPages[idx];
      params.onProgress({
        current: idx + 1,
        total: params.selectedPages.length,
        stage: `正在扫描第 ${pageNum} 页内嵌原图 (${idx + 1}/${params.selectedPages.length})`,
      });
      const page = await doc.getPage(pageNum);
      const embeddedList = await extractPdfEmbeddedImages(page);
      page.cleanup();
      for (const img of embeddedList) {
        const fp = rgbaFingerprint(img.width, img.height, img.rgba);
        if (seenHashes.has(fp)) continue;
        seenHashes.add(fp);
        results.push(await buildEmbeddedImageResult(params.sourceName, pageNum, results.length + 1, img));
      }
    }
    return { results, autoSegmented: false, segmentCount: results.length, emptyExtract: results.length === 0 };
  } finally {
    await doc.destroy();
  }
}

async function renderPagesExportViaWorker(params: {
  sourceName: string;
  bytes: Uint8Array;
  options: PdfToImageOptions;
  onProgress: (progress: PdfToImageProgress) => void;
  signal?: AbortSignal;
}): Promise<PdfToImageExportOutcome> {
  const { pdfRenderWorkerClient, resolveWorkerCMapConfig } = await loadPdfRenderWorkerClient();
  const { selectedPages, format, dpi, quality, mode } = params.options;
  const cMapConfig = await resolveWorkerCMapConfig();
  const mime = resolveMime(format);
  const ext = resolveExt(format);
  const normalizedQuality = Math.max(0.5, Math.min(1, quality / 100));

  if (mode === 'long-image') {
    const stitched = await pdfRenderWorkerClient.call(
      'renderAndStitchLongImages',
      {
        bytes: params.bytes,
        pageNumbers: [...selectedPages],
        dpi,
        format: mime,
        quality: normalizedQuality,
        background: params.options.longBg,
        gapPx: params.options.longGapPx,
        cMapConfig,
      },
      { signal: params.signal, onProgress: params.onProgress }
    );
    const results: RenderedImageResult[] = stitched.segments.map((seg, segIdx) => ({
      file: createOfficeFileFromBytes({
        name: buildOutputFileName(params.sourceName, stitched.autoSegmented ? `long_part${segIdx + 1}` : 'long', ext),
        bytes: seg.bytes,
        sourceToolId: 'pdf-to-image',
        sourceLabel: 'PDF 转超长图',
        meta: { width: seg.width, height: seg.height },
      }),
      previewUrl: createBlobPreviewUrl(seg.bytes, mime),
      width: seg.width,
      height: seg.height,
      label: stitched.autoSegmented ? `超长图 分段 ${segIdx + 1}` : '完整超长图',
    }));
    return { results, autoSegmented: stitched.autoSegmented, segmentCount: stitched.segments.length };
  }

  const batch = await pdfRenderWorkerClient.call(
    'renderPagesBatch',
    {
      bytes: params.bytes,
      pageNumbers: [...selectedPages],
      scale: dpi / 72,
      format: mime,
      quality: normalizedQuality,
      background: format === 'jpeg' ? '#ffffff' : undefined,
      cMapConfig,
    },
    {
      signal: params.signal,
      onProgress: (evt: { kind?: string; current?: number; total?: number; pageNum?: number }) => {
        if (evt.kind === 'progress' && evt.current && evt.total && evt.pageNum) {
          params.onProgress({
            current: evt.current,
            total: evt.total,
            stage: `正在渲染第 ${evt.pageNum} 页 (${evt.current}/${evt.total})`,
          });
        }
      },
    }
  );
  const padWidth = String(batch.totalPages).length;
  const results: RenderedImageResult[] = batch.pages.map((p) => ({
    file: createOfficeFileFromBytes({
      name: buildOutputFileName(params.sourceName, `p${String(p.pageNum).padStart(padWidth, '0')}`, ext),
      bytes: p.bytes,
      sourceToolId: 'pdf-to-image',
      sourceLabel: 'PDF 转图片',
      meta: { width: p.widthPx, height: p.heightPx },
    }),
    previewUrl: createBlobPreviewUrl(p.bytes, mime),
    width: p.widthPx,
    height: p.heightPx,
    label: `第 ${p.pageNum} 页`,
  }));
  return { results, autoSegmented: false, segmentCount: results.length };
}

async function renderPagesExportOutcome(params: {
  sourceName: string;
  bytes: Uint8Array;
  options: PdfToImageOptions;
  onProgress: (progress: PdfToImageProgress) => void;
  signal?: AbortSignal;
}): Promise<PdfToImageExportOutcome> {
  const { canUseOffscreenRenderWorker } = await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) return renderPagesExportViaWorker(params);

  const { openPdfJsDocument, renderPdfPageToCanvas } = await loadPdfJsEngine();
  const { selectedPages, format, dpi, quality, mode } = params.options;
  const doc = await openPdfJsDocument(params.bytes);
  const renderedCanvases: HTMLCanvasElement[] = [];
  const results: RenderedImageResult[] = [];
  const padWidth = String(doc.numPages).length;

  try {
    for (let idx = 0; idx < selectedPages.length; idx += 1) {
      assertNotAborted(params.signal);
      const pageNum = selectedPages[idx];
      params.onProgress({
        current: idx + 1,
        total: selectedPages.length,
        stage: `正在渲染第 ${pageNum} 页 (${idx + 1}/${selectedPages.length})`,
      });
      const page = await doc.getPage(pageNum);
      const bg = format === 'jpeg' || mode === 'long-image' ? '#ffffff' : undefined;
      const canvas = await renderPdfPageToCanvas(page, { scale: dpi / 72, background: bg });
      page.cleanup();
      if (mode === 'long-image') renderedCanvases.push(canvas);
      else results.push(await buildSinglePageResult({ canvas, sourceName: params.sourceName, pageNum, padWidth, format, quality }));
    }
    if (mode !== 'long-image') return { results, autoSegmented: false, segmentCount: results.length };
    assertNotAborted(params.signal);
    params.onProgress({ current: selectedPages.length, total: selectedPages.length, stage: '正在拼接超长图...' });
    return await buildLongImageOutcome({ canvases: renderedCanvases, sourceName: params.sourceName, options: params.options });
  } finally {
    renderedCanvases.forEach((c) => { c.width = 0; c.height = 0; });
    await doc.destroy();
  }
}

export async function exportPdfToImages(params: {
  sourceName: string;
  bytes: Uint8Array;
  options: PdfToImageOptions;
  onProgress: (progress: PdfToImageProgress) => void;
  signal?: AbortSignal;
}): Promise<PdfToImageExportOutcome> {
  if (params.options.mode === 'extract-images') {
    return extractEmbeddedImagesOutcome({
      sourceName: params.sourceName,
      bytes: params.bytes,
      selectedPages: params.options.selectedPages,
      onProgress: params.onProgress,
      signal: params.signal,
    });
  }
  return renderPagesExportOutcome(params);
}
