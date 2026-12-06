import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../shared/utils';
import { CanvasFloatingToolbar } from './CanvasFloatingToolbar';
import { CanvasPixelLoupe } from './CanvasPixelLoupe';
import { CompareOverlays } from './CompareOverlays';
import { SideBySideCompareView } from './SideBySideCompareView';
import { type LoupeMode, useCanvasStageControls } from './useCanvasStageControls';
import { computeSplitTransforms, useSplitSlider } from './useSplitSlider';

export interface ImageCompareCanvasProps {
  beforeUrl: string;
  afterUrl?: string | null;
  heatmapUrl?: string | null;
  canRequestHeatmap?: boolean;
  heatmapBusy?: boolean;
  onRequestHeatmap?: () => void;
  diffRatio?: number;
  beforeLabel?: string;
  afterLabel?: string;
  width?: number;
  height?: number;
  afterWidth?: number;
  afterHeight?: number;
  backdropColor?: string | null;
  className?: string;
  overlay?: React.ReactNode;
}

const NEXT_LOUPE: Record<LoupeMode, LoupeMode> = {
  off: '8x',
  '8x': '16x',
  '16x': 'off',
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

function useBackslashHoldOriginal(enabled: boolean): boolean {
  const [keyHold, setKeyHold] = useState(false);

  useEffect(() => {
    if (!enabled) { setKeyHold(false); return; }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.key !== '\\' && e.code !== 'Backslash') return;
      if (isEditableElement(e.target)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      setKeyHold(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === '\\' || e.code === 'Backslash') setKeyHold(false);
    };
    const onBlur = () => setKeyHold(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [enabled]);

  return keyHold;
}

function useCompareDimensionState(params: {
  beforeUrl: string;
  afterUrl?: string | null;
  width: number;
  height: number;
  afterWidth: number;
  afterHeight: number;
}) {
  const { beforeUrl, afterUrl, width, height, afterWidth, afterHeight } = params;
  const [beforeMeasured, setBeforeMeasured] = useState({ width, height });
  const [afterMeasured, setAfterMeasured] = useState({ width: afterWidth, height: afterHeight });

  useEffect(() => { setBeforeMeasured({ width, height }); }, [beforeUrl, width, height]);
  useEffect(() => { setAfterMeasured({ width: afterWidth, height: afterHeight }); }, [afterUrl, afterWidth, afterHeight]);

  const effBeforeW = beforeMeasured.width || width;
  const effBeforeH = beforeMeasured.height || height;
  const effAfterW = afterWidth || afterMeasured.width;
  const effAfterH = afterHeight || afterMeasured.height;
  const sizeChanged = Boolean(
    afterUrl && effBeforeW > 0 && effBeforeH > 0 && effAfterW > 0 && effAfterH > 0 &&
    (Math.abs(effAfterW - effBeforeW) > 1 || Math.abs(effAfterH - effBeforeH) > 1)
  );

  return { effBeforeW, effBeforeH, effAfterW, effAfterH, sizeChanged, setBeforeMeasured, setAfterMeasured };
}

export const ImageCompareCanvas: React.FC<ImageCompareCanvasProps> = React.memo(({
  beforeUrl,
  afterUrl,
  heatmapUrl,
  canRequestHeatmap = false,
  heatmapBusy = false,
  onRequestHeatmap,
  diffRatio,
  beforeLabel = '原图',
  afterLabel = '处理后',
  width = 0,
  height = 0,
  afterWidth = 0,
  afterHeight = 0,
  backdropColor = null,
  className,
  overlay,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const beforeImgRef = useRef<HTMLImageElement | null>(null);
  const afterImgRef = useRef<HTMLImageElement | null>(null);
  const [splitEnabled, setSplitEnabled] = useState(true);
  const [diffSizeMode, setDiffSizeMode] = useState<'result' | 'side-by-side'>('result');
  const [heatmapEnabled, setHeatmapEnabled] = useState(false);
  const [pointerHoldOriginal, setPointerHoldOriginal] = useState(false);
  const [checkerboard, setCheckerboard] = useState(true);
  const [preferBackdrop, setPreferBackdrop] = useState(Boolean(backdropColor));
  const [loupeMode, setLoupeMode] = useState<LoupeMode>('off');

  const hasAfter = Boolean(afterUrl);
  const holdOriginal = pointerHoldOriginal || useBackslashHoldOriginal(hasAfter);
  const dims = useCompareDimensionState({ beforeUrl, afterUrl, width, height, afterWidth, afterHeight });

  useEffect(() => { setHeatmapEnabled(false); }, [beforeUrl]);
  useEffect(() => { setDiffSizeMode('result'); }, [beforeUrl, afterUrl]);
  useEffect(() => { setPreferBackdrop(Boolean(backdropColor)); }, [backdropColor]);

  const activeStageSize = dims.sizeChanged && !holdOriginal
    ? { width: dims.effAfterW, height: dims.effAfterH }
    : { width: dims.effBeforeW, height: dims.effBeforeH };
  const stageKey = dims.sizeChanged
    ? `${beforeUrl}|${afterUrl ?? ''}|${activeStageSize.width}x${activeStageSize.height}`
    : beforeUrl;

  const stage = useCanvasStageControls(stageRef, activeStageSize, stageKey);
  const compactToolbar = stage.stageWidth > 0 && stage.stageWidth < 430;
  const ultraCompactToolbar = stage.stageWidth > 0 && stage.stageWidth < 330;
  const hasHeatmapOption = Boolean((heatmapUrl || canRequestHeatmap) && !dims.sizeChanged);
  const showHeatmap = Boolean(heatmapUrl && heatmapEnabled && !holdOriginal && !dims.sizeChanged);
  const showSideBySide = Boolean(dims.sizeChanged && diffSizeMode === 'side-by-side' && !holdOriginal && afterUrl);
  const showSplit = Boolean(hasAfter && splitEnabled && !holdOriginal && !showHeatmap && !dims.sizeChanged);
  const showDiffResultOnly = Boolean(dims.sizeChanged && diffSizeMode === 'result' && !holdOriginal && afterUrl);
  const activeBackdrop = preferBackdrop && backdropColor ? backdropColor : null;
  const split = useSplitSlider(stageRef, stage.stageWidth, showSplit);
  const splitTransforms = computeSplitTransforms(split.splitPercent, stage.stageWidth);

  const activeAfterSrc = showHeatmap ? heatmapUrl! : afterUrl ?? '';
  const sampleBeforeInSplit = showSplit && stage.loupe.stageX < stage.stageWidth * (split.splitPercent / 100);
  const loupeTarget = showHeatmap
    ? { img: afterImgRef.current, src: heatmapUrl, label: '热力图' }
    : !hasAfter || holdOriginal || sampleBeforeInSplit
      ? { img: beforeImgRef.current, src: beforeUrl, label: '原图' }
      : { img: afterImgRef.current, src: afterUrl, label: '效果' };

  const imgStyle: React.CSSProperties = {
    transform: `translate3d(${stage.transform.panX}px, ${stage.transform.panY}px, 0) scale(${stage.transform.zoom})`,
    transformOrigin: 'center center',
    imageRendering: stage.transform.zoom >= 4 ? 'pixelated' : 'auto',
    ...(stage.isPanning ? { willChange: 'transform' } : {}),
  };

  return (
    <div className={cn('relative flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-sidebar/45', className)}>
      <div
        ref={stageRef}
        data-testid="image-compare-stage"
        data-size-changed={dims.sizeChanged ? 'true' : 'false'}
        onDoubleClick={stage.fitToStage}
        onPointerDown={showSideBySide ? undefined : stage.handlePointerDown}
        onPointerMove={showSideBySide ? undefined : (e) => stage.handlePointerMove(e, loupeMode !== 'off')}
        onPointerUp={showSideBySide ? undefined : stage.handlePointerUp}
        onPointerLeave={stage.hideLoupe}
        style={activeBackdrop ? { backgroundColor: activeBackdrop } : undefined}
        className={cn(
          'relative flex min-h-0 flex-1 items-center justify-center overflow-hidden select-none',
          !activeBackdrop && (checkerboard ? 'upm-checkerboard' : 'bg-canvas'),
          showSideBySide ? 'cursor-default' : stage.isPanning ? 'cursor-grabbing' : stage.spacePressed ? 'cursor-grab' : 'cursor-default'
        )}
      >
        {showSideBySide && afterUrl ? (
          <SideBySideCompareView
            beforeUrl={beforeUrl}
            afterUrl={afterUrl}
            beforeLabel={beforeLabel}
            afterLabel={afterLabel}
            beforeWidth={dims.effBeforeW}
            beforeHeight={dims.effBeforeH}
            afterWidth={dims.effAfterW}
            afterHeight={dims.effAfterH}
            checkerboard={checkerboard}
            backdropColor={activeBackdrop}
          />
        ) : (
          <>
            {!showDiffResultOnly && (
              <div
                ref={split.refs.beforeClipRef}
                className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
                style={
                  showSplit
                    ? { clipPath: splitTransforms.beforeClip }
                    : undefined
                }
              >
                <img
                  ref={beforeImgRef}
                  src={beforeUrl}
                  alt={beforeLabel}
                  draggable={false}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      dims.setBeforeMeasured({ width: img.naturalWidth, height: img.naturalHeight });
                    }
                  }}
                  style={imgStyle}
                  className="pointer-events-none max-w-none ring-1 ring-line/55"
                />
              </div>
            )}

            {hasAfter && !holdOriginal && (
              <div
                ref={split.refs.afterClipRef}
                className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
                style={
                  showSplit
                    ? { clipPath: splitTransforms.afterClip }
                    : undefined
                }
              >
                <img
                  ref={afterImgRef}
                  src={activeAfterSrc}
                  alt={showHeatmap ? '像素差异热力图' : afterLabel}
                  draggable={false}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (!showHeatmap && img.naturalWidth > 0 && img.naturalHeight > 0) {
                      dims.setAfterMeasured({ width: img.naturalWidth, height: img.naturalHeight });
                    }
                  }}
                  style={imgStyle}
                  className="pointer-events-none max-w-none ring-1 ring-line/55"
                />
              </div>
            )}
          </>
        )}

        <CompareOverlays
          showSplit={showSplit}
          splitPercent={split.splitPercent}
          dividerTransform={splitTransforms.divider}
          dividerRef={split.refs.dividerRef}
          sliderRef={split.refs.sliderRef}
          beforeLabel={beforeLabel}
          afterLabel={afterLabel}
          showHeatmap={showHeatmap}
          diffRatio={diffRatio}
          sizeChanged={dims.sizeChanged}
          showSideBySide={showSideBySide}
          holdOriginal={holdOriginal}
          beforeWidth={dims.effBeforeW}
          beforeHeight={dims.effBeforeH}
          afterWidth={dims.effAfterW}
          afterHeight={dims.effAfterH}
          onSplitPointerDown={split.handleSplitDrag}
          onSplitKeyDown={split.handleSplitKeyDown}
        />
        {overlay}
        {!showSideBySide && (
          <CanvasPixelLoupe
            mode={loupeMode}
            cursor={stage.loupe}
            imageEl={loupeTarget.img}
            imageSrc={loupeTarget.src}
            stageWidth={stage.stageWidth}
            stageHeight={stage.stageHeight}
            sourceLabel={loupeTarget.label}
          />
        )}
      </div>

      <CanvasFloatingToolbar
        zoom={stage.transform.zoom}
        compact={compactToolbar}
        ultraCompact={ultraCompactToolbar}
        loupeMode={loupeMode}
        checkerboard={activeBackdrop ? false : checkerboard}
        hasAfter={hasAfter}
        hasHeatmap={hasHeatmapOption}
        heatmapBusy={heatmapBusy}
        sizeChanged={dims.sizeChanged}
        splitEnabled={splitEnabled}
        sideBySideEnabled={showSideBySide}
        heatmapEnabled={heatmapEnabled}
        holdOriginal={holdOriginal}
        onZoomOut={() => stage.stepZoom(1 / 1.25)}
        onZoomIn={() => stage.stepZoom(1.25)}
        onFit={stage.fitToStage}
        onActualSize={stage.setActualSize}
        onCycleLoupe={() => setLoupeMode((m) => NEXT_LOUPE[m])}
        onToggleChecker={() => {
          if (backdropColor) setPreferBackdrop((v) => !v);
          else setCheckerboard((v) => !v);
        }}
        onToggleSplit={() => {
          if (dims.sizeChanged) {
            setDiffSizeMode((m) => (m === 'result' ? 'side-by-side' : 'result'));
          } else {
            setHeatmapEnabled(false);
            setSplitEnabled((v) => !v);
          }
        }}
        onToggleHeatmap={() => {
          setHeatmapEnabled((v) => {
            const next = !v;
            if (next && !heatmapUrl) onRequestHeatmap?.();
            return next;
          });
        }}
        onHoldOriginal={setPointerHoldOriginal}
      />
    </div>
  );
});
