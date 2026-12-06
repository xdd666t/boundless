import type { ImageAsset, ProcessedOutput, WorkspaceChromePort } from '../../business';
import type { MarkupMode, MockupFrameTheme } from './types';

export interface MarkupDefaultsPatch {
  tiledWatermarkText?: string;
  mockupTheme?: MockupFrameTheme;
  mockupBg?: string;
}

export interface StudioMarkupHostPort extends WorkspaceChromePort {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  selectedAssetIds?: string[];
  initialMode?: MarkupMode;
  onRememberMode?: (mode: MarkupMode) => void;
  initialMarkupDefaults?: MarkupDefaultsPatch;
  onRememberMarkupDefaults?: (patch: MarkupDefaultsPatch) => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onSelectAdjacent: (delta: -1 | 1) => void;
  onApplyOutput: (assetId: string, output: ProcessedOutput) => void;
  onReplaceSource: (
    assetId: string,
    next: {
      bytes: Uint8Array;
      format: string;
      mimeType: string;
      width: number;
      height: number;
    }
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
