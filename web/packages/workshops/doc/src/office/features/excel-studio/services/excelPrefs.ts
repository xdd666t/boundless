import {
  DEFAULT_CLEAN_OPTIONS,
  type CleanOptions,
  type ExcelConvertTarget,
  type ExcelMergeMode,
  type ExcelSplitOutputMode,
  type ExcelStudioTab,
} from '../types';

export interface ExcelStudioPersistedPrefs extends Record<string, unknown> {
  activeTab: ExcelStudioTab;
  mergeMode: ExcelMergeMode;
  mergeIncludeSource: boolean;
  splitOutputMode: ExcelSplitOutputMode;
  headerRowCount: number;
  convertFormat: ExcelConvertTarget;
  csvWithBom: boolean;
  deduplicate: boolean;
  trimSpaces: boolean;
  dropEmptyRows: boolean;
  dropEmptyCols: boolean;
  maskPhone: boolean;
  maskIdCard: boolean;
  maskBankCard: boolean;
  maskEmail: boolean;
}

export const DEFAULT_EXCEL_PREFS: ExcelStudioPersistedPrefs = {
  activeTab: 'split',
  mergeMode: 'stack-align',
  mergeIncludeSource: true,
  splitOutputMode: 'multi-file',
  headerRowCount: 1,
  convertFormat: 'csv',
  csvWithBom: true,
  deduplicate: DEFAULT_CLEAN_OPTIONS.deduplicate,
  trimSpaces: DEFAULT_CLEAN_OPTIONS.trimSpaces,
  dropEmptyRows: DEFAULT_CLEAN_OPTIONS.dropEmptyRows,
  dropEmptyCols: DEFAULT_CLEAN_OPTIONS.dropEmptyCols,
  maskPhone: DEFAULT_CLEAN_OPTIONS.maskPhone,
  maskIdCard: DEFAULT_CLEAN_OPTIONS.maskIdCard,
  maskBankCard: DEFAULT_CLEAN_OPTIONS.maskBankCard,
  maskEmail: DEFAULT_CLEAN_OPTIONS.maskEmail,
};

const VALID_TABS: readonly ExcelStudioTab[] = ['split', 'merge', 'convert', 'clean', 'unlock'];
const VALID_CONVERT: readonly ExcelConvertTarget[] = ['csv', 'xlsx', 'json', 'markdown'];

export function sanitizeExcelPrefs(
  raw: Record<string, unknown>,
  d: ExcelStudioPersistedPrefs
): ExcelStudioPersistedPrefs {
  const bool = (k: keyof ExcelStudioPersistedPrefs, fb: boolean) =>
    typeof raw[k] === 'boolean' ? (raw[k] as boolean) : fb;
  const headerRowCount =
    typeof raw.headerRowCount === 'number' && Number.isFinite(raw.headerRowCount)
      ? Math.min(5, Math.max(1, Math.round(raw.headerRowCount)))
      : d.headerRowCount;
  return {
    activeTab: VALID_TABS.includes(raw.activeTab as ExcelStudioTab) ? (raw.activeTab as ExcelStudioTab) : d.activeTab,
    mergeMode: raw.mergeMode === 'stack-align' || raw.mergeMode === 'multi-sheet' ? raw.mergeMode : d.mergeMode,
    mergeIncludeSource: bool('mergeIncludeSource', d.mergeIncludeSource),
    splitOutputMode: raw.splitOutputMode === 'multi-file' || raw.splitOutputMode === 'multi-sheet' ? raw.splitOutputMode : d.splitOutputMode,
    headerRowCount,
    convertFormat: VALID_CONVERT.includes(raw.convertFormat as ExcelConvertTarget) ? (raw.convertFormat as ExcelConvertTarget) : d.convertFormat,
    csvWithBom: bool('csvWithBom', d.csvWithBom),
    deduplicate: bool('deduplicate', d.deduplicate),
    trimSpaces: bool('trimSpaces', d.trimSpaces),
    dropEmptyRows: bool('dropEmptyRows', d.dropEmptyRows),
    dropEmptyCols: bool('dropEmptyCols', d.dropEmptyCols),
    maskPhone: bool('maskPhone', d.maskPhone),
    maskIdCard: bool('maskIdCard', d.maskIdCard),
    maskBankCard: bool('maskBankCard', d.maskBankCard),
    maskEmail: bool('maskEmail', d.maskEmail),
  };
}

export function buildCleanOptionsFromPrefs(
  p: ExcelStudioPersistedPrefs,
  dedupeColIndex: number | null
): CleanOptions {
  return {
    deduplicate: p.deduplicate,
    dedupeColIndex,
    trimSpaces: p.trimSpaces,
    dropEmptyRows: p.dropEmptyRows,
    dropEmptyCols: p.dropEmptyCols,
    maskPhone: p.maskPhone,
    maskIdCard: p.maskIdCard,
    maskBankCard: p.maskBankCard,
    maskEmail: p.maskEmail,
  };
}
