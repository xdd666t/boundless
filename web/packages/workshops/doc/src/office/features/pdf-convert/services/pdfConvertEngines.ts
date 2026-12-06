import { createOfficeFileFromBytes } from '../../../business';
import {
  loadPdfJsEngine,
  loadPdfRenderWorkerClient,
  loadWordPptWorkerClient,
} from '../../../shared/office-engines';
import { stripFileExtension, toArrayBufferCopy } from '../../../shared/utils';
import type {
  ConvertProgress,
  ExtractedImageItem,
  PageStructuredContent,
  PptAspectMode,
  PptScalePreset,
} from '../types';
import { clusterPageTextItems } from './pdfTextStructurer';

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('已取消转换任务', 'AbortError');
}

export function revokeExtractedImageUrls(items: readonly ExtractedImageItem[]): void {
  for (const item of items) {
    if (item.previewUrl.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
  }
}

export function resolveTargetPageNumbers(
  totalPages: number,
  selectedPages?: readonly number[]
): number[] {
  if (!selectedPages || selectedPages.length === 0) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }
  const seen = new Set<number>();
  const valid: number[] = [];
  for (const p of selectedPages) {
    if (Number.isInteger(p) && p >= 1 && p <= totalPages && !seen.has(p)) {
      seen.add(p);
      valid.push(p);
    }
  }
  return valid;
}

export async function probePdfPageCount(bytes: Uint8Array): Promise<number> {
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    return pdfRenderWorkerClient.call('probePdfPageCount', { bytes, cMapConfig });
  }
  const { openPdfJsDocument } = await loadPdfJsEngine();
  const pdfDoc = await openPdfJsDocument(bytes);
  try {
    return pdfDoc.numPages;
  } finally {
    await pdfDoc.destroy();
  }
}

export async function extractStructuredPagesFromPdf(params: {
  bytes: Uint8Array;
  selectedPages?: readonly number[];
  onProgress?: (p: ConvertProgress) => void;
  signal?: AbortSignal;
}): Promise<PageStructuredContent[]> {
  checkAborted(params.signal);
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    const res = await pdfRenderWorkerClient.call(
      'extractPdfTextPages',
      {
        bytes: params.bytes,
        pageNumbers: params.selectedPages ? [...params.selectedPages] : undefined,
        cMapConfig,
      },
      {
        signal: params.signal,
        onProgress: (p: { current: number; total: number; pageNum: number }) =>
          params.onProgress?.({
            current: p.current,
            total: p.total,
            stage: `正在解析第 ${p.pageNum} 页版式文本 (${p.current}/${p.total})...`,
          }),
      }
    );
    return res.pages.map((p) => {
      const blocks = clusterPageTextItems(p.items);
      return { pageNum: p.pageNum, blocks, plainText: blocks.map((b) => b.text).join('\n') };
    });
  }

  const { openPdfJsDocument, extractPdfPageTextItems } = await loadPdfJsEngine();
  const pdfDoc = await openPdfJsDocument(params.bytes);
  const pages: PageStructuredContent[] = [];
  try {
    const targetPages = resolveTargetPageNumbers(pdfDoc.numPages, params.selectedPages);
    for (let idx = 0; idx < targetPages.length; idx += 1) {
      const pageNum = targetPages[idx];
      checkAborted(params.signal);
      params.onProgress?.({
        current: idx + 1,
        total: targetPages.length,
        stage: `正在解析第 ${pageNum} 页版式文本 (${idx + 1}/${targetPages.length})...`,
      });
      const page = await pdfDoc.getPage(pageNum);
      const items = await extractPdfPageTextItems(page);
      page.cleanup();
      checkAborted(params.signal);
      const blocks = clusterPageTextItems(items);
      pages.push({ pageNum, blocks, plainText: blocks.map((b) => b.text).join('\n') });
    }
    return pages;
  } finally {
    await pdfDoc.destroy();
  }
}

export async function buildEditableDocxBytes(
  pages: readonly PageStructuredContent[],
  title: string,
  signal?: AbortSignal
): Promise<Uint8Array> {
  checkAborted(signal);
  const { wordPptWorkerClient } = await loadWordPptWorkerClient();
  const bytes = await wordPptWorkerClient.call(
    'buildEditableDocxFromPages',
    { pages: pages.map((p) => ({ blocks: p.blocks })), title },
    { signal }
  );
  checkAborted(signal);
  return bytes;
}

export async function buildVisualDocxFromPdf(params: {
  bytes: Uint8Array;
  title: string;
  selectedPages?: readonly number[];
  onProgress?: (p: ConvertProgress) => void;
  signal?: AbortSignal;
}): Promise<Uint8Array> {
  checkAborted(params.signal);
  const { wordPptWorkerClient } = await loadWordPptWorkerClient();
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();

  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    const rendered = await pdfRenderWorkerClient.call(
      'renderPagesBatch',
      {
        bytes: params.bytes,
        pageNumbers: params.selectedPages ? [...params.selectedPages] : undefined,
        scale: 2,
        format: 'image/png',
        quality: 0.92,
        cMapConfig,
      },
      {
        signal: params.signal,
        onProgress: (evt: { kind?: string; current?: number; total?: number; pageNum?: number }) => {
          if (evt.kind === 'progress' && evt.current && evt.total && evt.pageNum) {
            params.onProgress?.({
              current: evt.current,
              total: evt.total,
              stage: `正在渲染高保真第 ${evt.pageNum} 页 (${evt.current}/${evt.total})...`,
            });
          }
        },
      }
    );
    checkAborted(params.signal);
    const pages = rendered.pages.map((p) => ({ pngBytes: p.bytes, widthPt: p.widthPt, heightPt: p.heightPt }));
    return wordPptWorkerClient.call(
      'buildVisualDocxFromPngs',
      { pages, title: params.title },
      { signal: params.signal, transfer: pages.map((p) => p.pngBytes.buffer) }
    );
  }

  const { openPdfJsDocument, renderPdfPageToBlob } = await loadPdfJsEngine();
  const pdfDoc = await openPdfJsDocument(params.bytes);
  const renderedPages: Array<{ pngBytes: Uint8Array; widthPt: number; heightPt: number }> = [];
  try {
    const targetPages = resolveTargetPageNumbers(pdfDoc.numPages, params.selectedPages);
    for (let idx = 0; idx < targetPages.length; idx += 1) {
      const pageNum = targetPages[idx];
      checkAborted(params.signal);
      params.onProgress?.({ current: idx + 1, total: targetPages.length, stage: `正在渲染高保真第 ${pageNum} 页 (${idx + 1}/${targetPages.length})...` });
      const page = await pdfDoc.getPage(pageNum);
      const vp = page.getViewport({ scale: 1 });
      const blob = await renderPdfPageToBlob(page, 'image/png', 0.92, 2);
      page.cleanup();
      checkAborted(params.signal);
      renderedPages.push({ pngBytes: new Uint8Array(await blob.arrayBuffer()), widthPt: vp.width, heightPt: vp.height });
    }
  } finally {
    await pdfDoc.destroy();
  }
  checkAborted(params.signal);
  return wordPptWorkerClient.call(
    'buildVisualDocxFromPngs',
    { pages: renderedPages, title: params.title },
    { signal: params.signal, transfer: renderedPages.map((p) => p.pngBytes.buffer) }
  );
}

export interface PptSlideInput {
  imageDataUrl?: string;
  imageBytes?: Uint8Array;
  mime?: string;
  widthPt: number;
  heightPt: number;
  speakerNotes: string;
}

export async function buildPptxFromSlideAssets(
  slides: readonly PptSlideInput[],
  aspect: PptAspectMode,
  title: string,
  signal?: AbortSignal
): Promise<Uint8Array> {
  checkAborted(signal);
  const { wordPptWorkerClient } = await loadWordPptWorkerClient();
  return wordPptWorkerClient.call(
    'buildPptxFromSlides',
    { slides: [...slides], aspect, title },
    { signal }
  );
}

async function renderPdfPageToSlideInput(params: {
  page: import('pdfjs-dist/types/src/display/api').PDFPageProxy;
  scale: PptScalePreset;
  withNotes: boolean;
  renderPdfPageToBlob: typeof import('../../../shared/office-engines/pdfjs').renderPdfPageToBlob;
  extractPdfPageTextItems: typeof import('../../../shared/office-engines/pdfjs').extractPdfPageTextItems;
  signal?: AbortSignal;
}): Promise<PptSlideInput> {
  const vp = params.page.getViewport({ scale: 1 });
  const blob = await params.renderPdfPageToBlob(params.page, 'image/png', 0.92, params.scale);
  const textItems = params.withNotes ? await params.extractPdfPageTextItems(params.page) : [];
  params.page.cleanup();
  checkAborted(params.signal);
  const imageBytes = new Uint8Array(await blob.arrayBuffer());
  checkAborted(params.signal);
  return {
    imageBytes,
    mime: 'image/png',
    widthPt: vp.width,
    heightPt: vp.height,
    speakerNotes: params.withNotes ? clusterPageTextItems(textItems).map((b) => b.text).join('\n') : '',
  };
}

export async function convertPdfToPptx(params: {
  bytes: Uint8Array;
  sourceName: string;
  aspect: PptAspectMode;
  scale: PptScalePreset;
  includeSpeakerNotes?: boolean;
  selectedPages?: readonly number[];
  onProgress?: (p: ConvertProgress) => void;
  signal?: AbortSignal;
}): Promise<Uint8Array> {
  checkAborted(params.signal);
  const withNotes = params.includeSpeakerNotes !== false;
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();

  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    const rendered = await pdfRenderWorkerClient.call(
      'renderPagesBatch',
      {
        bytes: params.bytes,
        pageNumbers: params.selectedPages ? [...params.selectedPages] : undefined,
        scale: params.scale,
        format: 'image/png',
        quality: 0.92,
        includeTextItems: withNotes,
        cMapConfig,
      },
      {
        signal: params.signal,
        onProgress: (evt: { kind?: string; current?: number; total?: number; pageNum?: number }) => {
          if (evt.kind === 'progress' && evt.current && evt.total && evt.pageNum) {
            params.onProgress?.({
              current: evt.current,
              total: evt.total,
              stage: `正在转换第 ${evt.pageNum} 页幻灯片 (${evt.current}/${evt.total})...`,
            });
          }
        },
      }
    );
    const slideInputs: PptSlideInput[] = rendered.pages.map((p) => ({
      imageBytes: p.bytes,
      mime: 'image/png',
      widthPt: p.widthPt,
      heightPt: p.heightPt,
      speakerNotes: withNotes && p.textItems ? clusterPageTextItems(p.textItems).map((b) => b.text).join('\n') : '',
    }));
    checkAborted(params.signal);
    return buildPptxFromSlideAssets(slideInputs, params.aspect, stripFileExtension(params.sourceName), params.signal);
  }

  const { openPdfJsDocument, renderPdfPageToBlob, extractPdfPageTextItems } = await loadPdfJsEngine();
  const pdfDoc = await openPdfJsDocument(params.bytes);
  const slideInputs: PptSlideInput[] = [];
  try {
    const targetPages = resolveTargetPageNumbers(pdfDoc.numPages, params.selectedPages);
    for (let idx = 0; idx < targetPages.length; idx += 1) {
      const pageNum = targetPages[idx];
      checkAborted(params.signal);
      params.onProgress?.({ current: idx + 1, total: targetPages.length, stage: `正在转换第 ${pageNum} 页幻灯片 (${idx + 1}/${targetPages.length})...` });
      const page = await pdfDoc.getPage(pageNum);
      slideInputs.push(
        await renderPdfPageToSlideInput({ page, scale: params.scale, withNotes, renderPdfPageToBlob, extractPdfPageTextItems, signal: params.signal })
      );
    }
  } finally {
    await pdfDoc.destroy();
  }
  checkAborted(params.signal);
  return buildPptxFromSlideAssets(slideInputs, params.aspect, stripFileExtension(params.sourceName), params.signal);
}

export function fingerprintRgba(width: number, height: number, rgba: Uint8ClampedArray): string {
  const totalPixels = Math.floor(rgba.length / 4);
  const sampleCount = Math.min(totalPixels, 2048);
  const pixelStep = Math.max(1, Math.floor(totalPixels / Math.max(1, sampleCount)));
  let h1 = 0x811c9dc5 ^ width;
  let h2 = 0x9e3779b9 ^ height;

  for (let p = 0; p < totalPixels; p += pixelStep) {
    const idx = p * 4;
    const packed = (rgba[idx] << 24) | (rgba[idx + 1] << 16) | (rgba[idx + 2] << 8) | rgba[idx + 3];
    h1 = Math.imul(h1 ^ packed, 0x01000193);
    h2 = Math.imul(h2 ^ (packed + p), 0x85ebca6b);
  }
  const tailIdx = Math.max(0, rgba.length - 4);
  const tailPacked =
    (rgba[tailIdx] << 24) | (rgba[tailIdx + 1] << 16) | (rgba[tailIdx + 2] << 8) | rgba[tailIdx + 3];
  h1 = Math.imul(h1 ^ tailPacked ^ rgba.length, 0x01000193);
  return `${width}x${height}:${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}`;
}

async function rgbaToPngBlob(width: number, height: number, rgba: Uint8ClampedArray): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建原图导出上下文');
    const imgData = ctx.createImageData(width, height);
    imgData.data.set(rgba);
    ctx.putImageData(imgData, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((res) => (res ? resolve(res) : reject(new Error('PNG 编码失败'))), 'image/png');
    });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function collectPageImages(params: {
  rawImgs: readonly { width: number; height: number; rgba: Uint8ClampedArray }[];
  pageNum: number;
  baseName: string;
  seenFingerprints: Set<string>;
  results: ExtractedImageItem[];
  signal?: AbortSignal;
}): Promise<void> {
  for (const img of params.rawImgs) {
    checkAborted(params.signal);
    const fp = fingerprintRgba(img.width, img.height, img.rgba);
    if (params.seenFingerprints.has(fp)) continue;
    params.seenFingerprints.add(fp);
    const blob = await rgbaToPngBlob(img.width, img.height, img.rgba);
    checkAborted(params.signal);
    const pngBytes = new Uint8Array(await blob.arrayBuffer());
    const seq = params.results.length + 1;
    const file = createOfficeFileFromBytes({
      name: `${params.baseName}_原图_${seq}_p${params.pageNum}.png`,
      bytes: pngBytes,
      sourceLabel: 'PDF 原图提取',
    });
    params.results.push({
      id: `${params.pageNum}-${seq}-${fp}`,
      pageNum: params.pageNum,
      width: img.width,
      height: img.height,
      previewUrl: URL.createObjectURL(blob),
      file,
    });
  }
}

export async function extractEmbeddedImagesFromPdf(params: {
  bytes: Uint8Array;
  sourceName: string;
  selectedPages?: readonly number[];
  onProgress?: (p: ConvertProgress) => void;
  signal?: AbortSignal;
}): Promise<ExtractedImageItem[]> {
  checkAborted(params.signal);
  const baseName = stripFileExtension(params.sourceName);
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    const extracted = await pdfRenderWorkerClient.call(
      'extractPdfEmbeddedImages',
      {
        bytes: params.bytes,
        pageNumbers: params.selectedPages ? [...params.selectedPages] : undefined,
        cMapConfig,
      },
      {
        signal: params.signal,
        onProgress: (p: { current: number; total: number; pageNum: number }) =>
          params.onProgress?.({
            current: p.current,
            total: p.total,
            stage: `正在扫描第 ${p.pageNum} 页内嵌位图 (${p.current}/${p.total})...`,
          }),
      }
    );
    return extracted.map((img, idx) => {
      const seq = idx + 1;
      const file = createOfficeFileFromBytes({
        name: `${baseName}_原图_${seq}_p${img.pageNum}.png`,
        bytes: img.pngBytes,
        sourceLabel: 'PDF 原图提取',
      });
      const previewUrl = URL.createObjectURL(new Blob([toArrayBufferCopy(img.pngBytes)], { type: 'image/png' }));
      return { id: `${img.pageNum}-${seq}-${img.fingerprint}`, pageNum: img.pageNum, width: img.width, height: img.height, previewUrl, file };
    });
  }

  const { openPdfJsDocument, extractPdfEmbeddedImages } = await loadPdfJsEngine();
  const pdfDoc = await openPdfJsDocument(params.bytes);
  const seenFingerprints = new Set<string>();
  const results: ExtractedImageItem[] = [];

  try {
    const targetPages = resolveTargetPageNumbers(pdfDoc.numPages, params.selectedPages);
    for (let idx = 0; idx < targetPages.length; idx += 1) {
      const pageNum = targetPages[idx];
      checkAborted(params.signal);
      params.onProgress?.({ current: idx + 1, total: targetPages.length, stage: `正在扫描第 ${pageNum} 页内嵌位图 (${idx + 1}/${targetPages.length})...` });
      const page = await pdfDoc.getPage(pageNum);
      const rawImgs = await extractPdfEmbeddedImages(page);
      page.cleanup();
      await collectPageImages({ rawImgs, pageNum, baseName, seenFingerprints, results, signal: params.signal });
    }
    checkAborted(params.signal);
    return results;
  } catch (err) {
    revokeExtractedImageUrls(results);
    throw err;
  } finally {
    await pdfDoc.destroy();
  }
}
