import {
  DEFAULT_MARKUP_SCENE,
  type MarkupScene,
  type MockupConfig,
  type MockupLayoutMetrics,
} from '../types';

export interface MarkupHistoryState {
  past: MarkupScene[];
  present: MarkupScene;
  future: MarkupScene[];
  lastCoalesceKey?: string | null;
  lastCommitAt?: number;
}

export interface CommitMarkupOptions {
  coalesceKey?: string;
  now?: number;
  windowMs?: number;
}

export interface AdaptiveMarkupScale {
  strokeWidth: number;
  fontSize: number;
  privacyStrength: number;
  tiledFontSize: number;
  tiledSpacing: number;
  mockupPadding: number;
}

const MAX_HISTORY = 40;
const DEFAULT_COALESCE_WINDOW_MS = 500;

export function createMarkupHistory(initial: MarkupScene = DEFAULT_MARKUP_SCENE): MarkupHistoryState {
  return { past: [], present: initial, future: [], lastCoalesceKey: null, lastCommitAt: 0 };
}

export function commitMarkupScene(
  state: MarkupHistoryState,
  next: MarkupScene,
  options?: CommitMarkupOptions
): MarkupHistoryState {
  const key = options?.coalesceKey ?? null;
  const now = options?.now ?? Date.now();
  const windowMs = options?.windowMs ?? DEFAULT_COALESCE_WINDOW_MS;
  const canCoalesce =
    Boolean(key) &&
    state.past.length > 0 &&
    state.lastCoalesceKey === key &&
    now - (state.lastCommitAt ?? 0) <= windowMs;

  if (canCoalesce) {
    return {
      past: state.past,
      present: next,
      future: [],
      lastCoalesceKey: key,
      lastCommitAt: now,
    };
  }
  const past = [...state.past, state.present].slice(-MAX_HISTORY);
  return {
    past,
    present: next,
    future: [],
    lastCoalesceKey: key,
    lastCommitAt: now,
  };
}

export function undoMarkupHistory(state: MarkupHistoryState): MarkupHistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future].slice(0, MAX_HISTORY),
    lastCoalesceKey: null,
    lastCommitAt: 0,
  };
}

export function redoMarkupHistory(state: MarkupHistoryState): MarkupHistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    past: [...state.past, state.present].slice(-MAX_HISTORY),
    present: next,
    future: state.future.slice(1),
    lastCoalesceKey: null,
    lastCommitAt: 0,
  };
}

export function deleteMarkupElementById(scene: MarkupScene, targetId: string): MarkupScene {
  return {
    ...scene,
    watermarks: scene.watermarks.filter((w) => w.id !== targetId),
    privacies: scene.privacies.filter((p) => p.id !== targetId),
    annotations: scene.annotations.filter((a) => a.id !== targetId),
  };
}

export function duplicateMarkupElementById(
  scene: MarkupScene,
  targetId: string,
  offset = 20
): { scene: MarkupScene; duplicatedId: string } | null {
  const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const wm = scene.watermarks.find((w) => w.id === targetId);
  if (wm) {
    const id = `wm_${suffix}`;
    return {
      duplicatedId: id,
      scene: { ...scene, watermarks: [...scene.watermarks, { ...wm, id, x: wm.x + offset, y: wm.y + offset }] },
    };
  }
  const prv = scene.privacies.find((p) => p.id === targetId);
  if (prv) {
    const id = `prv_${suffix}`;
    return {
      duplicatedId: id,
      scene: { ...scene, privacies: [...scene.privacies, { ...prv, id, x: prv.x + offset, y: prv.y + offset }] },
    };
  }
  const ann = scene.annotations.find((a) => a.id === targetId);
  if (ann) {
    const id = `ann_${suffix}`;
    const stepNumber = ann.kind === 'badge' ? getNextStepNumber(scene) : ann.stepNumber;
    return {
      duplicatedId: id,
      scene: { ...scene, annotations: [...scene.annotations, { ...ann, id, x: ann.x + offset, y: ann.y + offset, stepNumber }] },
    };
  }
  return null;
}

export function nudgeMarkupElementById(
  scene: MarkupScene,
  targetId: string,
  dx: number,
  dy: number
): MarkupScene {
  return {
    ...scene,
    watermarks: scene.watermarks.map((w) => (w.id === targetId ? { ...w, x: w.x + dx, y: w.y + dy } : w)),
    privacies: scene.privacies.map((p) => (p.id === targetId ? { ...p, x: p.x + dx, y: p.y + dy } : p)),
    annotations: scene.annotations.map((a) => (a.id === targetId ? { ...a, x: a.x + dx, y: a.y + dy } : a)),
  };
}

export function getNextStepNumber(scene: MarkupScene): number {
  let maxStep = 0;
  for (const item of scene.annotations) {
    if (item.kind === 'badge' && typeof item.stepNumber === 'number' && item.stepNumber > maxStep) {
      maxStep = item.stepNumber;
    }
  }
  return maxStep + 1;
}

export function hasBadgeStepGap(scene: MarkupScene): boolean {
  let expected = 1;
  for (const item of scene.annotations) {
    if (item.kind !== 'badge') continue;
    if (item.stepNumber !== expected) return true;
    expected += 1;
  }
  return false;
}

export function renumberBadges(scene: MarkupScene): MarkupScene {
  let step = 1;
  return {
    ...scene,
    annotations: scene.annotations.map((item) => {
      if (item.kind !== 'badge') return item;
      const next = { ...item, stepNumber: step };
      step += 1;
      return next;
    }),
  };
}

function clampInt(v: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, v)));
}

export function computeAdaptiveMarkupScale(width: number, height: number): AdaptiveMarkupScale {
  const longest = Math.max(1, width, height);
  const ratio = longest / 1000;
  return {
    strokeWidth: clampInt(4 * ratio, 3, 16),
    fontSize: clampInt(24 * ratio, 18, 72),
    privacyStrength: clampInt(16 * ratio, 10, 48),
    tiledFontSize: clampInt(24 * ratio, 16, 68),
    tiledSpacing: clampInt(170 * ratio, 110, 420),
    mockupPadding: clampInt(56 * ratio, 32, 140),
  };
}

export function revokeMarkupBlobUrl(url: string | null | undefined): void {
  if (!url || !url.startsWith('blob:')) return;
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

export function snapPositionNineGrid(
  gridRow: 0 | 1 | 2,
  gridCol: 0 | 1 | 2,
  canvasW: number,
  canvasH: number,
  itemW: number,
  itemH: number,
  margin = 24
): { x: number; y: number } {
  const xs = [margin, Math.max(margin, (canvasW - itemW) / 2), Math.max(margin, canvasW - itemW - margin)];
  const ys = [margin, Math.max(margin, (canvasH - itemH) / 2), Math.max(margin, canvasH - itemH - margin)];
  return { x: Math.round(xs[gridCol]), y: Math.round(ys[gridRow]) };
}

export function computeMockupLayout(
  imgW: number,
  imgH: number,
  mockup: MockupConfig
): MockupLayoutMetrics {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  if (!mockup.enabled) {
    return {
      totalWidth: safeW, totalHeight: safeH, frameX: 0, frameY: 0,
      frameWidth: safeW, frameHeight: safeH, titleBarHeight: 0,
      imageX: 0, imageY: 0, imageWidth: safeW, imageHeight: safeH,
    };
  }
  const titleBarHeight = mockup.frameStyle === 'none' ? 0 : Math.max(30, Math.round(Math.min(52, safeW * 0.045)));
  const frameWidth = safeW;
  const frameHeight = safeH + titleBarHeight;
  const pad = Math.max(0, mockup.padding);
  let totalWidth = frameWidth + pad * 2;
  let totalHeight = frameHeight + pad * 2;
  const ratioMap: Record<string, number> = { '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1, '3:4': 3 / 4 };
  const targetRatio = ratioMap[mockup.aspectRatio];
  if (targetRatio) {
    if (totalWidth / totalHeight < targetRatio) totalWidth = Math.round(totalHeight * targetRatio);
    else totalHeight = Math.round(totalWidth / targetRatio);
  }
  const frameX = Math.round((totalWidth - frameWidth) / 2);
  const frameY = Math.round((totalHeight - frameHeight) / 2);
  return {
    totalWidth, totalHeight, frameX, frameY, frameWidth, frameHeight,
    titleBarHeight, imageX: frameX, imageY: frameY + titleBarHeight,
    imageWidth: safeW, imageHeight: safeH,
  };
}
