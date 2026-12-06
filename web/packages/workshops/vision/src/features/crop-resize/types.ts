import type { CropMaskShape, ResizeAlgorithm } from '../../shared/wasm';

export type CropResizeTab = 'crop' | 'resize';
export type ResizeSubTab = 'scale' | 'trim' | 'pad';
export type CropPreviewMode = 'edit' | 'result';
export type CropResizeActiveOp = 'crop' | 'resize' | 'trim' | 'pad' | 'slices' | 'batch' | null;

export const MAX_DIMENSION_PX = 16000;
export const MAX_SLICE_3X_EDGE_PX = 12000;

export interface CropTemplatePreset {
  id: string;
  label: string;
  title?: string;
  group: 'ratio' | 'scene';
  aspectRatio?: number;
  targetWidth?: number;
  targetHeight?: number;
  sizeLabel?: string;
  dpiLabel?: string;
}

export const CROP_RATIO_PRESETS: readonly CropTemplatePreset[] = [
  { id: 'free', label: '自由', title: '自由比例', group: 'ratio' },
  { id: 'r-1-1', label: '1:1', group: 'ratio', aspectRatio: 1 },
  { id: 'r-4-3', label: '4:3', group: 'ratio', aspectRatio: 4 / 3 },
  { id: 'r-16-9', label: '16:9', group: 'ratio', aspectRatio: 16 / 9 },
  { id: 'r-3-2', label: '3:2', group: 'ratio', aspectRatio: 3 / 2 },
  { id: 'r-9-16', label: '9:16', group: 'ratio', aspectRatio: 9 / 16 },
  { id: 'r-21-9', label: '21:9', group: 'ratio', aspectRatio: 21 / 9 },
];

export const CROP_SCENE_PRESETS: readonly CropTemplatePreset[] = [
  {
    id: 'id-1inch',
    label: '一寸证件照',
    group: 'scene',
    aspectRatio: 295 / 413,
    targetWidth: 295,
    targetHeight: 413,
    sizeLabel: '295×413',
    dpiLabel: '25×35mm · 300DPI',
  },
  {
    id: 'id-2inch',
    label: '二寸证件照',
    group: 'scene',
    aspectRatio: 413 / 579,
    targetWidth: 413,
    targetHeight: 579,
    sizeLabel: '413×579',
    dpiLabel: '35×49mm · 300DPI',
  },
  { id: 'wechat-cover', label: '公众号头图', group: 'scene', aspectRatio: 900 / 383, targetWidth: 900, targetHeight: 383, sizeLabel: '900×383' },
  { id: 'xhs-3-4', label: '小红书 3:4', group: 'scene', aspectRatio: 3 / 4, targetWidth: 1080, targetHeight: 1440, sizeLabel: '1080×1440' },
  { id: 'bili-cover', label: 'B站封面', group: 'scene', aspectRatio: 16 / 10, targetWidth: 1146, targetHeight: 717, sizeLabel: '1146×717' },
  { id: 'douyin-9-16', label: '抖音 9:16', group: 'scene', aspectRatio: 9 / 16, targetWidth: 1080, targetHeight: 1920, sizeLabel: '1080×1920' },
  { id: 'taobao-main', label: '淘宝主图', group: 'scene', aspectRatio: 1, targetWidth: 800, targetHeight: 800, sizeLabel: '800×800' },
];

export interface CropCoordsState {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CropControlState {
  presetId: string;
  aspectRatio?: number;
  targetWidth?: number;
  targetHeight?: number;
  straightenAngle: number;
  showGrid: boolean;
  maskShape: CropMaskShape;
  maskRadiusPercent: number;
}

export interface ResizeControlState {
  width: number;
  height: number;
  lockAspect: boolean;
  percent: number;
  longEdge: number;
  method: ResizeAlgorithm;
  linearRGB: boolean;
  trimTolerance: number;
  trimPadding: number;
  trimMode: 'auto' | 'transparent' | 'white';
  padRatio: '1:1' | '4:3' | '16:9' | 'custom';
  padWidth: number;
  padHeight: number;
  padBackground: string;
}

export interface CropResizeRunResult {
  bytes: Uint8Array;
  blobUrl: string;
  mimeType: string;
  format: string;
  width: number;
  height: number;
  durationMs: number;
  summary: string;
}
