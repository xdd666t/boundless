import React, { useEffect, useRef } from 'react';
import { drawTiledWatermarkOnContext } from '../../../shared/office-engines';
import type { WatermarkConfig } from '../types';

export interface TiledWatermarkCanvasOverlayProps {
  watermark: WatermarkConfig;
  pageWidthPt: number;
  pageHeightPt: number;
}

const DEFAULT_FONT =
  '"PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", "Noto Sans CJK SC", system-ui, sans-serif';

function drawImageWatermarkPreview(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  pageW: number,
  pageH: number,
  wm: WatermarkConfig
): void {
  ctx.save();
  ctx.globalAlpha = wm.opacity;
  const drawW = Math.max(24, pageW * wm.imageScale);
  const drawH = (drawW * img.naturalHeight) / Math.max(1, img.naturalWidth);
  ctx.translate(pageW / 2, pageH / 2);
  ctx.rotate((wm.angleDeg * Math.PI) / 180);
  if (wm.layout === 'center') {
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    const diag = Math.hypot(pageW, pageH);
    const stepX = Math.max(drawW + 30, wm.gapPx);
    const stepY = Math.max(drawH + 30, wm.gapPx);
    for (let y = -diag; y <= diag; y += stepY) {
      for (let x = -diag; x <= diag; x += stepX) {
        ctx.drawImage(img, x - drawW / 2, y - drawH / 2, drawW, drawH);
      }
    }
  }
  ctx.restore();
}

function drawTextWatermarkPreview(
  ctx: CanvasRenderingContext2D,
  pageW: number,
  pageH: number,
  wm: WatermarkConfig
): void {
  const cleanText = wm.text.trim();
  if (!cleanText) return;
  if (wm.layout === 'center') {
    ctx.save();
    ctx.globalAlpha = wm.opacity;
    ctx.fillStyle = wm.color;
    ctx.font = `700 ${wm.fontSize * 1.4}px ${DEFAULT_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate(pageW / 2, pageH / 2);
    ctx.rotate((wm.angleDeg * Math.PI) / 180);
    ctx.fillText(cleanText, 0, 0);
    ctx.restore();
    return;
  }
  drawTiledWatermarkOnContext(ctx, {
    text: cleanText,
    pageWidthPt: pageW,
    pageHeightPt: pageH,
    fontSize: wm.fontSize,
    color: wm.color,
    opacity: wm.opacity,
    angleDeg: wm.angleDeg,
    gapX: wm.gapPx,
    gapY: Math.max(90, Math.round(wm.gapPx * 0.78)),
  });
}

export const TiledWatermarkCanvasOverlay: React.FC<TiledWatermarkCanvasOverlayProps> = ({
  watermark,
  pageWidthPt,
  pageHeightPt,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = Math.max(1, pageWidthPt);
    const h = Math.max(1, pageHeightPt);
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1.5 : 1.5);
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    let cancelled = false;
    if (watermark.kind === 'image') {
      if (!watermark.imageDataUrl) return;
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        ctx.save();
        ctx.scale(dpr, dpr);
        drawImageWatermarkPreview(ctx, img, w, h, watermark);
        ctx.restore();
      };
      img.src = watermark.imageDataUrl;
      return () => { cancelled = true; };
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    drawTextWatermarkPreview(ctx, w, h, watermark);
    ctx.restore();
    return () => { cancelled = true; };
  }, [watermark, pageWidthPt, pageHeightPt]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
};
