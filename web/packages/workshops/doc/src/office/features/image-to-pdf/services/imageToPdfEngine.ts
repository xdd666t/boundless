import { createOfficeFileFromBytes, type OfficeFileItem } from '../../../business';
import {
  drawTiledWatermarkOnContext,
  loadPdfLibWorkerClient,
  loadPdfRenderWorkerClient,
  renderTiledWatermarkPng,
} from '../../../shared/office-engines';
import { toArrayBufferCopy } from '../../../shared/utils';
import {
  DEFAULT_ID_CARD_OPTIONS,
  type GeneralPdfBuildOptions,
  type IdCardOptions,
  type IdCardWatermarkConfig,
  type StagedImageItem,
} from '../types';
import {
  A4_SIZE_PT,
  applyPhotocopyGrayscale,
  computeIdCardSlots,
  computeImagePlacement,
  detectNativePdfImageFormat,
  loadBlobAsImage,
  prepareImageForPdf,
  type PlacementRect,
} from './imageTranscoder';

async function toWorkerImageSpec(item: StagedImageItem, grayscaleCopy = false) {
  const nativeFormat = detectNativePdfImageFormat(item.file.bytes);
  const needsCanvas = !nativeFormat || item.rotation !== 0 || grayscaleCopy;
  if (needsCanvas && typeof OffscreenCanvas === 'undefined') {
    const prepared = await prepareImageForPdf(item.file.bytes, item.file.mimeType, item.rotation, grayscaleCopy);
    return {
      bytes: prepared.bytes,
      mimeType: prepared.format === 'jpeg' ? 'image/jpeg' : 'image/png',
      nativeFormat: prepared.format,
      rotation: 0 as const,
      grayscaleCopy: false,
    };
  }
  return {
    bytes: item.file.bytes,
    mimeType: item.file.mimeType || 'image/png',
    nativeFormat,
    rotation: item.rotation,
    grayscaleCopy,
  };
}

function drawRotatedImageInCanvasBox(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  rotation: 0 | 90 | 180 | 270,
  box: PlacementRect,
  grayscaleCopy: boolean
): void {
  const swap = rotation === 90 || rotation === 270;
  const effW = swap ? img.naturalHeight : img.naturalWidth;
  const effH = swap ? img.naturalWidth : img.naturalHeight;
  const rect = computeImagePlacement({
    boxX: box.x,
    boxY: box.y,
    boxWidth: box.width,
    boxHeight: box.height,
    imgWidth: effW,
    imgHeight: effH,
  });

  const off = document.createElement('canvas');
  off.width = Math.max(1, effW);
  off.height = Math.max(1, effH);
  try {
    const octx = off.getContext('2d');
    if (!octx) return;
    octx.translate(off.width / 2, off.height / 2);
    octx.rotate((rotation * Math.PI) / 180);
    octx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    if (grayscaleCopy) applyPhotocopyGrayscale(octx, off.width, off.height);
    ctx.drawImage(off, rect.x, rect.y, rect.width, rect.height);
  } finally {
    off.width = 0;
    off.height = 0;
  }
}

function drawPlaceholderSlot(ctx: CanvasRenderingContext2D, box: PlacementRect, label: string): void {
  ctx.save();
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([6, 4]);
  ctx.fillRect(box.x, box.y, box.width, box.height);
  ctx.strokeRect(box.x, box.y, box.width, box.height);
  ctx.setLineDash([]);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 13px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, box.x + box.width / 2, box.y + box.height / 2);
  ctx.restore();
}

export interface IdCardCanvasRenderParams {
  canvas: HTMLCanvasElement;
  frontImg: HTMLImageElement | null;
  backImg: HTMLImageElement | null;
  frontRotation: 0 | 90 | 180 | 270;
  backRotation: 0 | 90 | 180 | 270;
  watermark: IdCardWatermarkConfig;
  options: IdCardOptions;
  scale: number;
  showPlaceholders?: boolean;
}

function drawSlotOrPlaceholder(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  rotation: 0 | 90 | 180 | 270,
  box: PlacementRect,
  opts: { grayscaleCopy: boolean; showPlaceholder: boolean; label: string }
): void {
  if (img) drawRotatedImageInCanvasBox(ctx, img, rotation, box, opts.grayscaleCopy);
  else if (opts.showPlaceholder) drawPlaceholderSlot(ctx, box, opts.label);
}

export function drawIdCardSheetOnCanvas(p: IdCardCanvasRenderParams): void {
  const [a4W, a4H] = A4_SIZE_PT;
  p.canvas.width = Math.max(1, Math.round(a4W * p.scale));
  p.canvas.height = Math.max(1, Math.round(a4H * p.scale));
  const ctx = p.canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(p.scale, p.scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, a4W, a4H);

  const slots = computeIdCardSlots(a4W, a4H, p.options.sizeMode);
  const toCanvasBox = (b: PlacementRect): PlacementRect => ({
    x: b.x,
    y: a4H - b.y - b.height,
    width: b.width,
    height: b.height,
  });

  const showPlaceholder = Boolean(p.showPlaceholders);
  drawSlotOrPlaceholder(ctx, p.frontImg, p.frontRotation, toCanvasBox(slots.frontBox), {
    grayscaleCopy: p.options.grayscaleCopy,
    showPlaceholder,
    label: '证件正面',
  });
  drawSlotOrPlaceholder(ctx, p.backImg, p.backRotation, toCanvasBox(slots.backBox), {
    grayscaleCopy: p.options.grayscaleCopy,
    showPlaceholder,
    label: '证件反面',
  });

  if (p.watermark.enabled && p.watermark.text.trim()) {
    drawTiledWatermarkOnContext(ctx, {
      text: p.watermark.text.trim(),
      pageWidthPt: a4W,
      pageHeightPt: a4H,
      fontSize: p.watermark.fontSize,
      opacity: p.watermark.opacity,
      angleDeg: p.watermark.angleDeg,
      color: p.watermark.color,
      gapX: 230,
      gapY: 145,
    });
  }
  ctx.restore();
}

export async function buildGeneralImagePdf(params: {
  images: readonly StagedImageItem[];
  options: GeneralPdfBuildOptions;
  outputName?: string;
  onProgress?: (current: number, total: number) => void;
}): Promise<OfficeFileItem> {
  if (params.images.length === 0) throw new Error('请先添加至少一张图片');
  const specs = await Promise.all(params.images.map((item) => toWorkerImageSpec(item)));
  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
  const bytes = await pdfLibWorkerClient.call(
    'buildGeneralImagePdf',
    { images: specs, options: params.options },
    {
      onProgress: (p: { current: number; total: number }) => params.onProgress?.(p.current, p.total),
    }
  );
  return createOfficeFileFromBytes({
    name: params.outputName || `图片合成_${params.images.length}页.pdf`,
    bytes,
    sourceToolId: 'image-to-pdf',
    sourceLabel: '图片转 PDF',
    meta: { pageCount: params.images.length },
  });
}

export async function buildIdCardA4Pdf(params: {
  front: StagedImageItem | null;
  back: StagedImageItem | null;
  watermark: IdCardWatermarkConfig;
  idCardOptions?: IdCardOptions;
  outputName?: string;
}): Promise<OfficeFileItem> {
  if (!params.front && !params.back) throw new Error('请至少上传证件正面或反面照片');
  const idOpts = params.idCardOptions ?? DEFAULT_ID_CARD_OPTIONS;
  const [a4W, a4H] = A4_SIZE_PT;
  const slots = computeIdCardSlots(a4W, a4H, idOpts.sizeMode);
  const [frontSpec, backSpec] = await Promise.all([
    params.front ? toWorkerImageSpec(params.front, idOpts.grayscaleCopy) : Promise.resolve(null),
    params.back ? toWorkerImageSpec(params.back, idOpts.grayscaleCopy) : Promise.resolve(null),
  ]);

  let preRenderedPng: Uint8Array | undefined;
  if (params.watermark.enabled && params.watermark.text.trim() && typeof OffscreenCanvas === 'undefined') {
    const wmLayer = await renderTiledWatermarkPng({
      text: params.watermark.text.trim(),
      pageWidthPt: a4W,
      pageHeightPt: a4H,
      fontSize: params.watermark.fontSize,
      opacity: params.watermark.opacity,
      angleDeg: params.watermark.angleDeg,
      color: params.watermark.color,
      gapX: 230,
      gapY: 145,
      dpr: 2,
    });
    preRenderedPng = wmLayer.pngBytes;
  }

  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
  const bytes = await pdfLibWorkerClient.call('buildIdCardPdf', {
    front: frontSpec,
    back: backSpec,
    frontBox: slots.frontBox,
    backBox: slots.backBox,
    watermark: {
      enabled: params.watermark.enabled,
      text: params.watermark.text,
      fontSize: params.watermark.fontSize,
      opacity: params.watermark.opacity,
      angleDeg: params.watermark.angleDeg,
      color: params.watermark.color,
      preRenderedPng,
    },
  });

  return createOfficeFileFromBytes({
    name: params.outputName || '证件照_A4合拼.pdf',
    bytes,
    sourceToolId: 'image-to-pdf',
    sourceLabel: '证件照 A4 合拼',
    meta: { pageCount: 1 },
  });
}

function loadOptionalStagedImage(item: StagedImageItem | null): Promise<HTMLImageElement | null> {
  if (!item) return Promise.resolve(null);
  return loadBlobAsImage(
    new Blob([toArrayBufferCopy(item.file.bytes)], { type: item.file.mimeType || 'image/png' })
  );
}

export async function buildIdCardA4Png(params: {
  front: StagedImageItem | null;
  back: StagedImageItem | null;
  watermark: IdCardWatermarkConfig;
  idCardOptions?: IdCardOptions;
  outputName?: string;
}): Promise<OfficeFileItem> {
  if (!params.front && !params.back) throw new Error('请至少上传证件正面或反面照片');
  const idOpts = params.idCardOptions ?? DEFAULT_ID_CARD_OPTIONS;
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient } = await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) {
    const [a4W, a4H] = A4_SIZE_PT;
    const slots = computeIdCardSlots(a4W, a4H, idOpts.sizeMode);
    const res = await pdfRenderWorkerClient.call('buildIdCardHighResPng', {
      front: params.front
        ? { bytes: params.front.file.bytes, mimeType: params.front.file.mimeType || 'image/png', rotation: params.front.rotation }
        : null,
      back: params.back
        ? { bytes: params.back.file.bytes, mimeType: params.back.file.mimeType || 'image/png', rotation: params.back.rotation }
        : null,
      frontBox: slots.frontBox,
      backBox: slots.backBox,
      grayscaleCopy: idOpts.grayscaleCopy,
      scale: 3,
      watermark: {
        enabled: params.watermark.enabled,
        text: params.watermark.text,
        fontSize: params.watermark.fontSize,
        opacity: params.watermark.opacity,
        angleDeg: params.watermark.angleDeg,
        color: params.watermark.color,
      },
    });
    return createOfficeFileFromBytes({
      name: params.outputName || '证件照_A4合拼_216dpi.png',
      bytes: res.pngBytes,
      sourceToolId: 'image-to-pdf',
      sourceLabel: '证件照 A4 高清图',
      meta: { width: res.width, height: res.height },
    });
  }

  const [frontImg, backImg] = await Promise.all([
    loadOptionalStagedImage(params.front),
    loadOptionalStagedImage(params.back),
  ]);

  const canvas = document.createElement('canvas');
  try {
    drawIdCardSheetOnCanvas({
      canvas,
      frontImg,
      backImg,
      frontRotation: params.front?.rotation ?? 0,
      backRotation: params.back?.rotation ?? 0,
      watermark: params.watermark,
      options: idOpts,
      scale: 3,
      showPlaceholders: false,
    });
    const width = canvas.width;
    const height = canvas.height;
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('导出证件高清 PNG 失败'))), 'image/png');
    });
    return createOfficeFileFromBytes({
      name: params.outputName || '证件照_A4合拼_216dpi.png',
      bytes: new Uint8Array(await blob.arrayBuffer()),
      sourceToolId: 'image-to-pdf',
      sourceLabel: '证件照 A4 高清图',
      meta: { width, height },
    });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
