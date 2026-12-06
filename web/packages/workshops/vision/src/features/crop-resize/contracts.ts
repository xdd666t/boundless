import type { ImageAsset, ProcessedOutput, WorkspaceChromePort } from '../../business';
import type { CropMaskShape, ResizeAlgorithm } from '../../shared/wasm';
import type { CropResizeTab, ResizeControlState, ResizeSubTab } from './types';

export interface CropDefaultsPatch {
  lockAspect?: boolean;
  method?: ResizeAlgorithm;
  trimMode?: ResizeControlState['trimMode'];
  linearRGB?: boolean;
  trimTolerance?: number;
  trimPadding?: number;
  padRatio?: ResizeControlState['padRatio'];
  padBackground?: string;
  showGrid?: boolean;
  maskShape?: CropMaskShape;
  maskRadiusPercent?: number;
}

export interface CropResizeHostPort extends WorkspaceChromePort {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  selectedAssetIds?: string[];
  initialSubTab?: CropResizeTab;
  initialResizeSubTab?: ResizeSubTab;
  onRememberSubTab?: (patch: { crop?: CropResizeTab; cropResize?: ResizeSubTab }) => void;
  initialCropDefaults?: CropDefaultsPatch;
  onRememberCropDefaults?: (patch: CropDefaultsPatch) => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onApplyOutput: (assetId: string, output: ProcessedOutput) => void;
  onSetAssetStatus?: (assetId: string, status: ImageAsset['status'], errorMessage?: string) => void;
  onReplaceSource: (
    assetId: string,
    next: { bytes: Uint8Array; format: string; mimeType: string; width: number; height: number }
  ) => void;
  onOpenExport: () => void;
  onSaveBytes: (
    bytes: Uint8Array,
    fileName: string,
    ext: string,
    opts?: { successToast?: string }
  ) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mimeType: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}
