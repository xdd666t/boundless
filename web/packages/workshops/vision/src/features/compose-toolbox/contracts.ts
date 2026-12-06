import type { ImageAsset, ProcessedOutput, WorkspaceChromePort } from '../../business';
import type { CollageMode, PaletteCopyFormat, ToolboxTabId } from './types';

export interface ComposeToolboxSubTabPatch {
  toolbox?: ToolboxTabId;
  toolboxPaletteQr?: 'palette' | 'qr';
  toolboxDiff?: 'diff' | 'placeholder';
}

export interface ComposeToolboxDefaultsPatch {
  collageMode?: CollageMode;
  sliceSquare?: boolean;
  paletteFmt?: PaletteCopyFormat;
}

export interface ComposeToolboxHostPort extends WorkspaceChromePort {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  selectedAssetIds?: string[];
  initialSubTab?: ToolboxTabId;
  initialPaletteQrTab?: 'palette' | 'qr';
  initialDiffTab?: 'diff' | 'placeholder';
  onRememberSubTab?: (patch: ComposeToolboxSubTabPatch) => void;
  initialToolboxDefaults?: ComposeToolboxDefaultsPatch;
  onRememberToolboxDefaults?: (patch: ComposeToolboxDefaultsPatch) => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onImportGeneratedBytes: (
    bytes: Uint8Array,
    fileName: string,
    mimeType: string
  ) => Promise<ImageAsset | null>;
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
  onCopyText: (text: string) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}
