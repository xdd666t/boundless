import type { DpiPreset, ImageExportFormat, LongImageBackground } from '../types';

export const SAFE_MAX_CANVAS_HEIGHT = 16000;

export interface LongImageSegmentPlan {
  segments: number[][];
  autoSegmented: boolean;
}

export function planLongImageSegments(
  heights: readonly number[],
  gapPx: number,
  maxCanvasHeight = SAFE_MAX_CANVAS_HEIGHT
): LongImageSegmentPlan {
  if (heights.length === 0) return { segments: [], autoSegmented: false };
  const safeGap = Math.max(0, Math.round(gapPx));
  const limit = Math.max(1000, Math.round(maxCanvasHeight));

  const segments: number[][] = [];
  let current: number[] = [];
  let currentHeight = safeGap;

  for (let idx = 0; idx < heights.length; idx += 1) {
    const h = Math.max(1, Math.round(heights[idx]));
    const addedHeight = h + safeGap;
    if (current.length > 0 && currentHeight + addedHeight > limit) {
      segments.push(current);
      current = [idx];
      currentHeight = safeGap + h + safeGap;
    } else {
      current.push(idx);
      currentHeight += addedHeight;
    }
  }
  if (current.length > 0) segments.push(current);

  return { segments, autoSegmented: segments.length > 1 };
}

export function estimateLongImageSize(
  pages: ReadonlyArray<{ widthPt: number; heightPt: number }>,
  dpi: DpiPreset,
  gapPx: number
): { widthPx: number; heightPx: number } {
  if (pages.length === 0) return { widthPx: 0, heightPx: 0 };
  const scale = dpi / 72;
  const safeGap = Math.max(0, Math.round(gapPx));
  let maxWidth = 0;
  let totalHeight = safeGap;
  for (const page of pages) {
    const w = Math.max(1, Math.round(page.widthPt * scale));
    const h = Math.max(1, Math.round(page.heightPt * scale));
    if (w > maxWidth) maxWidth = w;
    totalHeight += h + safeGap;
  }
  return { widthPx: maxWidth, heightPx: totalHeight };
}

function resolveCanvasMime(format: ImageExportFormat): 'image/png' | 'image/jpeg' | 'image/webp' {
  if (format === 'jpeg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  return 'image/png';
}

function encodeCanvasToBytes(
  canvas: HTMLCanvasElement,
  format: ImageExportFormat,
  quality: number
): Promise<Uint8Array> {
  const mime = resolveCanvasMime(format);
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error('长图导出失败，请降低 DPI 或改用逐页导出'));
        void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      },
      mime,
      Math.max(0.5, Math.min(1, quality / 100))
    );
  });
}

function drawWhiteSeparatorLine(ctx: CanvasRenderingContext2D, width: number, y: number): void {
  const inset = Math.max(16, Math.round(width * 0.04));
  ctx.save();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(inset, y);
  ctx.lineTo(Math.max(inset, width - inset), y);
  ctx.stroke();
  ctx.restore();
}

export interface StitchedSegmentOutput {
  bytes: Uint8Array;
  width: number;
  height: number;
  pageIndices: number[];
}

async function stitchSingleSegment(params: {
  segCanvases: readonly HTMLCanvasElement[];
  indices: number[];
  format: ImageExportFormat;
  quality: number;
  background: LongImageBackground;
  safeGap: number;
}): Promise<StitchedSegmentOutput> {
  const { segCanvases, indices, format, quality, background, safeGap } = params;
  const width = Math.max(...segCanvases.map((c) => c.width), 1);
  const totalHeight = segCanvases.reduce((sum, c) => sum + c.height, 0) + safeGap * (segCanvases.length + 1);
  const target = document.createElement('canvas');
  target.width = width;
  target.height = Math.max(1, totalHeight);
  try {
    const ctx = target.getContext('2d');
    if (!ctx) throw new Error('无法初始化长图拼接上下文');
    if (background !== 'transparent' || format === 'jpeg') {
      ctx.fillStyle = background === 'transparent' ? '#ffffff' : background;
      ctx.fillRect(0, 0, target.width, target.height);
    }
    let offsetY = safeGap;
    for (let i = 0; i < segCanvases.length; i += 1) {
      const src = segCanvases[i];
      ctx.drawImage(src, Math.floor((width - src.width) / 2), offsetY);
      if (background === '#ffffff' && safeGap > 0 && i < segCanvases.length - 1) {
        drawWhiteSeparatorLine(ctx, width, offsetY + src.height + Math.floor(safeGap / 2) + 0.5);
      }
      offsetY += src.height + safeGap;
    }
    const bytes = await encodeCanvasToBytes(target, format, quality);
    return { bytes, width: target.width, height: target.height, pageIndices: indices };
  } finally {
    target.width = 0;
    target.height = 0;
  }
}

export async function stitchCanvasesToLongImages(params: {
  canvases: readonly HTMLCanvasElement[];
  format: ImageExportFormat;
  quality: number;
  background: LongImageBackground;
  gapPx: number;
  maxCanvasHeight?: number;
}): Promise<{ segments: StitchedSegmentOutput[]; autoSegmented: boolean }> {
  const { canvases, format, quality, background, gapPx, maxCanvasHeight = SAFE_MAX_CANVAS_HEIGHT } = params;
  const plan = planLongImageSegments(canvases.map((c) => c.height), gapPx, maxCanvasHeight);
  const safeGap = Math.max(0, Math.round(gapPx));
  const outputs: StitchedSegmentOutput[] = [];

  for (const indices of plan.segments) {
    outputs.push(
      await stitchSingleSegment({
        segCanvases: indices.map((i) => canvases[i]),
        indices,
        format,
        quality,
        background,
        safeGap,
      })
    );
  }
  return { segments: outputs, autoSegmented: plan.autoSegmented };
}
