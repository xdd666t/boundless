import { encodeImageData } from '../../../shared/wasm';
import type {
  AnnotationItem,
  FloatingWatermarkItem,
  MarkupScene,
  MockupLayoutMetrics,
  PrivacyRegion,
  TiledWatermarkConfig,
} from '../types';
import {
  computeLinearGradientPoints,
  extractAdaptiveMockupPalette,
  resolveMockupAppearance,
  sampleImageToSmallImageData,
  type MockupResolvedAppearance,
} from './adaptiveMockupPalette';
import { computeMockupLayout } from './markupHistory';

export function buildPrivacyRegionCanvas(
  sourceImg: HTMLImageElement,
  region: PrivacyRegion
): HTMLCanvasElement {
  const rw = Math.max(2, Math.round(region.width));
  const rh = Math.max(2, Math.round(region.height));
  const out = document.createElement('canvas');
  out.width = rw;
  out.height = rh;
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  const ix0 = Math.max(0, Math.round(region.x));
  const iy0 = Math.max(0, Math.round(region.y));
  const ix1 = Math.min(sourceImg.naturalWidth, Math.round(region.x + rw));
  const iy1 = Math.min(sourceImg.naturalHeight, Math.round(region.y + rh));
  const iw = ix1 - ix0;
  const ih = iy1 - iy0;
  if (iw <= 0 || ih <= 0) return out;

  const dx = ix0 - Math.round(region.x);
  const dy = iy0 - Math.round(region.y);

  if (region.kind === 'mosaic') {
    const block = Math.max(4, Math.min(64, Math.round(region.strength)));
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.ceil(iw / block));
    small.height = Math.max(1, Math.ceil(ih / block));
    const sctx = small.getContext('2d');
    if (sctx) {
      sctx.drawImage(sourceImg, ix0, iy0, iw, ih, 0, 0, small.width, small.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, small.width, small.height, dx, dy, iw, ih);
    }
  } else {
    const blurPx = Math.max(2, Math.min(48, Math.round(region.strength)));
    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, dy, iw, ih);
    ctx.clip();
    ctx.filter = `blur(${blurPx}px)`;
    ctx.drawImage(sourceImg, ix0, iy0, iw, ih, dx - blurPx, dy - blurPx, iw + blurPx * 2, ih + blurPx * 2);
    ctx.restore();
  }
  return out;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 8) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid) + ellipsis).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo) + ellipsis;
}

function drawMockupBackdropAndChrome(
  ctx: CanvasRenderingContext2D,
  scene: MarkupScene,
  layout: MockupLayoutMetrics,
  appearance: MockupResolvedAppearance
): void {
  if (!scene.mockup.enabled) return;
  const pts = computeLinearGradientPoints(layout.totalWidth, layout.totalHeight, appearance.angleDeg);
  const grad = ctx.createLinearGradient(pts.x0, pts.y0, pts.x1, pts.y1);
  grad.addColorStop(0, appearance.stops[0]);
  grad.addColorStop(1, appearance.stops[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, layout.totalWidth, layout.totalHeight);

  if (scene.mockup.shadowBlur > 0) {
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.34)';
    ctx.shadowBlur = scene.mockup.shadowBlur * 1.4;
    ctx.shadowOffsetY = Math.round(scene.mockup.shadowBlur * 0.45);
    ctx.fillStyle = appearance.frameBaseFill;
    drawRoundedRectPath(ctx, layout.frameX, layout.frameY, layout.frameWidth, layout.frameHeight, scene.mockup.borderRadius);
    ctx.fill();
    ctx.restore();
  }
}

function drawTitleBarChrome(
  ctx: CanvasRenderingContext2D,
  scene: MarkupScene,
  layout: MockupLayoutMetrics,
  appearance: MockupResolvedAppearance
): void {
  if (!scene.mockup.enabled || layout.titleBarHeight <= 0) return;
  ctx.fillStyle = appearance.barFill;
  ctx.fillRect(layout.frameX, layout.frameY, layout.frameWidth, layout.titleBarHeight);
  ctx.fillStyle = appearance.barBorder;
  ctx.fillRect(layout.frameX, layout.frameY + layout.titleBarHeight - 1, layout.frameWidth, 1);

  const cy = layout.frameY + layout.titleBarHeight / 2;
  const dotR = Math.max(4.5, layout.titleBarHeight * 0.16);
  const colors = ['#ef4444', '#f59e0b', '#22c55e'];
  colors.forEach((col, i) => {
    ctx.beginPath();
    ctx.arc(layout.frameX + 18 + i * (dotR * 3.1), cy, dotR, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
  });

  if (scene.mockup.frameStyle === 'browser') {
    const barW = Math.min(layout.frameWidth * 0.48, 360);
    const barH = layout.titleBarHeight * 0.56;
    const barX = layout.frameX + (layout.frameWidth - barW) / 2;
    const barY = layout.frameY + (layout.titleBarHeight - barH) / 2;
    ctx.fillStyle = appearance.pillFill;
    drawRoundedRectPath(ctx, barX, barY, barW, barH, barH / 2);
    ctx.fill();
    ctx.fillStyle = appearance.textFill;
    ctx.font = `${Math.max(11, Math.round(barH * 0.56))}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const rawUrl = scene.mockup.browserUrl || 'preview.local';
    const safeUrl = truncateCanvasText(ctx, rawUrl, Math.max(24, barW - 24));
    ctx.fillText(safeUrl, barX + barW / 2, cy);
  }
}

const WATERMARK_FONT_FAMILY = 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif';

let measureCtxCache: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureCtxCache !== undefined) return measureCtxCache;
  if (typeof document === 'undefined') {
    measureCtxCache = null;
    return null;
  }
  const c = document.createElement('canvas');
  measureCtxCache = c.getContext('2d');
  return measureCtxCache;
}

function estimateSingleLineWidth(text: string, fontSize: number): number {
  let units = 0;
  for (const ch of text) {
    units += ch.charCodeAt(0) > 0x7f ? 1.02 : 0.6;
  }
  return Math.ceil(units * fontSize);
}

export function measureTiledWatermarkMetrics(tiled: Pick<TiledWatermarkConfig, 'text' | 'fontSize' | 'spacing'>): {
  textWidth: number;
  stepX: number;
  stepY: number;
} {
  const fontSize = Math.max(10, tiled.fontSize);
  const lines = tiled.text.split(/\r?\n/);
  const ctx = getMeasureContext();
  let maxWidth = 0;
  for (const line of lines) {
    let w = estimateSingleLineWidth(line, fontSize);
    if (ctx) {
      ctx.font = `600 ${fontSize}px ${WATERMARK_FONT_FAMILY}`;
      const measured = ctx.measureText(line).width;
      if (Number.isFinite(measured) && measured > 0) {
        w = Math.max(w, Math.ceil(measured));
      }
    }
    if (w > maxWidth) maxWidth = w;
  }
  const stepY = Math.max(60, tiled.spacing);
  const stepX = Math.max(Math.round(stepY * 1.45), tiled.spacing, Math.ceil(maxWidth + 40));
  return { textWidth: maxWidth, stepX, stepY };
}

function drawTiledWatermark(
  ctx: CanvasRenderingContext2D,
  tiled: TiledWatermarkConfig,
  rect: { x: number; y: number; w: number; h: number }
): void {
  if (!tiled.enabled || !tiled.text.trim()) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  ctx.globalAlpha = tiled.opacity;
  ctx.fillStyle = tiled.color;
  ctx.font = `600 ${tiled.fontSize}px ${WATERMARK_FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const { stepX, stepY } = measureTiledWatermarkMetrics(tiled);
  const diag = Math.hypot(rect.w, rect.h);
  ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2);
  ctx.rotate((tiled.angle * Math.PI) / 180);
  for (let y = -diag; y <= diag; y += stepY) {
    for (let x = -diag; x <= diag; x += stepX) {
      ctx.fillText(tiled.text, x, y);
    }
  }
  ctx.restore();
}

function drawArrowAnnotation(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, strokeWidth: number): void {
  const x2 = x + w;
  const y2 = y + h;
  const angle = Math.atan2(y2 - y, x2 - x);
  const head = Math.max(12, strokeWidth * 3.6);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
}

function drawAnnotationItem(ctx: CanvasRenderingContext2D, item: AnnotationItem, ox: number, oy: number): void {
  ctx.save();
  const x = ox + item.x;
  const y = oy + item.y;
  ctx.strokeStyle = item.color;
  ctx.fillStyle = item.color;
  ctx.lineWidth = item.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (item.kind === 'rect') ctx.strokeRect(x, y, item.width, item.height);
  else if (item.kind === 'highlight') {
    ctx.globalAlpha = 0.28;
    ctx.fillRect(x, y, item.width, item.height);
    ctx.globalAlpha = 0.9;
    ctx.strokeRect(x, y, item.width, item.height);
  } else if (item.kind === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(x + item.width / 2, y + item.height / 2, Math.abs(item.width / 2), Math.abs(item.height / 2), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (item.kind === 'arrow') {
    drawArrowAnnotation(ctx, x, y, item.width, item.height, item.strokeWidth);
  } else if (item.kind === 'badge') {
    const r = Math.max(14, (item.fontSize ?? 18) * 0.9);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(r * 1.05)}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(item.stepNumber ?? 1), x, y + 1);
  } else if (item.kind === 'text') {
    ctx.font = `600 ${item.fontSize ?? 22}px Inter, "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(item.text || '标注文字', x, y);
  }
  ctx.restore();
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法加载水印图片资源'));
    img.src = url;
  });
}

async function drawFloatingWatermarks(
  ctx: CanvasRenderingContext2D,
  items: readonly FloatingWatermarkItem[],
  ox: number,
  oy: number
): Promise<void> {
  for (const w of items) {
    ctx.save();
    ctx.globalAlpha = w.opacity;
    ctx.translate(ox + w.x + w.width / 2, oy + w.y + w.height / 2);
    ctx.rotate((w.rotation * Math.PI) / 180);
    if (w.kind === 'text') {
      ctx.fillStyle = w.color ?? '#ffffff';
      ctx.font = `700 ${w.fontSize ?? 28}px Inter, "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(w.text || '角标水印', 0, 0);
    } else if (w.imageUrl) {
      const logoImg = await loadHtmlImage(w.imageUrl);
      ctx.drawImage(logoImg, -w.width / 2, -w.height / 2, w.width, w.height);
    }
    ctx.restore();
  }
}

async function renderSceneToCanvas(
  sourceImg: HTMLImageElement,
  scene: MarkupScene,
  recommendedTheme?: 'light' | 'dark'
): Promise<HTMLCanvasElement> {
  const layout = computeMockupLayout(sourceImg.naturalWidth, sourceImg.naturalHeight, scene.mockup);
  const canvas = document.createElement('canvas');
  canvas.width = layout.totalWidth;
  canvas.height = layout.totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 上下文不可用');

  let inferredTheme = recommendedTheme;
  if (!inferredTheme && scene.mockup.enabled && (scene.mockup.frameTheme ?? 'auto') === 'auto') {
    const small = sampleImageToSmallImageData(sourceImg, 32);
    inferredTheme = small ? extractAdaptiveMockupPalette(small).recommendedFrameTheme : 'dark';
  }
  const appearance = resolveMockupAppearance(scene.mockup, inferredTheme ?? 'dark');

  drawMockupBackdropAndChrome(ctx, scene, layout, appearance);
  ctx.save();
  if (scene.mockup.enabled && scene.mockup.borderRadius > 0) {
    drawRoundedRectPath(ctx, layout.frameX, layout.frameY, layout.frameWidth, layout.frameHeight, scene.mockup.borderRadius);
    ctx.clip();
  }
  drawTitleBarChrome(ctx, scene, layout, appearance);
  ctx.drawImage(sourceImg, layout.imageX, layout.imageY, layout.imageWidth, layout.imageHeight);
  for (const region of scene.privacies) {
    ctx.drawImage(buildPrivacyRegionCanvas(sourceImg, region), layout.imageX + region.x, layout.imageY + region.y, region.width, region.height);
  }
  drawTiledWatermark(ctx, scene.tiled, { x: layout.imageX, y: layout.imageY, w: layout.imageWidth, h: layout.imageHeight });
  await drawFloatingWatermarks(ctx, scene.watermarks, layout.imageX, layout.imageY);
  for (const item of scene.annotations) drawAnnotationItem(ctx, item, layout.imageX, layout.imageY);
  ctx.restore();
  return canvas;
}

export async function exportMarkupSceneToPng(
  sourceImg: HTMLImageElement,
  scene: MarkupScene,
  recommendedTheme?: 'light' | 'dark'
): Promise<{
  bytes: Uint8Array;
  blobUrl: string;
  mimeType: string;
  format: string;
  width: number;
  height: number;
  durationMs: number;
}> {
  const start = performance.now();
  const canvas = await renderSceneToCanvas(sourceImg, scene, recommendedTheme);
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const encoded = await encodeImageData(imgData, { format: 'png', pngLossy: false, oxipngLevel: 2 });
  const copy = new Uint8Array(encoded.bytes.byteLength);
  copy.set(encoded.bytes);
  const blobUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(new Blob([copy.buffer], { type: encoded.mimeType }))
      : '';
  return {
    bytes: encoded.bytes,
    blobUrl,
    mimeType: encoded.mimeType,
    format: encoded.format,
    width: encoded.width,
    height: encoded.height,
    durationMs: Math.max(1, Math.round(performance.now() - start)),
  };
}
