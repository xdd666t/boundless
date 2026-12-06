import type { ColorAdjustments } from '../../shared/webgl';

export type ColorRetouchTab = 'adjust' | 'presets';

export interface SliderFieldDef {
  key: keyof ColorAdjustments;
  label: string;
  title?: string;
  min: number;
  max: number;
  step?: number;
}

export interface SliderGroupDef {
  id: 'light' | 'color' | 'detail';
  title: string;
  fields: readonly SliderFieldDef[];
}

export const COLOR_SLIDER_GROUPS: readonly SliderGroupDef[] = [
  {
    id: 'light',
    title: '光影',
    fields: [
      { key: 'exposure', label: '曝光', min: -100, max: 100 },
      { key: 'brightness', label: '亮度', min: -100, max: 100 },
      { key: 'contrast', label: '对比度', min: -100, max: 100 },
      { key: 'highlights', label: '高光', min: -100, max: 100 },
      { key: 'shadows', label: '阴影', min: -100, max: 100 },
    ],
  },
  {
    id: 'color',
    title: '色彩',
    fields: [
      { key: 'temperature', label: '色温', min: -100, max: 100 },
      { key: 'tint', label: '色调', min: -100, max: 100 },
      { key: 'vibrance', label: '自然饱和度', min: -100, max: 100 },
      { key: 'saturation', label: '饱和度', min: -100, max: 100 },
    ],
  },
  {
    id: 'detail',
    title: '质感与特效',
    fields: [
      { key: 'sharpen', label: '锐化', title: 'USM 非锐化掩模细节增强', min: 0, max: 100 },
      { key: 'vignette', label: '暗角', min: 0, max: 100 },
      { key: 'grain', label: '胶片颗粒', min: 0, max: 100 },
      { key: 'grayscale', label: '去色黑白', min: 0, max: 100 },
      { key: 'invert', label: '反相', min: 0, max: 100 },
    ],
  },
];

export interface ColorRetouchExportResult {
  bytes: Uint8Array;
  blobUrl: string;
  mimeType: string;
  format: string;
  width: number;
  height: number;
  durationMs: number;
}
