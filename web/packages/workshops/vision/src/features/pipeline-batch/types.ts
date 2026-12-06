import type { PipelineStep, PipelineStepType, ToolId } from '../../business';

export interface StepCatalogEntry {
  stepType: PipelineStepType;
  toolId: ToolId;
  name: string;
  shortDesc: string;
  defaultLabel: string;
  defaultParams: Record<string, string | number | boolean>;
}

export const PIPELINE_STEP_CATALOG: readonly StepCatalogEntry[] = [
  {
    stepType: 'auto-trim',
    toolId: 'crop',
    name: '智能裁边',
    shortDesc: '自动裁切白边或透明边',
    defaultLabel: '智能裁白边',
    defaultParams: { mode: 'white', tolerance: 14, padding: 4 },
  },
  {
    stepType: 'resize',
    toolId: 'crop',
    name: '高保真缩放',
    shortDesc: '限宽/限高/固定尺寸高保真缩放',
    defaultLabel: '限宽 1920px',
    defaultParams: { mode: 'max-width', width: 1920, height: 1080, onlyShrink: true },
  },
  {
    stepType: 'pad',
    toolId: 'crop',
    name: '画布扩边补齐',
    shortDesc: '按 1:1 / 4:3 / 16:9 居中扩边',
    defaultLabel: '扩边 1:1 纯白背景',
    defaultParams: { ratio: '1:1', backgroundColor: '#ffffff' },
  },
  {
    stepType: 'color-preset',
    toolId: 'color',
    name: '套用调色预设',
    shortDesc: '应用内置胶片或自定义调色配方',
    defaultLabel: '套用富士 Classic Chrome',
    defaultParams: { presetId: 'film-classic-chrome' },
  },
  {
    stepType: 'watermark',
    toolId: 'markup',
    name: '叠加文字水印',
    shortDesc: '平铺防盗或角标文字水印',
    defaultLabel: '叠加右下角水印',
    defaultParams: {
      mode: 'corner',
      position: 'bottom-right',
      text: '© 图片处理大师',
      opacity: 0.65,
      fontSize: 28,
      angle: -24,
      color: '#ffffff',
    },
  },
  {
    stepType: 'strip-exif',
    toolId: 'toolbox',
    name: '剥离 EXIF 隐私',
    shortDesc: '清除 GPS 与相机设备元数据',
    defaultLabel: '剥离 EXIF / GPS 隐私',
    defaultParams: {},
  },
  {
    stepType: 'compress-convert',
    toolId: 'compress',
    name: '编码压缩与转格式',
    shortDesc: 'JPEG / WebP / AVIF / PNG 智能压缩转码',
    defaultLabel: 'WebP · 质量 82',
    defaultParams: { format: 'webp', quality: 82 },
  },
];

export function createDefaultPipelineStep(stepType: PipelineStepType): PipelineStep {
  const meta =
    PIPELINE_STEP_CATALOG.find((c) => c.stepType === stepType) ?? PIPELINE_STEP_CATALOG[0];
  return {
    id: `step_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    toolId: meta.toolId,
    stepType: meta.stepType,
    label: meta.defaultLabel,
    enabled: true,
    params: { ...meta.defaultParams },
  };
}

export type PipelineItemStatus = 'pending' | 'running' | 'done' | 'error' | 'cancelled';

export interface PipelineItemResult {
  assetId: string;
  assetName: string;
  originalUrl: string;
  originalFormat: string;
  originalWidth: number;
  originalHeight: number;
  originalSize: number;
  outputName: string;
  outputFormat: string;
  outputMimeType: string;
  outputWidth: number;
  outputHeight: number;
  outputSize: number;
  outputBytes: Uint8Array | null;
  outputBlobUrl: string;
  durationMs: number;
  status: PipelineItemStatus;
  error?: string;
}

export interface RenameTemplateContext {
  originalName: string;
  index: number;
  width: number;
  height: number;
  ext: string;
  date?: Date;
}
