import {
  buildOutputFileName,
  formatFileNameDateStamp,
  type ColorPreset,
  type PipelineRecipe,
  type PipelineStep,
  type PipelineStepType,
} from '../../../business';
import { FILM_STYLE_PRESETS } from '../../../shared/webgl';
import { PIPELINE_STEP_CATALOG, type RenameTemplateContext } from '../types';

export const MAX_IMPORTED_RECIPE_STEPS = 20;
export const PIPELINE_MIN_DIMENSION = 16;
export const PIPELINE_MAX_DIMENSION = 8192;
export const DEFAULT_FALLBACK_COLOR_PRESET_ID = 'film-classic-chrome';

export function resolveEffectiveColorPresetId(
  presetId: unknown,
  colorPresets: readonly ColorPreset[] = []
): string {
  const raw = typeof presetId === 'string' ? presetId.trim() : '';
  if (raw) {
    if (FILM_STYLE_PRESETS.some((pr) => pr.id === raw)) return raw;
    if (colorPresets.some((pr) => pr.id === raw)) return raw;
  }
  return DEFAULT_FALLBACK_COLOR_PRESET_ID;
}

const VALID_STEP_TYPES = new Set<PipelineStepType>(
  PIPELINE_STEP_CATALOG.map((c) => c.stepType)
);

const VALID_FORMATS = new Set(['keep', 'jpg', 'jpeg', 'webp', 'avif', 'png-lossy', 'png']);
const VALID_RATIOS = new Set(['1:1', '4:3', '16:9', '3:4']);

export function clampPipelineNumber(raw: unknown, min: number, max: number, fallback: number): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function clampPipelineDimension(raw: unknown, fallback: number): number {
  return Math.round(clampPipelineNumber(raw, PIPELINE_MIN_DIMENSION, PIPELINE_MAX_DIMENSION, fallback));
}

export function formatDateStamp(date: Date = new Date()): string {
  return formatFileNameDateStamp(date);
}

export function renderBatchFileName(pattern: string, ctx: RenameTemplateContext): string {
  return buildOutputFileName(ctx.originalName, ctx.ext, pattern, {
    index: ctx.index,
    width: Math.max(1, Math.round(ctx.width)),
    height: Math.max(1, Math.round(ctx.height)),
    date: ctx.date,
  });
}

export function inferPipelineStepType(step: PipelineStep): PipelineStepType {
  if (step.stepType && VALID_STEP_TYPES.has(step.stepType)) return step.stepType;
  if (step.params.stripExif) return 'strip-exif';
  if (step.params.maxWidth || step.params.width) return 'resize';
  if (step.params.ratio) return 'pad';
  if (step.params.presetId) return 'color-preset';
  if (step.params.text) return 'watermark';
  if (step.params.format || step.params.quality) return 'compress-convert';
  return 'auto-trim';
}

function formatCompressSummary(params: Record<string, string | number | boolean>): string {
  const fmt = String(params.format || 'keep').toLowerCase();
  const quality = Math.round(clampPipelineNumber(params.quality, 10, 100, 82));
  if (fmt === 'png') return 'PNG 无损优化';
  if (fmt === 'png-lossy') return `PNG 高效有损 · 质量 ${quality}`;
  if (fmt === 'jpg' || fmt === 'jpeg') return `JPEG · 质量 ${quality}`;
  if (fmt === 'webp') return `WebP · 质量 ${quality}`;
  if (fmt === 'avif') return `AVIF · 质量 ${quality}`;
  return `保持原格式 · 质量 ${quality}`;
}

function formatResizeSummary(params: Record<string, string | number | boolean>): string {
  const mode = String(params.mode || 'max-width');
  const w = clampPipelineDimension(params.width ?? params.maxWidth, 1920);
  const h = clampPipelineDimension(params.height ?? params.maxHeight, 1080);
  if (mode === 'max-height') return `限高 ${h}px`;
  if (mode === 'exact') return `固定 ${w}×${h}`;
  return `限宽 ${w}px`;
}

export function formatStepSummaryLabel(
  step: PipelineStep,
  colorPresets: readonly ColorPreset[] = []
): string {
  const kind = inferPipelineStepType(step);
  const p = step.params;
  if (kind === 'resize') return formatResizeSummary(p);
  if (kind === 'compress-convert') return formatCompressSummary(p);
  if (kind === 'auto-trim') {
    const modeLabel = p.mode === 'transparent' ? '裁透明边' : p.mode === 'auto' ? '智能裁边' : '裁白边';
    const tol = Math.round(clampPipelineNumber(p.tolerance, 0, 60, 14));
    return `${modeLabel} · 容差 ${tol}`;
  }
  if (kind === 'pad') {
    const ratio = String(p.ratio || '1:1');
    const bgLabel = p.backgroundColor === 'transparent' ? '透明' : String(p.backgroundColor || '#ffffff');
    return `扩边 ${ratio} · ${bgLabel}`;
  }
  if (kind === 'color-preset') {
    const id = resolveEffectiveColorPresetId(p.presetId, colorPresets);
    const name =
      FILM_STYLE_PRESETS.find((pr) => pr.id === id)?.name ??
      colorPresets.find((pr) => pr.id === id)?.name ??
      '调色预设';
    return `套用 ${name}`;
  }
  if (kind === 'watermark') {
    const modeLabel = p.mode === 'tiled' ? '斜铺水印' : '角标水印';
    const txt = String(p.text || '').trim();
    return txt ? `${modeLabel}「${txt.slice(0, 10)}${txt.length > 10 ? '…' : ''}」` : modeLabel;
  }
  return '剥离 EXIF 隐私';
}

function estimateStepDims(
  dims: { width: number; height: number },
  step: PipelineStep
): { width: number; height: number } {
  const kind = inferPipelineStepType(step);
  let { width, height } = dims;
  if (kind === 'resize') {
    const mode = String(step.params.mode || 'max-width');
    const reqW = clampPipelineDimension(step.params.width ?? step.params.maxWidth, 1920);
    const reqH = clampPipelineDimension(step.params.height ?? step.params.maxHeight, 1080);
    const onlyShrink = step.params.onlyShrink !== false;
    if (mode === 'max-width' && (!onlyShrink || width > reqW)) {
      height = Math.max(1, Math.round((height * reqW) / Math.max(1, width)));
      width = reqW;
    } else if (mode === 'max-height' && (!onlyShrink || height > reqH)) {
      width = Math.max(1, Math.round((width * reqH) / Math.max(1, height)));
      height = reqH;
    } else if (mode === 'exact' && (!onlyShrink || width > reqW || height > reqH)) {
      width = reqW;
      height = reqH;
    }
  } else if (kind === 'pad') {
    const ratioMap: Record<string, number> = { '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9, '3:4': 3 / 4 };
    const targetRatio = ratioMap[String(step.params.ratio || '1:1')] ?? 1;
    if (width / Math.max(1, height) < targetRatio) width = Math.max(width, Math.round(height * targetRatio));
    else height = Math.max(height, Math.round(width / targetRatio));
  }
  return { width, height };
}

function resolveEstimatedFormat(sampleFormat: string, encodeStep: PipelineStep | undefined): string {
  const reqFmt = String(encodeStep?.params.format || 'keep').toLowerCase();
  const rawSrc = (sampleFormat || 'png').toLowerCase();
  const srcFmt = rawSrc === 'jpeg' ? 'jpg' : rawSrc;
  if (reqFmt === 'keep') {
    return srcFmt === 'jpg' || srcFmt === 'webp' || srcFmt === 'avif' ? srcFmt : 'png';
  }
  if (reqFmt === 'png-lossy') return 'png';
  return reqFmt === 'jpeg' ? 'jpg' : reqFmt;
}

export function estimatePipelinePreviewMeta(
  sample: { width: number; height: number; format: string },
  steps: readonly PipelineStep[]
): { width: number; height: number; format: string } {
  let dims = {
    width: Math.max(1, Math.round(sample.width || 1080)),
    height: Math.max(1, Math.round(sample.height || 720)),
  };
  let encodeStep: PipelineStep | undefined;

  for (const step of steps) {
    if (!step.enabled) continue;
    if (inferPipelineStepType(step) === 'compress-convert') encodeStep = step;
    else dims = estimateStepDims(dims, step);
  }
  return { ...dims, format: resolveEstimatedFormat(sample.format, encodeStep) };
}

export function serializeRecipeJson(recipe: PipelineRecipe): string {
  const clean = {
    schema: 'utools-picture-manager/recipe/v1',
    name: recipe.name,
    description: recipe.description,
    renamePattern: recipe.renamePattern ?? '{name}_opt',
    steps: recipe.steps.map((s) => ({
      id: s.id,
      toolId: s.toolId,
      stepType: inferPipelineStepType(s),
      label: s.label,
      enabled: Boolean(s.enabled),
      params: s.params,
    })),
  };
  return `${JSON.stringify(clean, null, 2)}\n`;
}

function sanitizeStepParams(
  stepType: PipelineStepType,
  merged: Record<string, unknown>
): Record<string, string | number | boolean> {
  if (stepType === 'auto-trim') {
    const mode = merged.mode === 'transparent' || merged.mode === 'auto' ? merged.mode : 'white';
    return {
      mode,
      tolerance: Math.round(clampPipelineNumber(merged.tolerance, 0, 60, 14)),
      padding: Math.round(clampPipelineNumber(merged.padding, 0, 48, 4)),
    };
  }
  if (stepType === 'resize') {
    const mode = merged.mode === 'max-height' || merged.mode === 'exact' ? merged.mode : 'max-width';
    return {
      mode,
      width: clampPipelineDimension(merged.width ?? merged.maxWidth, 1920),
      height: clampPipelineDimension(merged.height ?? merged.maxHeight, 1080),
      onlyShrink: merged.onlyShrink !== false,
    };
  }
  if (stepType === 'pad') {
    const ratio = typeof merged.ratio === 'string' && VALID_RATIOS.has(merged.ratio) ? merged.ratio : '1:1';
    const bg = typeof merged.backgroundColor === 'string' && merged.backgroundColor.trim() ? merged.backgroundColor.trim() : '#ffffff';
    return { ratio, backgroundColor: bg };
  }
  if (stepType === 'color-preset') {
    return { presetId: typeof merged.presetId === 'string' && merged.presetId.trim() ? merged.presetId.trim() : 'film-classic-chrome' };
  }
  if (stepType === 'watermark') {
    const mode = merged.mode === 'tiled' ? 'tiled' : 'corner';
    return {
      mode,
      position: typeof merged.position === 'string' ? merged.position : 'bottom-right',
      text: typeof merged.text === 'string' ? merged.text.slice(0, 120) : '© 图片处理大师',
      opacity: Number(clampPipelineNumber(merged.opacity, 0.05, 1, 0.65).toFixed(2)),
      fontSize: Math.round(clampPipelineNumber(merged.fontSize, 12, 64, 28)),
      angle: Math.round(clampPipelineNumber(merged.angle, -90, 90, -24)),
      color: typeof merged.color === 'string' && merged.color.trim() ? merged.color.trim() : '#ffffff',
    };
  }
  if (stepType === 'compress-convert') {
    const rawFmt = typeof merged.format === 'string' ? merged.format.toLowerCase() : 'keep';
    const format = VALID_FORMATS.has(rawFmt) ? (rawFmt === 'jpeg' ? 'jpg' : rawFmt) : 'keep';
    return { format, quality: Math.round(clampPipelineNumber(merged.quality, 10, 100, 82)) };
  }
  return {};
}

function normalizeImportedStep(item: unknown, idx: number): PipelineStep {
  const raw = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
  const rawType = typeof raw.stepType === 'string' ? (raw.stepType as PipelineStepType) : 'compress-convert';
  const stepType = VALID_STEP_TYPES.has(rawType) ? rawType : 'compress-convert';
  const meta = PIPELINE_STEP_CATALOG.find((c) => c.stepType === stepType) ?? PIPELINE_STEP_CATALOG[0];
  const merged =
    raw.params && typeof raw.params === 'object' && !Array.isArray(raw.params)
      ? { ...meta.defaultParams, ...(raw.params as Record<string, unknown>) }
      : { ...meta.defaultParams };
  return {
    id: `imp_${idx + 1}_${Date.now().toString(36)}`,
    toolId: meta.toolId,
    stepType,
    label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : meta.defaultLabel,
    enabled: raw.enabled !== false,
    params: sanitizeStepParams(stepType, merged),
  };
}

export function parseImportedRecipeJson(rawText: string): PipelineRecipe {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('配方 JSON 格式无效，请检查语法');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('配方内容必须是有效的 JSON 对象');
  const obj = parsed as Record<string, unknown>;
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : '';
  if (!name) throw new Error('配方缺少有效的名称字段 (name)');
  if (!Array.isArray(obj.steps) || obj.steps.length === 0) {
    throw new Error('配方至少需要包含 1 个有效处理步骤 (steps)');
  }
  if (obj.steps.length > MAX_IMPORTED_RECIPE_STEPS) {
    throw new Error(`配方步骤数量过多，最多支持 ${MAX_IMPORTED_RECIPE_STEPS} 个步骤`);
  }
  const steps = obj.steps.map(normalizeImportedStep);
  const now = Date.now();
  return {
    id: `recipe_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    name,
    description:
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim()
        : `导入的自定义配方（共 ${steps.length} 步）`,
    renamePattern:
      typeof obj.renamePattern === 'string' && obj.renamePattern.trim()
        ? obj.renamePattern.trim()
        : '{name}_opt',
    steps,
    builtIn: false,
    createdAt: now,
    updatedAt: now,
  };
}
