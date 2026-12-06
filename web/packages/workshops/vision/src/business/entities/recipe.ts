import { TOOL_IDS, type ToolId } from './imageAsset';

/**
 * Pure lightweight JSON entities persisted via PlatformBridge / utools.db.
 * Strictly zero image binaries or Base64 thumbnails.
 */

export type PipelineStepType =
  | 'auto-trim'
  | 'resize'
  | 'pad'
  | 'color-preset'
  | 'watermark'
  | 'strip-exif'
  | 'compress-convert';

export interface PipelineStep {
  id: string;
  toolId: ToolId;
  stepType?: PipelineStepType;
  label: string;
  enabled: boolean;
  params: Record<string, string | number | boolean>;
}

export interface PipelineRecipe {
  id: string;
  name: string;
  description: string;
  steps: PipelineStep[];
  renamePattern?: string;
  builtIn?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ColorPreset {
  id: string;
  name: string;
  category: 'film' | 'portrait' | 'landscape' | 'mono' | 'custom';
  params: Record<string, number>;
  builtIn?: boolean;
  createdAt: number;
}

export interface ProcessHistoryEntry {
  id: string;
  fileName: string;
  toolId: ToolId;
  sourceFormat: string;
  targetFormat: string;
  originalSize: number;
  processedSize: number;
  width: number;
  height: number;
  durationMs: number;
  createdAt: number;
}

export interface UsageStats {
  totalProcessedCount: number;
  totalOriginalBytes: number;
  totalProcessedBytes: number;
  totalSavedBytes: number;
  toolUsage: Record<ToolId, number>;
  formatUsage: Record<string, number>;
  lastActiveAt: number;
}

export function createInitialUsageStats(): UsageStats {
  const toolUsage = Object.fromEntries(TOOL_IDS.map((id) => [id, 0])) as Record<ToolId, number>;
  return {
    totalProcessedCount: 0,
    totalOriginalBytes: 0,
    totalProcessedBytes: 0,
    totalSavedBytes: 0,
    toolUsage,
    formatUsage: {},
    lastActiveAt: 0,
  };
}

export const DEFAULT_PIPELINE_RECIPES: readonly PipelineRecipe[] = [
  {
    id: 'recipe-wechat-opt',
    name: '公众号配图一键优化',
    description: '限宽 1080px → 剥离 EXIF → JPEG 质量 82',
    renamePattern: '{name}_wx_{w}x{h}',
    builtIn: true,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    steps: [
      { id: 'wx-1', toolId: 'crop', stepType: 'resize', label: '限宽 1080px（仅缩小）', enabled: true, params: { mode: 'max-width', width: 1080, height: 1080, onlyShrink: true } },
      { id: 'wx-2', toolId: 'toolbox', stepType: 'strip-exif', label: '剥离 EXIF / GPS 隐私', enabled: true, params: {} },
      { id: 'wx-3', toolId: 'compress', stepType: 'compress-convert', label: 'JPEG · 质量 82', enabled: true, params: { format: 'jpg', quality: 82 } },
    ],
  },
  {
    id: 'recipe-ecom-800',
    name: '电商主图 800×800 规范化',
    description: '智能裁白边 → 扩边 1:1 纯白 → 固定 800×800 → JPEG 质量 88',
    renamePattern: '{name}_ecom_{index02}',
    builtIn: true,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    steps: [
      { id: 'ec-1', toolId: 'crop', stepType: 'auto-trim', label: '智能裁白边', enabled: true, params: { mode: 'white', tolerance: 16, padding: 8 } },
      { id: 'ec-2', toolId: 'crop', stepType: 'pad', label: '扩边 1:1 纯白背景', enabled: true, params: { ratio: '1:1', backgroundColor: '#ffffff' } },
      { id: 'ec-3', toolId: 'crop', stepType: 'resize', label: '固定 800×800', enabled: true, params: { mode: 'exact', width: 800, height: 800, onlyShrink: false } },
      { id: 'ec-4', toolId: 'compress', stepType: 'compress-convert', label: 'JPEG · 质量 88', enabled: true, params: { format: 'jpg', quality: 88 } },
    ],
  },
  {
    id: 'recipe-web-webp',
    name: '前端资源极速 WebP 瘦身',
    description: '限宽 1920px → 剥离 EXIF → WebP 质量 82',
    renamePattern: '{name}_opt',
    builtIn: true,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    steps: [
      { id: 'wb-1', toolId: 'crop', stepType: 'resize', label: '限宽 1920px（仅缩小）', enabled: true, params: { mode: 'max-width', width: 1920, height: 1920, onlyShrink: true } },
      { id: 'wb-2', toolId: 'toolbox', stepType: 'strip-exif', label: '剥离 EXIF 隐私', enabled: true, params: {} },
      { id: 'wb-3', toolId: 'format', stepType: 'compress-convert', label: 'WebP · 质量 82', enabled: true, params: { format: 'webp', quality: 82 } },
    ],
  },
  {
    id: 'recipe-xhs-watermark',
    name: '小红书防盗水印发布包',
    description: '限宽 1440px → 叠加右下角防盗水印 → 剥离 EXIF → JPEG 质量 86',
    renamePattern: 'xhs_{date}_{index02}',
    builtIn: true,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    steps: [
      { id: 'xh-1', toolId: 'crop', stepType: 'resize', label: '限宽 1440px（仅缩小）', enabled: true, params: { mode: 'max-width', width: 1440, height: 1440, onlyShrink: true } },
      { id: 'xh-2', toolId: 'markup', stepType: 'watermark', label: '叠加右下角防盗水印', enabled: true, params: { mode: 'corner', position: 'bottom-right', text: '© 图片处理大师', opacity: 0.65, fontSize: 28, angle: -24, color: '#ffffff' } },
      { id: 'xh-3', toolId: 'toolbox', stepType: 'strip-exif', label: '剥离 EXIF 隐私', enabled: true, params: {} },
      { id: 'xh-4', toolId: 'compress', stepType: 'compress-convert', label: 'JPEG · 质量 86', enabled: true, params: { format: 'jpg', quality: 86 } },
    ],
  },
  {
    id: 'recipe-privacy-clean',
    name: '隐私脱敏轻量洗图',
    description: '剥离 EXIF / GPS 元数据 → 智能均衡压缩',
    renamePattern: '{name}_clean',
    builtIn: true,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    steps: [
      { id: 'pv-1', toolId: 'toolbox', stepType: 'strip-exif', label: '剥离 EXIF / GPS 隐私', enabled: true, params: {} },
      { id: 'pv-2', toolId: 'compress', stepType: 'compress-convert', label: '保持原格式 · 质量 84', enabled: true, params: { format: 'keep', quality: 84 } },
    ],
  },
];

export const DEFAULT_COLOR_PRESETS: readonly ColorPreset[] = [
  {
    id: 'preset-kodak-warm',
    name: '暖调胶片',
    category: 'film',
    builtIn: true,
    createdAt: 1700000000000,
    params: { exposure: 8, contrast: 12, temperature: 16, saturation: 8, vignette: 18 },
  },
  {
    id: 'preset-nordic-cool',
    name: '清冷日系',
    category: 'landscape',
    builtIn: true,
    createdAt: 1700000000000,
    params: { exposure: 10, contrast: -6, temperature: -14, highlights: -12, shadows: 14 },
  },
  {
    id: 'preset-leica-mono',
    name: '高反差黑白',
    category: 'mono',
    builtIn: true,
    createdAt: 1700000000000,
    params: { contrast: 28, saturation: -100, clarity: 18, vignette: 24 },
  },
];
