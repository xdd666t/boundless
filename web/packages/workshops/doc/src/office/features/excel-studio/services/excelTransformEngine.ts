import { createOfficeFileFromBytes, type OfficeFileItem } from '../../../business';
import { loadExcelWorkerClient } from '../../../shared/office-engines';
import { sanitizeFileName, stripFileExtension } from '../../../shared/utils';
import type {
  CleanCellDiff,
  CleanDiffSampleRow,
  CleanOptions,
  CleanStats,
  ExcelMergeMode,
  ExcelSplitOutputMode,
  HeaderPrecheckColumn,
  ParsedTableSheet,
  SkippedExcelFile,
} from '../types';
import { classifyExcelError } from './excelTableParser';

export function sortExcelFilesNaturally(files: readonly OfficeFileItem[]): OfficeFileItem[] {
  return [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  );
}

export async function precheckMergeHeaders(files: readonly OfficeFileItem[]): Promise<{
  columns: HeaderPrecheckColumn[];
  validFileCount: number;
  skippedFiles: SkippedExcelFile[];
}> {
  const { excelWorkerClient } = await loadExcelWorkerClient();
  const res = await excelWorkerClient.call('precheckMergeHeaders', {
    files: files.map((f) => ({ name: f.name, extension: f.extension, bytes: f.bytes })),
  });
  const byName = new Map(files.map((f) => [f.name, f.bytes]));
  const skippedFiles: SkippedExcelFile[] = res.skippedFiles.map((s) => ({
    fileName: s.fileName,
    reason: classifyExcelError(new Error(s.rawError), s.fileName, byName.get(s.fileName)),
  }));
  return { columns: res.columns, validFileCount: res.validFileCount, skippedFiles };
}

function resolveMergeOutputName(rawCustom: string | undefined, defaultBase: string): string {
  const trimmed = rawCustom?.trim();
  const base = trimmed ? sanitizeFileName(stripFileExtension(trimmed) || trimmed, defaultBase) : defaultBase;
  return base.toLowerCase().endsWith('.xlsx') ? base : `${base}.xlsx`;
}

export async function mergeSpreadsheets(params: {
  files: readonly OfficeFileItem[];
  mode: ExcelMergeMode;
  includeSourceColumn: boolean;
  outputFileName?: string;
}): Promise<{
  outputFile: OfficeFileItem;
  totalRows: number;
  sheetCount: number;
  mergedFileCount: number;
  skippedFiles: SkippedExcelFile[];
}> {
  if (params.files.length === 0) throw new Error('请先添加至少 1 份表格文件');
  const { excelWorkerClient } = await loadExcelWorkerClient();
  const res = await excelWorkerClient.call('mergeSpreadsheets', {
    files: params.files.map((f) => ({ name: f.name, extension: f.extension, bytes: f.bytes })),
    mode: params.mode,
    includeSourceColumn: params.includeSourceColumn,
  });
  const byName = new Map(params.files.map((f) => [f.name, f.bytes]));
  const skippedFiles: SkippedExcelFile[] = res.skippedFiles.map((s) => ({
    fileName: s.fileName,
    reason: classifyExcelError(new Error(s.rawError), s.fileName, byName.get(s.fileName)),
  }));
  if (res.mergedFileCount === 0) {
    const badNames = skippedFiles.map((s) => s.fileName).join('、');
    throw new Error(`待合并表格均已损坏或无法解析：${badNames}`);
  }
  const defaultBase =
    params.mode === 'multi-sheet'
      ? `合并工作簿_${res.mergedFileCount}份`
      : `纵向对齐合并_${res.totalRows}行`;
  const fileName = resolveMergeOutputName(params.outputFileName, defaultBase);
  const outputFile = createOfficeFileFromBytes({ name: fileName, bytes: res.bytes, sourceLabel: 'Excel 工坊' });
  return {
    outputFile,
    totalRows: res.totalRows,
    sheetCount: res.sheetCount,
    mergedFileCount: res.mergedFileCount,
    skippedFiles,
  };
}

export function previewSplitGroups(
  sheet: ParsedTableSheet,
  colIndex: number
): Array<{ groupValue: string; rowCount: number }> {
  const counts = new Map<string, number>();
  for (const row of sheet.rows) {
    const key = (row[colIndex] ?? '').trim() || '未分类';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.entries()).map(([groupValue, rowCount]) => ({ groupValue, rowCount }));
}

export interface SplitSheetOptions {
  selectedGroups?: ReadonlySet<string>;
  outputMode?: ExcelSplitOutputMode;
}

export async function splitSheetByColumn(
  sheet: ParsedTableSheet,
  colIndex: number,
  sourceBaseName: string,
  options?: SplitSheetOptions
): Promise<OfficeFileItem[]> {
  const { excelWorkerClient } = await loadExcelWorkerClient();
  const files = await excelWorkerClient.call('splitSheetByColumn', {
    sheet,
    colIndex,
    sourceBaseName,
    selectedGroups: options?.selectedGroups ? Array.from(options.selectedGroups) : undefined,
    outputMode: options?.outputMode,
  });
  return files.map((f) => createOfficeFileFromBytes({ name: f.name, bytes: f.bytes, sourceLabel: 'Excel 工坊' }));
}

export async function cleanAndMaskWorkbookAsync(params: {
  sheets: readonly ParsedTableSheet[];
  activeSheetIdx: number;
  options: CleanOptions;
  sampleLimit?: number;
  signal?: AbortSignal;
}): Promise<{
  cleanedSheets: ParsedTableSheet[];
  total: CleanStats;
  samples: CleanDiffSampleRow[];
}> {
  const { excelWorkerClient } = await loadExcelWorkerClient();
  return excelWorkerClient.call(
    'cleanAndMaskWorkbook',
    {
      sheets: params.sheets,
      activeSheetIdx: params.activeSheetIdx,
      options: params.options,
      sampleLimit: params.sampleLimit ?? 4,
    },
    { signal: params.signal }
  );
}

export function maskSensitiveValue(value: string, options: CleanOptions): { text: string; changed: boolean } {
  let next = value;
  if (options.maskIdCard) {
    next = next.replace(/\b([1-9]\d{5})(?:19|20)\d{6}(\d{3}[\dXx])\b/g, '$1********$2');
  }
  if (options.maskBankCard) {
    next = next.replace(/\b(\d{4})\d{8,11}(\d{4})\b/g, '$1 **** **** $2');
  }
  if (options.maskPhone) {
    next = next.replace(/(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, '$1****$2');
  }
  if (options.maskEmail) {
    next = next.replace(/([a-zA-Z0-9._%+-])([a-zA-Z0-9._%+-]*)(@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '$1***$3');
  }
  return { text: next, changed: next !== value };
}

function deduplicateRows(rows: string[][], dedupeColIndex?: number | null): { unique: string[][]; removed: number } {
  const seen = new Set<string>();
  const unique: string[][] = [];
  let removed = 0;
  const useKeyCol = typeof dedupeColIndex === 'number' && dedupeColIndex >= 0;
  for (const r of rows) {
    const sig = useKeyCol ? (r[dedupeColIndex] ?? '') : JSON.stringify(r);
    if (seen.has(sig)) removed += 1;
    else { seen.add(sig); unique.push(r); }
  }
  return { unique, removed };
}

export function cleanAndMaskSheet(
  sheet: ParsedTableSheet,
  options: CleanOptions
): { cleaned: ParsedTableSheet; stats: CleanStats } {
  const stats: CleanStats = { removedDuplicates: 0, removedEmptyRows: 0, removedEmptyCols: 0, trimmedCells: 0, maskedCells: 0 };
  let rows = sheet.rows.map((row) =>
    row.map((cell) => {
      let val = cell;
      if (options.trimSpaces) {
        const trimmed = val.trim();
        if (trimmed !== val) stats.trimmedCells += 1;
        val = trimmed;
      }
      const masked = maskSensitiveValue(val, options);
      if (masked.changed) stats.maskedCells += 1;
      return masked.text;
    })
  );
  if (options.dropEmptyRows) {
    const before = rows.length;
    rows = rows.filter((r) => r.some((cell) => cell.trim().length > 0));
    stats.removedEmptyRows = before - rows.length;
  }
  if (options.deduplicate) {
    const validKeyCol =
      typeof options.dedupeColIndex === 'number' &&
      options.dedupeColIndex >= 0 &&
      options.dedupeColIndex < sheet.headers.length
        ? options.dedupeColIndex
        : null;
    const dedup = deduplicateRows(rows, validKeyCol);
    rows = dedup.unique;
    stats.removedDuplicates = dedup.removed;
  }
  let headers = options.trimSpaces ? sheet.headers.map((h) => h.trim()) : [...sheet.headers];
  if (options.dropEmptyCols) {
    const keepIndices = headers.map((_, i) => i).filter((i) => rows.some((r) => (r[i] ?? '').trim().length > 0));
    stats.removedEmptyCols = headers.length - keepIndices.length;
    headers = keepIndices.map((i) => headers[i]);
    rows = rows.map((r) => keepIndices.map((i) => r[i] ?? ''));
  }
  return { cleaned: { name: sheet.name, headers, rows }, stats };
}

export function buildCleanDiffSamples(
  sheet: ParsedTableSheet,
  options: CleanOptions,
  limit = 4
): CleanDiffSampleRow[] {
  const samples: CleanDiffSampleRow[] = [];
  for (let rowIdx = 0; rowIdx < sheet.rows.length; rowIdx += 1) {
    if (samples.length >= limit) break;
    const row = sheet.rows[rowIdx];
    const changes: CleanCellDiff[] = [];
    for (let colIdx = 0; colIdx < sheet.headers.length; colIdx += 1) {
      const before = row[colIdx] ?? '';
      let after = options.trimSpaces ? before.trim() : before;
      after = maskSensitiveValue(after, options).text;
      if (after !== before) {
        changes.push({ header: sheet.headers[colIdx] || `列${colIdx + 1}`, before, after });
      }
    }
    if (changes.length > 0) samples.push({ rowNumber: rowIdx + 1, changes });
  }
  return samples;
}
