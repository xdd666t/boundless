import type { ImageAsset } from '../../../business';
import {
  createImageDataCompat,
  decodeImageToImageData,
  encodeImageData,
  imageDataToCanvas,
} from '../../../shared/wasm';
import type { PaletteColorItem } from '../types';

function parseHexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [0, 0, 0];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((ch) => {
    const s = ch / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function computeContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(parseHexToRgb(fgHex));
  const l2 = relativeLuminance(parseHexToRgb(bgHex));
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return Number(((bright + 0.05) / (dark + 0.05)).toFixed(2));
}

export function mapQrErrorToFriendlyMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (/too big|amount of data|overflow|capacity/i.test(raw)) {
    return '文本内容超出二维码容量上限，请精简字数或降低容错等级（如切换至 L 或 M）';
  }
  if (/input text|empty/i.test(raw)) {
    return '请输入要生成二维码的文本或网址';
  }
  return raw || '生成二维码失败，请检查内容后重试';
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number },
  r: number
): void {
  const { x, y, w, h } = rect;
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawColorProportionStrip(
  ctx: CanvasRenderingContext2D,
  colors: readonly PaletteColorItem[],
  rect: { x: number; y: number; w: number; h: number }
): void {
  const totalPct = colors.reduce((acc, c) => acc + Math.max(0.1, c.percent), 0);
  ctx.save();
  drawRoundedRect(ctx, rect, 7);
  ctx.clip();
  let cx = rect.x;
  for (const c of colors) {
    const segW = (Math.max(0.1, c.percent) / totalPct) * rect.w;
    ctx.fillStyle = c.hex;
    ctx.fillRect(cx, rect.y, Math.ceil(segW) + 1, rect.h);
    cx += segW;
  }
  ctx.restore();
}

function drawPaletteSwatchesBar(
  ctx: CanvasRenderingContext2D,
  colors: readonly PaletteColorItem[],
  rect: { x: number; y: number; w: number; h: number }
): void {
  const count = Math.max(1, colors.length);
  const stripH = 14;
  drawColorProportionStrip(ctx, colors, { x: rect.x, y: rect.y, w: rect.w, h: stripH });

  const gap = 10;
  const cardW = (rect.w - gap * (count - 1)) / count;
  const cardY = rect.y + stripH + 14;
  const swatchH = Math.max(44, rect.h - stripH - 54);
  for (let i = 0; i < colors.length; i += 1) {
    const c = colors[i];
    const x = rect.x + i * (cardW + gap);
    ctx.save();
    drawRoundedRect(ctx, { x, y: cardY, w: cardW, h: swatchH }, 10);
    ctx.fillStyle = c.hex;
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(c.hex.toUpperCase(), x + cardW / 2, cardY + swatchH + 8);
    ctx.fillStyle = '#64748b';
    ctx.font = '500 11px Inter, "PingFang SC", sans-serif';
    ctx.fillText(`${c.percent}%`, x + cardW / 2, cardY + swatchH + 25);
  }
}

function buildFallbackCardImageData(
  width: number,
  height: number,
  colors: readonly PaletteColorItem[]
): ImageData {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = 248;
    buf[i + 1] = 250;
    buf[i + 2] = 252;
    buf[i + 3] = 255;
  }
  const bandTop = Math.floor(height * 0.7);
  const segW = Math.max(1, Math.floor(width / Math.max(1, colors.length)));
  for (let y = bandTop; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idxColor = Math.min(colors.length - 1, Math.floor(x / segW));
      const c = colors[idxColor];
      const off = (y * width + x) * 4;
      buf[off] = c.r;
      buf[off + 1] = c.g;
      buf[off + 2] = c.b;
      buf[off + 3] = 255;
    }
  }
  return createImageDataCompat(buf, width, height);
}

export async function generatePaletteCardPng(
  asset: ImageAsset,
  colors: readonly PaletteColorItem[]
): Promise<{ bytes: Uint8Array; blobUrl: string; width: number; height: number }> {
  if (colors.length === 0) throw new Error('暂无可用主色调，无法生成色卡图');
  const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType);
  const pad = 28;
  const cardW = Math.max(720, Math.min(1440, decoded.width + pad * 2));
  const innerW = cardW - pad * 2;
  const imgH = Math.max(160, Math.min(960, Math.round((innerW * decoded.height) / Math.max(1, decoded.width))));
  const footerH = 140;
  const cardH = pad + imgH + 20 + footerH + pad;
  let finalData: ImageData | null = null;

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = cardW;
    canvas.height = cardH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cardW, cardH);
      const srcCanvas = imageDataToCanvas(decoded.imageData);
      ctx.save();
      drawRoundedRect(ctx, { x: pad, y: pad, w: innerW, h: imgH }, 14);
      ctx.clip();
      ctx.drawImage(srcCanvas, 0, 0, decoded.width, decoded.height, pad, pad, innerW, imgH);
      ctx.restore();
      drawPaletteSwatchesBar(ctx, colors, { x: pad, y: pad + imgH + 20, w: innerW, h: footerH });
      finalData = ctx.getImageData(0, 0, cardW, cardH);
    }
  }

  const encoded = await encodeImageData(
    finalData ?? buildFallbackCardImageData(cardW, cardH, colors),
    { format: 'png', pngLossy: false, oxipngLevel: 2 }
  );
  const copy = new Uint8Array(encoded.bytes.byteLength);
  copy.set(encoded.bytes);
  const blobUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(new Blob([copy.buffer], { type: 'image/png' }))
      : '';
  return { bytes: encoded.bytes, blobUrl, width: cardW, height: cardH };
}
