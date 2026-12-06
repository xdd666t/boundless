import type { SpaceIconKey } from "../../shared/ui";

export type ToolId =
  | "pdf-to-image"
  | "image-to-pdf"
  | "pdf-pages"
  | "pdf-compress"
  | "pdf-security"
  | "pdf-watermark-stamp"
  | "pdf-imposition"
  | "pdf-convert"
  | "word-studio"
  | "excel-studio"
  | "ppt-studio"
  | "doc-diff"
  | "privacy-scrub"
  | "doc-ocr"
  | "doc-engine-convert";

export type DefaultSpaceId =
  | "space-all"
  | "space-pdf"
  | "space-word"
  | "space-excel"
  | "space-ppt-sec"
  | "space-native";

export type ToastLevel = "info" | "success" | "warning" | "error";

export interface DocEngineAvailability {
  pdfcpuBuiltin: boolean;
  paddleOcrReady: boolean;
  pandocReady: boolean;
  typstReady: boolean;
  libreOfficeReady: boolean;
}

export interface ToolDefinition {
  id: ToolId;
  name: string;
  shortName: string;
  description: string;
  defaultSpaceId: Exclude<DefaultSpaceId, "space-all">;
  icon: SpaceIconKey;
  badge?: string;
  acceptedExtensions: readonly string[];
  outputExtensions: readonly string[];
  keywords: readonly string[];
  highlights: readonly string[];
  allowMultiple?: boolean;
}

export interface OfficeFileItem {
  id: string;
  name: string;
  extension: string;
  mimeType: string;
  size: number;
  bytes: Uint8Array;
  localPath?: string;
  sourceToolId?: ToolId | "local" | "launch";
  sourceLabel?: string;
  createdAt: number;
  meta?: {
    pageCount?: number;
    width?: number;
    height?: number;
    sheetCount?: number;
    slideCount?: number;
  };
}

export interface ToolSpace {
  id: string;
  name: string;
  description: string;
  icon: SpaceIconKey;
  order: number;
  isSystem: boolean;
  toolIds: ToolId[];
  createdAt: number;
}

export interface TaskHistoryEntry {
  id: string;
  toolId: ToolId;
  toolName: string;
  inputNames: string[];
  outputNames: string[];
  beforeBytes?: number;
  afterBytes?: number;
  summary: string;
  status: "success" | "error";
  createdAt: number;
}

export type ImageExportDpi = 144 | 216 | 300;
export type ExportNamingMode = "suffix" | "timestamp" | "original";

export interface WorkflowPreferences {
  defaultImageDpi: ImageExportDpi;
  defaultExportNaming: ExportNamingMode;
  autoAddOutputToTray: boolean;
  zipMultipleOutputs: boolean;
}

export type ToolPreferencesMap = Partial<Record<ToolId, Record<string, unknown>>>;
