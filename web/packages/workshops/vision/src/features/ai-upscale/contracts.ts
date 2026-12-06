import type {
  ImageAsset,
  ImageAssetStatus,
  ProcessedOutput,
  WorkspaceChromePort,
} from '../../business';
import type { UpscaleSettings } from './types';

export interface AiUpscaleHostPort extends WorkspaceChromePort {
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  selectedAssetIds: string[];
  initialUpscaleDefaults?: Partial<UpscaleSettings>;
  onRememberUpscaleDefaults?: (patch: Partial<UpscaleSettings>) => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onOpenExport: () => void;
  onApplyOutput: (assetId: string, output: ProcessedOutput) => void;
  onSetAssetStatus: (id: string, status: ImageAssetStatus, errorMessage?: string) => void;
  onReplaceSource: (
    assetId: string,
    next: { bytes: Uint8Array; format: string; mimeType: string; width: number; height: number }
  ) => void;
  onSaveBytes: (bytes: Uint8Array, name: string, ext: string, opts?: { successToast?: string }) => Promise<boolean>;
  onCopyBytes: (bytes: Uint8Array, mime: string, opts?: { successToast?: string }) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}
