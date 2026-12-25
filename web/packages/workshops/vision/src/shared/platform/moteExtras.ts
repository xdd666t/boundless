import type { LocalFileRef } from '@boundless/workshop-sdk';

export interface UpscaleModelInfo {
  id: string;
  displayName: string;
  category: 'photo' | 'anime' | 'sharp' | 'fast' | 'custom';
  nativeScale: number;
  summary: string;
  source: 'builtin' | 'custom';
}

export interface VisionEngineAvailability {
  upscaylReady: boolean;
  upscaylPath?: string;
  upscaylModelsDir?: string;
  upscaylModels: string[];
  upscaylModelInfo: UpscaleModelInfo[];
  exifToolReady: boolean;
  exifToolPath?: string;
}

export interface UpscaleBatchParams {
  inputPaths: string[];
  outputDir?: string;
  scale: 2 | 3 | 4;
  doubleUpscale?: boolean;
  modelName: string;
  customModelsDir?: string;
  tileSize?: number;
  gpuId?: string;
  ttaMode?: boolean;
  compression?: number;
  outputFormat: 'png' | 'jpg' | 'webp';
}

export interface VisionJobUpdate {
  id: string;
  kind?: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  progress: number;
  stage?: string;
  detail?: string;
  outputPath?: string;
  error?: string;
  errorMessage?: string;
}

export interface MoteVisionRelayItem {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  sourcePath?: string;
}

export interface MoteVisionExtras {
  readonly isDesktopNative: boolean;
  readonly canOpenSettings?: boolean;
  readonly canOpenFileTray?: boolean;
  getAvailability: () => Promise<VisionEngineAvailability>;
  discoverUpscaleModels: (customDir?: string) => Promise<UpscaleModelInfo[]>;
  pickDirectory: (title?: string) => Promise<string | null>;
  pickAndBindUpscaleBinary: () => Promise<VisionEngineAvailability | null>;
  installEngine: (engineId: 'upscayl-ncnn' | 'exiftool') => Promise<{ jobId: string }>;
  subscribeJobs: (handler: (ev: VisionJobUpdate) => void) => () => void;
  cancelJob: (jobId: string) => Promise<boolean>;
  submitUpscaleBatch: (params: UpscaleBatchParams) => Promise<{ jobId: string }>;
  stageImageToDisk: (item: MoteVisionRelayItem) => Promise<LocalFileRef>;
  readLocalFileBytes: (absPath: string) => Promise<{ bytes: Uint8Array; mimeType: string; fileName: string; filePath: string }>;
  scrubExifWithExifTool: (paths: string[]) => Promise<{ succeeded: number; items: Array<{ inputPath: string; outputPath: string; afterBytes: number; error?: string }> }>;
  showInFolder: (absPath: string) => Promise<void>;
  pinToFileTray: (items: readonly MoteVisionRelayItem[]) => Promise<number>;
  relayToDocWorkshop: (items: readonly MoteVisionRelayItem[], subTab: 'image-to-pdf' | 'doc-ocr') => Promise<number>;
  openEngineHub: (engineId?: string) => void;
  openMoteSettings: () => void;
  openCommandPalette: () => void;
}
