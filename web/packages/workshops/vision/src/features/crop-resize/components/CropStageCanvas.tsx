import React, { useEffect } from 'react';
import {
  CircleStencil,
  Cropper,
  type CropperRef,
} from 'react-advanced-cropper';
import 'react-advanced-cropper/dist/style.css';
import { RotateCcw } from 'lucide-react';
import { ImageCompareCanvas, type ImageAsset } from '../../../business';
import { formatDimensions } from '../../../shared/utils';
import type {
  CropControlState,
  CropCoordsState,
  CropPreviewMode,
  CropResizeRunResult,
} from '../types';
import { IdPhotoPortraitStencil } from './IdPhotoPortraitStencil';

export interface CropStageCanvasProps {
  activeAsset: ImageAsset;
  cropperRef: React.RefObject<CropperRef | null>;
  cropStageRef: React.RefObject<HTMLDivElement | null>;
  cropState: CropControlState;
  cropPreviewMode: CropPreviewMode;
  lastResult: CropResizeRunResult | null;
  onChangeCoords: (coords: CropCoordsState) => void;
  onReturnToEdit: () => void;
}

export const CropStageCanvas: React.FC<CropStageCanvasProps> = ({
  activeAsset,
  cropperRef,
  cropStageRef,
  cropState,
  cropPreviewMode,
  lastResult,
  onChangeCoords,
  onReturnToEdit,
}) => {
  const showResultPreview = cropPreviewMode === 'result' && Boolean(lastResult);
  const isIdPhotoPreset =
    cropState.presetId === 'id-1inch' || cropState.presetId === 'id-2inch';

  useEffect(() => {
    if (!showResultPreview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      onReturnToEdit();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showResultPreview, onReturnToEdit]);

  if (showResultPreview && lastResult) {
    return (
      <ImageCompareCanvas
        beforeUrl={activeAsset.originalUrl}
        afterUrl={lastResult.blobUrl}
        beforeLabel={`原图 ${formatDimensions(activeAsset.width, activeAsset.height)}`}
        afterLabel={`裁剪结果 ${formatDimensions(lastResult.width, lastResult.height)}`}
        width={activeAsset.width}
        height={activeAsset.height}
        afterWidth={lastResult.width}
        afterHeight={lastResult.height}
        overlay={
          <div
            data-testid="crop-result-preview-capsule"
            className="pointer-events-auto absolute left-1/2 top-3 z-20 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-line/90 bg-surface/95 px-1.5 py-1 text-2xs shadow-popover"
          >
            <span className="rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-accent-ink">
              裁剪结果预览
            </span>
            <span className="h-3 w-px bg-line" aria-hidden="true" />
            <button
              type="button"
              onClick={onReturnToEdit}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-ink-muted transition hover:bg-surface-hover hover:text-ink"
              title="回到选区继续微调 (Esc)"
            >
              <RotateCcw className="h-3 w-3" />
              重新调整选区
            </button>
          </div>
        }
      />
    );
  }

  return (
    <div
      ref={cropStageRef}
      className="upm-checkerboard relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3"
      style={{ '--upm-mask-radius': `${cropState.maskRadiusPercent}%` } as React.CSSProperties}
    >
      <Cropper
        ref={cropperRef}
        src={activeAsset.originalUrl}
        stencilComponent={cropState.maskShape === 'circle' ? CircleStencil : IdPhotoPortraitStencil}
        stencilProps={{
          aspectRatio: cropState.aspectRatio,
          grid: cropState.showGrid,
          showPortraitGuide: cropState.showGrid && isIdPhotoPreset,
          previewClassName:
            cropState.maskShape === 'rounded'
              ? 'upm-stencil-rounded'
              : cropState.maskShape === 'squircle'
                ? 'upm-stencil-squircle'
                : undefined,
        }}
        onChange={(cropper) => {
          const c = cropper.getCoordinates();
          if (c) onChangeCoords({ left: c.left, top: c.top, width: c.width, height: c.height });
        }}
        className="h-full w-full rounded-xl bg-slate-800/85 dark:bg-slate-950/90"
      />
      {(cropState.maskShape === 'rounded' || cropState.maskShape === 'squircle') && (
        <div className="pointer-events-none absolute left-5 top-5 rounded-full border border-white/25 bg-slate-900/85 px-2.5 py-0.5 text-3xs font-medium text-white">
          {cropState.maskShape === 'rounded'
            ? `圆角蒙版预览 (${cropState.maskRadiusPercent}%)`
            : '超椭圆蒙版预览'}
        </div>
      )}
    </div>
  );
};
