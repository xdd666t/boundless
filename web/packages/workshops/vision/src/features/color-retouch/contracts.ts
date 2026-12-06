import type { ColorPreset, ImageAsset, ProcessedOutput, WorkspaceChromePort } from '../../business';
import type { ColorRetouchTab } from './types';

export interface ColorRetouchHostPort extends WorkspaceChromePort {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  selectedAssetIds?: string[];
  colorPresets: ColorPreset[];
  initialSubTab?: ColorRetouchTab;
  onRememberSubTab?: (tab: ColorRetouchTab) => void;
  initialHistCollapsed?: boolean;
  onRememberHistCollapsed?: (collapsed: boolean) => void;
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
  onSaveColorPreset: (preset: ColorPreset) => Promise<void>;
  onDeleteColorPreset: (id: string) => Promise<void>;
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
