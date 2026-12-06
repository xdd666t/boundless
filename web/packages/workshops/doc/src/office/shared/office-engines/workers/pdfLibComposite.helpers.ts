import { degrees, PDFDict, PDFDocument, PDFName, rgb, type PDFImage, type PDFPage } from '@cantoo/pdf-lib';
import {
  decodeImageBitmapFromDataUrl,
  hasOffscreenCanvas,
  processAndSliceStampOffscreen,
  renderCenteredWatermarkOffscreen,
  renderImageWatermarkOffscreen,
  renderTextLayerOffscreen,
  renderTiledWatermarkOffscreen,
} from './pdfLibCanvas.helpers';

export interface PdfPrivacyFindingDto {
  category: 'core' | 'app' | 'xmp';
  label: string;
  value: string;
  level: 'high' | 'medium' | 'low';
}

export interface ImpositionSlotTransformDto {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImpositionCutLineDto {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ImpositionBuildRequest {
  files: Array<{ fileName: string; stem: string; bytes: Uint8Array }>;
  sheetWidth: number;
  sheetHeight: number;
  perSheet: number;
  slots: ImpositionSlotTransformDto[];
  cutLines: ImpositionCutLineDto[];
  drawCutLines: boolean;
  autoRotate: boolean;
  printFileNameLabel: boolean;
}

export interface CompositeWatermarkDto {
  kind: 'text' | 'image';
  text: string;
  layout: 'tile' | 'center';
  fontSize: number;
  color: string;
  opacity: number;
  angleDeg: number;
  gapPx: number;
  imageDataUrl: string | null;
  imageScale: number;
  targetPageIndices: number[];
}

export interface CompositeHeaderFooterDto {
  skipPages: number;
  items: Array<{ pageIndex: number; text: string }>;
  position: 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';
  fontSize: number;
  color: string;
  marginPt: number;
}

export interface CompositeStampDto {
  placementMode: 'single' | 'straddle';
  widthPt: number;
  opacity: number;
  posXRatio: number;
  posYRatio: number;
  straddleStartIdx: number;
  straddleEndIdx: number;
  straddleTopRatio: number;
  targetPageIndices: number[];
  rawDataUrl: string | null;
  removeWhiteBg: boolean;
  whiteThreshold: number;
  preProcessed?: {
    pngBytes: Uint8Array;
    width: number;
    height: number;
    slicePngs?: Uint8Array[];
  };
}

export interface CompositePdfLayersRequest {
  bytes: Uint8Array;
  watermark?: CompositeWatermarkDto;
  headerFooter?: CompositeHeaderFooterDto;
  stamp?: CompositeStampDto;
}

function hasPdfHeader(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.byteLength, 1024);
  if (limit < 5) return false;
  return new TextDecoder('latin1').decode(bytes.subarray(0, limit)).includes('%PDF-');
}

export async function auditPdfPrivacyDoc(bytes: Uint8Array): Promise<PdfPrivacyFindingDto[]> {
  if (!hasPdfHeader(bytes)) throw new Error('corrupted: missing %PDF- header');
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (doc.isEncrypted) throw new Error('encrypted pdf');

  const findings: PdfPrivacyFindingDto[] = [];
  const pushIf = (category: PdfPrivacyFindingDto['category'], label: string, val: string | undefined, level: PdfPrivacyFindingDto['level']) => {
    const clean = val?.trim();
    if (clean) findings.push({ category, label, value: clean, level });
  };
  pushIf('core', '作者 (Author)', doc.getAuthor(), 'high');
  pushIf('core', '文档标题 (Title)', doc.getTitle(), 'low');
  pushIf('core', '主题 (Subject)', doc.getSubject(), 'low');
  pushIf('core', '关键词 (Keywords)', doc.getKeywords(), 'medium');
  pushIf('app', '创建软件 (Creator)', doc.getCreator(), 'medium');
  pushIf('app', '生成引擎 (Producer)', doc.getProducer(), 'low');
  const created = doc.getCreationDate();
  if (created && !Number.isNaN(created.getTime())) {
    findings.push({ category: 'core', label: '创建时间', value: created.toISOString(), level: 'medium' });
  }
  const modified = doc.getModificationDate();
  if (modified && !Number.isNaN(modified.getTime())) {
    findings.push({ category: 'app', label: '修改时间', value: modified.toISOString(), level: 'medium' });
  }
  if (doc.catalog.has(PDFName.of('Metadata'))) {
    findings.push({ category: 'xmp', label: 'XMP 隐藏元数据流', value: '包含内嵌 XML 元数据', level: 'high' });
  }
  return findings;
}

export async function scrubPdfPrivacyDoc(
  bytes: Uint8Array,
  clearCoreProps: boolean,
  clearAppAndHistory: boolean
): Promise<Uint8Array> {
  if (!hasPdfHeader(bytes)) throw new Error('corrupted: missing %PDF- header');
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (doc.isEncrypted) throw new Error('encrypted pdf');

  if (clearCoreProps || clearAppAndHistory) {
    doc.catalog.delete(PDFName.of('Metadata'));
    const infoRef = doc.context.trailerInfo.Info;
    const infoObj = infoRef ? doc.context.lookup(infoRef) : undefined;
    if (clearCoreProps && clearAppAndHistory) {
      delete doc.context.trailerInfo.Info;
    } else if (infoObj instanceof PDFDict) {
      const keys = [
        ...(clearCoreProps ? ['Author', 'Title', 'Subject', 'Keywords', 'CreationDate'] : []),
        ...(clearAppAndHistory ? ['Creator', 'Producer', 'ModDate'] : []),
      ];
      for (const key of keys) infoObj.delete(PDFName.of(key));
    }
  }
  return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

function computeImpositionTransform(
  srcW: number,
  srcH: number,
  slot: ImpositionSlotTransformDto,
  autoRotate: boolean
): { drawX: number; drawY: number; scale: number; rotateDeg: 0 | 90 } {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const normalScale = Math.min(slot.width / safeW, slot.height / safeH);
  const rotatedScale = autoRotate ? Math.min(slot.width / safeH, slot.height / safeW) : 0;

  if (autoRotate && rotatedScale > normalScale * 1.05) {
    const drawW = safeH * rotatedScale;
    const drawH = safeW * rotatedScale;
    return {
      drawX: slot.x + (slot.width - drawW) / 2 + drawW,
      drawY: slot.y + (slot.height - drawH) / 2,
      scale: rotatedScale,
      rotateDeg: 90,
    };
  }
  const drawW = safeW * normalScale;
  const drawH = safeH * normalScale;
  return {
    drawX: slot.x + (slot.width - drawW) / 2,
    drawY: slot.y + (slot.height - drawH) / 2,
    scale: normalScale,
    rotateDeg: 0,
  };
}

export async function buildImposedPdfDoc(req: ImpositionBuildRequest): Promise<{
  bytes: Uint8Array;
  sheetCount: number;
  totalInputPages: number;
  skippedFiles: Array<{ fileName: string; rawError: string }>;
}> {
  const loadedDocs: PDFDocument[] = [];
  const pageRefs: Array<{ stem: string; pageIndex: number; srcDocIdx: number }> = [];
  const skippedFiles: Array<{ fileName: string; rawError: string }> = [];

  for (const file of req.files) {
    try {
      const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: false });
      const srcDocIdx = loadedDocs.length;
      loadedDocs.push(doc);
      for (let pageIndex = 0; pageIndex < doc.getPageCount(); pageIndex += 1) {
        pageRefs.push({ stem: file.stem, pageIndex, srcDocIdx });
      }
    } catch (err) {
      skippedFiles.push({ fileName: file.fileName, rawError: err instanceof Error ? err.message : String(err) });
    }
  }
  if (pageRefs.length === 0) {
    return { bytes: new Uint8Array(0), sheetCount: 0, totalInputPages: 0, skippedFiles };
  }

  const outDoc = await PDFDocument.create();
  const sheetCount = Math.ceil(pageRefs.length / req.perSheet);
  for (let s = 0; s < sheetCount; s += 1) {
    const sheet = outDoc.addPage([req.sheetWidth, req.sheetHeight]);
    const slice = pageRefs.slice(s * req.perSheet, (s + 1) * req.perSheet);
    for (let idx = 0; idx < slice.length; idx += 1) {
      const ref = slice[idx];
      const srcPage = loadedDocs[ref.srcDocIdx].getPage(ref.pageIndex);
      const slot = req.slots[idx];
      if (srcPage.node.Contents()) {
        const embedded = await outDoc.embedPage(srcPage);
        const tf = computeImpositionTransform(embedded.width, embedded.height, slot, req.autoRotate);
        sheet.drawPage(embedded, {
          x: tf.drawX,
          y: tf.drawY,
          xScale: tf.scale,
          yScale: tf.scale,
          rotate: tf.rotateDeg === 90 ? degrees(90) : undefined,
        });
      }
      if (req.printFileNameLabel && (hasOffscreenCanvas() || typeof document !== 'undefined')) {
        try {
          const layer = await renderTextLayerOffscreen({
            text: ref.stem,
            fontSize: 8,
            color: '#64748b',
            fontWeight: 500,
            paddingX: 2,
            paddingY: 1,
            dpr: 2,
          });
          const png = await outDoc.embedPng(layer.pngBytes);
          sheet.drawImage(png, { x: slot.x + 2, y: slot.y + 2, width: layer.widthPt, height: layer.heightPt });
        } catch {
          // Ignore label error in headless env
        }
      }
    }
    if (req.drawCutLines) {
      for (const line of req.cutLines) {
        sheet.drawLine({
          start: { x: line.x1, y: line.y1 },
          end: { x: line.x2, y: line.y2 },
          thickness: 0.6,
          color: rgb(0.65, 0.68, 0.72),
          dashArray: [4, 4],
        });
      }
    }
  }
  const bytes = await outDoc.save({ useObjectStreams: true });
  return { bytes, sheetCount, totalInputPages: pageRefs.length, skippedFiles };
}

async function applyWatermarkLayerOnDoc(doc: PDFDocument, pages: PDFPage[], wm: CompositeWatermarkDto): Promise<void> {
  const logoBitmap = wm.kind === 'image' && wm.imageDataUrl ? await decodeImageBitmapFromDataUrl(wm.imageDataUrl) : null;
  if (wm.kind === 'image' && !logoBitmap) throw new Error('请先上传水印图片');
  if (wm.kind === 'text' && !wm.text.trim()) throw new Error('请输入水印文字');

  const embeddedBySize = new Map<string, PDFImage>();
  try {
    for (const idx of wm.targetPageIndices) {
      const page = pages[idx];
      if (!page) continue;
      const { width, height } = page.getSize();
      const sizeKey = `${Math.round(width)}x${Math.round(height)}`;
      let embedded = embeddedBySize.get(sizeKey);
      if (!embedded) {
        let pngBytes: Uint8Array;
        if (logoBitmap) {
          pngBytes = await renderImageWatermarkOffscreen({
            bitmap: logoBitmap,
            pageW: width,
            pageH: height,
            opacity: wm.opacity,
            angleDeg: wm.angleDeg,
            layout: wm.layout,
            imageScale: wm.imageScale,
            gapPx: wm.gapPx,
          });
        } else if (wm.layout === 'center') {
          pngBytes = (
            await renderCenteredWatermarkOffscreen({
              text: wm.text.trim(),
              pageWidthPt: width,
              pageHeightPt: height,
              fontSize: wm.fontSize * 1.4,
              color: wm.color,
              opacity: wm.opacity,
              angleDeg: wm.angleDeg,
            })
          ).pngBytes;
        } else {
          pngBytes = (
            await renderTiledWatermarkOffscreen({
              text: wm.text.trim(),
              pageWidthPt: width,
              pageHeightPt: height,
              fontSize: wm.fontSize,
              color: wm.color,
              opacity: wm.opacity,
              angleDeg: wm.angleDeg,
              gapX: wm.gapPx,
              gapY: Math.max(90, Math.round(wm.gapPx * 0.78)),
            })
          ).pngBytes;
        }
        embedded = await doc.embedPng(pngBytes);
        embeddedBySize.set(sizeKey, embedded);
      }
      page.drawImage(embedded, { x: 0, y: 0, width, height });
    }
  } finally {
    logoBitmap?.close();
  }
}

async function applyHeaderFooterLayerOnDoc(doc: PDFDocument, pages: PDFPage[], hf: CompositeHeaderFooterDto): Promise<void> {
  const isTop = hf.position.startsWith('top-');
  for (const item of hf.items) {
    const page = pages[item.pageIndex];
    if (!page) continue;
    const { width, height } = page.getSize();
    const layer = await renderTextLayerOffscreen({
      text: item.text,
      fontSize: hf.fontSize,
      color: hf.color,
      fontWeight: 500,
      paddingX: 4,
      paddingY: 2,
      dpr: 3,
    });
    const embedded = await doc.embedPng(layer.pngBytes);
    const y = isTop ? Math.max(4, height - hf.marginPt - layer.heightPt) : Math.max(4, hf.marginPt);
    let x = (width - layer.widthPt) / 2;
    if (hf.position.endsWith('-left')) x = hf.marginPt;
    else if (hf.position.endsWith('-right')) x = Math.max(4, width - hf.marginPt - layer.widthPt);
    page.drawImage(embedded, { x, y, width: layer.widthPt, height: layer.heightPt });
  }
}

async function applyStampLayerOnDoc(doc: PDFDocument, pages: PDFPage[], stamp: CompositeStampDto): Promise<void> {
  const sliceCount =
    stamp.placementMode === 'straddle' ? Math.max(2, stamp.straddleEndIdx - stamp.straddleStartIdx + 1) : undefined;
  const resolved =
    stamp.preProcessed ??
    (stamp.rawDataUrl
      ? await processAndSliceStampOffscreen({
          dataUrl: stamp.rawDataUrl,
          removeWhiteBg: stamp.removeWhiteBg,
          whiteThreshold: stamp.whiteThreshold,
          sliceCount,
        })
      : null);
  if (!resolved) throw new Error('请先手写签名或上传印章图片');

  const stampH = (stamp.widthPt * resolved.height) / Math.max(1, resolved.width);
  const opacity = Math.min(1, Math.max(0.1, stamp.opacity ?? 0.9));

  if (stamp.placementMode === 'straddle') {
    if (pages.length < 2) throw new Error('跨页骑缝章至少需要涵盖 2 页文档');
    const slices = resolved.slicePngs ?? [];
    if (slices.length !== sliceCount) throw new Error('骑缝章切片数量异常');
    const clampedTop = Math.min(0.92, Math.max(0.08, stamp.straddleTopRatio));
    const sliceWidthPt = stamp.widthPt / Math.max(2, sliceCount);
    for (let i = 0; i < sliceCount; i += 1) {
      const page = pages[stamp.straddleStartIdx + i];
      if (!page) continue;
      const { width: pageW, height: pageH } = page.getSize();
      const y = Math.min(Math.max(4, pageH * (1 - clampedTop) - stampH / 2), Math.max(4, pageH - stampH - 4));
      const embedded = await doc.embedPng(slices[i]);
      page.drawImage(embedded, { x: Math.max(0, pageW - sliceWidthPt), y, width: sliceWidthPt, height: stampH, opacity });
    }
    return;
  }

  const embedded = await doc.embedPng(resolved.pngBytes);
  for (const idx of stamp.targetPageIndices) {
    const page = pages[idx];
    if (!page) continue;
    const { width: pageW, height: pageH } = page.getSize();
    const x = Math.min(Math.max(0, pageW * stamp.posXRatio - stamp.widthPt / 2), Math.max(0, pageW - stamp.widthPt));
    const y = Math.min(Math.max(0, pageH * (1 - stamp.posYRatio) - stampH / 2), Math.max(0, pageH - stampH));
    page.drawImage(embedded, { x, y, width: stamp.widthPt, height: stampH, opacity });
  }
}

export async function applyCompositePdfLayersDoc(req: CompositePdfLayersRequest): Promise<Uint8Array> {
  const doc = await PDFDocument.load(req.bytes, { ignoreEncryption: false });
  const pages = doc.getPages();
  if (req.watermark) await applyWatermarkLayerOnDoc(doc, pages, req.watermark);
  if (req.headerFooter) await applyHeaderFooterLayerOnDoc(doc, pages, req.headerFooter);
  if (req.stamp) await applyStampLayerOnDoc(doc, pages, req.stamp);
  return doc.save({ useObjectStreams: true });
}
