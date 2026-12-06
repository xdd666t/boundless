import type { ImageAsset, ProcessedOutput, WorkspaceChromePort } from '../../business';
import type { FormatFactoryTab } from './types';

export interface FormatFactoryDefaultsPatch {
  targetFormat?: string;
  quality?: number;
  lossless?: boolean;
  backgroundColor?: string;
  svgScale?: number;
}

export interface FormatFactoryHostPort extends WorkspaceChromePort {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  selectedAssetIds: string[];
  initialSubTab?: FormatFactoryTab;
  onRememberSubTab?: (tab: FormatFactoryTab) => void;
  initialFormatDefaults?: FormatFactoryDefaultsPatch;
  onRememberFormatDefaults?: (patch: FormatFactoryDefaultsPatch) => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onImportDataUrl: (dataUrl: string, fileName?: string) => Promise<ImageAsset | null>;
  onImportSvgCode: (svg: string, fileName?: string) => Promise<ImageAsset | null>;
  onApplyOutput: (assetId: string, output: ProcessedOutput) => void;
  onSetAssetStatus?: (assetId: string, status: ImageAsset['status'], errorMessage?: string) => void;
  onReplaceSource?: (
    assetId: string,
    next: { bytes: Uint8Array; format: string; mimeType: string; width: number; height: number }
  ) => void;
  onReorderAssets: (draggedId: string, targetId: string, position: 'before' | 'after') => void;
  onOpenExport: () => void;
  onSaveBytes: (
    bytes: Uint8Array,
    fileName: string,
    ext: string,
    opts?: { successToast?: string }
  ) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mimeType: string) => Promise<void>;
  onCopyText: (text: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}
