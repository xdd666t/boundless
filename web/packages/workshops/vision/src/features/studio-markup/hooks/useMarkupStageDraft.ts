import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type Konva from 'konva';
import type {
  AnnotateToolKind,
  AnnotationItem,
  MarkupMode,
  MarkupScene,
  MockupLayoutMetrics,
  PrivacyKind,
  PrivacyRegion,
} from '../types';
import { getNextStepNumber } from '../services/markupHistory';

export interface DraftBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface UseMarkupStageDraftParams {
  stageRef: React.RefObject<Konva.Stage | null>;
  layout: MockupLayoutMetrics;
  scale: number;
  scene: MarkupScene;
  mode: MarkupMode;
  privacyKind: PrivacyKind;
  privacyStrength: number;
  annotateTool: AnnotateToolKind;
  annotateColor: string;
  annotateStroke: number;
  annotateFontSize: number;
  annotateText: string;
  onSelectId: (id: string | null) => void;
  onCommitScene: (next: MarkupScene) => void;
}

function clampCoord(v: number, max: number): number {
  return Math.max(0, Math.min(max, Math.round(v)));
}

function clientToImageCoords(input: {
  stage: Konva.Stage;
  clientX: number;
  clientY: number;
  layout: MockupLayoutMetrics;
  scale: number;
}): { x: number; y: number } {
  const rect = input.stage.container().getBoundingClientRect();
  return {
    x: clampCoord((input.clientX - rect.left) / input.scale - input.layout.imageX, input.layout.imageWidth),
    y: clampCoord((input.clientY - rect.top) / input.scale - input.layout.imageY, input.layout.imageHeight),
  };
}

function createPointAnnotation(
  pt: { x: number; y: number },
  p: UseMarkupStageDraftParams
): { nextScene: MarkupScene; id: string } {
  const id = `ann_${Date.now().toString(36)}`;
  const item: AnnotationItem = {
    id,
    kind: p.annotateTool as 'badge' | 'text',
    x: pt.x,
    y: pt.y,
    width: 120,
    height: 36,
    color: p.annotateColor,
    strokeWidth: p.annotateStroke,
    fontSize: p.annotateFontSize,
    text: p.annotateText || '标注文字',
    stepNumber: p.annotateTool === 'badge' ? getNextStepNumber(p.scene) : undefined,
  };
  return { id, nextScene: { ...p.scene, annotations: [...p.scene.annotations, item] } };
}

function finalizeDraftToScene(
  box: DraftBox,
  params: UseMarkupStageDraftParams
): { nextScene: MarkupScene; createdId: string } | null {
  const dx = box.x1 - box.x0;
  const dy = box.y1 - box.y0;
  if (Math.hypot(dx, dy) < 8) return null;

  const minX = Math.min(box.x0, box.x1);
  const minY = Math.min(box.y0, box.y1);
  const absW = Math.abs(dx);
  const absH = Math.abs(dy);

  if (params.mode === 'privacy') {
    const id = `prv_${Date.now().toString(36)}`;
    const region: PrivacyRegion = {
      id, kind: params.privacyKind, x: minX, y: minY,
      width: Math.max(12, absW), height: Math.max(12, absH), strength: params.privacyStrength,
    };
    return { createdId: id, nextScene: { ...params.scene, privacies: [...params.scene.privacies, region] } };
  }
  if (params.mode === 'annotate' && params.annotateTool !== 'select' && params.annotateTool !== 'badge' && params.annotateTool !== 'text') {
    const id = `ann_${Date.now().toString(36)}`;
    const isArrow = params.annotateTool === 'arrow';
    const item: AnnotationItem = {
      id, kind: params.annotateTool, x: isArrow ? box.x0 : minX, y: isArrow ? box.y0 : minY,
      width: isArrow ? dx : Math.max(12, absW), height: isArrow ? dy : Math.max(12, absH),
      color: params.annotateColor, strokeWidth: params.annotateStroke,
    };
    return { createdId: id, nextScene: { ...params.scene, annotations: [...params.scene.annotations, item] } };
  }
  return null;
}

function useWindowDraftTracking(params: {
  active: boolean;
  paramsRef: React.RefObject<UseMarkupStageDraftParams>;
  draftRef: React.MutableRefObject<DraftBox | null>;
  setDraft: React.Dispatch<React.SetStateAction<DraftBox | null>>;
  finishDraft: () => void;
}) {
  const { active, paramsRef, draftRef, setDraft, finishDraft } = params;
  useEffect(() => {
    if (!active) return;
    const onMove = (e: MouseEvent) => {
      const stage = paramsRef.current.stageRef.current;
      if (!stage || !draftRef.current) return;
      const pt = clientToImageCoords({
        stage, clientX: e.clientX, clientY: e.clientY,
        layout: paramsRef.current.layout, scale: paramsRef.current.scale,
      });
      const next = { ...draftRef.current, x1: pt.x, y1: pt.y };
      draftRef.current = next;
      setDraft(next);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', finishDraft);
    window.addEventListener('pointerup', finishDraft);
    window.addEventListener('blur', finishDraft);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', finishDraft);
      window.removeEventListener('pointerup', finishDraft);
      window.removeEventListener('blur', finishDraft);
    };
  }, [active, paramsRef, draftRef, setDraft, finishDraft]);
}

export function useMarkupStageDraft(params: UseMarkupStageDraftParams) {
  const [draft, setDraft] = useState<DraftBox | null>(null);
  const draftRef = useRef<DraftBox | null>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const canDraw = params.mode === 'privacy' || (params.mode === 'annotate' && params.annotateTool !== 'select');

  const finishDraft = useCallback(() => {
    const box = draftRef.current;
    draftRef.current = null;
    setDraft(null);
    if (!box) return;
    const outcome = finalizeDraftToScene(box, paramsRef.current);
    if (outcome) {
      paramsRef.current.onCommitScene(outcome.nextScene);
      paramsRef.current.onSelectId(outcome.createdId);
    }
  }, []);

  useWindowDraftTracking({ active: Boolean(draft), paramsRef, draftRef, setDraft, finishDraft });

  const handleStageMouseDown = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    const p = paramsRef.current;
    const stage = e.target.getStage();
    if (!stage) return;
    if (e.target.hasName('selectable-node') || e.target.getParent()?.hasName('selectable-node')) return;
    p.onSelectId(null);
    if (!canDraw) return;

    const pt = clientToImageCoords({ stage, clientX: e.evt.clientX, clientY: e.evt.clientY, layout: p.layout, scale: p.scale });
    if (p.mode === 'annotate' && (p.annotateTool === 'badge' || p.annotateTool === 'text')) {
      const created = createPointAnnotation(pt, p);
      p.onCommitScene(created.nextScene);
      p.onSelectId(created.id);
      return;
    }
    const nextBox: DraftBox = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
    draftRef.current = nextBox;
    setDraft(nextBox);
  }, [canDraw]);

  return { draft, canDraw, handleStageMouseDown };
}
