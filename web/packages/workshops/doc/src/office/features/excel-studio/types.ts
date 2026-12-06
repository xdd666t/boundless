export type ExcelStudioTab = 'merge' | 'split' | 'convert' | 'clean' | 'unlock';

export type ExcelMergeMode = 'multi-sheet' | 'stack-align';

export type ExcelSplitOutputMode = 'multi-file' | 'multi-sheet';

export type ExcelConvertTarget = 'xlsx' | 'csv' | 'json' | 'markdown';

export interface ParsedTableSheet {
  name: string;
  headers: string[];
  rows: string[][];
  rawGrid?: string[][];
}

export interface SkippedExcelFile {
  fileName: string;
  reason: string;
}

export interface HeaderPrecheckColumn {
  header: string;
  presentCount: number;
  totalCount: number;
}

export interface CleanOptions {
  deduplicate: boolean;
  dedupeColIndex?: number | null;
  trimSpaces: boolean;
  dropEmptyRows: boolean;
  dropEmptyCols: boolean;
  maskPhone: boolean;
  maskIdCard: boolean;
  maskBankCard: boolean;
  maskEmail: boolean;
}

export interface CleanStats {
  removedDuplicates: number;
  removedEmptyRows: number;
  removedEmptyCols: number;
  trimmedCells: number;
  maskedCells: number;
}

export interface CleanCellDiff {
  header: string;
  before: string;
  after: string;
}

export interface CleanDiffSampleRow {
  rowNumber: number;
  changes: CleanCellDiff[];
}

export interface SheetProtectionEntry {
  sheetName: string;
  xmlPath: string;
}

export interface SheetProtectionReport {
  workbookProtected: boolean;
  protectedSheets: SheetProtectionEntry[];
}

export const DEFAULT_CLEAN_OPTIONS: CleanOptions = {
  deduplicate: true,
  dedupeColIndex: null,
  trimSpaces: true,
  dropEmptyRows: true,
  dropEmptyCols: false,
  maskPhone: true,
  maskIdCard: true,
  maskBankCard: false,
  maskEmail: false,
};
