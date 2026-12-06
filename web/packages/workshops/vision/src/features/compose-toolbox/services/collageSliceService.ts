import type { ImageAsset } from '../../../business';
import {
  createImageDataCompat,
  decodeImageToImageData,
  encodeImageData,
  imageDataToCanvas,
  packZipAsync,
} from '../../../shared/wasm';
import type {
  CollageConfig,
  CollageLayoutResult,
  CollagePlacement,
  SliceRect,
  SquareCropBounds,
} from '../types';

function computeGridCollageLayout(
  count: number,
  cfg: CollageConfig
): CollageLayoutResult {
  const pad = Math.max(0, cfg.padding);
  const gap = Math.max(0, cfg.gap);
  const edge = Math.max(120, cfg.targetEdge);
  const cols = Math.max(1, Math.min(6, cfg.columns));
  const rows = Math.ceil(count / cols);
  const cell = Math.max(80, Math.round(edge / cols));
  const placements: CollagePlacement[] = [];
  for (let i = 0; i < count; i += 1) {
    placements.push({
      index: i,
      x: pad + (i % cols) * (cell + gap),
      y: pad + Math.floor(i / cols) * (cell + gap),
      width: cell,
      height: cell,
    });
  }
  return {
    totalWidth: pad * 2 + cols * cell + (cols - 1) * gap,
    totalHeight: pad * 2 + rows * cell + (rows - 1) * gap,
    placements,
  };
}

export function computeCollageLayout(
  sizes: ReadonlyArray<{ width: number; height: number }>,
  cfg: CollageConfig
): CollageLayoutResult {
  if (sizes.length === 0) return { totalWidth: 1, totalHeight: 1, placements: [] };
  if (cfg.mode === 'grid') return computeGridCollageLayout(sizes.length, cfg);
  const pad = Math.max(0, cfg.padding);
  const gap = Math.max(0, cfg.gap);
  const edge = Math.max(120, cfg.targetEdge);
  const placements: CollagePlacement[] = [];

  if (cfg.mode === 'vertical') {
    let cursorY = pad;
    for (let i = 0; i < sizes.length; i += 1) {
      const h = Math.max(1, Math.round((edge * Math.max(1, sizes[i].height)) / Math.max(1, sizes[i].width)));
      placements.push({ index: i, x: pad, y: cursorY, width: edge, height: h });
      cursorY += h + (i < sizes.length - 1 ? gap : 0);
    }
    return { totalWidth: edge + pad * 2, totalHeight: cursorY + pad, placements };
  }

  let cursorX = pad;
  for (let i = 0; i < sizes.length; i += 1) {
    const w = Math.max(1, Math.round((edge * Math.max(1, sizes[i].width)) / Math.max(1, sizes[i].height)));
    placements.push({ index: i, x: cursorX, y: pad, width: w, height: edge });
    cursorX += w + (i < sizes.length - 1 ? gap : 0);
  }
  return { totalWidth: cursorX + pad, totalHeight: edge + pad * 2, placements };
}

function drawCoverRoundedImage(
  ctx: CanvasRenderingContext2D,
  srcCanvas: HTMLCanvasElement,
  rect: CollagePlacement,
  radius: number
): void {
  ctx.save();
  const r = Math.max(0, Math.min(radius, rect.width / 2, rect.height / 2));
  ctx.beginPath();
  ctx.moveTo(rect.x + r, rect.y);
  ctx.arcTo(rect.x + rect.width, rect.y, rect.x + rect.width, rect.y + rect.height, r);
  ctx.arcTo(rect.x + rect.width, rect.y + rect.height, rect.x, rect.y + rect.height, r);
  ctx.arcTo(rect.x, rect.y + rect.height, rect.x, rect.y, r);
  ctx.arcTo(rect.x, rect.y, rect.x + rect.width, rect.y, r);
  ctx.closePath();
  ctx.clip();

  const srcRatio = srcCanvas.width / Math.max(1, srcCanvas.height);
  const dstRatio = rect.width / Math.max(1, rect.height);
  let sx = 0;
  let sy = 0;
  let sw = srcCanvas.width;
  let sh = srcCanvas.height;
  if (Math.abs(srcRatio - dstRatio) > 0.01) {
    if (srcRatio > dstRatio) {
      sw = Math.round(srcCanvas.height * dstRatio);
      sx = Math.round((srcCanvas.width - sw) / 2);
    } else {
      sh = Math.round(srcCanvas.width / dstRatio);
      sy = Math.round((srcCanvas.height - sh) / 2);
    }
  }
  ctx.drawImage(srcCanvas, sx, sy, sw, sh, rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
}

export async function composeCollagePng(
  assets: readonly ImageAsset[],
  cfg: CollageConfig
): Promise<{ bytes: Uint8Array; blobUrl: string; width: number; height: number }> {
  if (assets.length < 2) throw new Error('请至少选择 2 张图片进行拼接');
  const decodedList = await Promise.all(
    assets.map((a) => decodeImageToImageData(a.originalBytes, a.format, a.mimeType))
  );
  const layout = computeCollageLayout(
    decodedList.map((d) => ({ width: d.width, height: d.height })),
    cfg
  );
  const canvas = document.createElement('canvas');
  canvas.width = layout.totalWidth;
  canvas.height = layout.totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 上下文不可用');

  if (cfg.backgroundColor !== 'transparent') {
    ctx.fillStyle = cfg.backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  for (const place of layout.placements) {
    const srcCanvas = imageDataToCanvas(decodedList[place.index].imageData);
    drawCoverRoundedImage(ctx, srcCanvas, place, cfg.borderRadius);
  }

  const encoded = await encodeImageData(
    ctx.getImageData(0, 0, canvas.width, canvas.height),
    { format: 'png', pngLossy: false, oxipngLevel: 2 }
  );
  const copy = new Uint8Array(encoded.bytes.byteLength);
  copy.set(encoded.bytes);
  const blobUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(new Blob([copy.buffer], { type: 'image/png' }))
      : '';
  return { bytes: encoded.bytes, blobUrl, width: canvas.width, height: canvas.height };
}

export function computeSquareCropBounds(
  width: number,
  height: number,
  rows: number,
  cols: number
): SquareCropBounds {
  const rCount = Math.max(1, Math.min(6, Math.round(rows)));
  const cCount = Math.max(1, Math.min(6, Math.round(cols)));
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const cellSize = Math.max(1, Math.floor(Math.min(safeW / cCount, safeH / rCount)));
  const cropW = Math.min(safeW, cellSize * cCount);
  const cropH = Math.min(safeH, cellSize * rCount);
  return {
    x: Math.floor((safeW - cropW) / 2),
    y: Math.floor((safeH - cropH) / 2),
    width: cropW,
    height: cropH,
    cellSize,
  };
}

export function computeSquareGridSliceRects(
  width: number,
  height: number,
  rows: number,
  cols: number
): SliceRect[] {
  const rCount = Math.max(1, Math.min(6, Math.round(rows)));
  const cCount = Math.max(1, Math.min(6, Math.round(cols)));
  const bounds = computeSquareCropBounds(width, height, rCount, cCount);
  const rects: SliceRect[] = [];
  for (let r = 0; r < rCount; r += 1) {
    for (let c = 0; c < cCount; c += 1) {
      rects.push({
        row: r + 1,
        col: c + 1,
        x: bounds.x + c * bounds.cellSize,
        y: bounds.y + r * bounds.cellSize,
        width: bounds.cellSize,
        height: bounds.cellSize,
      });
    }
  }
  return rects;
}

export function computeGridSliceRects(
  width: number,
  height: number,
  rows: number,
  cols: number
): SliceRect[] {
  const rCount = Math.max(1, Math.min(6, Math.round(rows)));
  const cCount = Math.max(1, Math.min(6, Math.round(cols)));
  const rects: SliceRect[] = [];
  for (let r = 0; r < rCount; r += 1) {
    const y0 = Math.round((r * height) / rCount);
    const y1 = Math.round(((r + 1) * height) / rCount);
    for (let c = 0; c < cCount; c += 1) {
      const x0 = Math.round((c * width) / cCount);
      const x1 = Math.round(((c + 1) * width) / cCount);
      rects.push({
        row: r + 1,
        col: c + 1,
        x: x0,
        y: y0,
        width: Math.max(1, x1 - x0),
        height: Math.max(1, y1 - y0),
      });
    }
  }
  return rects;
}

export function cropImageDataRect(source: ImageData, rect: SliceRect): ImageData {
  const out = new Uint8ClampedArray(rect.width * rect.height * 4);
  const srcRowBytes = source.width * 4;
  const dstRowBytes = rect.width * 4;
  for (let y = 0; y < rect.height; y += 1) {
    const srcOff = (rect.y + y) * srcRowBytes + rect.x * 4;
    out.set(source.data.subarray(srcOff, srcOff + dstRowBytes), y * dstRowBytes);
  }
  return createImageDataCompat(out, rect.width, rect.height);
}

function stripFileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export async function sliceSingleCellPng(
  asset: ImageAsset,
  rect: SliceRect,
  seqIndex: number
): Promise<{ bytes: Uint8Array; fileName: string; width: number; height: number }> {
  const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType);
  const cellData = cropImageDataRect(decoded.imageData, rect);
  const encoded = await encodeImageData(cellData, { format: 'png', pngLossy: false, oxipngLevel: 2 });
  const base = stripFileExtension(asset.name);
  return {
    bytes: encoded.bytes,
    fileName: `${base}_r${rect.row}_c${rect.col}_${String(seqIndex + 1).padStart(2, '0')}.png`,
    width: rect.width,
    height: rect.height,
  };
}

export async function sliceAllCellsPng(
  asset: ImageAsset,
  opts: { rows: number; cols: number; squareCell?: boolean }
): Promise<Array<{ bytes: Uint8Array; fileName: string; width: number; height: number }>> {
  const decoded = await decodeImageToImageData(asset.originalBytes, asset.format, asset.mimeType);
  const rects = opts.squareCell
    ? computeSquareGridSliceRects(decoded.width, decoded.height, opts.rows, opts.cols)
    : computeGridSliceRects(decoded.width, decoded.height, opts.rows, opts.cols);
  const base = stripFileExtension(asset.name);
  const items: Array<{ bytes: Uint8Array; fileName: string; width: number; height: number }> = [];
  for (let i = 0; i < rects.length; i += 1) {
    const rect = rects[i];
    const cellData = cropImageDataRect(decoded.imageData, rect);
    const encoded = await encodeImageData(cellData, { format: 'png', pngLossy: false, oxipngLevel: 2 });
    items.push({
      bytes: encoded.bytes,
      fileName: `${base}_r${rect.row}_c${rect.col}_${String(i + 1).padStart(2, '0')}.png`,
      width: rect.width,
      height: rect.height,
    });
  }
  return items;
}

export async function sliceAssetToZip(
  asset: ImageAsset,
  rows: number,
  cols: number,
  squareCell = false
): Promise<{ zipBytes: Uint8Array; fileName: string; count: number }> {
  const items = await sliceAllCellsPng(asset, { rows, cols, squareCell });
  const base = stripFileExtension(asset.name);
  const files: Record<string, Uint8Array> = {};
  for (const item of items) files[item.fileName] = item.bytes;
  return {
    zipBytes: await packZipAsync(files, 6),
    fileName: `${base}_slice_${rows}x${cols}${squareCell ? '_square' : ''}.zip`,
    count: items.length,
  };
}
