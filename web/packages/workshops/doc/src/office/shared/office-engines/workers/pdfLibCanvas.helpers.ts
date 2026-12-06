import {
  computeTiledWatermarkSpacing,
  renderCenteredWatermarkPng,
  renderTextLayerPng,
  renderTiledWatermarkPng,
} from '../canvasText';

const DEFAULT_FONT =
  '"PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", "Noto Sans CJK SC", system-ui, sans-serif';

export function hasOffscreenCanvas(): boolean {
  return typeof OffscreenCanvas !== 'undefined';
}

async function offscreenToPngBytes(canvas: OffscreenCanvas): Promise<Uint8Array> {
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}

function decodeBase64ToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } | null {
  const match = dataUrl.match(/^data:([^;,]+);base64,(.+)$/i);
  if (!match) return null;
  const bin = atob(match[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return { bytes, mime: match[1] };
}

export async function decodeImageBitmapFromBytes(bytes: Uint8Array, mime: string): Promise<ImageBitmap> {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return createImageBitmap(new Blob([copy], { type: mime || 'image/png' }));
}

export async function decodeImageBitmapFromDataUrl(dataUrl: string): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== 'function') return null;
  const parsed = decodeBase64ToBytes(dataUrl);
  if (!parsed) return null;
  return decodeImageBitmapFromBytes(parsed.bytes, parsed.mime);
}

export async function renderTextLayerOffscreen(opts: {
  text: string;
  fontSize?: number;
  color?: string;
  fontWeight?: 'normal' | 'bold' | number;
  paddingX?: number;
  paddingY?: number;
  dpr?: number;
}): Promise<{ pngBytes: Uint8Array; widthPt: number; heightPt: number }> {
  if (!hasOffscreenCanvas()) return renderTextLayerPng(opts);

  const dpr = opts.dpr ?? 3;
  const fontSize = opts.fontSize ?? 14;
  const paddingX = opts.paddingX ?? 12;
  const paddingY = opts.paddingY ?? 8;
  const fontSpec = `${opts.fontWeight ?? 600} ${fontSize}px ${DEFAULT_FONT}`;

  const measure = new OffscreenCanvas(16, 16);
  const mctx = measure.getContext('2d');
  if (!mctx) throw new Error('无法创建离屏测量上下文');
  mctx.font = fontSpec;
  const lines = opts.text.split(/\r?\n/);
  const lineHeight = fontSize * 1.35;
  const maxWidth = Math.max(...lines.map((line) => mctx.measureText(line || ' ').width), fontSize);
  const widthPt = Math.ceil(maxWidth + paddingX * 2);
  const heightPt = Math.ceil(lines.length * lineHeight + paddingY * 2);

  const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(widthPt * dpr)), Math.max(1, Math.ceil(heightPt * dpr)));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建离屏绘图上下文');
  ctx.scale(dpr, dpr);
  ctx.font = fontSpec;
  ctx.fillStyle = opts.color ?? '#1e293b';
  ctx.textBaseline = 'top';
  lines.forEach((line, idx) => ctx.fillText(line, paddingX, paddingY + idx * lineHeight));
  return { pngBytes: await offscreenToPngBytes(canvas), widthPt, heightPt };
}

export async function renderTiledWatermarkOffscreen(opts: {
  text: string;
  pageWidthPt: number;
  pageHeightPt: number;
  fontSize?: number;
  color?: string;
  opacity?: number;
  angleDeg?: number;
  gapX?: number;
  gapY?: number;
  dpr?: number;
}): Promise<{ pngBytes: Uint8Array; widthPt: number; heightPt: number }> {
  if (!hasOffscreenCanvas()) return renderTiledWatermarkPng(opts);

  const dpr = opts.dpr ?? 2;
  const fontSize = opts.fontSize ?? 28;
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.ceil(opts.pageWidthPt * dpr)),
    Math.max(1, Math.ceil(opts.pageHeightPt * dpr))
  );
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建离屏水印上下文');
  ctx.scale(dpr, dpr);

  const lines = opts.text.split(/\r?\n/).filter((l) => l.length > 0);
  const effectiveLines = lines.length > 0 ? lines : [opts.text];
  const lineHeight = fontSize * 1.35;
  ctx.globalAlpha = opts.opacity ?? 0.16;
  ctx.fillStyle = opts.color ?? '#475569';
  ctx.font = `600 ${fontSize}px ${DEFAULT_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const measuredWidth = Math.max(...effectiveLines.map((line) => ctx.measureText(line).width), fontSize);
  const spacing = computeTiledWatermarkSpacing({
    measuredWidth,
    fontSize,
    requestedGapX: opts.gapX,
    requestedGapY: opts.gapY,
    lineCount: effectiveLines.length,
  });
  const diagonal = Math.hypot(opts.pageWidthPt, opts.pageHeightPt);
  ctx.translate(opts.pageWidthPt / 2, opts.pageHeightPt / 2);
  ctx.rotate(((opts.angleDeg ?? -30) * Math.PI) / 180);

  let rowIdx = 0;
  const blockHalfH = ((effectiveLines.length - 1) * lineHeight) / 2;
  for (let y = -diagonal; y <= diagonal; y += spacing.stepY) {
    const rowOffset = rowIdx % 2 === 1 ? spacing.stepX / 2 : 0;
    for (let x = -diagonal - spacing.stepX; x <= diagonal + spacing.stepX; x += spacing.stepX) {
      for (let li = 0; li < effectiveLines.length; li += 1) {
        ctx.fillText(effectiveLines[li], x + rowOffset, y - blockHalfH + li * lineHeight);
      }
    }
    rowIdx += 1;
  }
  return { pngBytes: await offscreenToPngBytes(canvas), widthPt: opts.pageWidthPt, heightPt: opts.pageHeightPt };
}

export async function renderCenteredWatermarkOffscreen(opts: {
  text: string;
  pageWidthPt: number;
  pageHeightPt: number;
  fontSize?: number;
  color?: string;
  opacity?: number;
  angleDeg?: number;
  dpr?: number;
}): Promise<{ pngBytes: Uint8Array; widthPt: number; heightPt: number }> {
  if (!hasOffscreenCanvas()) return renderCenteredWatermarkPng(opts);

  const dpr = opts.dpr ?? 2;
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.ceil(opts.pageWidthPt * dpr)),
    Math.max(1, Math.ceil(opts.pageHeightPt * dpr))
  );
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建离屏水印上下文');
  ctx.scale(dpr, dpr);
  ctx.globalAlpha = opts.opacity ?? 0.22;
  ctx.fillStyle = opts.color ?? '#475569';
  ctx.font = `700 ${opts.fontSize ?? 48}px ${DEFAULT_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.translate(opts.pageWidthPt / 2, opts.pageHeightPt / 2);
  ctx.rotate(((opts.angleDeg ?? -30) * Math.PI) / 180);
  ctx.fillText(opts.text, 0, 0);
  return { pngBytes: await offscreenToPngBytes(canvas), widthPt: opts.pageWidthPt, heightPt: opts.pageHeightPt };
}

export async function renderImageWatermarkOffscreen(params: {
  bitmap: ImageBitmap;
  pageW: number;
  pageH: number;
  opacity: number;
  angleDeg: number;
  layout: 'tile' | 'center';
  imageScale: number;
  gapPx: number;
}): Promise<Uint8Array> {
  const dpr = 2;
  const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(params.pageW * dpr)), Math.max(1, Math.ceil(params.pageH * dpr)));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建图片水印上下文');
  ctx.scale(dpr, dpr);
  ctx.globalAlpha = params.opacity;
  const drawW = Math.max(24, params.pageW * params.imageScale);
  const drawH = (drawW * params.bitmap.height) / Math.max(1, params.bitmap.width);
  ctx.translate(params.pageW / 2, params.pageH / 2);
  ctx.rotate((params.angleDeg * Math.PI) / 180);

  if (params.layout === 'center') {
    ctx.drawImage(params.bitmap, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    const diag = Math.hypot(params.pageW, params.pageH);
    const stepX = Math.max(drawW + 30, params.gapPx);
    const stepY = Math.max(drawH + 30, params.gapPx);
    for (let y = -diag; y <= diag; y += stepY) {
      for (let x = -diag; x <= diag; x += stepX) {
        ctx.drawImage(params.bitmap, x - drawW / 2, y - drawH / 2, drawW, drawH);
      }
    }
  }
  return offscreenToPngBytes(canvas);
}

export async function transcodeImageOffscreen(params: {
  bytes: Uint8Array;
  mimeType: string;
  rotation: 0 | 90 | 180 | 270;
  grayscaleCopy: boolean;
}): Promise<{ format: 'png'; bytes: Uint8Array }> {
  const bitmap = await decodeImageBitmapFromBytes(params.bytes, params.mimeType);
  try {
    const swap = params.rotation === 90 || params.rotation === 270;
    const w = Math.max(1, swap ? bitmap.height : bitmap.width);
    const h = Math.max(1, swap ? bitmap.width : bitmap.height);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: params.grayscaleCopy });
    if (!ctx) throw new Error('无法创建离屏转码上下文');
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate((params.rotation * Math.PI) / 180);
    ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
    ctx.restore();
    if (params.grayscaleCopy) {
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
    return { format: 'png', bytes: await offscreenToPngBytes(canvas) };
  } finally {
    bitmap.close();
  }
}

export async function processAndSliceStampOffscreen(params: {
  dataUrl: string;
  removeWhiteBg: boolean;
  whiteThreshold: number;
  sliceCount?: number;
}): Promise<{ pngBytes: Uint8Array; width: number; height: number; slicePngs?: Uint8Array[] }> {
  const bitmap = await decodeImageBitmapFromDataUrl(params.dataUrl);
  if (!bitmap) throw new Error('无法解码印章图像资源');
  try {
    const w = Math.max(1, bitmap.width);
    const h = Math.max(1, bitmap.height);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: params.removeWhiteBg });
    if (!ctx) throw new Error('无法初始化印章离屏上下文');
    ctx.drawImage(bitmap, 0, 0);

    if (params.removeWhiteBg) {
      const imgData = ctx.getImageData(0, 0, w, h);
      const out = imgData.data;
      const featherStart = Math.max(0, params.whiteThreshold - 26);
      for (let i = 0; i < out.length; i += 4) {
        const a = out[i + 3];
        if (a === 0) continue;
        const minC = Math.min(out[i], out[i + 1], out[i + 2]);
        const sat = Math.max(out[i], out[i + 1], out[i + 2]) - minC;
        if (minC >= params.whiteThreshold && sat <= 32) out[i + 3] = 0;
        else if (minC >= featherStart && sat <= 28) {
          const factor = (params.whiteThreshold - minC) / Math.max(1, params.whiteThreshold - featherStart);
          out[i + 3] = Math.round(a * Math.max(0, Math.min(1, factor)));
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }

    const pngBytes = await offscreenToPngBytes(canvas);
    let slicePngs: Uint8Array[] | undefined;
    if (params.sliceCount && params.sliceCount >= 2) {
      slicePngs = [];
      for (let i = 0; i < params.sliceCount; i += 1) {
        const startX = Math.floor((i * w) / params.sliceCount);
        const endX = Math.floor(((i + 1) * w) / params.sliceCount);
        const sliceW = Math.max(1, endX - startX);
        const sc = new OffscreenCanvas(sliceW, h);
        const sctx = sc.getContext('2d');
        if (!sctx) throw new Error('无法创建骑缝章离屏切片上下文');
        sctx.drawImage(canvas, startX, 0, sliceW, h, 0, 0, sliceW, h);
        slicePngs.push(await offscreenToPngBytes(sc));
      }
    }
    return { pngBytes, width: w, height: h, slicePngs };
  } finally {
    bitmap.close();
  }
}
