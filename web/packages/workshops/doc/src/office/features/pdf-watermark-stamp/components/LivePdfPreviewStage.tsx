import React, { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, Move } from 'lucide-react';
import {
  computeClampedStampCenter,
  computeStraddlePreviewSlice,
  formatHeaderFooterText,
  resolveTargetPageIndices,
} from '../services/stampGeometry';
import type {
  EnabledLayersMap,
  HeaderFooterConfig,
  PdfPreviewSnapshot,
  StampConfig,
  StampTabMode,
  WatermarkConfig,
} from '../types';
import { TiledWatermarkCanvasOverlay } from './TiledWatermarkCanvasOverlay';

export interface LivePdfPreviewStageProps {
  preview: PdfPreviewSnapshot | null;
  loading: boolean;
  activeTab: StampTabMode;
  enabledLayers: EnabledLayersMap;
  watermark: WatermarkConfig;
  headerFooter: HeaderFooterConfig;
  stamp: StampConfig;
  processedStampUrl: string | null;
  onChangePage: (pageNum: number) => void;
  onMoveStamp: (xRatio: number, yRatio: number) => void;
  onMoveStraddleTop: (topRatio: number) => void;
}

function buildHeaderFooterStyle(
  hf: HeaderFooterConfig,
  preview: PdfPreviewSnapshot
): React.CSSProperties {
  const topBottomPct = Math.min(40, (hf.marginPt / Math.max(1, preview.heightPt)) * 100);
  const leftRightPct = Math.min(40, (hf.marginPt / Math.max(1, preview.widthPt)) * 100);
  const style: React.CSSProperties = {
    color: hf.color,
    fontSize: `${Math.max(8, Math.round(hf.fontSize * 0.72))}px`,
    lineHeight: 1.25,
  };
  if (hf.position.startsWith('top-')) style.top = `${topBottomPct}%`;
  else style.bottom = `${topBottomPct}%`;

  if (hf.position.endsWith('-left')) {
    style.left = `${leftRightPct}%`;
    style.textAlign = 'left';
  } else if (hf.position.endsWith('-right')) {
    style.right = `${leftRightPct}%`;
    style.textAlign = 'right';
  } else {
    style.left = '50%';
    style.transform = 'translateX(-50%)';
    style.textAlign = 'center';
  }
  return style;
}

function computePageScopeHint(params: {
  activeTab: StampTabMode;
  enabledLayers: EnabledLayersMap;
  preview: PdfPreviewSnapshot;
  wmTargets: number[];
  showHf: boolean;
  stampTargets: number[];
  stamp: StampConfig;
  straddleSlice: ReturnType<typeof computeStraddlePreviewSlice>;
  skipPages: number;
}): { text: string; jumpPage: number | null } | null {
  const { activeTab, enabledLayers, preview, wmTargets, showHf, stampTargets, stamp, straddleSlice, skipPages } = params;
  if (!enabledLayers[activeTab]) return null;
  const pageIdx = preview.pageNum - 1;
  if (activeTab === 'watermark' && !wmTargets.includes(pageIdx)) {
    const first = wmTargets[0];
    return { text: `当前第 ${preview.pageNum} 页不在水印范围内`, jumpPage: first !== undefined ? first + 1 : null };
  }
  if (activeTab === 'header-footer' && !showHf) {
    const first = skipPages < preview.totalPages ? skipPages + 1 : null;
    return { text: `当前第 ${preview.pageNum} 页已设为跳过页码`, jumpPage: first };
  }
  if (activeTab === 'stamp') {
    if (stamp.placementMode === 'straddle' && preview.totalPages >= 2 && !straddleSlice.inRange) {
      return { text: `当前第 ${preview.pageNum} 页不在骑缝范围（P${straddleSlice.clampedStart}-P${straddleSlice.clampedEnd}）`, jumpPage: straddleSlice.clampedStart };
    }
    if (stamp.placementMode === 'single' && !stampTargets.includes(pageIdx)) {
      const first = stampTargets[0];
      return { text: `当前第 ${preview.pageNum} 页不在盖章范围内`, jumpPage: first !== undefined ? first + 1 : null };
    }
  }
  return null;
}

export const LivePdfPreviewStage: React.FC<LivePdfPreviewStageProps> = ({
  preview,
  loading,
  activeTab,
  enabledLayers,
  watermark,
  headerFooter,
  stamp,
  processedStampUrl,
  onChangePage,
  onMoveStamp,
  onMoveStraddleTop,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const draggingKindRef = useRef<'single' | 'straddle' | null>(null);
  const [stampAspect, setStampAspect] = useState(1);

  if (!preview) {
    return (
      <div className="flex min-h-[340px] items-center justify-center rounded-2xl border border-line bg-sidebar/50 text-xs text-ink-subtle">
        {loading ? '正在渲染 PDF 预览页...' : '载入 PDF 后可在此实时预览叠加效果'}
      </div>
    );
  }

  const stampWidthRatio = Math.min(0.65, stamp.widthPt / Math.max(1, preview.widthPt));
  const stampHeightPt = stamp.widthPt / Math.max(0.15, stampAspect);
  const stampHeightRatio = Math.min(0.65, stampHeightPt / Math.max(1, preview.heightPt));
  const wmTargets = resolveTargetPageIndices(preview.totalPages, watermark.scope, watermark.rangeText);
  const stampTargets = resolveTargetPageIndices(preview.totalPages, stamp.scope, stamp.rangeText, preview.pageNum);
  const safeSkip = Math.max(0, Math.min(headerFooter.skipPages, Math.max(0, preview.totalPages - 1)));
  const showHfOnPage = enabledLayers['header-footer'] && preview.pageNum > safeSkip;
  const effectivePages = Math.max(1, preview.totalPages - safeSkip);
  const straddleSlice = computeStraddlePreviewSlice(
    preview.pageNum,
    stamp.straddleStartPage,
    stamp.straddleEndPage,
    preview.totalPages
  );

  const showWatermark = enabledLayers.watermark && wmTargets.includes(preview.pageNum - 1);
  const showSingleStamp =
    enabledLayers.stamp && Boolean(processedStampUrl) && stamp.placementMode === 'single' && stampTargets.includes(preview.pageNum - 1);
  const showStraddleStamp =
    enabledLayers.stamp && Boolean(processedStampUrl) && stamp.placementMode === 'straddle' && straddleSlice.inRange;

  const canDragSingle = enabledLayers.stamp && stamp.placementMode === 'single';
  const canDragStraddle = enabledLayers.stamp && stamp.placementMode === 'straddle' && straddleSlice.inRange;

  const updatePointer = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    if (draggingKindRef.current === 'straddle') {
      const ratio = Math.min(0.88, Math.max(0.12, (clientY - rect.top) / rect.height));
      onMoveStraddleTop(Number(ratio.toFixed(3)));
      return;
    }
    const clamped = computeClampedStampCenter({
      rawXRatio: (clientX - rect.left) / rect.width,
      rawYRatio: (clientY - rect.top) / rect.height,
      stampWidthRatio,
      stampHeightRatio,
    });
    onMoveStamp(Number(clamped.xRatio.toFixed(4)), Number(clamped.yRatio.toFixed(4)));
  };

  const scopeHint = computePageScopeHint({
    activeTab, enabledLayers, preview, wmTargets, showHf: showHfOnPage,
    stampTargets, stamp, straddleSlice, skipPages: safeSkip,
  });

  return (
    <div className="space-y-2.5 rounded-2xl border border-line bg-sidebar/40 p-3 lg:sticky lg:top-2">
      <div className="flex items-center justify-between gap-2 text-2xs text-ink-muted">
        <span className="font-semibold text-ink">
          实时 1:1 预览 · 第 {preview.pageNum} / {preview.totalPages} 页
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={preview.pageNum <= 1 || loading}
            onClick={() => onChangePage(preview.pageNum - 1)}
            className="om-icon-btn h-6 w-6 disabled:opacity-40"
            aria-label="上一页"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={preview.pageNum >= preview.totalPages || loading}
            onClick={() => onChangePage(preview.pageNum + 1)}
            className="om-icon-btn h-6 w-6 disabled:opacity-40"
            aria-label="下一页"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {scopeHint && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-3xs text-amber-800 dark:text-amber-200">
          <span className="inline-flex items-center gap-1">
            <Info className="h-3 w-3 shrink-0" />
            {scopeHint.text}
          </span>
          {scopeHint.jumpPage && (
            <button
              type="button"
              onClick={() => onChangePage(scopeHint.jumpPage!)}
              className="font-semibold text-accent-ink underline-offset-2 hover:underline"
            >
              查看第 {scopeHint.jumpPage} 页效果
            </button>
          )}
        </div>
      )}

      <div className="flex items-center justify-center">
        <div
          ref={stageRef}
          onPointerDown={(e) => {
            if (!canDragSingle && !canDragStraddle) return;
            draggingKindRef.current = canDragStraddle ? 'straddle' : 'single';
            e.currentTarget.setPointerCapture?.(e.pointerId);
            updatePointer(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (draggingKindRef.current) updatePointer(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (draggingKindRef.current) {
              draggingKindRef.current = null;
              e.currentTarget.releasePointerCapture?.(e.pointerId);
            }
          }}
          onPointerCancel={() => { draggingKindRef.current = null; }}
          className="relative max-h-[400px] w-auto max-w-full overflow-hidden rounded-xl border border-line bg-white shadow-soft select-none sm:max-h-[430px]"
          style={{
            aspectRatio: `${preview.widthPt} / ${preview.heightPt}`,
            cursor: canDragStraddle ? 'ns-resize' : canDragSingle ? 'crosshair' : 'default',
          }}
        >
          <img src={preview.imageUrl} alt="PDF 页面预览" className="block h-full w-full object-contain" draggable={false} />

          {showWatermark && (
            <TiledWatermarkCanvasOverlay
              watermark={watermark}
              pageWidthPt={preview.widthPt}
              pageHeightPt={preview.heightPt}
            />
          )}

          {showHfOnPage && (
            <div
              data-testid="hf-preview-overlay"
              className="pointer-events-none absolute whitespace-nowrap font-medium"
              style={buildHeaderFooterStyle(headerFooter, preview)}
            >
              {formatHeaderFooterText(
                headerFooter.template,
                preview.pageNum - 1 - safeSkip,
                effectivePages,
                headerFooter.startNumber
              )}
            </div>
          )}

          {showSingleStamp && processedStampUrl && (
            <div
              data-testid="single-stamp-overlay"
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded border border-dashed border-accent/80"
              style={{
                left: `${stamp.posXRatio * 100}%`,
                top: `${stamp.posYRatio * 100}%`,
                width: `${stampWidthRatio * 100}%`,
                opacity: stamp.opacity,
              }}
            >
              <img
                src={processedStampUrl}
                alt="印章定位预览"
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setStampAspect(img.naturalWidth / img.naturalHeight);
                  }
                }}
                className="block w-full"
              />
            </div>
          )}

          {showStraddleStamp && processedStampUrl && (
            <div
              data-testid="straddle-stamp-overlay"
              data-slice-index={straddleSlice.sliceIndex}
              className="pointer-events-none absolute right-0 -translate-y-1/2 overflow-hidden border-l border-dashed border-rose-500/80"
              style={{
                top: `${stamp.straddleTopRatio * 100}%`,
                width: `${Math.max(3, (stampWidthRatio * 100) / straddleSlice.sliceCount)}%`,
                opacity: stamp.opacity,
              }}
            >
              <img
                src={processedStampUrl}
                alt={`骑缝章第 ${straddleSlice.sliceIndex + 1} 切片预览`}
                className="block max-w-none"
                style={{
                  width: `${straddleSlice.sliceCount * 100}%`,
                  marginLeft: `${-straddleSlice.sliceIndex * 100}%`,
                }}
              />
            </div>
          )}
        </div>
      </div>

      {enabledLayers.stamp && (
        <div className="flex items-center justify-center gap-1.5 text-3xs text-ink-subtle">
          <Move className="h-3 w-3 text-accent-ink" />
          {stamp.placementMode === 'single'
            ? '点击或拖拽上方 PDF 页面即可精准定位签章位置'
            : straddleSlice.inRange
              ? `当前展示第 ${straddleSlice.sliceIndex + 1}/${straddleSlice.sliceCount} 瓣骑缝切片 · 可在纸面直接上下拖动调高度`
              : '翻至骑缝起止页范围内即可预览对应页右缘切片'}
        </div>
      )}
    </div>
  );
};
