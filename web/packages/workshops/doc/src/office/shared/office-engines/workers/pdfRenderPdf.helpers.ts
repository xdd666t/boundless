import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/types/src/display/api';
import type { WorkerHandlerContext } from '../../workers';
import { normalizeImageDataToRgba, resolvePdfImageObject, type PositionedPdfTextItem } from '../pdfjs';

const BINARY_CMAP_COMPRESSION = 1;
const SAFE_MAX_CANVAS_HEIGHT = 16000;
const MAX_CACHED_DOCS = 2;
const DOC_CACHE_TTL_MS = 60_000;

export interface PdfWorkerCMapConfig {
  cMapUrl?: string;
  standardFontDataUrl?: string;
  cMapFiles?: Record<string, Uint8Array>;
}

const cachedCMapMap = new Map<string, Uint8Array>();
const cachedStandardFontMap = new Map<string, Uint8Array>();

export function ingestCMapFiles(files?: Record<string, Uint8Array>): void {
  if (!files) return;
  for (const [name, data] of Object.entries(files)) {
    if (!cachedCMapMap.has(name) && data.byteLength > 0) {
      cachedCMapMap.set(name, data);
    }
  }
}

class WorkerOffscreenCanvasFactory {
  create(width: number, height: number) {
    const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
    const context = canvas.getContext('2d');
    return { canvas, context };
  }
  reset(pair: { canvas: OffscreenCanvas }, width: number, height: number) {
    pair.canvas.width = Math.max(1, Math.ceil(width));
    pair.canvas.height = Math.max(1, Math.ceil(height));
  }
  destroy(pair: { canvas: OffscreenCanvas | null; context: unknown }) {
    if (pair.canvas) {
      pair.canvas.width = 0;
      pair.canvas.height = 0;
    }
    pair.canvas = null;
    pair.context = null;
  }
}

class WorkerCMapReaderFactory {
  private readonly baseUrl: string;
  private readonly isCompressed: boolean;

  constructor(params: { baseUrl?: string | null; isCompressed?: boolean } = {}) {
    this.baseUrl = params.baseUrl ?? '/cmaps/';
    this.isCompressed = params.isCompressed !== false;
  }

  async fetch(params: { name: string }): Promise<{ cMapData: Uint8Array; isCompressed: boolean; compressionType: number }> {
    const fileName = `${params.name}${this.isCompressed ? '.bcmap' : ''}`;
    const hit = cachedCMapMap.get(fileName);
    if (hit && hit.byteLength > 0) {
      const copy = new Uint8Array(hit.byteLength);
      copy.set(hit);
      return { cMapData: copy, isCompressed: this.isCompressed, compressionType: BINARY_CMAP_COMPRESSION };
    }
    const url = `${this.baseUrl}${fileName}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Unable to load offline CMap at: ${url} (${res.status})`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    cachedCMapMap.set(fileName, bytes);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return { cMapData: copy, isCompressed: this.isCompressed, compressionType: BINARY_CMAP_COMPRESSION };
  }
}

class WorkerStandardFontDataFactory {
  private readonly baseUrl: string;

  constructor(params: { baseUrl?: string | null } = {}) {
    this.baseUrl = params.baseUrl ?? '/standard_fonts/';
  }

  async fetch(params: { filename: string }): Promise<Uint8Array> {
    const { filename } = params;
    const hit = cachedStandardFontMap.get(filename);
    if (hit && hit.byteLength > 0) {
      const copy = new Uint8Array(hit.byteLength);
      copy.set(hit);
      return copy;
    }
    const url = `${this.baseUrl}${filename}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Unable to load offline standard font at: ${url} (${res.status})`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    cachedStandardFontMap.set(filename, bytes);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return copy;
  }
}

function quickBytesFingerprint(bytes: Uint8Array): string {
  const len = bytes.byteLength;
  let h = 0x811c9dc5 ^ len;
  const step = Math.max(1, Math.floor(len / 512));
  for (let i = 0; i < len; i += step) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${len}:${(h >>> 0).toString(16)}`;
}

interface CachedDocEntry {
  key: string;
  doc: PDFDocumentProxy;
  timer: ReturnType<typeof setTimeout>;
}

const docCache = new Map<string, CachedDocEntry>();

function evictDocCacheEntry(key: string): void {
  const entry = docCache.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  docCache.delete(key);
  void entry.doc.destroy().catch(() => {});
}

async function openWorkerPdfDoc(
  bytes: Uint8Array,
  cMapConfig?: PdfWorkerCMapConfig,
  useCache = false
): Promise<{ doc: PDFDocumentProxy; release: () => Promise<void> }> {
  ingestCMapFiles(cMapConfig?.cMapFiles);
  const cacheKey = useCache ? quickBytesFingerprint(bytes) : '';
  if (useCache && docCache.has(cacheKey)) {
    const hit = docCache.get(cacheKey)!;
    clearTimeout(hit.timer);
    hit.timer = setTimeout(() => evictDocCacheEntry(cacheKey), DOC_CACHE_TTL_MS);
    return { doc: hit.doc, release: async () => {} };
  }

  const dataCopy = new Uint8Array(bytes.byteLength);
  dataCopy.set(bytes);
  const isWorkerThread = typeof document === 'undefined';
  const doc = await pdfjsLib.getDocument({
    data: dataCopy,
    useSystemFonts: !isWorkerThread,
    disableFontFace: isWorkerThread,
    useWorkerFetch: false,
    isEvalSupported: false,
    isOffscreenCanvasSupported: typeof OffscreenCanvas !== 'undefined',
    cMapPacked: true,
    cMapUrl: cMapConfig?.cMapUrl ?? '/cmaps/',
    standardFontDataUrl: cMapConfig?.standardFontDataUrl ?? '/standard_fonts/',
    CMapReaderFactory: WorkerCMapReaderFactory,
    StandardFontDataFactory: WorkerStandardFontDataFactory,
    ...(typeof OffscreenCanvas !== 'undefined' ? { CanvasFactory: WorkerOffscreenCanvasFactory } : {}),
  } as Parameters<typeof pdfjsLib.getDocument>[0]).promise;

  if (useCache) {
    while (docCache.size >= MAX_CACHED_DOCS) {
      const oldestKey = docCache.keys().next().value;
      if (oldestKey) evictDocCacheEntry(oldestKey);
      else break;
    }
    const timer = setTimeout(() => evictDocCacheEntry(cacheKey), DOC_CACHE_TTL_MS);
    docCache.set(cacheKey, { key: cacheKey, doc, timer });
    return { doc, release: async () => {} };
  }
  return { doc, release: () => doc.destroy() };
}

async function renderPageToOffscreen(
  page: PDFPageProxy,
  opts: { scale: number; background?: string; rotation?: number }
): Promise<OffscreenCanvas> {
  const extraRotation = opts.rotation ?? 0;
  const viewport =
    extraRotation !== 0
      ? page.getViewport({ scale: opts.scale, rotation: (((page.rotate ?? 0) + extraRotation) % 360 + 360) % 360 })
      : page.getViewport({ scale: opts.scale });
  const canvas = new OffscreenCanvas(Math.max(1, Math.floor(viewport.width)), Math.max(1, Math.floor(viewport.height)));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化 OffscreenCanvas 2D 上下文');
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  await page.render({ canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport }).promise;
  return canvas;
}

async function encodeOffscreen(
  canvas: OffscreenCanvas,
  mime: 'image/png' | 'image/jpeg' | 'image/webp',
  quality: number
): Promise<Uint8Array> {
  const blob = await canvas.convertToBlob({ type: mime, quality });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function renderSinglePageTask(req: {
  bytes: Uint8Array;
  pageNum: number;
  scale: number;
  format: 'image/png' | 'image/jpeg' | 'image/webp';
  quality: number;
  background?: string;
  rotation?: number;
  useDocCache?: boolean;
  cMapConfig?: PdfWorkerCMapConfig;
}): Promise<{
  bytes: Uint8Array;
  pageNum: number;
  totalPages: number;
  widthPt: number;
  heightPt: number;
  widthPx: number;
  heightPx: number;
}> {
  const { doc, release } = await openWorkerPdfDoc(req.bytes, req.cMapConfig, Boolean(req.useDocCache));
  try {
    const safePage = Math.min(Math.max(1, req.pageNum), doc.numPages);
    const page = await doc.getPage(safePage);
    const baseVp = page.getViewport({ scale: 1 });
    const canvas = await renderPageToOffscreen(page, {
      scale: req.scale,
      background: req.background,
      rotation: req.rotation,
    });
    const outBytes = await encodeOffscreen(canvas, req.format, req.quality);
    const widthPx = canvas.width;
    const heightPx = canvas.height;
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
    return {
      bytes: outBytes,
      pageNum: safePage,
      totalPages: doc.numPages,
      widthPt: baseVp.width,
      heightPt: baseVp.height,
      widthPx,
      heightPx,
    };
  } finally {
    await release();
  }
}

export async function renderPagesBatchTask(
  req: {
    bytes: Uint8Array;
    pageNumbers?: number[];
    scale?: number;
    maxWidthPx?: number;
    maxScale?: number;
    format: 'image/png' | 'image/jpeg' | 'image/webp';
    quality: number;
    background?: string;
    includeTextItems?: boolean;
    streamPages?: boolean;
    cMapConfig?: PdfWorkerCMapConfig;
  },
  ctx: WorkerHandlerContext
): Promise<{
  totalPages: number;
  pages: Array<{
    pageNum: number;
    bytes: Uint8Array;
    widthPt: number;
    heightPt: number;
    widthPx: number;
    heightPx: number;
    textItems?: PositionedPdfTextItem[];
  }>;
}> {
  const { doc, release } = await openWorkerPdfDoc(req.bytes, req.cMapConfig, false);
  const pages: Array<{
    pageNum: number;
    bytes: Uint8Array;
    widthPt: number;
    heightPt: number;
    widthPx: number;
    heightPx: number;
    textItems?: PositionedPdfTextItem[];
  }> = [];

  try {
    const targets =
      req.pageNumbers && req.pageNumbers.length > 0
        ? req.pageNumbers.filter((p) => p >= 1 && p <= doc.numPages)
        : Array.from({ length: doc.numPages }, (_, i) => i + 1);
    ctx.reportProgress({ kind: 'meta', totalPages: doc.numPages, targetCount: targets.length });

    for (let idx = 0; idx < targets.length; idx += 1) {
      if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');
      const pageNum = targets[idx];
      const page = await doc.getPage(pageNum);
      const baseVp = page.getViewport({ scale: 1 });
      const resolvedScale = req.maxWidthPx
        ? Math.min(req.maxScale ?? 0.45, req.maxWidthPx / Math.max(baseVp.width, 1))
        : (req.scale ?? 2);
      const canvas = await renderPageToOffscreen(page, { scale: resolvedScale, background: req.background });
      const outBytes = await encodeOffscreen(canvas, req.format, req.quality);
      const widthPx = canvas.width;
      const heightPx = canvas.height;
      canvas.width = 0;
      canvas.height = 0;
      let textItems: PositionedPdfTextItem[] | undefined;
      if (req.includeTextItems) {
        const content = await page.getTextContent();
        textItems = [];
        for (const item of content.items) {
          if (!('str' in item) || !item.str) continue;
          const tx = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
          textItems.push({
            text: item.str,
            x: tx[4] ?? 0,
            y: tx[5] ?? 0,
            width: item.width ?? 0,
            height: item.height ?? Math.abs(tx[3] ?? 12),
          });
        }
      }
      page.cleanup();

      const item = { pageNum, bytes: outBytes, widthPt: baseVp.width, heightPt: baseVp.height, widthPx, heightPx, textItems };
      if (req.streamPages) {
        ctx.reportProgress({ kind: 'page', current: idx + 1, total: targets.length, item });
      } else {
        pages.push(item);
        ctx.reportProgress({ kind: 'progress', current: idx + 1, total: targets.length, pageNum });
      }
    }
    return { totalPages: doc.numPages, pages };
  } finally {
    await release();
  }
}

function planSegments(heights: readonly number[], gapPx: number, maxH: number): number[][] {
  const segments: number[][] = [];
  let current: number[] = [];
  let currentH = gapPx;
  for (let i = 0; i < heights.length; i += 1) {
    const h = Math.max(1, Math.round(heights[i]));
    if (current.length > 0 && currentH + h + gapPx > maxH) {
      segments.push(current);
      current = [i];
      currentH = gapPx + h + gapPx;
    } else {
      current.push(i);
      currentH += h + gapPx;
    }
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

export async function renderAndStitchLongImagesTask(
  req: {
    bytes: Uint8Array;
    pageNumbers: number[];
    dpi: number;
    format: 'image/png' | 'image/jpeg' | 'image/webp';
    quality: number;
    background: string;
    gapPx: number;
    maxCanvasHeight?: number;
    cMapConfig?: PdfWorkerCMapConfig;
  },
  ctx: WorkerHandlerContext
): Promise<{
  segments: Array<{ bytes: Uint8Array; width: number; height: number; pageIndices: number[] }>;
  autoSegmented: boolean;
}> {
  const { doc, release } = await openWorkerPdfDoc(req.bytes, req.cMapConfig, false);
  const canvases: OffscreenCanvas[] = [];
  try {
    const scale = req.dpi / 72;
    for (let idx = 0; idx < req.pageNumbers.length; idx += 1) {
      if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');
      const pageNum = req.pageNumbers[idx];
      ctx.reportProgress({ current: idx + 1, total: req.pageNumbers.length, stage: `正在渲染第 ${pageNum} 页 (${idx + 1}/${req.pageNumbers.length})` });
      const page = await doc.getPage(pageNum);
      canvases.push(await renderPageToOffscreen(page, { scale, background: '#ffffff' }));
      page.cleanup();
    }
    ctx.reportProgress({ current: req.pageNumbers.length, total: req.pageNumbers.length, stage: '正在后台拼接超长图...' });
    const safeGap = Math.max(0, Math.round(req.gapPx));
    const groups = planSegments(canvases.map((c) => c.height), safeGap, req.maxCanvasHeight ?? SAFE_MAX_CANVAS_HEIGHT);
    const segments: Array<{ bytes: Uint8Array; width: number; height: number; pageIndices: number[] }> = [];

    for (const indices of groups) {
      if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');
      const segCanvases = indices.map((i) => canvases[i]);
      const width = Math.max(...segCanvases.map((c) => c.width), 1);
      const totalH = segCanvases.reduce((s, c) => s + c.height, 0) + safeGap * (segCanvases.length + 1);
      const target = new OffscreenCanvas(width, Math.max(1, totalH));
      const tctx = target.getContext('2d');
      if (!tctx) throw new Error('无法初始化长图离屏上下文');
      if (req.background !== 'transparent' || req.format === 'image/jpeg') {
        tctx.fillStyle = req.background === 'transparent' ? '#ffffff' : req.background;
        tctx.fillRect(0, 0, target.width, target.height);
      }
      let offsetY = safeGap;
      for (let i = 0; i < segCanvases.length; i += 1) {
        const src = segCanvases[i];
        tctx.drawImage(src, Math.floor((width - src.width) / 2), offsetY);
        if (req.background === '#ffffff' && safeGap > 0 && i < segCanvases.length - 1) {
          const inset = Math.max(16, Math.round(width * 0.04));
          const y = offsetY + src.height + Math.floor(safeGap / 2) + 0.5;
          tctx.save();
          tctx.strokeStyle = '#cbd5e1';
          tctx.lineWidth = 1;
          tctx.setLineDash([8, 6]);
          tctx.beginPath();
          tctx.moveTo(inset, y);
          tctx.lineTo(Math.max(inset, width - inset), y);
          tctx.stroke();
          tctx.restore();
        }
        offsetY += src.height + safeGap;
      }
      const bytes = await encodeOffscreen(target, req.format, req.quality);
      segments.push({ bytes, width: target.width, height: target.height, pageIndices: indices });
      target.width = 0;
      target.height = 0;
    }
    return { segments, autoSegmented: groups.length > 1 };
  } finally {
    canvases.forEach((c) => { c.width = 0; c.height = 0; });
    await release();
  }
}

function fingerprintRgba(width: number, height: number, rgba: Uint8ClampedArray): string {
  const totalPixels = Math.floor(rgba.length / 4);
  const pixelStep = Math.max(1, Math.floor(totalPixels / Math.max(1, Math.min(totalPixels, 2048))));
  let h1 = 0x811c9dc5 ^ width;
  let h2 = 0x9e3779b9 ^ height;
  for (let p = 0; p < totalPixels; p += pixelStep) {
    const idx = p * 4;
    const packed = (rgba[idx] << 24) | (rgba[idx + 1] << 16) | (rgba[idx + 2] << 8) | rgba[idx + 3];
    h1 = Math.imul(h1 ^ packed, 0x01000193);
    h2 = Math.imul(h2 ^ (packed + p), 0x85ebca6b);
  }
  return `${width}x${height}:${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}`;
}

export async function extractPdfEmbeddedImagesTask(
  req: { bytes: Uint8Array; pageNumbers?: number[]; cMapConfig?: PdfWorkerCMapConfig },
  ctx: WorkerHandlerContext
): Promise<Array<{ pageNum: number; width: number; height: number; fingerprint: string; pngBytes: Uint8Array }>> {
  const { doc, release } = await openWorkerPdfDoc(req.bytes, req.cMapConfig, false);
  const seenHashes = new Set<string>();
  const results: Array<{ pageNum: number; width: number; height: number; fingerprint: string; pngBytes: Uint8Array }> = [];
  const { paintImageXObject, paintInlineImageXObject, paintImageXObjectRepeat } = pdfjsLib.OPS;

  try {
    const targets =
      req.pageNumbers && req.pageNumbers.length > 0
        ? req.pageNumbers.filter((p) => p >= 1 && p <= doc.numPages)
        : Array.from({ length: doc.numPages }, (_, i) => i + 1);

    for (let idx = 0; idx < targets.length; idx += 1) {
      if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');
      const pageNum = targets[idx];
      ctx.reportProgress({ current: idx + 1, total: targets.length, pageNum });
      const page = await doc.getPage(pageNum);
      const opList = await page.getOperatorList();
      const seenNames = new Set<string>();

      for (let i = 0; i < opList.fnArray.length; i += 1) {
        const fn = opList.fnArray[i];
        if (fn !== paintImageXObject && fn !== paintInlineImageXObject && fn !== paintImageXObjectRepeat) continue;
        const arg0 = opList.argsArray[i]?.[0];
        let imgObj: Record<string, unknown> | null = null;
        if (typeof arg0 === 'string' && arg0.length > 0) {
          if (seenNames.has(arg0)) continue;
          seenNames.add(arg0);
          imgObj = await resolvePdfImageObject(page, arg0);
        } else if (arg0 && typeof arg0 === 'object') {
          imgObj = arg0 as Record<string, unknown>;
        }
        if (!imgObj) continue;
        const bitmap = imgObj.bitmap as ({ width?: number; height?: number } & CanvasImageSource) | undefined;
        const width = typeof imgObj.width === 'number' && imgObj.width > 0 ? imgObj.width : (bitmap?.width ?? 0);
        const height = typeof imgObj.height === 'number' && imgObj.height > 0 ? imgObj.height : (bitmap?.height ?? 0);
        if (width <= 0 || height <= 0) continue;

        let rgba: Uint8ClampedArray | null = null;
        if (bitmap) {
          const c = new OffscreenCanvas(width, height);
          const cctx = c.getContext('2d');
          if (cctx) {
            cctx.drawImage(bitmap, 0, 0, width, height);
            rgba = new Uint8ClampedArray(cctx.getImageData(0, 0, width, height).data);
          }
          c.width = 0;
          c.height = 0;
        } else if (imgObj.data instanceof Uint8ClampedArray || imgObj.data instanceof Uint8Array) {
          rgba = normalizeImageDataToRgba(imgObj.data, width, height);
        }
        if (!rgba) continue;

        const fp = fingerprintRgba(width, height, rgba);
        if (seenHashes.has(fp)) continue;
        seenHashes.add(fp);

        const encCanvas = new OffscreenCanvas(width, height);
        const ectx = encCanvas.getContext('2d');
        if (!ectx) continue;
        const imgData = ectx.createImageData(width, height);
        imgData.data.set(rgba);
        ectx.putImageData(imgData, 0, 0);
        const pngBytes = await encodeOffscreen(encCanvas, 'image/png', 1);
        encCanvas.width = 0;
        encCanvas.height = 0;
        results.push({ pageNum, width, height, fingerprint: fp, pngBytes });
      }
      page.cleanup();
    }
    return results;
  } finally {
    await release();
  }
}

export async function extractPdfTextPagesTask(
  req: { bytes: Uint8Array; pageNumbers?: number[]; cMapConfig?: PdfWorkerCMapConfig },
  ctx: WorkerHandlerContext
): Promise<{ totalPages: number; pages: Array<{ pageNum: number; items: PositionedPdfTextItem[] }> }> {
  const { doc, release } = await openWorkerPdfDoc(req.bytes, req.cMapConfig, false);
  const pages: Array<{ pageNum: number; items: PositionedPdfTextItem[] }> = [];
  try {
    const targets =
      req.pageNumbers && req.pageNumbers.length > 0
        ? req.pageNumbers.filter((p) => p >= 1 && p <= doc.numPages)
        : Array.from({ length: doc.numPages }, (_, i) => i + 1);
    for (let idx = 0; idx < targets.length; idx += 1) {
      if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');
      const pageNum = targets[idx];
      ctx.reportProgress({ current: idx + 1, total: targets.length, pageNum });
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      page.cleanup();
      const items: PositionedPdfTextItem[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str) continue;
        const tx = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
        items.push({
          text: item.str,
          x: tx[4] ?? 0,
          y: tx[5] ?? 0,
          width: item.width ?? 0,
          height: item.height ?? Math.abs(tx[3] ?? 12),
        });
      }
      pages.push({ pageNum, items });
    }
    return { totalPages: doc.numPages, pages };
  } finally {
    await release();
  }
}

export async function probePdfPageCountTask(req: {
  bytes: Uint8Array;
  cMapConfig?: PdfWorkerCMapConfig;
}): Promise<number> {
  const { doc, release } = await openWorkerPdfDoc(req.bytes, req.cMapConfig, false);
  try {
    return doc.numPages;
  } finally {
    await release();
  }
}
