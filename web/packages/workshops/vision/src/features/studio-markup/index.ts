export {
  StudioMarkupWorkspace,
  type StudioMarkupWorkspaceProps,
} from './components/StudioMarkupWorkspace';
export type { StudioMarkupHostPort } from './contracts';
export {
  buildPrivacyRegionCanvas,
  measureTiledWatermarkMetrics,
} from './services/markupExportService';
export {
  computeLinearGradientPoints,
  extractAdaptiveMockupPalette,
  resolveMockupAppearance,
  type AdaptiveMockupPalette,
} from './services/adaptiveMockupPalette';
export {
  commitMarkupScene,
  computeAdaptiveMarkupScale,
  computeMockupLayout,
  createMarkupHistory,
  deleteMarkupElementById,
  duplicateMarkupElementById,
  getNextStepNumber,
  hasBadgeStepGap,
  nudgeMarkupElementById,
  redoMarkupHistory,
  renumberBadges,
  snapPositionNineGrid,
  undoMarkupHistory,
  type AdaptiveMarkupScale,
  type CommitMarkupOptions,
} from './services/markupHistory';
export {
  ADAPTIVE_BG_ID,
  DEFAULT_MARKUP_SCENE,
  MOCKUP_BACKGROUNDS,
  TILED_WATERMARK_PRESETS,
  type AnnotateToolKind,
  type AnnotationItem,
  type FloatingWatermarkItem,
  type InlineEditTarget,
  type MarkupMode,
  type MarkupScene,
  type MockupConfig,
  type MockupFrameTheme,
  type PrivacyRegion,
} from './types';
