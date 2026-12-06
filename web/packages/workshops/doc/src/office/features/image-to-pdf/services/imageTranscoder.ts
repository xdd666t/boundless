import { toArrayBufferCopy } from '../../../shared/utils';
import type { IdCardSizeMode, MarginPreset, PageOrientation, PageSizePreset } from '../types';

const PT_PER_MM = 72 / 25.4;

export const A4_SIZE_PT: readonly [number, number] = [595.28, 841.89];
export const A3_SIZE_PT: readonly [number, number] = [841.89, 1190.55];

/** Exact Chinese national ID card standard: 85.6mm × 54mm */
export const ID_CARD_STD_WIDTH_PT = Number((85.6 * PT_PER_MM).toFixed(2));
export const ID_CARD_STD_HEIGHT_PT = Number((54 * PT_PER_MM).toFixed(2));
export const ID_CARD_ENLARGED_WIDTH_PT = Number((ID_CARD_STD_WIDTH_PT * 1.25).toFixed(2));
export const ID_CARD_ENLARGED_HEIGHT_PT = Number((ID_CARD_STD_HEIGHT_PT * 1.25).toFixed(2));

export type NativePdfImageFormat = 'png' | 'jpeg';

export interface PreparedPdfImage {
  format: NativePdfImageFormat;
  bytes: Uint8Array;
}

export function detectNativePdfImageFormat(bytes: Uint8Array): NativePdfImageFormat | null {
  if (bytes.length >= 8) {
    const isPng =
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;
    if (isPng) return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  return null;
}

export function loadBlobAsImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('无法解码图片文件，请确认图片未损坏'));
    };
    img.src = url;
  });
}

export function applyPhotocopyGrayscale(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  const imageData = ctx.getImageData(0, 0, safeW, safeH);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const boosted = Math.max(0, Math.min(255, Math.round((lum - 128) * 1.18 + 138)));
    data[i] = boosted;
    data[i + 1] = boosted;
    data[i + 2] = boosted;
  }
  ctx.putImageData(imageData, 0, 0);
}

async function transcodeViaCanvas(
  bytes: Uint8Array,
  mimeType: string,
  rotation: 0 | 90 | 180 | 270,
  grayscaleCopy: boolean
): Promise<PreparedPdfImage> {
  const img = await loadBlobAsImage(
    new Blob([toArrayBufferCopy(bytes)], { type: mimeType || 'image/png' })
  );
  const swap = rotation === 90 || rotation === 270;
  const w = swap ? img.naturalHeight : img.naturalWidth;
  const h = swap ? img.naturalWidth : img.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, w);
  canvas.height = Math.max(1, h);
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法初始化图片转码 Canvas 上下文');
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();
    if (grayscaleCopy) applyPhotocopyGrayscale(ctx, canvas.width, canvas.height);

    const outBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('图片转码 PNG 失败'))), 'image/png');
    });
    return { format: 'png', bytes: new Uint8Array(await outBlob.arrayBuffer()) };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function prepareImageForPdf(
  bytes: Uint8Array,
  mimeType: string,
  rotation: 0 | 90 | 180 | 270,
  grayscaleCopy = false
): Promise<PreparedPdfImage> {
  const nativeFormat = detectNativePdfImageFormat(bytes);
  if (nativeFormat && rotation === 0 && !grayscaleCopy) {
    return { format: nativeFormat, bytes };
  }
  return transcodeViaCanvas(bytes, mimeType, rotation, grayscaleCopy);
}

export function resolveMarginPt(preset: MarginPreset): number {
  if (preset === 'none') return 0;
  if (preset === 'narrow') return 18;
  return 36;
}

export function resolvePageDimensions(
  pageSize: PageSizePreset,
  orientation: PageOrientation,
  imgWidth: number,
  imgHeight: number
): [number, number] {
  if (pageSize === 'fit') {
    return [Math.max(72, imgWidth * 0.75), Math.max(72, imgHeight * 0.75)];
  }
  const [baseW, baseH] = pageSize === 'a3' ? A3_SIZE_PT : A4_SIZE_PT;
  const wantLandscape =
    orientation === 'landscape' || (orientation === 'auto' && imgWidth > imgHeight);
  return wantLandscape ? [baseH, baseW] : [baseW, baseH];
}

export interface PlacementRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function computeImagePlacement(params: {
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  imgWidth: number;
  imgHeight: number;
}): PlacementRect {
  const safeW = Math.max(1, params.imgWidth);
  const safeH = Math.max(1, params.imgHeight);
  const scale = Math.min(params.boxWidth / safeW, params.boxHeight / safeH);
  const width = safeW * scale;
  const height = safeH * scale;
  return {
    x: params.boxX + (params.boxWidth - width) / 2,
    y: params.boxY + (params.boxHeight - height) / 2,
    width,
    height,
  };
}

export function computeIdCardSlots(
  a4Width = A4_SIZE_PT[0],
  a4Height = A4_SIZE_PT[1],
  sizeMode: IdCardSizeMode = 'standard-1to1'
): {
  frontBox: PlacementRect;
  backBox: PlacementRect;
} {
  const slotWidth =
    sizeMode === 'enlarged-125' ? ID_CARD_ENLARGED_WIDTH_PT : ID_CARD_STD_WIDTH_PT;
  const slotHeight =
    sizeMode === 'enlarged-125' ? ID_CARD_ENLARGED_HEIGHT_PT : ID_CARD_STD_HEIGHT_PT;
  const gapY = sizeMode === 'enlarged-125' ? 54 : 64;
  const totalHeight = slotHeight * 2 + gapY;
  const startY = (a4Height - totalHeight) / 2;
  const x = (a4Width - slotWidth) / 2;

  return {
    frontBox: { x, y: startY + slotHeight + gapY, width: slotWidth, height: slotHeight },
    backBox: { x, y: startY, width: slotWidth, height: slotHeight },
  };
}
