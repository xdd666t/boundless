import type { ImageAsset, ToolId, WorkspaceChromePort } from '../../business';
import type { ImportedImageFile, PlatformBridge } from '../../shared/platform';
import type { SearchSourceMode } from './types';

export interface ReverseImageSeed {
  bytes: Uint8Array;
  mimeType: string;
  name?: string;
  width?: number;
  height?: number;
  timestamp: number;
}

export interface OnlineSearchHostPort extends WorkspaceChromePort {
  bridge: PlatformBridge;
  assets: ImageAsset[];
  activeAsset: ImageAsset | null;
  pendingSearchQuery: string | null;
  pendingReverseImageSeed?: ReverseImageSeed | null;
  searchFocusNonce: number;
  initialSourceMode?: SearchSourceMode;
  onRememberSourceMode?: (mode: SearchSourceMode) => void;
  onConsumePendingSearchQuery: () => string | null;
  onConsumePendingReverseImageSeed?: () => ReverseImageSeed | null;
  onImportFiles: () => void;
  onImportDownloadedFiles: (files: ImportedImageFile[]) => Promise<ImageAsset[]>;
  onSelectAssetsForBatch: (assetIds: string[]) => void;
  onJumpToTool: (toolId: ToolId, subTab?: string) => void;
  onSaveBytes: (
    bytes: Uint8Array,
    fileName: string,
    ext: string,
    opts?: { successToast?: string }
  ) => Promise<boolean>;
  onCopyBytes: (
    bytes: Uint8Array,
    mimeType: string,
    opts?: { successToast?: string }
  ) => Promise<void>;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}
