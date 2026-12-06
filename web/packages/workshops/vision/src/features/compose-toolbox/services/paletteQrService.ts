import { BrowserQRCodeReader } from '@zxing/browser';
import QRCode from 'qrcode';
import { createImageDataCompat, encodeImageData } from '../../../shared/wasm';
import type { PaletteColorItem, QrGenerateOptions } from '../types';

type RgbTuple = [number, number, number];

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

function rgbToHslString(r: number, g: number, b: number): string {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
  }
  return `hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
}

interface BucketInfo {
  pixels: RgbTuple[];
  channel: 0 | 1 | 2;
  maxSpan: number;
  midpoint: number;
}

function inspectBucket(pixels: RgbTuple[]): BucketInfo {
  let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
  for (const [r, g, b] of pixels) {
    if (r < minR) minR = r; if (r > maxR) maxR = r;
    if (g < minG) minG = g; if (g > maxG) maxG = g;
    if (b < minB) minB = b; if (b > maxB) maxB = b;
  }
  const spanR = maxR - minR;
  const spanG = maxG - minG;
  const spanB = maxB - minB;
  if (spanR >= spanG && spanR >= spanB) {
    return { pixels, channel: 0, maxSpan: spanR, midpoint: (minR + maxR) / 2 };
  }
  if (spanG >= spanB) {
    return { pixels, channel: 1, maxSpan: spanG, midpoint: (minG + maxG) / 2 };
  }
  return { pixels, channel: 2, maxSpan: spanB, midpoint: (minB + maxB) / 2 };
}

function splitBucketByRange(info: BucketInfo): [RgbTuple[], RgbTuple[]] {
  const left: RgbTuple[] = [];
  const right: RgbTuple[] = [];
  for (const px of info.pixels) {
    if (px[info.channel] <= info.midpoint) left.push(px);
    else right.push(px);
  }
  return [left, right];
}

function mergeNearPaletteClusters(
  raw: Array<{ r: number; g: number; b: number; count: number }>,
  totalSamples: number
): PaletteColorItem[] {
  const merged: Array<{ rSum: number; gSum: number; bSum: number; count: number }> = [];
  const sorted = [...raw].sort((a, b) => b.count - a.count);
  for (const item of sorted) {
    const match = merged.find((m) => {
      const mr = m.rSum / m.count;
      const mg = m.gSum / m.count;
      const mb = m.bSum / m.count;
      return Math.hypot(mr - item.r, mg - item.g, mb - item.b) <= 12;
    });
    if (match) {
      match.rSum += item.r * item.count;
      match.gSum += item.g * item.count;
      match.bSum += item.b * item.count;
      match.count += item.count;
    } else {
      merged.push({
        rSum: item.r * item.count,
        gSum: item.g * item.count,
        bSum: item.b * item.count,
        count: item.count,
      });
    }
  }
  return merged
    .map((m) => {
      const r = Math.round(m.rSum / m.count);
      const g = Math.round(m.gSum / m.count);
      const b = Math.round(m.bSum / m.count);
      return {
        r, g, b,
        hex: rgbToHex(r, g, b),
        rgb: `rgb(${r}, ${g}, ${b})`,
        hsl: rgbToHslString(r, g, b),
        percent: Number(((m.count / Math.max(1, totalSamples)) * 100).toFixed(1)),
      };
    })
    .sort((a, b) => b.percent - a.percent);
}

export function extractDominantPalette(
  imageData: ImageData,
  maxColors = 8
): PaletteColorItem[] {
  const { data } = imageData;
  const totalPixels = Math.floor(data.length / 4);
  const step = Math.max(1, Math.floor(totalPixels / 12000));
  const samples: RgbTuple[] = [];
  for (let p = 0; p < totalPixels; p += step) {
    const i = p * 4;
    if (data[i + 3] < 32) continue;
    samples.push([data[i], data[i + 1], data[i + 2]]);
  }
  if (samples.length === 0) return [];

  const buckets: BucketInfo[] = [inspectBucket(samples)];
  const target = Math.max(1, Math.min(12, maxColors));
  while (buckets.length < target) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < buckets.length; i += 1) {
      const b = buckets[i];
      if (b.maxSpan <= 0 || b.pixels.length < 2) continue;
      const score = b.maxSpan * Math.sqrt(b.pixels.length);
      if (score > bestScore) { bestScore = score; bestIdx = i; }
    }
    if (bestIdx < 0) break;
    const [picked] = buckets.splice(bestIdx, 1);
    const [left, right] = splitBucketByRange(picked);
    if (left.length === 0 || right.length === 0) {
      buckets.push(picked);
      break;
    }
    buckets.push(inspectBucket(left), inspectBucket(right));
  }

  const centroids = buckets.map((b) => {
    let sr = 0, sg = 0, sb = 0;
    for (const [r, g, bVal] of b.pixels) { sr += r; sg += g; sb += bVal; }
    const n = b.pixels.length;
    return { r: sr / n, g: sg / n, b: sb / n, count: n };
  });
  return mergeNearPaletteClusters(centroids, samples.length);
}

export function buildPaletteCssVariables(colors: readonly PaletteColorItem[]): string {
  const lines = [':root {'];
  colors.forEach((c, idx) => lines.push(`  --palette-${idx + 1}: ${c.hex}; /* ${c.percent}% */`));
  lines.push('}');
  return lines.join('\n');
}

export function buildPaletteTailwindSnippet(colors: readonly PaletteColorItem[]): string {
  const entries = colors.map((c, idx) => `  'brand-${idx + 1}': '${c.hex}',`);
  return `colors: {\n${entries.join('\n')}\n}`;
}

export async function decodeQrFromImageUrl(imageUrl: string): Promise<string> {
  const reader = new BrowserQRCodeReader();
  const result = await reader.decodeFromImageUrl(imageUrl);
  return result.getText();
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [0, 0, 0];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function renderQrMatrixToImageData(opts: QrGenerateOptions): ImageData {
  const qr = QRCode.create(opts.text, { errorCorrectionLevel: opts.errorCorrectionLevel });
  const modules = qr.modules;
  const count = modules.size;
  const quiet = 4;
  const totalMods = count + quiet * 2;
  const size = Math.max(128, Math.min(1024, Math.round(opts.size)));
  const fg = hexToRgbTuple(opts.fgColor);
  const bg = hexToRgbTuple(opts.bgColor);
  const buf = new Uint8ClampedArray(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    const my = Math.floor((y * totalMods) / size) - quiet;
    for (let x = 0; x < size; x += 1) {
      const mx = Math.floor((x * totalMods) / size) - quiet;
      const isDark = mx >= 0 && mx < count && my >= 0 && my < count && Boolean(modules.get(my, mx));
      const col = isDark ? fg : bg;
      const idx = (y * size + x) * 4;
      buf[idx] = col[0];
      buf[idx + 1] = col[1];
      buf[idx + 2] = col[2];
      buf[idx + 3] = 255;
    }
  }
  return createImageDataCompat(buf, size, size);
}

function drawRoundedBoxPath(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number },
  r: number
): void {
  const { x, y, w, h } = rect;
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCoverCenterLogo(
  ctx: CanvasRenderingContext2D,
  logoImage: HTMLImageElement,
  size: number,
  bgColor: string
): void {
  const logoBox = Math.round(size * 0.22);
  const pad = Math.max(4, Math.round(logoBox * 0.14));
  const bx = Math.round((size - logoBox) / 2);
  const by = Math.round((size - logoBox) / 2);
  const frameRadius = Math.max(4, Math.round(logoBox * 0.22));
  const innerRadius = Math.max(2, Math.round(logoBox * 0.16));

  ctx.save();
  drawRoundedBoxPath(
    ctx,
    { x: bx - pad, y: by - pad, w: logoBox + pad * 2, h: logoBox + pad * 2 },
    frameRadius
  );
  ctx.fillStyle = bgColor || '#ffffff';
  ctx.fill();
  ctx.restore();

  const natW = logoImage.naturalWidth || logoImage.width || logoBox;
  const natH = logoImage.naturalHeight || logoImage.height || logoBox;
  const side = Math.min(natW, natH);
  const sx = Math.max(0, Math.round((natW - side) / 2));
  const sy = Math.max(0, Math.round((natH - side) / 2));

  ctx.save();
  drawRoundedBoxPath(ctx, { x: bx, y: by, w: logoBox, h: logoBox }, innerRadius);
  ctx.clip();
  ctx.drawImage(logoImage, sx, sy, side, side, bx, by, logoBox, logoBox);
  ctx.restore();
}

export async function generateQrPng(
  opts: QrGenerateOptions
): Promise<{ bytes: Uint8Array; blobUrl: string; size: number }> {
  const text = opts.text.trim();
  if (!text) throw new Error('请输入要生成二维码的文本或网址');
  const size = Math.max(128, Math.min(1024, Math.round(opts.size)));
  let finalData = renderQrMatrixToImageData({ ...opts, text, size });

  if (opts.logoImage && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.putImageData(finalData, 0, 0);
      drawCoverCenterLogo(ctx, opts.logoImage, size, opts.bgColor);
      finalData = ctx.getImageData(0, 0, size, size);
    }
  }

  const encoded = await encodeImageData(finalData, { format: 'png', pngLossy: false, oxipngLevel: 2 });
  const copy = new Uint8Array(encoded.bytes.byteLength);
  copy.set(encoded.bytes);
  const blobUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(new Blob([copy.buffer], { type: 'image/png' }))
      : '';
  return { bytes: encoded.bytes, blobUrl, size };
}
