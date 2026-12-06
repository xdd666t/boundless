export {
  ComposeToolboxWorkspace,
  type ComposeToolboxWorkspaceProps,
} from './components/ComposeToolboxWorkspace';
export type { ComposeToolboxHostPort } from './contracts';
export {
  composeCollagePng,
  computeCollageLayout,
  computeGridSliceRects,
  computeSquareCropBounds,
  computeSquareGridSliceRects,
  cropImageDataRect,
  sliceAllCellsPng,
  sliceAssetToZip,
  sliceSingleCellPng,
} from './services/collageSliceService';
export {
  composeAssetsToGif,
  decodeGifFrames,
  encodeRgbaFramesToGif,
  fitImageDataToGifCanvas,
  packGifFramesToZip,
  subsampleGifFrames,
} from './services/gifStudioService';
export {
  formatShootingParamsSummary,
  inspectExifMetadata,
  stripExifBatch,
  stripExifFromAsset,
} from './services/exifService';
export {
  buildPaletteCssVariables,
  buildPaletteTailwindSnippet,
  decodeQrFromImageUrl,
  extractDominantPalette,
  generateQrPng,
} from './services/paletteQrService';
export {
  computeContrastRatio,
  generatePaletteCardPng,
  mapQrErrorToFriendlyMessage,
} from './services/paletteCardService';
export {
  computeDualImageDiff,
  generatePlaceholderPng,
  PLACEHOLDER_MAX_DIM,
  PLACEHOLDER_MIN_DIM,
  renderPlaceholderToCanvas,
  validatePlaceholderDimension,
} from './services/diffPlaceholderService';
export type {
  CollageConfig,
  CollageMode,
  DecodedGifFrame,
  DualImageDiffResult,
  ExifReport,
  GifComposeOptions,
  GifFitMode,
  GifFrameKeepStride,
  PaletteColorItem,
  PaletteCopyFormat,
  PlaceholderConfig,
  PlaceholderDimensionValidation,
  QrGenerateOptions,
  SliceRect,
  SquareCropBounds,
  ToolboxTabId,
  UiDiffViewMode,
} from './types';
