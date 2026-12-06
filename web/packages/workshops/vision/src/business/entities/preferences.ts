import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_CUSTOM_ACCENT_COLOR,
  DEFAULT_SIDEBAR_WIDTH,
  DEFAULT_UI_FONT_SIZE,
  DEFAULT_UI_SCALE,
  DEFAULT_WINDOW_HEIGHT,
  normalizeAccentColor,
  normalizeSidebarWidth,
  normalizeUiFontSize,
  normalizeUiScale,
  normalizeWindowHeight,
  parseHexColor,
  type AccentColor,
  type CustomAccentColor,
  type ThemeMode,
} from '../../shared/appearance';
import { DEFAULT_TOOL_NAV_ORDER, TOOL_IDS, type ToolId } from './imageAsset';

export type SettingsTabId = 'ui' | 'engine' | 'shortcuts' | 'about';
export type ActiveViewMode = 'tool' | 'search';

export type FormatSubTabPref = 'convert' | 'icons' | 'pdf-base64';
export type CropSubTabPref = 'crop' | 'resize';
export type CropResizeSubTabPref = 'scale' | 'trim' | 'pad';
export type ColorSubTabPref = 'adjust' | 'presets';
export type MarkupSubTabPref = 'watermark' | 'privacy' | 'annotate' | 'mockup';
export type ToolboxSubTabPref =
  | 'collage'
  | 'slice'
  | 'gif'
  | 'exif'
  | 'palette-qr'
  | 'diff-placeholder';
export type ToolboxPaletteQrSubTabPref = 'palette' | 'qr';
export type ToolboxDiffSubTabPref = 'diff' | 'placeholder';
export type PipelineSubTabPref = 'builder' | 'recipes';

export interface WorkshopSubTabs {
  format?: FormatSubTabPref;
  crop?: CropSubTabPref;
  cropResize?: CropResizeSubTabPref;
  color?: ColorSubTabPref;
  colorHistCollapsed?: boolean;
  markup?: MarkupSubTabPref;
  toolbox?: ToolboxSubTabPref;
  toolboxPaletteQr?: ToolboxPaletteQrSubTabPref;
  toolboxDiff?: ToolboxDiffSubTabPref;
  pipeline?: PipelineSubTabPref;
}

export interface LastToolDefaults {
  compressEngine?: string;
  compressQuality?: number;
  compressLivePreview?: boolean;
  compressPngColors?: number;
  compressPngDither?: number;
  compressOxipngLevel?: number;
  compressLosslessLevel?: number;
  compressProgressive?: boolean;
  compressTargetKb?: number;
  formatTarget?: string;
  formatQuality?: number;
  formatLossless?: boolean;
  formatBackgroundColor?: string;
  formatSvgScale?: number;
  cropLockAspect?: boolean;
  cropResizeMethod?: 'lanczos3' | 'mitchell' | 'catrom' | 'triangle';
  cropTrimMode?: 'auto' | 'transparent' | 'white';
  cropLinearRgb?: boolean;
  cropTrimTolerance?: number;
  cropTrimPadding?: number;
  cropPadRatio?: '1:1' | '4:3' | '16:9' | 'custom';
  cropPadBg?: 'transparent' | '#ffffff' | '#0f172a';
  cropShowGrid?: boolean;
  cropMaskShape?: 'none' | 'rounded' | 'circle' | 'squircle';
  cropMaskRadius?: number;
  tiledWatermarkText?: string;
  markupMockupTheme?: 'auto' | 'light' | 'dark';
  markupMockupBg?: string;
  toolboxCollageMode?: 'vertical' | 'horizontal' | 'grid';
  toolboxSliceSquare?: boolean;
  toolboxPaletteFmt?: 'hex' | 'rgb' | 'hsl';
  onlineSourceMode?:
    | 'aggregate'
    | 'cc'
    | 'bing'
    | 'huaban'
    | 'baidu'
    | 'sogou'
    | 'so360'
    | 'wikimedia'
    | 'openverse';
  pipelineRecipeId?: string;
  upscaleModelId?: string;
  upscaleScale?: 2 | 3 | 4;
  upscaleDouble?: boolean;
  upscaleTta?: boolean;
  upscaleFormat?: 'png' | 'webp' | 'jpg';
  upscaleCompression?: number;
  upscaleTileSize?: number;
  upscaleGpuId?: string;
  upscaleCustomModelsDir?: string;
}

const VALID_TOOL_IDS = new Set<string>(TOOL_IDS);
const VALID_COMPRESS_ENGINES = new Set([
  'auto', 'mozjpeg', 'png-lossy', 'png-lossless', 'webp', 'avif', 'svgo',
]);
const VALID_FORMAT_TARGETS = new Set([
  'webp', 'jpg', 'png', 'avif', 'jxl', 'qoi', 'ico', 'tiff', 'bmp', 'svg',
]);
const VALID_CROP_METHODS = new Set(['lanczos3', 'mitchell', 'catrom', 'triangle']);
const VALID_CROP_TRIM_MODES = new Set(['auto', 'transparent', 'white']);
const VALID_CROP_PAD_RATIOS = new Set(['1:1', '4:3', '16:9', 'custom']);
const VALID_CROP_PAD_BGS = new Set(['transparent', '#ffffff', '#0f172a']);
const VALID_CROP_MASK_SHAPES = new Set(['none', 'rounded', 'circle', 'squircle']);
const VALID_MOCKUP_THEMES = new Set(['auto', 'light', 'dark']);
const VALID_MOCKUP_BGS = new Set([
  'bg-adaptive', 'bg-aurora', 'bg-sunset', 'bg-mint', 'bg-peach', 'bg-cobalt',
  'bg-lavender', 'bg-emerald', 'bg-amber', 'bg-paper', 'bg-pure-white', 'bg-pure-dark',
]);
const VALID_COLLAGE_MODES = new Set(['vertical', 'horizontal', 'grid']);
const VALID_PALETTE_FMTS = new Set(['hex', 'rgb', 'hsl']);
const VALID_ONLINE_SOURCES = new Set([
  'aggregate', 'cc', 'bing', 'huaban', 'baidu', 'sogou', 'so360', 'wikimedia', 'openverse',
]);

const VALID_FORMAT_TABS = new Set(['convert', 'icons', 'pdf-base64']);
const VALID_CROP_TABS = new Set(['crop', 'resize']);
const VALID_CROP_RESIZE_TABS = new Set(['scale', 'trim', 'pad']);
const VALID_COLOR_TABS = new Set(['adjust', 'presets']);
const VALID_MARKUP_TABS = new Set(['watermark', 'privacy', 'annotate', 'mockup']);
const VALID_TOOLBOX_TABS = new Set(['collage', 'slice', 'gif', 'exif', 'palette-qr', 'diff-placeholder']);
const VALID_PALETTE_QR_TABS = new Set(['palette', 'qr']);
const VALID_DIFF_TABS = new Set(['diff', 'placeholder']);
const VALID_PIPELINE_TABS = new Set(['builder', 'recipes']);

function pickFromSet<T extends string>(raw: unknown, allowed: ReadonlySet<string>): T | undefined {
  return typeof raw === 'string' && allowed.has(raw) ? (raw as T) : undefined;
}

function clampInt(raw: unknown, min: number, max: number): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.max(min, Math.min(max, Math.round(raw)));
}

function assignIfDefined<T extends object, K extends keyof T>(target: T, key: K, val: T[K] | undefined): void {
  if (val !== undefined) target[key] = val;
}

export function normalizeWorkshopSubTabs(raw: unknown): WorkshopSubTabs | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const out: WorkshopSubTabs = {};
  assignIfDefined(out, 'format', pickFromSet<FormatSubTabPref>(obj.format, VALID_FORMAT_TABS));
  assignIfDefined(out, 'crop', pickFromSet<CropSubTabPref>(obj.crop, VALID_CROP_TABS));
  assignIfDefined(out, 'cropResize', pickFromSet<CropResizeSubTabPref>(obj.cropResize, VALID_CROP_RESIZE_TABS));
  assignIfDefined(out, 'color', pickFromSet<ColorSubTabPref>(obj.color, VALID_COLOR_TABS));
  if (typeof obj.colorHistCollapsed === 'boolean') out.colorHistCollapsed = obj.colorHistCollapsed;
  assignIfDefined(out, 'markup', pickFromSet<MarkupSubTabPref>(obj.markup, VALID_MARKUP_TABS));
  assignIfDefined(out, 'toolbox', pickFromSet<ToolboxSubTabPref>(obj.toolbox, VALID_TOOLBOX_TABS));
  assignIfDefined(out, 'toolboxPaletteQr', pickFromSet<ToolboxPaletteQrSubTabPref>(obj.toolboxPaletteQr, VALID_PALETTE_QR_TABS));
  assignIfDefined(out, 'toolboxDiff', pickFromSet<ToolboxDiffSubTabPref>(obj.toolboxDiff, VALID_DIFF_TABS));
  assignIfDefined(out, 'pipeline', pickFromSet<PipelineSubTabPref>(obj.pipeline, VALID_PIPELINE_TABS));
  return Object.keys(out).length > 0 ? out : undefined;
}

function clampUnitRatio(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.max(0, Math.min(1, Math.round(raw * 100) / 100));
}

function applyCompressFormatDefaults(out: LastToolDefaults, obj: Record<string, unknown>): void {
  assignIfDefined(out, 'compressEngine', pickFromSet(obj.compressEngine, VALID_COMPRESS_ENGINES));
  assignIfDefined(out, 'compressQuality', clampInt(obj.compressQuality, 10, 100));
  if (typeof obj.compressLivePreview === 'boolean') out.compressLivePreview = obj.compressLivePreview;
  assignIfDefined(out, 'compressPngColors', clampInt(obj.compressPngColors, 16, 256));
  assignIfDefined(out, 'compressPngDither', clampUnitRatio(obj.compressPngDither));
  assignIfDefined(out, 'compressOxipngLevel', clampInt(obj.compressOxipngLevel, 1, 6));
  assignIfDefined(out, 'compressLosslessLevel', clampInt(obj.compressLosslessLevel, 1, 6));
  if (typeof obj.compressProgressive === 'boolean') out.compressProgressive = obj.compressProgressive;
  assignIfDefined(out, 'compressTargetKb', clampInt(obj.compressTargetKb, 5, 10240));
  assignIfDefined(out, 'formatTarget', pickFromSet(obj.formatTarget, VALID_FORMAT_TARGETS));
  assignIfDefined(out, 'formatQuality', clampInt(obj.formatQuality, 15, 100));
  if (typeof obj.formatLossless === 'boolean') out.formatLossless = obj.formatLossless;
  const parsedBg = parseHexColor(obj.formatBackgroundColor);
  if (parsedBg) out.formatBackgroundColor = parsedBg;
  assignIfDefined(out, 'formatSvgScale', clampInt(obj.formatSvgScale, 1, 4));
}

function applyCropMarkupDefaults(out: LastToolDefaults, obj: Record<string, unknown>): void {
  if (typeof obj.cropLockAspect === 'boolean') out.cropLockAspect = obj.cropLockAspect;
  assignIfDefined(out, 'cropResizeMethod', pickFromSet(obj.cropResizeMethod, VALID_CROP_METHODS));
  assignIfDefined(out, 'cropTrimMode', pickFromSet(obj.cropTrimMode, VALID_CROP_TRIM_MODES));
  if (typeof obj.cropLinearRgb === 'boolean') out.cropLinearRgb = obj.cropLinearRgb;
  assignIfDefined(out, 'cropTrimTolerance', clampInt(obj.cropTrimTolerance, 0, 64));
  assignIfDefined(out, 'cropTrimPadding', clampInt(obj.cropTrimPadding, 0, 40));
  assignIfDefined(out, 'cropPadRatio', pickFromSet(obj.cropPadRatio, VALID_CROP_PAD_RATIOS));
  assignIfDefined(out, 'cropPadBg', pickFromSet(obj.cropPadBg, VALID_CROP_PAD_BGS));
  if (typeof obj.cropShowGrid === 'boolean') out.cropShowGrid = obj.cropShowGrid;
  assignIfDefined(out, 'cropMaskShape', pickFromSet(obj.cropMaskShape, VALID_CROP_MASK_SHAPES));
  assignIfDefined(out, 'cropMaskRadius', clampInt(obj.cropMaskRadius, 2, 48));
  if (typeof obj.tiledWatermarkText === 'string') {
    const trimmed = obj.tiledWatermarkText.trim().slice(0, 60);
    if (trimmed) out.tiledWatermarkText = trimmed;
  }
  assignIfDefined(out, 'markupMockupTheme', pickFromSet(obj.markupMockupTheme, VALID_MOCKUP_THEMES));
  assignIfDefined(out, 'markupMockupBg', pickFromSet(obj.markupMockupBg, VALID_MOCKUP_BGS));
}

function applyToolboxOnlinePipelineDefaults(out: LastToolDefaults, obj: Record<string, unknown>): void {
  assignIfDefined(out, 'toolboxCollageMode', pickFromSet(obj.toolboxCollageMode, VALID_COLLAGE_MODES));
  if (typeof obj.toolboxSliceSquare === 'boolean') out.toolboxSliceSquare = obj.toolboxSliceSquare;
  assignIfDefined(out, 'toolboxPaletteFmt', pickFromSet(obj.toolboxPaletteFmt, VALID_PALETTE_FMTS));
  assignIfDefined(out, 'onlineSourceMode', pickFromSet(obj.onlineSourceMode, VALID_ONLINE_SOURCES));
  if (typeof obj.pipelineRecipeId === 'string') {
    const trimmed = obj.pipelineRecipeId.trim().slice(0, 80);
    if (trimmed) out.pipelineRecipeId = trimmed;
  }
  if (typeof obj.upscaleModelId === 'string' && obj.upscaleModelId.trim()) {
    out.upscaleModelId = obj.upscaleModelId.trim().slice(0, 80);
  }
  if (obj.upscaleScale === 2 || obj.upscaleScale === 3 || obj.upscaleScale === 4) {
    out.upscaleScale = obj.upscaleScale;
  }
  if (typeof obj.upscaleDouble === 'boolean') out.upscaleDouble = obj.upscaleDouble;
  if (typeof obj.upscaleTta === 'boolean') out.upscaleTta = obj.upscaleTta;
  if (obj.upscaleFormat === 'png' || obj.upscaleFormat === 'webp' || obj.upscaleFormat === 'jpg') {
    out.upscaleFormat = obj.upscaleFormat;
  }
  assignIfDefined(out, 'upscaleCompression', clampInt(obj.upscaleCompression, 0, 100));
  assignIfDefined(out, 'upscaleTileSize', clampInt(obj.upscaleTileSize, 0, 1024));
  if (typeof obj.upscaleGpuId === 'string' && obj.upscaleGpuId.trim()) {
    out.upscaleGpuId = obj.upscaleGpuId.trim().slice(0, 24);
  }
  if (typeof obj.upscaleCustomModelsDir === 'string' && obj.upscaleCustomModelsDir.trim()) {
    out.upscaleCustomModelsDir = obj.upscaleCustomModelsDir.trim().slice(0, 400);
  }
}

export function normalizeLastToolDefaults(raw: unknown): LastToolDefaults | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const out: LastToolDefaults = {};
  applyCompressFormatDefaults(out, obj);
  applyCropMarkupDefaults(out, obj);
  applyToolboxOnlinePipelineDefaults(out, obj);
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface PicturePreferences {
  theme: ThemeMode;
  accentColor: AccentColor;
  customAccentColor: CustomAccentColor;
  uiFontSize: number;
  uiScale: number;
  windowHeight: number;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  navCollapsed: boolean;
  navItemOrder: ToolId[];
  workerConcurrency: number;
  defaultRenamePattern: string;
  lastSettingsTab: SettingsTabId;
  lastActiveView: ActiveViewMode;
  lastActiveTool: ToolId;
  inspectorCollapsed: boolean;
  workshopSubTabs?: WorkshopSubTabs;
  lastToolDefaults?: LastToolDefaults;
}

export function normalizeNavItemOrder(raw: unknown): ToolId[] {
  const seen = new Set<ToolId>();
  const out: ToolId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && VALID_TOOL_IDS.has(item) && !seen.has(item as ToolId)) {
        seen.add(item as ToolId);
        out.push(item as ToolId);
      }
    }
  }
  for (const id of DEFAULT_TOOL_NAV_ORDER) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

export function normalizeWorkerConcurrency(value: unknown): number {
  const fallback =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? Math.max(2, Math.min(6, Math.floor(navigator.hardwareConcurrency / 2)))
      : 4;
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(8, Math.round(value)));
}

export function createInitialPreferences(): PicturePreferences {
  return {
    theme: 'system',
    accentColor: DEFAULT_ACCENT_COLOR,
    customAccentColor: DEFAULT_CUSTOM_ACCENT_COLOR,
    uiFontSize: DEFAULT_UI_FONT_SIZE,
    uiScale: DEFAULT_UI_SCALE,
    windowHeight: DEFAULT_WINDOW_HEIGHT,
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    sidebarCollapsed: false,
    navCollapsed: false,
    navItemOrder: [...DEFAULT_TOOL_NAV_ORDER],
    workerConcurrency: normalizeWorkerConcurrency(undefined),
    defaultRenamePattern: '{name}_opt',
    lastSettingsTab: 'ui',
    lastActiveView: 'tool',
    lastActiveTool: 'compress',
    inspectorCollapsed: false,
  };
}

export function normalizePreferences(raw: unknown): PicturePreferences {
  const defaults = createInitialPreferences();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const theme: ThemeMode =
    obj.theme === 'light' || obj.theme === 'dark' || obj.theme === 'system' ? obj.theme : defaults.theme;
  const lastSettingsTab: SettingsTabId =
    obj.lastSettingsTab === 'ui' ||
    obj.lastSettingsTab === 'engine' ||
    obj.lastSettingsTab === 'shortcuts' ||
    obj.lastSettingsTab === 'about'
      ? obj.lastSettingsTab
      : defaults.lastSettingsTab;
  const lastActiveView: ActiveViewMode =
    obj.lastActiveView === 'search' || obj.lastActiveView === 'tool'
      ? obj.lastActiveView
      : defaults.lastActiveView;
  const lastActiveTool: ToolId =
    pickFromSet<ToolId>(obj.lastActiveTool, VALID_TOOL_IDS) ?? defaults.lastActiveTool;
  const workshopSubTabs = normalizeWorkshopSubTabs(obj.workshopSubTabs);
  const lastToolDefaults = normalizeLastToolDefaults(obj.lastToolDefaults);

  return {
    theme,
    accentColor: normalizeAccentColor(obj.accentColor),
    customAccentColor: parseHexColor(obj.customAccentColor) ?? defaults.customAccentColor,
    uiFontSize: normalizeUiFontSize(obj.uiFontSize),
    uiScale: normalizeUiScale(obj.uiScale),
    windowHeight: normalizeWindowHeight(obj.windowHeight),
    sidebarWidth: normalizeSidebarWidth(obj.sidebarWidth),
    sidebarCollapsed: Boolean(obj.sidebarCollapsed),
    navCollapsed: Boolean(obj.navCollapsed),
    navItemOrder: normalizeNavItemOrder(obj.navItemOrder),
    workerConcurrency: normalizeWorkerConcurrency(obj.workerConcurrency),
    defaultRenamePattern:
      typeof obj.defaultRenamePattern === 'string' && obj.defaultRenamePattern.trim()
        ? obj.defaultRenamePattern.trim().slice(0, 64)
        : defaults.defaultRenamePattern,
    lastSettingsTab,
    lastActiveView,
    lastActiveTool,
    inspectorCollapsed: Boolean(obj.inspectorCollapsed),
    ...(workshopSubTabs ? { workshopSubTabs } : {}),
    ...(lastToolDefaults ? { lastToolDefaults } : {}),
  };
}
