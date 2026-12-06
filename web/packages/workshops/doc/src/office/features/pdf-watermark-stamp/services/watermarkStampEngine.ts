import {
  loadPdfJsEngine,
  loadPdfLibWorkerClient,
  loadPdfRenderWorkerClient,
  sliceStampImagePngs,
} from '../../../shared/office-engines';
import { stripFileExtension, toArrayBufferCopy } from '../../../shared/utils';
import type {
  EnabledLayersMap,
  HeaderFooterConfig,
  PdfPreviewSnapshot,
  StampConfig,
  WatermarkConfig,
} from '../types';
import {
  formatHeaderFooterText,
  removeWhiteBackgroundFromRgba,
  resolveActiveStampDataUrl,
  resolveTargetPageIndices,
} from './stampGeometry';

const OUTPUT_SUFFIX_RE = /(?:_(?:水印|页码|签章|骑缝章|已处理))+$/;

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法解码图片资源'));
    img.src = src;
  });
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((res) => (res ? resolve(res) : reject(new Error('PNG 编码失败'))), 'image/png');
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function renderPdfPreviewPage(
  bytes: Uint8Array,
  pageNum = 1
): Promise<PdfPreviewSnapshot> {
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    const res = await pdfRenderWorkerClient.call('renderSinglePage', {
      bytes,
      pageNum,
      scale: 1.45,
      format: 'image/png',
      quality: 0.92,
      useDocCache: true,
      cMapConfig,
    });
    const blob = new Blob([toArrayBufferCopy(res.bytes)], { type: 'image/png' });
    return {
      imageUrl: URL.createObjectURL(blob),
      pageNum: res.pageNum,
      totalPages: res.totalPages,
      widthPt: res.widthPt,
      heightPt: res.heightPt,
    };
  }
  const { openPdfJsDocument, renderPdfPageToBlob } = await loadPdfJsEngine();
  const pdfDoc = await openPdfJsDocument(bytes);
  try {
    const safePage = Math.min(Math.max(1, pageNum), pdfDoc.numPages);
    const page = await pdfDoc.getPage(safePage);
    const vp = page.getViewport({ scale: 1 });
    const blob = await renderPdfPageToBlob(page, 'image/png', 0.92, 1.45);
    page.cleanup();
    return {
      imageUrl: URL.createObjectURL(blob),
      pageNum: safePage,
      totalPages: pdfDoc.numPages,
      widthPt: vp.width,
      heightPt: vp.height,
    };
  } finally {
    await pdfDoc.destroy();
  }
}

export async function processStampPreviewUrl(
  rawDataUrl: string,
  removeWhiteBg: boolean,
  whiteThreshold: number,
  signal?: AbortSignal
): Promise<{ url: string; isObjectUrl: boolean }> {
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient } = await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) {
    const res = await pdfRenderWorkerClient.call(
      'removeWhiteBgStamp',
      { rawDataUrl, removeWhiteBg, whiteThreshold },
      { signal }
    );
    const url = URL.createObjectURL(new Blob([toArrayBufferCopy(res.pngBytes)], { type: 'image/png' }));
    return { url, isObjectUrl: true };
  }
  const res = await processStampSourceImage(rawDataUrl, removeWhiteBg, whiteThreshold);
  return { url: res.previewDataUrl, isObjectUrl: false };
}

export async function processStampSourceImage(
  rawDataUrl: string,
  removeWhiteBg: boolean,
  whiteThreshold: number
): Promise<{ canvas: HTMLCanvasElement; pngBytes: Uint8Array; previewDataUrl: string; width: number; height: number }> {
  const img = await loadHtmlImage(rawDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, img.naturalWidth);
  canvas.height = Math.max(1, img.naturalHeight);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化印章图像处理上下文');
  ctx.drawImage(img, 0, 0);
  if (removeWhiteBg) {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const cleaned = removeWhiteBackgroundFromRgba(imgData.data, whiteThreshold);
    imgData.data.set(cleaned);
    ctx.putImageData(imgData, 0, 0);
  }
  const pngBytes = await canvasToPngBytes(canvas);
  return {
    canvas,
    pngBytes,
    previewDataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
  };
}

export interface PreparedStampAsset {
  canvas?: HTMLCanvasElement;
  pngBytes: Uint8Array;
  width: number;
  height: number;
  slicePngs?: Uint8Array[];
}

async function resolvePageCountViaWorker(bytes: Uint8Array): Promise<number> {
  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
  return pdfLibWorkerClient.call('getPdfPageCount', { bytes });
}

function buildWatermarkLayerPayload(config: WatermarkConfig, totalPages: number) {
  const targetPageIndices = resolveTargetPageIndices(totalPages, config.scope, config.rangeText);
  if (targetPageIndices.length === 0) throw new Error('所选水印页码范围无效，请检查页码设置');
  if (config.kind === 'image' && !config.imageDataUrl) throw new Error('请先上传水印图片');
  if (config.kind === 'text' && !config.text.trim()) throw new Error('请输入水印文字');
  return {
    kind: config.kind,
    text: config.text,
    layout: config.layout,
    fontSize: config.fontSize,
    color: config.color,
    opacity: config.opacity,
    angleDeg: config.angleDeg,
    gapPx: config.gapPx,
    imageDataUrl: config.imageDataUrl ?? null,
    imageScale: config.imageScale,
    targetPageIndices,
  };
}

function buildHeaderFooterLayerPayload(config: HeaderFooterConfig, totalPages: number) {
  if (!config.template.trim()) throw new Error('请输入页眉页脚模板内容');
  const skip = Math.max(0, Math.min(config.skipPages, Math.max(0, totalPages - 1)));
  const effectiveTotal = Math.max(1, totalPages - skip);
  const items: Array<{ pageIndex: number; text: string }> = [];
  for (let i = skip; i < totalPages; i += 1) {
    items.push({
      pageIndex: i,
      text: formatHeaderFooterText(config.template, i - skip, effectiveTotal, config.startNumber),
    });
  }
  return {
    skipPages: skip,
    items,
    position: config.position,
    fontSize: config.fontSize,
    color: config.color,
    marginPt: config.marginPt,
  };
}

async function buildStampLayerPayload(
  config: StampConfig,
  totalPages: number,
  currentPageNum: number,
  preProcessed?: PreparedStampAsset
) {
  const activeUrl = resolveActiveStampDataUrl(config);
  const shouldRemoveBg = config.sourceKind === 'upload' && config.removeWhiteBg;
  if (!preProcessed && !activeUrl) throw new Error('请先手写签名或上传印章图片');

  let straddleStartIdx = 0;
  let straddleEndIdx = 1;
  let targetPageIndices: number[] = [];

  if (config.placementMode === 'straddle') {
    if (totalPages < 2) throw new Error('跨页骑缝章至少需要涵盖 2 页文档');
    straddleStartIdx = Math.max(0, Math.min(totalPages - 2, config.straddleStartPage - 1));
    straddleEndIdx = Math.max(straddleStartIdx + 1, Math.min(totalPages - 1, config.straddleEndPage - 1));
  } else {
    targetPageIndices = resolveTargetPageIndices(totalPages, config.scope, config.rangeText, currentPageNum);
    if (targetPageIndices.length === 0) throw new Error('所选盖章页码范围无效');
  }

  let resolvedPre = preProcessed
    ? {
        pngBytes: preProcessed.pngBytes,
        width: preProcessed.width,
        height: preProcessed.height,
        slicePngs: preProcessed.slicePngs,
      }
    : undefined;

  if (config.placementMode === 'straddle' && preProcessed && !preProcessed.slicePngs && preProcessed.canvas) {
    const sliceCount = straddleEndIdx - straddleStartIdx + 1;
    resolvedPre = {
      pngBytes: preProcessed.pngBytes,
      width: preProcessed.width,
      height: preProcessed.height,
      slicePngs: await sliceStampImagePngs(preProcessed.canvas, sliceCount),
    };
  } else if (!resolvedPre && activeUrl && typeof OffscreenCanvas === 'undefined') {
    const processed = await processStampSourceImage(activeUrl, shouldRemoveBg, config.whiteThreshold);
    const slicePngs =
      config.placementMode === 'straddle'
        ? await sliceStampImagePngs(processed.canvas, straddleEndIdx - straddleStartIdx + 1)
        : undefined;
    resolvedPre = { pngBytes: processed.pngBytes, width: processed.width, height: processed.height, slicePngs };
  }

  return {
    placementMode: config.placementMode,
    widthPt: config.widthPt,
    opacity: config.opacity,
    posXRatio: config.posXRatio,
    posYRatio: config.posYRatio,
    straddleStartIdx,
    straddleEndIdx,
    straddleTopRatio: config.straddleTopRatio,
    targetPageIndices,
    rawDataUrl: activeUrl,
    removeWhiteBg: shouldRemoveBg,
    whiteThreshold: config.whiteThreshold,
    preProcessed: resolvedPre,
  };
}

export async function applyWatermarkToPdf(bytes: Uint8Array, config: WatermarkConfig): Promise<Uint8Array> {
  const totalPages = await resolvePageCountViaWorker(bytes);
  const watermark = buildWatermarkLayerPayload(config, totalPages);
  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
  return pdfLibWorkerClient.call('applyCompositeLayers', { bytes, watermark });
}

export async function applyHeaderFooterToPdf(bytes: Uint8Array, config: HeaderFooterConfig): Promise<Uint8Array> {
  const totalPages = await resolvePageCountViaWorker(bytes);
  const headerFooter = buildHeaderFooterLayerPayload(config, totalPages);
  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
  return pdfLibWorkerClient.call('applyCompositeLayers', { bytes, headerFooter });
}

export async function applyStampToPdf(
  bytes: Uint8Array,
  config: StampConfig,
  preProcessed?: PreparedStampAsset,
  currentPageNum = 1
): Promise<Uint8Array> {
  const totalPages = await resolvePageCountViaWorker(bytes);
  const stamp = await buildStampLayerPayload(config, totalPages, currentPageNum, preProcessed);
  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
  return pdfLibWorkerClient.call('applyCompositeLayers', { bytes, stamp });
}

export function buildCompositeOutputName(
  sourceName: string,
  enabledLayers: EnabledLayersMap,
  stamp: Pick<StampConfig, 'placementMode'>
): string {
  const cleanStem = stripFileExtension(sourceName).replace(OUTPUT_SUFFIX_RE, '') || stripFileExtension(sourceName);
  const activeCount = Number(enabledLayers.watermark) + Number(enabledLayers['header-footer']) + Number(enabledLayers.stamp);
  if (activeCount > 1) return `${cleanStem}_已处理.pdf`;
  if (enabledLayers.watermark) return `${cleanStem}_水印.pdf`;
  if (enabledLayers['header-footer']) return `${cleanStem}_页码.pdf`;
  if (enabledLayers.stamp) {
    return `${cleanStem}_${stamp.placementMode === 'straddle' ? '骑缝章' : '签章'}.pdf`;
  }
  return `${cleanStem}_已处理.pdf`;
}

export async function applyCompositeLayersToPdf(params: {
  bytes: Uint8Array;
  enabledLayers: EnabledLayersMap;
  watermark: WatermarkConfig;
  headerFooter: HeaderFooterConfig;
  stamp: StampConfig;
  currentPageNum?: number;
  preProcessedStamp?: PreparedStampAsset;
}): Promise<{ bytes: Uint8Array; appliedLabels: string[] }> {
  const appliedLabels: string[] = [];
  if (params.enabledLayers.watermark) appliedLabels.push('水印');
  if (params.enabledLayers['header-footer']) appliedLabels.push('页码');
  if (params.enabledLayers.stamp) {
    appliedLabels.push(params.stamp.placementMode === 'straddle' ? '骑缝章' : '签章');
  }
  if (appliedLabels.length === 0) {
    throw new Error('请至少启用 1 个需要合成的图层（水印、页码或签章）');
  }

  const totalPages = await resolvePageCountViaWorker(params.bytes);
  const watermark = params.enabledLayers.watermark
    ? buildWatermarkLayerPayload(params.watermark, totalPages)
    : undefined;
  const headerFooter = params.enabledLayers['header-footer']
    ? buildHeaderFooterLayerPayload(params.headerFooter, totalPages)
    : undefined;
  const stamp = params.enabledLayers.stamp
    ? await buildStampLayerPayload(params.stamp, totalPages, params.currentPageNum ?? 1, params.preProcessedStamp)
    : undefined;

  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
  const bytes = await pdfLibWorkerClient.call('applyCompositeLayers', {
    bytes: params.bytes,
    watermark,
    headerFooter,
    stamp,
  });
  return { bytes, appliedLabels };
}
