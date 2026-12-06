export interface ExcelSheetDto {
  name: string;
  headers: string[];
  rows: string[][];
  rawGrid?: string[][];
}

export interface ExcelCleanOptionsDto {
  deduplicate: boolean;
  dedupeColIndex?: number | null;
  dropEmptyRows: boolean;
  dropEmptyCols: boolean;
  trimSpaces: boolean;
  maskPhone: boolean;
  maskIdCard: boolean;
  maskBankCard: boolean;
  maskEmail: boolean;
}

export interface ExcelCleanStatsDto {
  removedDuplicates: number;
  removedEmptyRows: number;
  removedEmptyCols: number;
  trimmedCells: number;
  maskedCells: number;
}

export interface ExcelCleanDiffSampleDto {
  rowNumber: number;
  changes: Array<{ header: string; before: string; after: string }>;
}

export function decodeSpreadsheetTextBytes(bytes: Uint8Array): { text: string; encoding: 'utf-8' | 'gb18030' } {
  if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, ''), encoding: 'utf-8' };
  }
  const utf8Text = new TextDecoder('utf-8').decode(bytes);
  if (!utf8Text.includes('\uFFFD')) {
    return { text: utf8Text.replace(/^\uFEFF/, ''), encoding: 'utf-8' };
  }
  try {
    const gbText = new TextDecoder('gb18030').decode(bytes).replace(/^\uFEFF/, '');
    return { text: gbText, encoding: 'gb18030' };
  } catch {
    return { text: utf8Text.replace(/^\uFEFF/, ''), encoding: 'utf-8' };
  }
}

export function normalizeRowsGrid(rawRows: string[][], sheetName: string, headerRowNumber = 1): ExcelSheetDto {
  if (rawRows.length === 0) return { name: sheetName, headers: [], rows: [], rawGrid: [] };
  const colCount = Math.max(...rawRows.map((r) => r.length), 1);
  const clampedIdx = Math.min(Math.max(0, headerRowNumber - 1), rawRows.length - 1);
  const headerSource = rawRows[clampedIdx] ?? [];
  const headers = Array.from({ length: colCount }, (_, idx) => {
    const label = (headerSource[idx] ?? '').trim();
    return label || `列${idx + 1}`;
  });
  const rows = rawRows
    .slice(clampedIdx + 1)
    .map((r) => Array.from({ length: colCount }, (_, idx) => r[idx] ?? ''));
  return { name: sheetName, headers, rows, rawGrid: rawRows };
}

export function maskSensitiveValue(value: string, options: ExcelCleanOptionsDto): { text: string; changed: boolean } {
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
    else {
      seen.add(sig);
      unique.push(r);
    }
  }
  return { unique, removed };
}

export function cleanAndMaskSingleSheet(
  sheet: ExcelSheetDto,
  options: ExcelCleanOptionsDto
): { cleaned: ExcelSheetDto; stats: ExcelCleanStatsDto } {
  const stats: ExcelCleanStatsDto = {
    removedDuplicates: 0,
    removedEmptyRows: 0,
    removedEmptyCols: 0,
    trimmedCells: 0,
    maskedCells: 0,
  };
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

export function buildCleanDiffSamplesForSheet(
  sheet: ExcelSheetDto,
  options: ExcelCleanOptionsDto,
  limit = 4
): ExcelCleanDiffSampleDto[] {
  const samples: ExcelCleanDiffSampleDto[] = [];
  for (let rowIdx = 0; rowIdx < sheet.rows.length; rowIdx += 1) {
    if (samples.length >= limit) break;
    const row = sheet.rows[rowIdx];
    const changes: Array<{ header: string; before: string; after: string }> = [];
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

export function alignStackedSheetGroups(
  parsedGroups: Array<{ fileName: string; sheets: ExcelSheetDto[] }>,
  includeSourceColumn: boolean
): ExcelSheetDto {
  const headerOrder: string[] = includeSourceColumn ? ['来源文件'] : [];
  const headerSet = new Set(headerOrder);
  for (const g of parsedGroups) {
    for (const s of g.sheets) {
      for (const h of s.headers) {
        if (!headerSet.has(h)) {
          headerSet.add(h);
          headerOrder.push(h);
        }
      }
    }
  }
  const alignedRows: string[][] = [];
  for (const g of parsedGroups) {
    for (const s of g.sheets) {
      const idxMap = new Map(s.headers.map((h, i) => [h, i]));
      for (const row of s.rows) {
        alignedRows.push(
          headerOrder.map((h) => {
            if (includeSourceColumn && h === '来源文件') return g.fileName;
            const srcIdx = idxMap.get(h);
            return srcIdx === undefined ? '' : (row[srcIdx] ?? '');
          })
        );
      }
    }
  }
  return { name: '合并汇总表', headers: headerOrder, rows: alignedRows };
}
