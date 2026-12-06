import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CopyPlus, Maximize2, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { Arrow, Ellipse, Group, Image as KonvaImage, Layer, Rect, Stage, Transformer } from 'react-konva';
import type Konva from 'konva';
import { cn } from '../../../shared/utils';
import type {
  AnnotateToolKind,
  FloatingWatermarkItem,
  InlineEditTarget,
  MarkupMode,
  MarkupScene,
  PrivacyKind,
} from '../types';
import { computeMockupLayout } from '../services/markupHistory';
import { useMarkupStageDraft, type DraftBox } from '../hooks/useMarkupStageDraft';
import { InlineTextOverlay } from './InlineTextOverlay';
import {
  AnnotationKonvaNode,
  FloatingWatermarkNode,
  PrivacyKonvaNode,
  TiledWatermarkLayer,
} from './KonvaSceneNodes';
import {
  clipKonvaRoundedRect,
  MockupBackdropGroup,
  MockupTitleBarNodes,
} from './MockupBackdropNodes';

export interface MarkupCanvasStageProps {
  sourceImg: HTMLImageElement | null;
  scene: MarkupScene;
  mode: MarkupMode;
  recommendedTheme: 'light' | 'dark';
  privacyKind: PrivacyKind;
  privacyStrength: number;
  annotateTool: AnnotateToolKind;
  annotateColor: string;
  annotateStroke: number;
  annotateFontSize: number;
  annotateText: string;
  selectedId: string | null;
  inlineEdit: InlineEditTarget | null;
  onSelectId: (id: string | null) => void;
  onCommitScene: (next: MarkupScene) => void;
  onStartInlineEdit: (target: InlineEditTarget) => void;
  onCommitInlineEdit: (target: InlineEditTarget, nextText: string) => void;
  onCancelInlineEdit: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
}

const DraftPreviewNode: React.FC<{
  draft: DraftBox;
  mode: MarkupMode;
  annotateTool: AnnotateToolKind;
  color: string;
  strokeWidth: number;
}> = ({ draft, mode, annotateTool, color, strokeWidth }) => {
  const minX = Math.min(draft.x0, draft.x1);
  const minY = Math.min(draft.y0, draft.y1);
  const w = Math.abs(draft.x1 - draft.x0);
  const h = Math.abs(draft.y1 - draft.y0);

  if (mode === 'annotate' && annotateTool === 'arrow') {
    return (
      <Arrow
        listening={false}
        points={[draft.x0, draft.y0, draft.x1, draft.y1]}
        stroke={color}
        fill={color}
        strokeWidth={strokeWidth}
        pointerLength={Math.max(12, strokeWidth * 3.4)}
        pointerWidth={Math.max(10, strokeWidth * 2.8)}
        dash={[6, 4]}
      />
    );
  }
  if (mode === 'annotate' && annotateTool === 'ellipse') {
    return (
      <Ellipse
        listening={false}
        x={minX + w / 2}
        y={minY + h / 2}
        radiusX={Math.max(2, w / 2)}
        radiusY={Math.max(2, h / 2)}
        stroke={color}
        strokeWidth={strokeWidth}
        dash={[6, 4]}
      />
    );
  }
  if (mode === 'annotate' && annotateTool === 'highlight') {
    return (
      <Rect
        listening={false}
        x={minX}
        y={minY}
        width={w}
        height={h}
        stroke={color}
        strokeWidth={strokeWidth}
        fill={color}
        opacity={0.3}
      />
    );
  }
  return (
    <Rect
      listening={false}
      x={minX}
      y={minY}
      width={w}
      height={h}
      stroke={mode === 'annotate' ? color : '#3b82f6'}
      strokeWidth={mode === 'annotate' ? strokeWidth : 2}
      dash={[6, 4]}
      fill={mode === 'privacy' ? 'rgba(59,130,246,0.14)' : undefined}
    />
  );
};

const MarkupSelectionBar: React.FC<{
  editableText: boolean;
  onDuplicate: () => void;
  onDelete: () => void;
}> = ({ editableText, onDuplicate, onDelete }) => (
  <div
    data-testid="markup-selection-bar"
    className="absolute left-1/2 top-2.5 z-20 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-line/90 bg-surface/[0.96] px-2 py-1 text-2xs shadow-popover"
  >
    {editableText && <span className="px-1.5 text-3xs text-ink-subtle">双击可就地改字</span>}
    <button
      type="button"
      onClick={onDuplicate}
      className="flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-ink transition hover:bg-surface-hover hover:text-accent-ink"
    >
      <CopyPlus className="h-3 w-3" />
      复制一份
    </button>
    <div className="h-3 w-[1px] bg-line" />
    <button
      type="button"
      onClick={onDelete}
      className="flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-danger transition hover:bg-danger/10"
    >
      <Trash2 className="h-3 w-3" />
      删除
    </button>
  </div>
);

const MarkupZoomBar: React.FC<{
  scalePercent: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFit: () => void;
}> = ({ scalePercent, onZoomOut, onZoomIn, onFit }) => (
  <div
    data-testid="markup-zoom-bar"
    className="absolute bottom-2.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-line/90 bg-surface/[0.96] px-2 py-1 shadow-popover"
  >
    <button type="button" aria-label="缩小画布" onClick={onZoomOut} className="upm-icon-btn h-6 w-6 rounded-full">
      <ZoomOut className="h-3.5 w-3.5" />
    </button>
    <span className="min-w-[40px] text-center font-mono text-2xs font-medium tabular-nums text-ink-muted">
      {scalePercent}%
    </span>
    <button type="button" aria-label="放大画布" onClick={onZoomIn} className="upm-icon-btn h-6 w-6 rounded-full">
      <ZoomIn className="h-3.5 w-3.5" />
    </button>
    <div className="h-3.5 w-[1px] bg-line" />
    <button
      type="button"
      onClick={onFit}
      className="flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium text-ink-muted transition hover:bg-surface-hover hover:text-ink"
    >
      <Maximize2 className="h-3 w-3" />
      适应
    </button>
  </div>
);

export const MarkupCanvasStage: React.FC<MarkupCanvasStageProps> = (p) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const [boxSize, setBoxSize] = useState({ width: 640, height: 480 });
  const [zoomMul, setZoomMul] = useState(1);

  useEffect(() => {
    setZoomMul(1);
  }, [p.sourceImg]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 40 && rect.height > 40) {
        setBoxSize({ width: Math.floor(rect.width - 28), height: Math.floor(rect.height - 64) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoomMul((prev) => Math.max(0.25, Math.min(4, Number((prev * (e.deltaY < 0 ? 1.15 : 1 / 1.15)).toFixed(3)))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const layout = useMemo(
    () => computeMockupLayout(p.sourceImg?.naturalWidth ?? 800, p.sourceImg?.naturalHeight ?? 600, p.scene.mockup),
    [p.sourceImg, p.scene.mockup]
  );

  const fitScale = Math.min(1, boxSize.width / Math.max(1, layout.totalWidth), boxSize.height / Math.max(1, layout.totalHeight));
  const scale = Math.max(0.05, fitScale * zoomMul);
  const stageW = Math.max(1, Math.round(layout.totalWidth * scale));
  const stageH = Math.max(1, Math.round(layout.totalHeight * scale));

  const selectedPrivacy = p.scene.privacies.find((r) => r.id === p.selectedId) ?? null;
  const selectedAnnotation = p.scene.annotations.find((a) => a.id === p.selectedId) ?? null;
  const selectedWatermark = p.scene.watermarks.find((w) => w.id === p.selectedId) ?? null;
  const canRotateSelected = Boolean(selectedWatermark || selectedAnnotation?.kind === 'arrow');
  const keepRatioSelected = Boolean(selectedAnnotation?.kind === 'badge' || selectedAnnotation?.kind === 'text');
  const isEditableTextSelected = Boolean(selectedAnnotation?.kind === 'text' || selectedWatermark?.kind === 'text');

  useEffect(() => {
    const tr = transformerRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;
    const node = p.selectedId && !p.inlineEdit ? stage.findOne(`#${p.selectedId}`) : null;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [p.selectedId, p.scene, p.inlineEdit]);

  const { draft, canDraw, handleStageMouseDown } = useMarkupStageDraft({
    stageRef, layout, scale, scene: p.scene, mode: p.mode,
    privacyKind: p.privacyKind, privacyStrength: p.privacyStrength,
    annotateTool: p.annotateTool, annotateColor: p.annotateColor,
    annotateStroke: p.annotateStroke, annotateFontSize: p.annotateFontSize,
    annotateText: p.annotateText, onSelectId: p.onSelectId, onCommitScene: p.onCommitScene,
  });

  const needsFrameClip = p.scene.mockup.enabled && p.scene.mockup.borderRadius > 0;

  return (
    <div ref={containerRef} className="upm-checkerboard relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {p.selectedId && !p.inlineEdit && (
        <MarkupSelectionBar
          editableText={isEditableTextSelected}
          onDuplicate={p.onDuplicateSelected}
          onDelete={p.onDeleteSelected}
        />
      )}

      {/* Scrollable centered canvas container */}
      <div className="flex min-h-0 flex-1 overflow-auto p-3 pb-14">
        {p.sourceImg && (
          <div
            style={{ width: stageW, height: stageH }}
            className={cn('relative m-auto shrink-0', canDraw && 'cursor-crosshair')}
          >
            <Stage
              ref={stageRef}
              width={stageW}
              height={stageH}
              scaleX={scale}
              scaleY={scale}
              onMouseDown={handleStageMouseDown}
              className="rounded-lg shadow-soft"
            >
              <Layer>
                <MockupBackdropGroup mockup={p.scene.mockup} layout={layout} recommendedTheme={p.recommendedTheme} />
                <Group
                  x={layout.frameX}
                  y={layout.frameY}
                  clipFunc={
                    needsFrameClip
                      ? (ctx) => clipKonvaRoundedRect(ctx, layout.frameWidth, layout.frameHeight, p.scene.mockup.borderRadius)
                      : undefined
                  }
                >
                  <MockupTitleBarNodes mockup={p.scene.mockup} layout={layout} recommendedTheme={p.recommendedTheme} />
                  <Group x={0} y={layout.titleBarHeight} clipX={0} clipY={0} clipWidth={layout.imageWidth} clipHeight={layout.imageHeight}>
                    <KonvaImage image={p.sourceImg} width={layout.imageWidth} height={layout.imageHeight} />
                    {p.scene.privacies.map((reg) => (
                      <PrivacyKonvaNode
                        key={reg.id}
                        sourceImg={p.sourceImg!}
                        region={reg}
                        onSelect={() => p.onSelectId(reg.id)}
                        onUpdate={(patch) =>
                          p.onCommitScene({
                            ...p.scene,
                            privacies: p.scene.privacies.map((r) => (r.id === reg.id ? { ...r, ...patch } : r)),
                          })
                        }
                      />
                    ))}
                    <TiledWatermarkLayer tiled={p.scene.tiled} width={layout.imageWidth} height={layout.imageHeight} />
                    {p.scene.watermarks.map((w: FloatingWatermarkItem) => (
                      <FloatingWatermarkNode
                        key={w.id}
                        item={w}
                        isEditing={p.inlineEdit?.kind === 'watermark' && p.inlineEdit.id === w.id}
                        onSelect={() => p.onSelectId(w.id)}
                        onStartInlineEdit={p.onStartInlineEdit}
                        onUpdate={(patch) =>
                          p.onCommitScene({
                            ...p.scene,
                            watermarks: p.scene.watermarks.map((x) => (x.id === w.id ? { ...x, ...patch } : x)),
                          })
                        }
                      />
                    ))}
                    {p.scene.annotations.map((ann) => (
                      <AnnotationKonvaNode
                        key={ann.id}
                        item={ann}
                        isEditing={p.inlineEdit?.kind === 'annotation' && p.inlineEdit.id === ann.id}
                        onSelect={() => p.onSelectId(ann.id)}
                        onStartInlineEdit={p.onStartInlineEdit}
                        onUpdate={(patch) =>
                          p.onCommitScene({
                            ...p.scene,
                            annotations: p.scene.annotations.map((x) => (x.id === ann.id ? { ...x, ...patch } : x)),
                          })
                        }
                      />
                    ))}
                    {draft && (
                      <DraftPreviewNode
                        draft={draft}
                        mode={p.mode}
                        annotateTool={p.annotateTool}
                        color={p.annotateColor}
                        strokeWidth={p.annotateStroke}
                      />
                    )}
                  </Group>
                </Group>
                <Transformer
                  ref={transformerRef}
                  rotateEnabled={canRotateSelected && !selectedPrivacy}
                  keepRatio={keepRatioSelected}
                  borderStroke="#3b82f6"
                  anchorStroke="#3b82f6"
                  anchorSize={8}
                />
              </Layer>
            </Stage>

            <InlineTextOverlay
              target={p.inlineEdit}
              layout={layout}
              scale={scale}
              onCommit={p.onCommitInlineEdit}
              onCancel={p.onCancelInlineEdit}
            />
          </div>
        )}
      </div>

      {p.sourceImg && (
        <MarkupZoomBar
          scalePercent={Math.round(scale * 100)}
          onZoomOut={() => setZoomMul((z) => Math.max(0.25, Number((z / 1.25).toFixed(3))))}
          onZoomIn={() => setZoomMul((z) => Math.min(4, Number((z * 1.25).toFixed(3))))}
          onFit={() => setZoomMul(1)}
        />
      )}
    </div>
  );
};
