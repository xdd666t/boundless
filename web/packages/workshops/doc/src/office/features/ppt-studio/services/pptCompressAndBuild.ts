import { createOfficeFileFromBytes, type OfficeFileItem } from '../../../business';
import {
  loadArchiveWorkerClient,
  loadPdfRenderWorkerClient,
  loadWordPptWorkerClient,
} from '../../../shared/office-engines';
import { getFileExtension, sanitizeFileName, stripFileExtension, toArrayBufferCopy } from '../../../shared/utils';
import {
  PPT_COMPRESS_PRESETS,
  type PptCompressLevel,
  type PptCompressOutcome,
  type PptImageFitMode,
  type PptLayoutPreset,
} from '../types';
import {
  classifyPptxError,
  isRgbaFullyOpaque,
  stripTrailingSlimSuffix,
} from './pptOoxmlRewrite';

const OPAQUE_PNG_THRESHOLD_BYTES = 80 * 1024;

function loadBlobAsImage(blob: Blob, timeoutMs = 1500): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      fn();
    };
    const timer = setTimeout(() => done(() => reject(new Error('图片解码超时'))), timeoutMs);
    img.onload = () => done(() => resolve(img));
    img.onerror = () => done(() => reject(new Error('图片解码失败')));
    img.src = url;
  });
}

async function encodeCanvasToBytes(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Uint8Array | null> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

async function tryOpaquePngToJpeg(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  bestSame: Uint8Array,
  quality: number
): Promise<{ bytes: Uint8Array; convertedToJpg: boolean }> {
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  if (!isRgbaFullyOpaque(rgba)) return { bytes: bestSame, convertedToJpg: false };
  const jpgBytes = await encodeCanvasToBytes(canvas, 'image/jpeg', Math.max(0.82, quality));
  if (jpgBytes && jpgBytes.byteLength < bestSame.byteLength) {
    return { bytes: jpgBytes, convertedToJpg: true };
  }
  return { bytes: bestSame, convertedToJpg: false };
}

async function recompressImageBytes(params: {
  original: Uint8Array;
  ext: string;
  maxDim: number;
  quality: number;
  allowOpaquePngToJpg: boolean;
}): Promise<{ bytes: Uint8Array; convertedToJpg: boolean }> {
  const { original, ext, maxDim, quality, allowOpaquePngToJpg } = params;
  if (typeof document === 'undefined' || (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))) {
    return { bytes: original, convertedToJpg: false };
  }
  const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
  const canvas = document.createElement('canvas');
  try {
    const img = await loadBlobAsImage(new Blob([toArrayBufferCopy(original)], { type: mime }));
    const longest = Math.max(img.naturalWidth, img.naturalHeight, 1);
    const scale = longest > maxDim ? maxDim / longest : 1;
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { bytes: original, convertedToJpg: false };
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const sameFormat = await encodeCanvasToBytes(canvas, mime, quality);
    const bestSame = sameFormat && sameFormat.byteLength < original.byteLength ? sameFormat : original;
    if (allowOpaquePngToJpg && ext === 'png' && original.byteLength > OPAQUE_PNG_THRESHOLD_BYTES && bestSame.byteLength > original.byteLength * 0.85) {
      return await tryOpaquePngToJpeg(canvas, ctx, bestSame, quality);
    }
    return { bytes: bestSame, convertedToJpg: false };
  } catch {
    return { bytes: original, convertedToJpg: false };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function compressPptxPackage(
  bytes: Uint8Array,
  sourceName: string,
  level: PptCompressLevel
): Promise<PptCompressOutcome> {
  const { archiveWorkerClient } = await loadArchiveWorkerClient();
  let mediaEntries: Array<{ name: string; data: Uint8Array }>;
  try {
    mediaEntries = await archiveWorkerClient.call('extractZip', { bytes, prefixFilter: 'ppt/media/' });
  } catch (err) {
    throw new Error(classifyPptxError(err, sourceName, bytes));
  }

  const preset = PPT_COMPRESS_PRESETS[level];
  const allowOpaquePngToJpg = level === 'balanced' || level === 'extreme';
  const imageItems = mediaEntries
    .map(({ name: entryPath, data }) => ({ entryPath, bytes: data, ext: getFileExtension(entryPath) }))
    .filter((item) => item.ext === 'jpg' || item.ext === 'jpeg' || item.ext === 'png');

  let replacements: Array<{ entryPath: string; bytes: Uint8Array }> = [];
  let renames: Array<[string, string]> = [];
  let compressedImages = 0;
  let keptOriginalImages = 0;
  let convertedPngToJpg = 0;

  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient } = await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker() && imageItems.length > 0) {
    const batch = await pdfRenderWorkerClient.call('recompressPptMediaBatch', {
      items: imageItems,
      maxDim: preset.maxDim,
      quality: preset.quality,
      allowOpaquePngToJpg,
    });
    replacements = batch.replacements;
    renames = batch.renames;
    compressedImages = batch.compressedImages;
    keptOriginalImages = batch.keptOriginalImages;
    convertedPngToJpg = batch.convertedPngToJpg;
  } else {
    for (const item of imageItems) {
      const result = await recompressImageBytes({
        original: item.bytes,
        ext: item.ext,
        maxDim: preset.maxDim,
        quality: preset.quality,
        allowOpaquePngToJpg,
      });
      if (result.bytes.byteLength < item.bytes.byteLength) {
        replacements.push({ entryPath: item.entryPath, bytes: result.bytes });
        compressedImages += 1;
        if (result.convertedToJpg) {
          const oldBase = item.entryPath.slice(item.entryPath.lastIndexOf('/') + 1);
          renames.push([oldBase, oldBase.replace(/\.png$/i, '.jpg')]);
          convertedPngToJpg += 1;
        }
      } else {
        keptOriginalImages += 1;
      }
    }
  }

  const packed = await archiveWorkerClient.call('repackPptxEntries', { bytes, replacements, renames });
  const preventedInflation = packed.byteLength >= bytes.byteLength;
  const finalBytes = preventedInflation ? new Uint8Array(bytes) : packed;
  const cleanStem = stripTrailingSlimSuffix(stripFileExtension(sourceName));
  const outputFile = createOfficeFileFromBytes({
    name: `${cleanStem}_瘦身版.pptx`,
    bytes: finalBytes,
    sourceLabel: 'PPT 压缩瘦身',
  });
  return {
    outputFile,
    beforeBytes: bytes.byteLength,
    afterBytes: finalBytes.byteLength,
    compressedImages,
    keptOriginalImages,
    convertedPngToJpg,
    preventedInflation,
  };
}

export async function buildPptxFromImages(params: {
  files: readonly OfficeFileItem[];
  layout: PptLayoutPreset;
  fitMode: PptImageFitMode;
  backgroundColor: string;
  showFileNameCaption: boolean;
  title?: string;
  generateCover?: boolean;
  showPageNumber?: boolean;
}): Promise<OfficeFileItem> {
  if (params.files.length === 0) throw new Error('请至少添加 1 张图片');
  const { wordPptWorkerClient } = await loadWordPptWorkerClient();
  const outBytes = await wordPptWorkerClient.call('buildPptxFromImages', {
    files: params.files.map((f) => ({ name: f.name, bytes: f.bytes, mimeType: f.mimeType || 'image/png' })),
    layout: params.layout,
    fitMode: params.fitMode,
    backgroundColor: params.backgroundColor,
    showFileNameCaption: params.showFileNameCaption,
    title: params.title,
    generateCover: params.generateCover,
    showPageNumber: params.showPageNumber,
  });
  const totalSlides = params.files.length + (params.generateCover ? 1 : 0);
  const cleanTitle = params.title?.trim() || '';
  const defaultStem = `图集演示_${totalSlides}页`;
  const safeStem = cleanTitle ? sanitizeFileName(cleanTitle, defaultStem) : defaultStem;
  return createOfficeFileFromBytes({ name: `${safeStem}.pptx`, bytes: outBytes, sourceLabel: '图生 PPT' });
}
