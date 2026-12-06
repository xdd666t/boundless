import { computeTiledWatermarkSpacing } from '../canvasText';

const DEFAULT_FONT =
  '"PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", "Noto Sans CJK SC", system-ui, sans-serif';
const OPAQUE_PNG_THRESHOLD_BYTES = 80 * 1024;
const A4_PT: readonly [number, number] = [595.28, 841.89];

export interface RecompressPptMediaRequest {
  items: Array<{ entryPath: string; bytes: Uint8Array; ext: string }>;
  maxDim: number;
  quality: number;
  allowOpaquePngToJpg: boolean;
}

export interface RecompressPptMediaResult {
  replacements: Array<{ entryPath: string; bytes: Uint8Array }>;
  renames: Array<[string, string]>;
  compressedImages: number;
  keptOriginalImages: number;
  convertedPngToJpg: number;
}

export interface RemoveWhiteBgStampRequest {
  rawDataUrl: string;
  removeWhiteBg: boolean;
  whiteThreshold: number;
}

export interface RemoveWhiteBgStampResult {
  pngBytes: Uint8Array;
  width: number;
  height: number;
}

export interface IdCardHighResPngRequest {
  front: { bytes: Uint8Array; mimeType: string; rotation: 0 | 90 | 180 | 270 } | null;
  back: { bytes: Uint8Array; mimeType: string; rotation: 0 | 90 | 180 | 270 } | null;
  frontBox: { x: number; y: number; width: number; height: number };
  backBox: { x: number; y: number; width: number; height: number };
  grayscaleCopy: boolean;
  scale: number;
  watermark: {
    enabled: boolean;
    text: string;
    fontSize: number;
    opacity: number;
    angleDeg: number;
    color: string;
  };
}

function isRgbaFullyOpaque(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 255) return false;
  }
  return rgba.length >= 4;
}

function decodeBase64DataUrl(dataUrl: string): { bytes: Uint8Array; mime: string } | null {
  const m = dataUrl.match(/^data:([^;,]+);base64,(.+)$/i);
  if (!m) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return { bytes, mime: m[1] };
}

async function decodeBitmap(bytes: Uint8Array, mime: string): Promise<ImageBitmap> {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return createImageBitmap(new Blob([copy], { type: mime || 'image/png' }));
}

async function encodeOffscreen(canvas: OffscreenCanvas, mime: string, quality: number): Promise<Uint8Array> {
  const blob = await canvas.convertToBlob({ type: mime, quality });
  return new Uint8Array(await blob.arrayBuffer());
}

async function recompressSinglePptImage(params: {
  original: Uint8Array;
  ext: string;
  maxDim: number;
  quality: number;
  allowOpaquePngToJpg: boolean;
}): Promise<{ bytes: Uint8Array; convertedToJpg: boolean }> {
  const { original, ext, maxDim, quality, allowOpaquePngToJpg } = params;
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap !== 'function') {
    return { bytes: original, convertedToJpg: false };
  }
  const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await decodeBitmap(original, mime);
    const longest = Math.max(bitmap.width, bitmap.height, 1);
    const scale = longest > maxDim ? maxDim / longest : 1;
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: allowOpaquePngToJpg && ext === 'png' });
    if (!ctx) return { bytes: original, convertedToJpg: false };
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(bitmap, 0, 0, w, h);
    const sameFormat = await encodeOffscreen(canvas, mime, quality);
    const bestSame = sameFormat.byteLength < original.byteLength ? sameFormat : original;
    if (
      allowOpaquePngToJpg &&
      ext === 'png' &&
      original.byteLength > OPAQUE_PNG_THRESHOLD_BYTES &&
      bestSame.byteLength > original.byteLength * 0.85
    ) {
      const rgba = ctx.getImageData(0, 0, w, h).data;
      if (isRgbaFullyOpaque(rgba)) {
        const jpgBytes = await encodeOffscreen(canvas, 'image/jpeg', Math.max(0.82, quality));
        if (jpgBytes.byteLength < bestSame.byteLength) {
          return { bytes: jpgBytes, convertedToJpg: true };
        }
      }
    }
    return { bytes: bestSame, convertedToJpg: false };
  } catch {
    return { bytes: original, convertedToJpg: false };
  } finally {
    bitmap?.close();
  }
}

export async function recompressPptMediaBatch(req: RecompressPptMediaRequest): Promise<RecompressPptMediaResult> {
  const replacements: Array<{ entryPath: string; bytes: Uint8Array }> = [];
  const renames: Array<[string, string]> = [];
  let compressedImages = 0;
  let keptOriginalImages = 0;
  let convertedPngToJpg = 0;

  for (const item of req.items) {
    const res = await recompressSinglePptImage({
      original: item.bytes,
      ext: item.ext,
      maxDim: req.maxDim,
      quality: req.quality,
      allowOpaquePngToJpg: req.allowOpaquePngToJpg,
    });
    if (res.bytes.byteLength < item.bytes.byteLength) {
      replacements.push({ entryPath: item.entryPath, bytes: res.bytes });
      compressedImages += 1;
      if (res.convertedToJpg) {
        const oldBase = item.entryPath.slice(item.entryPath.lastIndexOf('/') + 1);
        renames.push([oldBase, oldBase.replace(/\.png$/i, '.jpg')]);
        convertedPngToJpg += 1;
      }
    } else {
      keptOriginalImages += 1;
    }
  }
  return { replacements, renames, compressedImages, keptOriginalImages, convertedPngToJpg };
}

export async function removeWhiteBgStampOffscreen(req: RemoveWhiteBgStampRequest): Promise<RemoveWhiteBgStampResult> {
  const decoded = decodeBase64DataUrl(req.rawDataUrl);
  if (!decoded) throw new Error('无法解码印章图片数据');
  const bitmap = await decodeBitmap(decoded.bytes, decoded.mime);
  try {
    const w = Math.max(1, bitmap.width);
    const h = Math.max(1, bitmap.height);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: req.removeWhiteBg });
    if (!ctx) throw new Error('无法初始化离屏印章画布');
    ctx.drawImage(bitmap, 0, 0);
    if (req.removeWhiteBg) {
      const imgData = ctx.getImageData(0, 0, w, h);
      const out = imgData.data;
      const threshold = req.whiteThreshold;
      const featherStart = Math.max(0, threshold - 26);
      for (let i = 0; i < out.length; i += 4) {
        const a = out[i + 3];
        if (a === 0) continue;
        const minC = Math.min(out[i], out[i + 1], out[i + 2]);
        const sat = Math.max(out[i], out[i + 1], out[i + 2]) - minC;
        if (minC >= threshold && sat <= 32) out[i + 3] = 0;
        else if (minC >= featherStart && sat <= 28) {
          const factor = (threshold - minC) / Math.max(1, threshold - featherStart);
          out[i + 3] = Math.round(a * Math.max(0, Math.min(1, factor)));
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }
    return { pngBytes: await encodeOffscreen(canvas, 'image/png', 1), width: w, height: h };
  } finally {
    bitmap.close();
  }
}

function applyGrayscaleOnOffscreen(ctx: OffscreenCanvasRenderingContext2D, w: number, h: number): void {
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const boosted = Math.max(0, Math.min(255, Math.round((lum - 128) * 1.18 + 138)));
    data[i] = boosted;
    data[i + 1] = boosted;
    data[i + 2] = boosted;
  }
  ctx.putImageData(imgData, 0, 0);
}

async function drawSlotBitmap(
  ctx: OffscreenCanvasRenderingContext2D,
  slot: { bytes: Uint8Array; mimeType: string; rotation: 0 | 90 | 180 | 270 },
  box: { x: number; y: number; width: number; height: number },
  grayscaleCopy: boolean
): Promise<void> {
  const bitmap = await decodeBitmap(slot.bytes, slot.mimeType);
  try {
    const swap = slot.rotation === 90 || slot.rotation === 270;
    const effW = Math.max(1, swap ? bitmap.height : bitmap.width);
    const effH = Math.max(1, swap ? bitmap.width : bitmap.height);
    const scale = Math.min(box.width / effW, box.height / effH);
    const dw = effW * scale;
    const dh = effH * scale;
    const dx = box.x + (box.width - dw) / 2;
    const dy = box.y + (box.height - dh) / 2;

    const off = new OffscreenCanvas(effW, effH);
    const octx = off.getContext('2d', { willReadFrequently: grayscaleCopy });
    if (!octx) return;
    octx.translate(effW / 2, effH / 2);
    octx.rotate((slot.rotation * Math.PI) / 180);
    octx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
    if (grayscaleCopy) applyGrayscaleOnOffscreen(octx, effW, effH);
    ctx.drawImage(off, dx, dy, dw, dh);
  } finally {
    bitmap.close();
  }
}

export async function buildIdCardHighResPngOffscreen(
  req: IdCardHighResPngRequest
): Promise<{ pngBytes: Uint8Array; width: number; height: number }> {
  const [a4W, a4H] = A4_PT;
  const width = Math.max(1, Math.round(a4W * req.scale));
  const height = Math.max(1, Math.round(a4H * req.scale));
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建证件照离屏画布');

  ctx.scale(req.scale, req.scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, a4W, a4H);

  const toTopOrigin = (b: { x: number; y: number; width: number; height: number }) => ({
    x: b.x,
    y: a4H - b.y - b.height,
    width: b.width,
    height: b.height,
  });
  if (req.front) await drawSlotBitmap(ctx, req.front, toTopOrigin(req.frontBox), req.grayscaleCopy);
  if (req.back) await drawSlotBitmap(ctx, req.back, toTopOrigin(req.backBox), req.grayscaleCopy);

  if (req.watermark.enabled && req.watermark.text.trim()) {
    const lines = req.watermark.text.trim().split(/\r?\n/).filter(Boolean);
    const fontSize = req.watermark.fontSize;
    const lineHeight = fontSize * 1.35;
    ctx.save();
    ctx.globalAlpha = req.watermark.opacity;
    ctx.fillStyle = req.watermark.color;
    ctx.font = `600 ${fontSize}px ${DEFAULT_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const measuredWidth = Math.max(...lines.map((l) => ctx.measureText(l).width), fontSize);
    const spacing = computeTiledWatermarkSpacing({ measuredWidth, fontSize, requestedGapX: 230, requestedGapY: 145, lineCount: lines.length });
    const diag = Math.hypot(a4W, a4H);
    ctx.translate(a4W / 2, a4H / 2);
    ctx.rotate((req.watermark.angleDeg * Math.PI) / 180);
    let rowIdx = 0;
    const blockHalfH = ((lines.length - 1) * lineHeight) / 2;
    for (let y = -diag; y <= diag; y += spacing.stepY) {
      const rowOffset = rowIdx % 2 === 1 ? spacing.stepX / 2 : 0;
      for (let x = -diag - spacing.stepX; x <= diag + spacing.stepX; x += spacing.stepX) {
        lines.forEach((line, li) => ctx.fillText(line, x + rowOffset, y - blockHalfH + li * lineHeight));
      }
      rowIdx += 1;
    }
    ctx.restore();
  }
  return { pngBytes: await encodeOffscreen(canvas, 'image/png', 1), width, height };
}
