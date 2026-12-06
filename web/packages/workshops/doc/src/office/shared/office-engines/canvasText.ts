const DEFAULT_FONT_FAMILY =
  '"PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", "Noto Sans CJK SC", system-ui, sans-serif';

export interface TextLayerOptions {
  text: string;
  fontSize?: number;
  color?: string;
  opacity?: number;
  fontWeight?: 'normal' | 'bold' | number;
  fontFamily?: string;
  paddingX?: number;
  paddingY?: number;
  dpr?: number;
}

export interface RenderedPngLayer {
  pngBytes: Uint8Array;
  widthPt: number;
  heightPt: number;
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((res) => {
      if (res) resolve(res);
      else reject(new Error('无法将 Canvas 图层编码为 PNG'));
    }, 'image/png');
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function renderTextLayerPng(options: TextLayerOptions): Promise<RenderedPngLayer> {
  const dpr = options.dpr ?? 3;
  const fontSize = options.fontSize ?? 14;
  const paddingX = options.paddingX ?? 12;
  const paddingY = options.paddingY ?? 8;
  const fontSpec = `${options.fontWeight ?? 600} ${fontSize}px ${options.fontFamily ?? DEFAULT_FONT_FAMILY}`;

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');
  if (!measureCtx) throw new Error('无法创建 Canvas 测量上下文');
  measureCtx.font = fontSpec;

  const lines = options.text.split(/\r?\n/);
  const lineHeight = fontSize * 1.35;
  const maxWidth = Math.max(...lines.map((line) => measureCtx.measureText(line || ' ').width), fontSize);
  const widthPt = Math.ceil(maxWidth + paddingX * 2);
  const heightPt = Math.ceil(lines.length * lineHeight + paddingY * 2);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(widthPt * dpr));
  canvas.height = Math.max(1, Math.ceil(heightPt * dpr));
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建 Canvas 绘图上下文');
    ctx.scale(dpr, dpr);
    ctx.globalAlpha = options.opacity ?? 1;
    ctx.font = fontSpec;
    ctx.fillStyle = options.color ?? '#1e293b';
    ctx.textBaseline = 'top';
    lines.forEach((line, idx) => {
      ctx.fillText(line, paddingX, paddingY + idx * lineHeight);
    });
    return { pngBytes: await canvasToPngBytes(canvas), widthPt, heightPt };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export interface TiledWatermarkOptions {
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
}

export interface TiledWatermarkSpacing {
  stepX: number;
  stepY: number;
}

export function computeTiledWatermarkSpacing(params: {
  measuredWidth: number;
  fontSize: number;
  requestedGapX?: number;
  requestedGapY?: number;
  lineCount?: number;
}): TiledWatermarkSpacing {
  const fontSize = Math.max(8, params.fontSize);
  const lineCount = Math.max(1, Math.floor(params.lineCount ?? 1));
  const gapX = params.requestedGapX ?? 200;
  const gapY = params.requestedGapY ?? 150;
  const minStepX = Math.ceil(params.measuredWidth + Math.max(56, fontSize * 2.4));
  const minStepY = Math.ceil(fontSize * 1.35 * lineCount + fontSize * 2.25);
  return {
    stepX: Math.max(gapX, minStepX),
    stepY: Math.max(gapY, minStepY),
  };
}

export function drawTiledWatermarkOnContext(
  ctx: CanvasRenderingContext2D,
  options: Omit<TiledWatermarkOptions, 'dpr'>
): TiledWatermarkSpacing {
  const fontSize = options.fontSize ?? 28;
  const lines = options.text.split(/\r?\n/).filter((l) => l.length > 0);
  const effectiveLines = lines.length > 0 ? lines : [options.text];
  const lineHeight = fontSize * 1.35;
  const rad = ((options.angleDeg ?? -30) * Math.PI) / 180;

  ctx.save();
  ctx.globalAlpha = options.opacity ?? 0.16;
  ctx.fillStyle = options.color ?? '#475569';
  ctx.font = `600 ${fontSize}px ${DEFAULT_FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const measuredWidth = Math.max(
    ...effectiveLines.map((line) => ctx.measureText(line).width),
    fontSize
  );
  const spacing = computeTiledWatermarkSpacing({
    measuredWidth,
    fontSize,
    requestedGapX: options.gapX,
    requestedGapY: options.gapY,
    lineCount: effectiveLines.length,
  });

  const diagonal = Math.hypot(options.pageWidthPt, options.pageHeightPt);
  ctx.translate(options.pageWidthPt / 2, options.pageHeightPt / 2);
  ctx.rotate(rad);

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

  ctx.restore();
  return spacing;
}

export async function renderTiledWatermarkPng(
  options: TiledWatermarkOptions
): Promise<RenderedPngLayer> {
  const dpr = options.dpr ?? 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(options.pageWidthPt * dpr));
  canvas.height = Math.max(1, Math.ceil(options.pageHeightPt * dpr));
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建水印 Canvas 上下文');
    ctx.scale(dpr, dpr);
    drawTiledWatermarkOnContext(ctx, options);
    return {
      pngBytes: await canvasToPngBytes(canvas),
      widthPt: options.pageWidthPt,
      heightPt: options.pageHeightPt,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export interface SingleWatermarkOptions {
  text: string;
  pageWidthPt: number;
  pageHeightPt: number;
  fontSize?: number;
  color?: string;
  opacity?: number;
  angleDeg?: number;
  dpr?: number;
}

export async function renderCenteredWatermarkPng(
  options: SingleWatermarkOptions
): Promise<RenderedPngLayer> {
  const dpr = options.dpr ?? 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(options.pageWidthPt * dpr));
  canvas.height = Math.max(1, Math.ceil(options.pageHeightPt * dpr));
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建水印 Canvas 上下文');
    const fontSize = options.fontSize ?? 48;
    const rad = ((options.angleDeg ?? -30) * Math.PI) / 180;
    ctx.scale(dpr, dpr);
    ctx.globalAlpha = options.opacity ?? 0.22;
    ctx.fillStyle = options.color ?? '#475569';
    ctx.font = `700 ${fontSize}px ${DEFAULT_FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate(options.pageWidthPt / 2, options.pageHeightPt / 2);
    ctx.rotate(rad);
    ctx.fillText(options.text, 0, 0);
    return {
      pngBytes: await canvasToPngBytes(canvas),
      widthPt: options.pageWidthPt,
      heightPt: options.pageHeightPt,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function sliceStampImagePngs(
  source: HTMLImageElement | HTMLCanvasElement,
  sliceCount: number
): Promise<Uint8Array[]> {
  const count = Math.max(1, Math.floor(sliceCount));
  const srcWidth = 'naturalWidth' in source ? source.naturalWidth : source.width;
  const srcHeight = 'naturalHeight' in source ? source.naturalHeight : source.height;
  if (srcWidth <= 0 || srcHeight <= 0) {
    throw new Error('印章图像尺寸无效');
  }

  const slices: Uint8Array[] = [];
  for (let i = 0; i < count; i += 1) {
    const startX = Math.floor((i * srcWidth) / count);
    const endX = Math.floor(((i + 1) * srcWidth) / count);
    const sliceW = Math.max(1, endX - startX);
    const canvas = document.createElement('canvas');
    canvas.width = sliceW;
    canvas.height = srcHeight;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法创建骑缝章切片上下文');
      ctx.drawImage(source, startX, 0, sliceW, srcHeight, 0, 0, sliceW, srcHeight);
      slices.push(await canvasToPngBytes(canvas));
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  return slices;
}
