export type CodecFormat =
  | 'jpg'
  | 'png'
  | 'webp'
  | 'avif'
  | 'jxl'
  | 'qoi'
  | 'tiff'
  | 'bmp'
  | 'ico'
  | 'svg';

export type ResizeAlgorithm = 'lanczos3' | 'mitchell' | 'catrom' | 'triangle';

export interface DecodedImageData {
  imageData: ImageData;
  width: number;
  height: number;
  hasAlpha: boolean;
}

export interface EncodeImageOptions {
  format: Exclude<CodecFormat, 'svg'>;
  quality?: number;
  lossless?: boolean;
  /** PNG lossy quantization via libimagequant (TinyPNG engine) */
  pngLossy?: boolean;
  /** Palette color count 2–256 for libimagequant */
  pngColors?: number;
  /** Dithering level 0–1 for libimagequant */
  pngDither?: number;
  /** libimagequant speed 1–10 (1 = slowest/best, 4 = default, 6 = fast preview) */
  pngQuantSpeed?: number;
  /** OxiPNG optimisation level 1–6 */
  oxipngLevel?: number;
  /** MozJPEG progressive scan */
  progressive?: boolean;
  /** MozJPEG chroma subsampling (true = 4:2:0, false = 4:4:4) */
  chromaSubsample?: boolean;
  /** MozJPEG trellis multipass */
  trellisMultipass?: boolean;
  /** WebP method 0–6 */
  webpMethod?: number;
  /** WebP alpha quality 0–100 */
  alphaQuality?: number;
  /** AVIF speed 0–10 (higher = faster) */
  avifSpeed?: number;
  /** JXL effort 1–9 */
  jxlEffort?: number;
  /** Background HEX when flattening alpha to opaque formats */
  backgroundColor?: string;
  /** ICO sizes when encoding ico */
  icoSizes?: number[];
}

export interface EncodedImageResult {
  bytes: Uint8Array;
  mimeType: string;
  format: string;
  width: number;
  height: number;
  durationMs: number;
}

export interface ResizeImageOptions {
  width: number;
  height: number;
  method?: ResizeAlgorithm;
  premultiply?: boolean;
  linearRGB?: boolean;
}

export interface AutoTrimOptions {
  tolerance?: number;
  padding?: number;
  mode?: 'auto' | 'transparent' | 'white' | 'edge';
}

export interface PadCanvasOptions {
  targetWidth: number;
  targetHeight: number;
  backgroundColor?: string | 'transparent';
}

export interface QualityMetricsResult {
  ssim: number;
  psnr: number;
  diffPixels: number;
  diffRatio: number;
  diffImageData: ImageData;
}

export interface TargetSizeSearchOptions {
  targetBytes: number;
  maxIterations?: number;
  minQuality?: number;
  maxQuality?: number;
  encodeAtQuality: (quality: number) => Promise<EncodedImageResult>;
}

export interface TargetSizeSearchResult {
  result: EncodedImageResult;
  quality: number;
  iterations: number;
  reached: boolean;
}

export interface SvgOptimizeOptions {
  multipass?: boolean;
  keepViewBox?: boolean;
  removeComments?: boolean;
  removeMetadata?: boolean;
  cleanupIds?: boolean;
}

export interface SvgOptimizeResult {
  svg: string;
  originalBytes: number;
  optimizedBytes: number;
  savedPercent: number;
}
