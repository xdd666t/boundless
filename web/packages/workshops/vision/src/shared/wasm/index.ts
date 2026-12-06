export {
  clearWasmBinaryCache,
  compileWasmModule,
  loadWasmBinary,
} from './loadWasmBinary';
export {
  ConcurrentTaskPool,
  sharedTaskPool,
  type BatchProgress,
  type TaskPoolOptions,
} from './workerPool';
export {
  buildMultiFrameIco,
  detectMagicImageFormat,
  encodeBmpRgba,
  type IcoFrameInput,
} from './codecs/binaryContainers';
export {
  createImageDataCompat,
  decodeImageToImageData,
  flattenAlphaWithBackground,
  imageDataToCanvas,
  imageDataToPreviewPngBlob,
} from './codecs/decodeImage';
export { encodeImageData } from './codecs/encodeImage';
export {
  applyShapeMaskToImageData,
  autoTrimImageData,
  padImageData,
  resizeImageData,
  type CropMaskShape,
} from './codecs/resizeImage';
export {
  ComputeWorkerPool,
  createAbortError,
  isWebWorkerSupported,
  sharedComputePool,
  type WorkerSubmitOptions,
} from './worker/computeWorkerPool';
export {
  applyColorAdjustmentsAsync,
  applyShapeMaskAsync,
  autoTrimImageDataAsync,
  computeImageQualityMetricsAsync,
  encodeGifFramesAsync,
  generateColorPresetThumbsAsync,
  optimizeSvgCodeAsync,
  packZipAsync,
  padImageDataAsync,
  runTargetSizeSearchInWorker,
  type AsyncQualityMetricsOptions,
  type AsyncQualityMetricsOutput,
} from './worker/workerClient';
export { clearCompiledWasmCache } from './worker/wasmModuleLoader';
export { computeImageQualityMetrics } from './codecs/qualityMetrics';
export { searchQualityForTargetSize } from './codecs/targetSizeSearch';
export { optimizeSvgCode } from './codecs/svgOptimize';
export type {
  AutoTrimOptions,
  CodecFormat,
  DecodedImageData,
  EncodedImageResult,
  EncodeImageOptions,
  PadCanvasOptions,
  QualityMetricsResult,
  ResizeAlgorithm,
  ResizeImageOptions,
  SvgOptimizeOptions,
  SvgOptimizeResult,
  TargetSizeSearchOptions,
  TargetSizeSearchResult,
} from './codecs/types';
