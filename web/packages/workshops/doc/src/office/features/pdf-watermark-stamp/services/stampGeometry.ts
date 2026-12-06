import type React from 'react';
import { parsePageRanges } from '../../../business';
import type {
  HeaderFooterPosition,
  PageScopeMode,
  StampConfig,
  StampScopeMode,
} from '../types';

export interface StraddleSliceRect {
  sliceIndex: number;
  startX: number;
  width: number;
  height: number;
}

export interface PdfDrawBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StraddlePreviewSlice {
  inRange: boolean;
  sliceIndex: number;
  sliceCount: number;
  clampedStart: number;
  clampedEnd: number;
}

export interface PixelTrimBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

const ALLOWED_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);
const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function resolveActiveStampDataUrl(config: StampConfig): string | null {
  if (config.sourceKind === 'draw') return config.drawnDataUrl ?? config.rawDataUrl ?? null;
  return config.uploadedDataUrl ?? config.rawDataUrl ?? null;
}

export function buildRangeTrackStyle(value: number, min: number, max: number): React.CSSProperties {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  return { '--om-range-pct': `${pct}%` } as React.CSSProperties;
}

export function validateImageUploadFile(file: { name: string; type?: string }): string | null {
  const dot = file.name.lastIndexOf('.');
  const ext = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : '';
  const mime = (file.type ?? '').toLowerCase();
  const extOk = ALLOWED_IMAGE_EXTS.has(ext);
  const mimeOk = !mime || ALLOWED_IMAGE_MIMES.has(mime);
  if (!extOk || !mimeOk) {
    return `仅支持 PNG / JPG / WebP 图片格式，已忽略「${file.name}」`;
  }
  return null;
}

export function resolveTargetPageIndices(
  totalPages: number,
  scope: PageScopeMode | StampScopeMode,
  rangeText: string,
  currentPageNum = 1
): number[] {
  if (totalPages <= 0) return [];
  if (scope === 'first') return [0];
  if (scope === 'last') return [totalPages - 1];
  if (scope === 'current') {
    const idx = Math.min(totalPages - 1, Math.max(0, Math.floor(currentPageNum) - 1));
    return [idx];
  }
  if (scope === 'range' || scope === 'custom') {
    const parsed = parsePageRanges(rangeText, totalPages);
    if (parsed.error || parsed.pages.length === 0) return [];
    return parsed.pages.map((p) => p - 1);
  }
  return Array.from({ length: totalPages }, (_, i) => i);
}

export function validateScopeRangeText(
  totalPages: number,
  scope: PageScopeMode | StampScopeMode,
  rangeText: string
): string | null {
  if (scope !== 'range' && scope !== 'custom') return null;
  if (!rangeText.trim()) return '请输入有效页码区间（例如：1-3, 5）';
  const parsed = parsePageRanges(rangeText, Math.max(1, totalPages));
  if (parsed.error) return parsed.error;
  return parsed.pages.length === 0 ? '请输入有效页码区间（例如：1-3, 5）' : null;
}

export function formatHeaderFooterText(
  template: string,
  pageIndexZeroBased: number,
  totalEffectivePages: number,
  startNumber: number
): string {
  const displayNum = startNumber + pageIndexZeroBased;
  const displayTotal = startNumber + Math.max(0, totalEffectivePages - 1);
  return template
    .replace(/\{(?:n|page)\}/gi, String(displayNum))
    .replace(/\{(?:total|pages)\}/gi, String(displayTotal));
}

export function computeHeaderFooterPosition(params: {
  position: HeaderFooterPosition;
  pageWidthPt: number;
  pageHeightPt: number;
  boxWidthPt: number;
  boxHeightPt: number;
  marginPt: number;
}): { x: number; y: number } {
  const { position, pageWidthPt, pageHeightPt, boxWidthPt, boxHeightPt, marginPt } = params;
  const isTop = position.startsWith('top-');
  const y = isTop ? Math.max(4, pageHeightPt - marginPt - boxHeightPt) : Math.max(4, marginPt);
  let x = (pageWidthPt - boxWidthPt) / 2;
  if (position.endsWith('-left')) x = marginPt;
  else if (position.endsWith('-right')) x = Math.max(4, pageWidthPt - marginPt - boxWidthPt);
  return { x, y };
}

export function computeClampedStampCenter(params: {
  rawXRatio: number;
  rawYRatio: number;
  stampWidthRatio: number;
  stampHeightRatio: number;
}): { xRatio: number; yRatio: number } {
  const halfW = Math.min(0.49, Math.max(0.02, params.stampWidthRatio / 2));
  const halfH = Math.min(0.49, Math.max(0.02, params.stampHeightRatio / 2));
  return {
    xRatio: Math.min(1 - halfW, Math.max(halfW, params.rawXRatio)),
    yRatio: Math.min(1 - halfH, Math.max(halfH, params.rawYRatio)),
  };
}

export function computeStraddlePreviewSlice(
  pageNum: number,
  startPage: number,
  endPage: number,
  totalPages: number
): StraddlePreviewSlice {
  if (totalPages < 2) {
    return { inRange: false, sliceIndex: 0, sliceCount: 0, clampedStart: 1, clampedEnd: 1 };
  }
  const clampedStart = Math.max(1, Math.min(totalPages - 1, Math.floor(startPage)));
  const clampedEnd = Math.max(clampedStart + 1, Math.min(totalPages, Math.floor(endPage)));
  const sliceCount = clampedEnd - clampedStart + 1;
  const inRange = pageNum >= clampedStart && pageNum <= clampedEnd;
  return {
    inRange,
    sliceIndex: inRange ? pageNum - clampedStart : 0,
    sliceCount,
    clampedStart,
    clampedEnd,
  };
}

export function computeStraddleSliceRects(
  srcWidth: number,
  srcHeight: number,
  sliceCount: number
): StraddleSliceRect[] {
  const count = Math.max(2, Math.floor(sliceCount));
  const rects: StraddleSliceRect[] = [];
  for (let i = 0; i < count; i += 1) {
    const startX = Math.floor((i * srcWidth) / count);
    const endX = Math.floor(((i + 1) * srcWidth) / count);
    rects.push({
      sliceIndex: i,
      startX,
      width: Math.max(1, endX - startX),
      height: Math.max(1, srcHeight),
    });
  }
  return rects;
}

export function computeStraddleDrawBox(params: {
  pageWidthPt: number;
  pageHeightPt: number;
  stampWidthPt: number;
  stampHeightPt: number;
  sliceCount: number;
  topRatio: number;
}): PdfDrawBox {
  const sliceWidthPt = params.stampWidthPt / Math.max(2, params.sliceCount);
  const clampedTop = Math.min(0.92, Math.max(0.08, params.topRatio));
  const centerYFromBottom = params.pageHeightPt * (1 - clampedTop);
  const y = Math.min(
    Math.max(4, centerYFromBottom - params.stampHeightPt / 2),
    Math.max(4, params.pageHeightPt - params.stampHeightPt - 4)
  );
  return {
    x: Math.max(0, params.pageWidthPt - sliceWidthPt),
    y,
    width: sliceWidthPt,
    height: params.stampHeightPt,
  };
}

export function computeAutoTrimBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  padPx = 8
): PixelTrimBounds | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rgba[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  const x = Math.max(0, minX - padPx);
  const y = Math.max(0, minY - padPx);
  const right = Math.min(width - 1, maxX + padPx);
  const bottom = Math.min(height - 1, maxY + padPx);
  return { x, y, width: right - x + 1, height: bottom - y + 1 };
}

export function removeWhiteBackgroundFromRgba(
  rgba: Uint8ClampedArray,
  threshold = 228
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const featherStart = Math.max(0, threshold - 26);
  for (let i = 0; i < out.length; i += 4) {
    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];
    const a = out[i + 3];
    if (a === 0) continue;
    const minC = Math.min(r, g, b);
    const saturation = Math.max(r, g, b) - minC;
    if (minC >= threshold && saturation <= 32) {
      out[i + 3] = 0;
    } else if (minC >= featherStart && saturation <= 28) {
      const factor = (threshold - minC) / Math.max(1, threshold - featherStart);
      out[i + 3] = Math.round(a * Math.max(0, Math.min(1, factor)));
    }
  }
  return out;
}

export function formatWatermarkPdfError(err: unknown): { message: string; isEncrypted: boolean } {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (/password|encrypt|decrypt/i.test(raw)) {
    return {
      message: '该 PDF 已加密保护，请先前往「PDF 安全锁」解密后再叠加水印或签章',
      isEncrypted: true,
    };
  }
  if (/header|invalid|corrupt|startxref|eof|pdf|parse|unexpected|stream/i.test(raw)) {
    return {
      message: 'PDF 文件结构受损或非标准格式，无法载入预览（可尝试「PDF 压缩与修复」中的结构修复）',
      isEncrypted: false,
    };
  }
  return {
    message: '无法解析当前 PDF 文档，请确认文件完整有效',
    isEncrypted: false,
  };
}
