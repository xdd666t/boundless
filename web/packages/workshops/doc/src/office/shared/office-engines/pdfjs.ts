import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/types/src/display/api';
import { resolvePlatformBridge } from '../platform';
import { extractAssetFileName, toArrayBufferCopy } from '../utils/fileFormat';

const BINARY_CMAP_COMPRESSION = 1;

let workerConfigured = false;
let cachedWorkerPort: Worker | null = null;
let cachedWorkerBlobUrl: string | null = null;
let workerReadyPromise: Promise<void> | null = null;

function createModuleWorkerFromBytes(bytes: Uint8Array): Worker {
  const blob = new Blob([toArrayBufferCopy(bytes)], { type: 'text/javascript' });
  cachedWorkerBlobUrl = URL.createObjectURL(blob);
  return new Worker(cachedWorkerBlobUrl, { type: 'module' });
}

export function ensurePdfJsWorker(): string {
  if (!workerConfigured && typeof window !== 'undefined' && !cachedWorkerPort) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
  return pdfWorkerUrl;
}

export async function ensurePdfJsWorkerReady(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (cachedWorkerPort) {
    pdfjsLib.GlobalWorkerOptions.workerPort = cachedWorkerPort;
    return;
  }
  if (workerReadyPromise) return workerReadyPromise;

  workerReadyPromise = (async () => {
    const bridge = resolvePlatformBridge();
    const fileName = extractAssetFileName(pdfWorkerUrl);
    if (bridge.readBundledAsset && fileName && typeof Worker === 'function') {
      const bytes = await bridge.readBundledAsset(fileName);
      if (bytes && bytes.byteLength > 0) {
        cachedWorkerPort = createModuleWorkerFromBytes(bytes);
        pdfjsLib.GlobalWorkerOptions.workerPort = cachedWorkerPort;
        workerConfigured = true;
        return;
      }
    }
    ensurePdfJsWorker();
  })();

  try {
    await workerReadyPromise;
  } catch (err) {
    workerReadyPromise = null;
    throw err;
  }
}

export function resetPdfJsWorkerCacheForTest(): void {
  if (cachedWorkerPort) {
    cachedWorkerPort.terminate?.();
    cachedWorkerPort = null;
  }
  if (cachedWorkerBlobUrl && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(cachedWorkerBlobUrl);
    cachedWorkerBlobUrl = null;
  }
  workerReadyPromise = null;
  workerConfigured = false;
  pdfjsLib.GlobalWorkerOptions.workerPort = null;
}

class LocalOfflineCMapReaderFactory {
  async fetch(params: { name: string }): Promise<{ cMapData: Uint8Array; compressionType: number }> {
    const fileName = `${params.name}.bcmap`;
    const bridge = resolvePlatformBridge();
    if (bridge.readBundledAsset) {
      const localBytes = await bridge.readBundledAsset(fileName);
      if (localBytes && localBytes.byteLength > 0) {
        return { cMapData: localBytes, compressionType: BINARY_CMAP_COMPRESSION };
      }
    }
    const res = await fetch(`/cmaps/${fileName}`);
    if (!res.ok) {
      throw new Error(`Unable to load offline CMap asset: ${fileName}`);
    }
    return {
      cMapData: new Uint8Array(await res.arrayBuffer()),
      compressionType: BINARY_CMAP_COMPRESSION,
    };
  }
}

export interface PdfJsOpenOptions {
  password?: string;
}

export async function openPdfJsDocument(
  bytes: Uint8Array,
  options: PdfJsOpenOptions = {}
): Promise<PDFDocumentProxy> {
  await ensurePdfJsWorkerReady();
  const dataCopy = new Uint8Array(bytes.byteLength);
  dataCopy.set(bytes);
  const baseOrigin =
    typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null"
      ? window.location.origin
      : "";
  const cMapUrl = baseOrigin ? `${baseOrigin}/cmaps/` : "./cmaps/";
  const standardFontDataUrl = baseOrigin ? `${baseOrigin}/standard_fonts/` : "./standard_fonts/";

  const task = pdfjsLib.getDocument({
    data: dataCopy,
    password: options.password,
    useSystemFonts: true,
    disableFontFace: false,
    isEvalSupported: false,
    cMapPacked: true,
    cMapUrl,
    standardFontDataUrl,
  });
  return task.promise;
}

export interface RenderPdfPageOptions {
  scale?: number;
  background?: string;
  rotation?: number;
}

export async function renderPdfPageToCanvas(
  page: PDFPageProxy,
  options: RenderPdfPageOptions = {}
): Promise<HTMLCanvasElement> {
  const scale = options.scale ?? 2;
  const extraRotation = options.rotation ?? 0;
  const viewport =
    extraRotation !== 0
      ? page.getViewport({ scale, rotation: (((page.rotate ?? 0) + extraRotation) % 360 + 360) % 360 })
      : page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化 Canvas 2D 渲染上下文');
  if (options.background) {
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

export async function renderPdfPageToBlob(
  page: PDFPageProxy,
  format: 'image/png' | 'image/jpeg' | 'image/webp' = 'image/png',
  quality = 0.92,
  scale = 2
): Promise<Blob> {
  const background = format === 'image/jpeg' ? '#ffffff' : undefined;
  const canvas = await renderPdfPageToCanvas(page, { scale, background });
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Canvas 导出图片失败'));
      },
      format,
      quality
    );
  });
}

export interface PositionedPdfTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function extractPdfPageTextItems(page: PDFPageProxy): Promise<PositionedPdfTextItem[]> {
  const content = await page.getTextContent();
  const results: PositionedPdfTextItem[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str) continue;
    const tx = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    results.push({
      text: item.str,
      x: tx[4] ?? 0,
      y: tx[5] ?? 0,
      width: item.width ?? 0,
      height: item.height ?? Math.abs(tx[3] ?? 12),
    });
  }
  return results;
}

export interface EmbeddedPdfImage {
  name: string;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

interface PdfObjectPoolLike {
  has?: (name: string) => boolean;
  get: (name: string, callback?: (data: unknown) => void) => unknown;
}

function resolvePoolObject(
  pool: PdfObjectPoolLike | undefined,
  objName: string,
  timeoutMs = 4000
): Promise<Record<string, unknown> | null> {
  if (!pool || typeof pool.get !== 'function') return Promise.resolve(null);
  if (pool.has?.(objName)) {
    try {
      const immediate = pool.get(objName);
      if (immediate && typeof immediate === 'object') {
        return Promise.resolve(immediate as Record<string, unknown>);
      }
    } catch {
      // Fall through to async callback form
    }
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val && typeof val === 'object' ? (val as Record<string, unknown>) : null);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try {
      const syncResult = pool.get(objName, (asyncVal: unknown) => finish(asyncVal));
      if (syncResult && typeof syncResult === 'object') finish(syncResult);
    } catch {
      finish(null);
    }
  });
}

export async function resolvePdfImageObject(
  page: Pick<PDFPageProxy, 'objs' | 'commonObjs'>,
  objName: string,
  timeoutMs = 4000
): Promise<Record<string, unknown> | null> {
  const pool = objName.startsWith('g_')
    ? (page.commonObjs as unknown as PdfObjectPoolLike | undefined)
    : (page.objs as unknown as PdfObjectPoolLike | undefined);
  return resolvePoolObject(pool, objName, timeoutMs);
}

function unpack1BppToRgba(
  rawData: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const rowBytes = Math.ceil(width / 8);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const byteVal = rawData[y * rowBytes + (x >> 3)] ?? 0;
      const bit = (byteVal >> (7 - (x & 7))) & 1;
      const gray = bit ? 255 : 0;
      const dst = (y * width + x) * 4;
      rgba[dst] = gray;
      rgba[dst + 1] = gray;
      rgba[dst + 2] = gray;
      rgba[dst + 3] = 255;
    }
  }
  return rgba;
}

export function normalizeImageDataToRgba(
  rawData: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Uint8ClampedArray | null {
  const pixelCount = width * height;
  if (pixelCount <= 0) return null;
  if (rawData.length === pixelCount * 4) return new Uint8ClampedArray(rawData);
  if (rawData.length === pixelCount * 3) {
    const rgba = new Uint8ClampedArray(pixelCount * 4);
    for (let src = 0, dst = 0; src < rawData.length; src += 3, dst += 4) {
      rgba[dst] = rawData[src];
      rgba[dst + 1] = rawData[src + 1];
      rgba[dst + 2] = rawData[src + 2];
      rgba[dst + 3] = 255;
    }
    return rgba;
  }
  if (rawData.length === pixelCount) {
    const rgba = new Uint8ClampedArray(pixelCount * 4);
    for (let src = 0, dst = 0; src < pixelCount; src += 1, dst += 4) {
      const v = rawData[src];
      rgba[dst] = v;
      rgba[dst + 1] = v;
      rgba[dst + 2] = v;
      rgba[dst + 3] = 255;
    }
    return rgba;
  }
  if (rawData.length === Math.ceil(width / 8) * height) {
    return unpack1BppToRgba(rawData, width, height);
  }
  return null;
}

function bitmapToRgba(bitmap: CanvasImageSource, width: number, height: number): Uint8ClampedArray | null {
  if (typeof document === 'undefined' || width <= 0 || height <= 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  return new Uint8ClampedArray(imgData.data);
}

function decodePdfImageObject(name: string, imgObj: Record<string, unknown>): EmbeddedPdfImage | null {
  const bitmap = imgObj.bitmap as ({ width?: number; height?: number } & CanvasImageSource) | undefined;
  const width = typeof imgObj.width === 'number' && imgObj.width > 0 ? imgObj.width : (bitmap?.width ?? 0);
  const height = typeof imgObj.height === 'number' && imgObj.height > 0 ? imgObj.height : (bitmap?.height ?? 0);
  if (width <= 0 || height <= 0) return null;

  if (bitmap) {
    const rgba = bitmapToRgba(bitmap, width, height);
    if (rgba) return { name, width, height, rgba };
  }
  const rawData = imgObj.data;
  if (rawData instanceof Uint8ClampedArray || rawData instanceof Uint8Array) {
    const rgba = normalizeImageDataToRgba(rawData, width, height);
    if (rgba) return { name, width, height, rgba };
  }
  return null;
}

export async function extractPdfEmbeddedImages(page: PDFPageProxy): Promise<EmbeddedPdfImage[]> {
  const opList = await page.getOperatorList();
  const seenNames = new Set<string>();
  const images: EmbeddedPdfImage[] = [];
  const { paintImageXObject, paintInlineImageXObject, paintImageXObjectRepeat } = pdfjsLib.OPS;

  for (let i = 0; i < opList.fnArray.length; i += 1) {
    const fn = opList.fnArray[i];
    if (fn !== paintImageXObject && fn !== paintInlineImageXObject && fn !== paintImageXObjectRepeat) {
      continue;
    }
    const arg0 = opList.argsArray[i]?.[0];
    let imgObj: Record<string, unknown> | null = null;
    let imgName = '';

    if (typeof arg0 === 'string' && arg0.length > 0) {
      if (seenNames.has(arg0)) continue;
      seenNames.add(arg0);
      imgName = arg0;
      imgObj = await resolvePdfImageObject(page, arg0);
    } else if (arg0 && typeof arg0 === 'object') {
      imgName = `inline_${i}`;
      imgObj = arg0 as Record<string, unknown>;
    }
    if (!imgObj) continue;
    const decoded = decodePdfImageObject(imgName, imgObj);
    if (decoded) images.push(decoded);
  }
  return images;
}

export { pdfjsLib, pdfWorkerUrl, LocalOfflineCMapReaderFactory };
