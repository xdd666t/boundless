import type { OfficeFileItem } from '../../business';

export type CompressPresetId = 'lossless' | 'balanced' | 'extreme' | 'repair';

export type TargetSizePreset = 'none' | '2mb' | '5mb' | '10mb' | 'custom';

export interface TargetSizeConfig {
  preset: TargetSizePreset;
  customMb: string;
}

export const DEFAULT_TARGET_SIZE_CONFIG: TargetSizeConfig = {
  preset: 'none',
  customMb: '3',
};

export interface TargetSizeLadderStep {
  id: string;
  label: string;
  mode: 'lossless' | 'raster';
  dpi?: number;
  jpegQuality?: number;
}

export const TARGET_SIZE_LADDER: readonly TargetSizeLadderStep[] = [
  { id: 'lossless', label: '无损瘦身', mode: 'lossless' },
  { id: '150-82', label: '150 DPI / 82%', mode: 'raster', dpi: 150, jpegQuality: 0.82 },
  { id: '144-72', label: '144 DPI / 72%', mode: 'raster', dpi: 144, jpegQuality: 0.72 },
  { id: '120-65', label: '120 DPI / 65%', mode: 'raster', dpi: 120, jpegQuality: 0.65 },
  { id: '108-55', label: '108 DPI / 55%', mode: 'raster', dpi: 108, jpegQuality: 0.55 },
  { id: '96-48', label: '96 DPI / 48%', mode: 'raster', dpi: 96, jpegQuality: 0.48 },
] as const;

export interface CompressPresetOption {
  id: CompressPresetId;
  title: string;
  tag: string;
  description: string;
  preservesVectorText: boolean;
  dpi?: number;
  jpegQuality?: number;
}

export const COMPRESS_PRESETS: readonly CompressPresetOption[] = [
  {
    id: 'lossless',
    title: '轻度无损瘦身',
    tag: '推荐保真',
    description: '优化内部文档结构并加速打开，100% 保留清晰文字可复制可搜索',
    preservesVectorText: true,
  },
  {
    id: 'balanced',
    title: '均衡智能压缩',
    tag: '150 DPI',
    description: '150 DPI + 78% 画质适度压缩图片并优化体积，兼顾阅读清晰度与显著减重',
    preservesVectorText: false,
    dpi: 150,
    jpegQuality: 0.78,
  },
  {
    id: 'extreme',
    title: '极限瘦身压缩',
    tag: '108 DPI',
    description: '108 DPI + 55% 画质强力压缩，专攻邮箱/微信/报名系统体积限制',
    preservesVectorText: false,
    dpi: 108,
    jpegQuality: 0.55,
  },
  {
    id: 'repair',
    title: '结构修复与打开优化',
    tag: '故障修复',
    description: '修复异常或受损的 PDF 内部结构，并优化网页与阅读器打开速度',
    preservesVectorText: true,
  },
] as const;

export interface CompressFileResult {
  sourceId: string;
  sourceName: string;
  sourceBytes: Uint8Array;
  beforeBytes: number;
  afterBytes: number;
  keptOriginal: boolean;
  preset: CompressPresetId;
  outputFile: OfficeFileItem;
  note?: string;
  targetBytes?: number;
  targetMatched?: boolean;
  matchedStepLabel?: string;
}

export interface CompressFailedItem {
  sourceId: string;
  sourceName: string;
  reason: string;
}

export interface BatchCompressOutcome {
  succeeded: CompressFileResult[];
  failed: CompressFailedItem[];
}

export interface CompressProgressState {
  fileIndex: number;
  totalFiles: number;
  stage: string;
  percent: number;
}
