import React, { useEffect, useRef, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { drawIdCardSheetOnCanvas } from '../services/imageToPdfEngine';
import type { IdCardOptions, IdCardWatermarkConfig, StagedImageItem } from '../types';

export interface IdCardCanvasPreviewProps {
  front: StagedImageItem | null;
  back: StagedImageItem | null;
  watermark: IdCardWatermarkConfig;
  options: IdCardOptions;
}

function useLoadedHtmlImage(url: string | null): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!url || typeof Image === 'undefined') {
      setImg(null);
      return;
    }
    let active = true;
    const el = new Image();
    el.onload = () => {
      if (active) setImg(el);
    };
    el.onerror = () => {
      if (active) setImg(null);
    };
    el.src = url;
    return () => {
      active = false;
    };
  }, [url]);

  return img;
}

export const IdCardCanvasPreview: React.FC<IdCardCanvasPreviewProps> = ({
  front,
  back,
  watermark,
  options,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frontImg = useLoadedHtmlImage(front?.previewUrl ?? null);
  const backImg = useLoadedHtmlImage(back?.previewUrl ?? null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawIdCardSheetOnCanvas({
      canvas,
      frontImg,
      backImg,
      frontRotation: front?.rotation ?? 0,
      backRotation: back?.rotation ?? 0,
      watermark,
      options,
      scale: 1.2,
      showPlaceholders: true,
    });
  }, [frontImg, backImg, front?.rotation, back?.rotation, watermark, options]);

  const sizeLabel =
    options.sizeMode === 'standard-1to1'
      ? '1:1 国标 (85.6×54mm)'
      : '1.25× 放大 (107×67.5mm)';

  return (
    <div className="rounded-2xl border border-line bg-sidebar/55 p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-2xs font-semibold text-ink-muted">
        <span className="inline-flex items-center gap-1">
          <CreditCard className="h-3.5 w-3.5 text-accent-ink" />
          1:1 所见即所得 A4 预览
        </span>
        <span className="font-mono text-3xs text-ink-subtle">{sizeLabel}</span>
      </div>
      <div className="mx-auto w-full max-w-[276px] overflow-hidden rounded-lg border border-line bg-white shadow-soft">
        <canvas
          ref={canvasRef}
          aria-label="A4 证件合拼实时画布预览"
          className="block aspect-[210/297] w-full"
        />
      </div>
      <p className="mt-2 text-center text-3xs text-ink-subtle">
        预览与导出 PDF / 高清 PNG 共用同一渲染引擎 · 零水印重叠
      </p>
    </div>
  );
};
