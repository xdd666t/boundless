import type { ImageAsset, ProcessedOutput, WorkspaceChromePort } from '../../business';

export interface CompressDefaultsPatch {
  engine?: string;
  quality?: number;
  livePreview?: boolean;
  pngColors?: number;
  pngDither?: number;
  oxipngLevel?: number;
  losslessLevel?: number;
  progressive?: boolean;
  targetKb?: number;
}

export interface CompressLabHostPort extends WorkspaceChromePort {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  selectedAssetIds: string[];
  initialCompressDefaults?: CompressDefaultsPatch;
  onRememberCompressDefaults?: (patch: CompressDefaultsPatch) => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onSelectAdjacent: (delta: -1 | 1) => void;
  onApplyOutput: (
    assetId: string,
    output: ProcessedOutput,
    options?: { recordHistory?: boolean }
  ) => void;
  onReplaceSource?: (
    assetId: string,
    next: { bytes: Uint8Array; format: string; mimeType: string; width: number; height: number }
  ) => void;
  onSetAssetStatus: (assetId: string, status: ImageAsset['status'], err?: string) => void;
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
