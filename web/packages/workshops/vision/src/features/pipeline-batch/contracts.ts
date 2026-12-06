import type {
  ColorPreset,
  ImageAsset,
  PipelineRecipe,
  ProcessedOutput,
  WorkspaceChromePort,
} from '../../business';
import type { BatchExportFileItem, BatchExportResult } from '../../shared/platform';

export interface PipelineBatchHostPort extends WorkspaceChromePort {
  assets: ImageAsset[];
  selectedAssetIds: string[];
  recipes: PipelineRecipe[];
  colorPresets: ColorPreset[];
  workerConcurrency: number;
  defaultRenamePattern: string;
  initialSubTab?: 'builder' | 'recipes';
  onRememberSubTab?: (tab: 'builder' | 'recipes') => void;
  initialRecipeId?: string;
  onRememberRecipeId?: (recipeId: string) => void;
  onImportFiles: () => void;
  onPasteClipboard: () => void;
  onApplyOutput: (assetId: string, output: ProcessedOutput) => void;
  onSaveRecipe: (recipe: PipelineRecipe) => Promise<void>;
  onDeleteRecipe: (id: string) => Promise<void>;
  onExportBatchToDirectory: (
    items: BatchExportFileItem[],
    title?: string
  ) => Promise<BatchExportResult | null>;
  onMarkAssetsExported?: (assetIds: string[]) => void;
  onSaveBytes: (
    bytes: Uint8Array,
    fileName: string,
    ext: string,
    opts?: { successToast?: string }
  ) => Promise<boolean>;
  onCopyBytes?: (bytes: Uint8Array, mimeType: string) => Promise<void>;
  onOpenExport: () => void;
  onPushToast: (text: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}
