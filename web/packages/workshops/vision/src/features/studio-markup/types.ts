export type MarkupMode = 'watermark' | 'privacy' | 'annotate' | 'mockup';

export type AnnotateToolKind =
  | 'select'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'highlight'
  | 'badge'
  | 'text';

export type PrivacyKind = 'mosaic' | 'blur';
export type MockupFrameStyle = 'none' | 'macos' | 'browser';
export type MockupFrameTheme = 'auto' | 'light' | 'dark';
export type MockupAspectPreset = 'auto' | '16:9' | '4:3' | '1:1' | '3:4';

export interface TiledWatermarkConfig {
  enabled: boolean;
  text: string;
  angle: number;
  spacing: number;
  fontSize: number;
  opacity: number;
  color: string;
}

export interface TiledWatermarkPreset {
  id: string;
  label: string;
  text: string;
}

export const TILED_WATERMARK_PRESETS: readonly TiledWatermarkPreset[] = [
  { id: 'id-card', label: '证件专用', text: '仅限办理业务使用 · 复印无效' },
  { id: 'internal', label: '内部审阅', text: '内部资料 · 严禁外传' },
  { id: 'copyright', label: '版权保护', text: '© 原创作品 · 盗图必究' },
];

export interface FloatingWatermarkItem {
  id: string;
  kind: 'text' | 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  text?: string;
  fontSize?: number;
  color?: string;
  imageUrl?: string;
}

export interface PrivacyRegion {
  id: string;
  kind: PrivacyKind;
  x: number;
  y: number;
  width: number;
  height: number;
  strength: number;
}

export interface AnnotationItem {
  id: string;
  kind: Exclude<AnnotateToolKind, 'select'>;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  strokeWidth: number;
  fontSize?: number;
  text?: string;
  stepNumber?: number;
  rotation?: number;
}

export interface MockupBackgroundPreset {
  id: string;
  label: string;
  stops: readonly [string, string];
  angleDeg: number;
}

export const ADAPTIVE_BG_ID = 'bg-adaptive';

export const MOCKUP_BACKGROUNDS: readonly MockupBackgroundPreset[] = [
  { id: 'bg-aurora', label: '极光紫蓝', stops: ['#6366f1', '#06b6d4'], angleDeg: 135 },
  { id: 'bg-sunset', label: '日落珊瑚', stops: ['#f97316', '#ec4899'], angleDeg: 135 },
  { id: 'bg-mint', label: '清新薄荷', stops: ['#10b981', '#38bdf8'], angleDeg: 135 },
  { id: 'bg-peach', label: '蜜桃奶霜', stops: ['#fda4af', '#fde68a'], angleDeg: 135 },
  { id: 'bg-cobalt', label: '深海钴蓝', stops: ['#1e3a8a', '#2563eb'], angleDeg: 135 },
  { id: 'bg-lavender', label: '薰衣草雾', stops: ['#c084fc', '#818cf8'], angleDeg: 135 },
  { id: 'bg-emerald', label: '森系翡翠', stops: ['#065f46', '#10b981'], angleDeg: 135 },
  { id: 'bg-amber', label: '焦糖琥珀', stops: ['#f59e0b', '#ef4444'], angleDeg: 135 },
  { id: 'bg-paper', label: '素净宣纸', stops: ['#f8fafc', '#e2e8f0'], angleDeg: 135 },
  { id: 'bg-pure-white', label: '极简纯白', stops: ['#ffffff', '#ffffff'], angleDeg: 90 },
  { id: 'bg-pure-dark', label: '暗夜纯黑', stops: ['#111827', '#111827'], angleDeg: 90 },
];

export interface MockupConfig {
  enabled: boolean;
  frameStyle: MockupFrameStyle;
  frameTheme?: MockupFrameTheme;
  backgroundId: string;
  customGradient?: readonly [string, string];
  adaptiveVariant?: 0 | 1;
  padding: number;
  borderRadius: number;
  shadowBlur: number;
  aspectRatio: MockupAspectPreset;
  browserUrl: string;
}

export interface MarkupScene {
  tiled: TiledWatermarkConfig;
  watermarks: FloatingWatermarkItem[];
  privacies: PrivacyRegion[];
  annotations: AnnotationItem[];
  mockup: MockupConfig;
}

export const DEFAULT_MARKUP_SCENE: MarkupScene = {
  tiled: {
    enabled: false,
    text: '图片处理大师 · 仅供内部审阅',
    angle: -28,
    spacing: 160,
    fontSize: 22,
    opacity: 0.22,
    color: '#ffffff',
  },
  watermarks: [],
  privacies: [],
  annotations: [],
  mockup: {
    enabled: false,
    frameStyle: 'macos',
    frameTheme: 'auto',
    backgroundId: 'bg-aurora',
    padding: 56,
    borderRadius: 14,
    shadowBlur: 36,
    aspectRatio: 'auto',
    browserUrl: 'picture-master.local/preview',
  },
};

export interface MockupLayoutMetrics {
  totalWidth: number;
  totalHeight: number;
  frameX: number;
  frameY: number;
  frameWidth: number;
  frameHeight: number;
  titleBarHeight: number;
  imageX: number;
  imageY: number;
  imageWidth: number;
  imageHeight: number;
}

export interface InlineEditTarget {
  kind: 'annotation' | 'watermark';
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  color: string;
  align: 'left' | 'center';
}
