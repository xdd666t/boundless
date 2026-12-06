import { degrees, PDFDocument } from '@cantoo/pdf-lib';
import type { WorkerHandlerContext } from '../../workers';
import {
  hasOffscreenCanvas,
  renderTiledWatermarkOffscreen,
  transcodeImageOffscreen,
} from './pdfLibCanvas.helpers';
import {
  applyCompositePdfLayersDoc,
  auditPdfPrivacyDoc,
  buildImposedPdfDoc,
  scrubPdfPrivacyDoc,
  type CompositePdfLayersRequest,
  type ImpositionBuildRequest,
} from './pdfLibComposite.helpers';

const A4_PT: [number, number] = [595.28, 841.89];
const A3_PT: [number, number] = [841.89, 1190.55];

export interface PdfPageCardSpec {
  kind: 'source' | 'blank';
  sourceId: string | null;
  sourcePageIndex: number;
  rotation: number;
}

export interface PdfImageInputSpec {
  bytes: Uint8Array;
  mimeType: string;
  nativeFormat: 'png' | 'jpeg' | null;
  rotation: 0 | 90 | 180 | 270;
  grayscaleCopy?: boolean;
}

function resolveMarginPt(margin: 'none' | 'narrow' | 'standard'): number {
  if (margin === 'none') return 0;
  if (margin === 'narrow') return 18;
  return 36;
}

function resolvePageDimensions(
  pageSize: 'fit' | 'a4' | 'a3',
  orientation: 'auto' | 'portrait' | 'landscape',
  imgW: number,
  imgH: number
): [number, number] {
  if (pageSize === 'fit') return [Math.max(72, imgW * 0.75), Math.max(72, imgH * 0.75)];
  const [baseW, baseH] = pageSize === 'a3' ? A3_PT : A4_PT;
  const wantLandscape = orientation === 'landscape' || (orientation === 'auto' && imgW > imgH);
  return wantLandscape ? [baseH, baseW] : [baseW, baseH];
}

function computePlacement(boxX: number, boxY: number, boxW: number, boxH: number, imgW: number, imgH: number) {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  const scale = Math.min(boxW / safeW, boxH / safeH);
  const width = safeW * scale;
  const height = safeH * scale;
  return { x: boxX + (boxW - width) / 2, y: boxY + (boxH - height) / 2, width, height };
}

async function embedImageSpec(doc: PDFDocument, item: PdfImageInputSpec) {
  if (item.nativeFormat && item.rotation === 0 && !item.grayscaleCopy) {
    return item.nativeFormat === 'jpeg' ? doc.embedJpg(item.bytes) : doc.embedPng(item.bytes);
  }
  if (!hasOffscreenCanvas()) {
    return item.nativeFormat === 'jpeg' ? doc.embedJpg(item.bytes) : doc.embedPng(item.bytes);
  }
  const transcoded = await transcodeImageOffscreen({
    bytes: item.bytes,
    mimeType: item.mimeType,
    rotation: item.rotation,
    grayscaleCopy: Boolean(item.grayscaleCopy),
  });
  return doc.embedPng(transcoded.bytes);
}

async function getPdfPageCount(req: { bytes: Uint8Array; password?: string }): Promise<number> {
  const doc = await PDFDocument.load(req.bytes, {
    ignoreEncryption: !req.password,
    ...(req.password ? { password: req.password } : {}),
  });
  return doc.getPageCount();
}

async function createSmokeBlankPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage(A4_PT);
  return doc.save({ useObjectStreams: true });
}

async function assemblePdfGroups(
  req: {
    sources: Array<{ sourceId: string; bytes: Uint8Array }>;
    groups: Array<{ cards: PdfPageCardSpec[] }>;
  },
  ctx: WorkerHandlerContext
): Promise<Uint8Array[]> {
  const sourceMap = new Map<string, PDFDocument>();
  for (const src of req.sources) {
    if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');
    sourceMap.set(src.sourceId, await PDFDocument.load(src.bytes, { ignoreEncryption: false }));
  }

  const outputs: Uint8Array[] = [];
  for (let gi = 0; gi < req.groups.length; gi += 1) {
    if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');
    const outDoc = await PDFDocument.create();
    for (const card of req.groups[gi].cards) {
      if (card.kind === 'blank' || !card.sourceId) {
        outDoc.addPage(A4_PT);
        continue;
      }
      const srcDoc = sourceMap.get(card.sourceId);
      if (!srcDoc) continue;
      const [copied] = await outDoc.copyPages(srcDoc, [card.sourcePageIndex]);
      if (card.rotation !== 0) {
        copied.setRotation(degrees((copied.getRotation().angle + card.rotation) % 360));
      }
      outDoc.addPage(copied);
    }
    outputs.push(await outDoc.save({ useObjectStreams: true }));
    ctx.reportProgress({ current: gi + 1, total: req.groups.length });
  }
  return outputs;
}

async function buildGeneralImagePdf(
  req: {
    images: PdfImageInputSpec[];
    options: { pageSize: 'fit' | 'a4' | 'a3'; orientation: 'auto' | 'portrait' | 'landscape'; margin: 'none' | 'narrow' | 'standard' };
  },
  ctx: WorkerHandlerContext
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const margin = req.options.pageSize === 'fit' ? 0 : resolveMarginPt(req.options.margin);
  for (let i = 0; i < req.images.length; i += 1) {
    if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');
    ctx.reportProgress({ current: i + 1, total: req.images.length });
    const embedded = await embedImageSpec(pdfDoc, req.images[i]);
    const [pageW, pageH] = resolvePageDimensions(req.options.pageSize, req.options.orientation, embedded.width, embedded.height);
    const page = pdfDoc.addPage([pageW, pageH]);
    const rect = computePlacement(margin, margin, Math.max(10, pageW - margin * 2), Math.max(10, pageH - margin * 2), embedded.width, embedded.height);
    page.drawImage(embedded, rect);
  }
  return pdfDoc.save({ useObjectStreams: true });
}

async function buildIdCardPdf(req: {
  front: PdfImageInputSpec | null;
  back: PdfImageInputSpec | null;
  frontBox: { x: number; y: number; width: number; height: number };
  backBox: { x: number; y: number; width: number; height: number };
  watermark: {
    enabled: boolean;
    text: string;
    fontSize: number;
    opacity: number;
    angleDeg: number;
    color: string;
    preRenderedPng?: Uint8Array;
  };
}): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const [a4W, a4H] = A4_PT;
  const page = pdfDoc.addPage([a4W, a4H]);

  if (req.front) {
    const emb = await embedImageSpec(pdfDoc, req.front);
    page.drawImage(emb, computePlacement(req.frontBox.x, req.frontBox.y, req.frontBox.width, req.frontBox.height, emb.width, emb.height));
  }
  if (req.back) {
    const emb = await embedImageSpec(pdfDoc, req.back);
    page.drawImage(emb, computePlacement(req.backBox.x, req.backBox.y, req.backBox.width, req.backBox.height, emb.width, emb.height));
  }
  if (req.watermark.enabled && req.watermark.text.trim()) {
    const pngBytes =
      req.watermark.preRenderedPng ??
      (
        await renderTiledWatermarkOffscreen({
          text: req.watermark.text.trim(),
          pageWidthPt: a4W,
          pageHeightPt: a4H,
          fontSize: req.watermark.fontSize,
          opacity: req.watermark.opacity,
          angleDeg: req.watermark.angleDeg,
          color: req.watermark.color,
          gapX: 230,
          gapY: 145,
          dpr: 2,
        })
      ).pngBytes;
    const wmImg = await pdfDoc.embedPng(pngBytes);
    page.drawImage(wmImg, { x: 0, y: 0, width: a4W, height: a4H });
  }
  return pdfDoc.save({ useObjectStreams: true });
}

async function assembleRasterizedPdf(
  req: { pages: Array<{ jpgBytes: Uint8Array; widthPt: number; heightPt: number }> },
  ctx: WorkerHandlerContext
): Promise<Uint8Array> {
  const outDoc = await PDFDocument.create();
  for (let i = 0; i < req.pages.length; i += 1) {
    if (ctx.signal.aborted) throw new DOMException('已取消任务', 'AbortError');
    const p = req.pages[i];
    const embedded = await outDoc.embedJpg(p.jpgBytes);
    const page = outDoc.addPage([p.widthPt, p.heightPt]);
    page.drawImage(embedded, { x: 0, y: 0, width: p.widthPt, height: p.heightPt });
  }
  return outDoc.save({ useObjectStreams: true });
}

export const PDF_LIB_WORKER_HANDLERS = {
  getPdfPageCount,
  createSmokeBlankPdf,
  assemblePdfGroups,
  buildGeneralImagePdf,
  buildIdCardPdf,
  assembleRasterizedPdf,
  buildImposedPdf: (req: ImpositionBuildRequest) => buildImposedPdfDoc(req),
  applyCompositeLayers: (req: CompositePdfLayersRequest) => applyCompositePdfLayersDoc(req),
  auditPdfPrivacy: (req: { bytes: Uint8Array }) => auditPdfPrivacyDoc(req.bytes),
  scrubPdfPrivacy: (req: { bytes: Uint8Array; clearCoreProps: boolean; clearAppAndHistory: boolean }) =>
    scrubPdfPrivacyDoc(req.bytes, req.clearCoreProps, req.clearAppAndHistory),
};

export type PdfLibWorkerHandlers = typeof PDF_LIB_WORKER_HANDLERS;
