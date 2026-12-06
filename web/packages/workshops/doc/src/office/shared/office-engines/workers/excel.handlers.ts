import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { sanitizeFileName, stripFileExtension } from '../../utils/fileFormat';
import {
  alignStackedSheetGroups,
  buildCleanDiffSamplesForSheet,
  cleanAndMaskSingleSheet,
  decodeSpreadsheetTextBytes,
  normalizeRowsGrid,
  type ExcelCleanDiffSampleDto,
  type ExcelCleanOptionsDto,
  type ExcelCleanStatsDto,
  type ExcelSheetDto,
} from './excelOps.helpers';

type ExcelWorkbookCtor = typeof ExcelJS.Workbook;

async function resolveWorkbookCtor(): Promise<ExcelWorkbookCtor> {
  const modAny = ExcelJS as unknown as {
    Workbook?: ExcelWorkbookCtor;
    default?: { Workbook?: ExcelWorkbookCtor };
  };
  const ctor = modAny.Workbook ?? modAny.default?.Workbook;
  if (!ctor) throw new Error('ExcelJS 工作簿引擎加载失败');
  return ctor;
}

function cellValueToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('result' in obj && obj.result !== undefined) return cellValueToString(obj.result);
    if ('text' in obj && typeof obj.text === 'string') return obj.text;
    if ('richText' in obj && Array.isArray(obj.richText)) {
      return obj.richText.map((part) => String((part as { text?: string }).text ?? '')).join('');
    }
  }
  return String(val);
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, '_').trim() || 'Sheet';
  const base = cleaned.slice(0, 26);
  let candidate = base;
  let seq = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base}_${seq}`;
    seq += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

async function writeWorkbookToBytes(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  const rawBuf: unknown = await wb.xlsx.writeBuffer();
  if (rawBuf instanceof Uint8Array) {
    const copy = new Uint8Array(rawBuf.byteLength);
    copy.set(rawBuf);
    return copy;
  }
  return new Uint8Array(rawBuf as ArrayBuffer);
}

async function parseXlsxSheets(bytes: Uint8Array): Promise<ExcelSheetDto[]> {
  if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('invalid zip central directory for xlsx');
  }
  const WorkbookCtor = await resolveWorkbookCtor();
  const wb = new WorkbookCtor();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  await wb.xlsx.load(copy as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const sheets: ExcelSheetDto[] = [];
  wb.eachSheet((ws) => {
    const grid: string[][] = [];
    ws.eachRow({ includeEmpty: true }, (row) => {
      const vals: string[] = [];
      for (let c = 1; c <= row.cellCount; c += 1) {
        vals.push(cellValueToString(row.getCell(c).value));
      }
      grid.push(vals);
    });
    sheets.push(normalizeRowsGrid(grid, ws.name || 'Sheet1'));
  });
  return sheets;
}

function parseJsonSheet(text: string, fileName: string): ExcelSheetDto[] {
  const parsed: unknown = JSON.parse(text);
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  const headerSet = new Set<string>();
  for (const row of arr) {
    if (row && typeof row === 'object') Object.keys(row as Record<string, unknown>).forEach((k) => headerSet.add(k));
  }
  const headers = Array.from(headerSet);
  const rows = arr.map((item) => headers.map((h) => cellValueToString((item as Record<string, unknown>)?.[h])));
  return [{ name: stripFileExtension(fileName) || 'Data', headers, rows, rawGrid: [headers, ...rows] }];
}

async function parseSpreadsheet(req: {
  bytes: Uint8Array;
  extension: string;
  fileName: string;
}): Promise<ExcelSheetDto[]> {
  if (req.extension === 'xlsx') {
    const sheets = await parseXlsxSheets(req.bytes);
    if (sheets.length === 0) throw new Error('empty workbook');
    return sheets;
  }
  const { text } = decodeSpreadsheetTextBytes(req.bytes);
  if (req.extension === 'json') return parseJsonSheet(text, req.fileName);

  const PapaApi = (Papa as unknown as { default?: typeof Papa }).default ?? Papa;
  const res = PapaApi.parse<string[]>(text, { skipEmptyLines: false });
  const grid = (res.data ?? []).map((r) => (Array.isArray(r) ? r.map((v) => String(v ?? '')) : []));
  while (grid.length > 0 && grid[grid.length - 1].every((cell) => cell === '')) grid.pop();
  return [normalizeRowsGrid(grid, stripFileExtension(req.fileName) || 'Sheet1')];
}

async function buildXlsxBytes(req: { sheets: readonly ExcelSheetDto[] }): Promise<Uint8Array> {
  const WorkbookCtor = await resolveWorkbookCtor();
  const wb = new WorkbookCtor();
  const usedNames = new Set<string>();
  for (const sheet of req.sheets) {
    const ws = wb.addWorksheet(sanitizeSheetName(sheet.name, usedNames));
    if (sheet.headers.length > 0) {
      const headerRow = ws.addRow(sheet.headers);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
      headerRow.height = 22;
    }
    for (const row of sheet.rows) ws.addRow(row);
    ws.columns.forEach((col, idx) => {
      const headerLen = (sheet.headers[idx] ?? '').length;
      col.width = Math.min(36, Math.max(12, headerLen * 2 + 4));
    });
  }
  return writeWorkbookToBytes(wb);
}

async function exportSheetFormat(req: {
  sheet: ExcelSheetDto;
  target: 'xlsx' | 'csv' | 'json' | 'markdown' | 'tsv';
  includeUtf8Bom?: boolean;
}): Promise<{ bytes: Uint8Array; text: string }> {
  if (req.target === 'xlsx') {
    const bytes = await buildXlsxBytes({ sheets: [req.sheet] });
    return {
      bytes,
      text: `工作表「${req.sheet.name}」共 ${req.sheet.headers.length} 列 × ${req.sheet.rows.length} 行，已就绪导出标准 .xlsx`,
    };
  }
  const enc = new TextEncoder();
  if (req.target === 'csv') {
    const PapaApi = (Papa as unknown as { default?: typeof Papa }).default ?? Papa;
    const csvBody = PapaApi.unparse([req.sheet.headers, ...req.sheet.rows]);
    const full = req.includeUtf8Bom ? `\uFEFF${csvBody}` : csvBody;
    return { bytes: enc.encode(full), text: csvBody };
  }
  if (req.target === 'json') {
    const list = req.sheet.rows.map((row) => {
      const obj: Record<string, string> = {};
      req.sheet.headers.forEach((h, i) => { obj[h] = row[i] ?? ''; });
      return obj;
    });
    const text = JSON.stringify(list, null, 2);
    return { bytes: enc.encode(text), text };
  }
  if (req.target === 'tsv') {
    const escCell = (val: string) => (/[\t\r\n"]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val);
    const text = [req.sheet.headers, ...req.sheet.rows]
      .map((row) => req.sheet.headers.map((_, i) => escCell(row[i] ?? '')).join('\t'))
      .join('\n');
    return { bytes: enc.encode(text), text };
  }
  if (req.sheet.headers.length === 0) return { bytes: new Uint8Array(0), text: '' };
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const head = `| ${req.sheet.headers.map(esc).join(' | ')} |`;
  const sep = `| ${req.sheet.headers.map(() => '---').join(' | ')} |`;
  const body = req.sheet.rows.map((r) => `| ${req.sheet.headers.map((_, i) => esc(r[i] ?? '')).join(' | ')} |`);
  const text = [head, sep, ...body].join('\n');
  return { bytes: enc.encode(text), text };
}

async function parseBatchFiles(
  files: ReadonlyArray<{ name: string; extension: string; bytes: Uint8Array }>
): Promise<{
  parsedGroups: Array<{ fileName: string; sheets: ExcelSheetDto[] }>;
  skippedFiles: Array<{ fileName: string; rawError: string }>;
}> {
  const parsedGroups: Array<{ fileName: string; sheets: ExcelSheetDto[] }> = [];
  const skippedFiles: Array<{ fileName: string; rawError: string }> = [];
  for (const f of files) {
    try {
      const sheets = await parseSpreadsheet({ bytes: f.bytes, extension: f.extension, fileName: f.name });
      parsedGroups.push({ fileName: f.name, sheets });
    } catch (err) {
      skippedFiles.push({ fileName: f.name, rawError: err instanceof Error ? err.message : String(err) });
    }
  }
  return { parsedGroups, skippedFiles };
}

async function precheckMergeHeaders(req: {
  files: ReadonlyArray<{ name: string; extension: string; bytes: Uint8Array }>;
}): Promise<{
  columns: Array<{ header: string; presentCount: number; totalCount: number }>;
  validFileCount: number;
  skippedFiles: Array<{ fileName: string; rawError: string }>;
}> {
  const { parsedGroups, skippedFiles } = await parseBatchFiles(req.files);
  const counts = new Map<string, number>();
  for (const g of parsedGroups) {
    const fileHeaders = new Set<string>();
    for (const s of g.sheets) for (const h of s.headers) fileHeaders.add(h);
    for (const h of fileHeaders) counts.set(h, (counts.get(h) ?? 0) + 1);
  }
  const columns = Array.from(counts.entries()).map(([header, presentCount]) => ({
    header,
    presentCount,
    totalCount: parsedGroups.length,
  }));
  return { columns, validFileCount: parsedGroups.length, skippedFiles };
}

async function mergeSpreadsheets(req: {
  files: ReadonlyArray<{ name: string; extension: string; bytes: Uint8Array }>;
  mode: 'multi-sheet' | 'stack-align';
  includeSourceColumn: boolean;
}): Promise<{
  bytes: Uint8Array;
  totalRows: number;
  sheetCount: number;
  mergedFileCount: number;
  skippedFiles: Array<{ fileName: string; rawError: string }>;
}> {
  const { parsedGroups, skippedFiles } = await parseBatchFiles(req.files);
  if (parsedGroups.length === 0) {
    return { bytes: new Uint8Array(0), totalRows: 0, sheetCount: 0, mergedFileCount: 0, skippedFiles };
  }
  if (req.mode === 'multi-sheet') {
    const allSheets = parsedGroups.flatMap((g) =>
      g.sheets.map((s) => ({
        ...s,
        name: g.sheets.length === 1 ? stripFileExtension(g.fileName) : `${stripFileExtension(g.fileName)}_${s.name}`,
      }))
    );
    const totalRows = allSheets.reduce((sum, s) => sum + s.rows.length, 0);
    const bytes = await buildXlsxBytes({ sheets: allSheets });
    return { bytes, totalRows, sheetCount: allSheets.length, mergedFileCount: parsedGroups.length, skippedFiles };
  }
  const mergedSheet = alignStackedSheetGroups(parsedGroups, req.includeSourceColumn);
  const bytes = await buildXlsxBytes({ sheets: [mergedSheet] });
  return { bytes, totalRows: mergedSheet.rows.length, sheetCount: 1, mergedFileCount: parsedGroups.length, skippedFiles };
}

async function splitSheetByColumn(req: {
  sheet: ExcelSheetDto;
  colIndex: number;
  sourceBaseName: string;
  selectedGroups?: string[];
  outputMode?: 'multi-file' | 'multi-sheet';
}): Promise<Array<{ name: string; bytes: Uint8Array }>> {
  const selectedSet = req.selectedGroups ? new Set(req.selectedGroups) : null;
  const buckets = new Map<string, string[][]>();
  for (const row of req.sheet.rows) {
    const key = (row[req.colIndex] ?? '').trim() || '未分类';
    if (selectedSet && !selectedSet.has(key)) continue;
    const list = buckets.get(key) ?? [];
    list.push(row);
    buckets.set(key, list);
  }
  if (buckets.size === 0) return [];
  if (req.outputMode === 'multi-sheet') {
    const sheetsToWrite: ExcelSheetDto[] = Array.from(buckets.entries()).map(([groupKey, rows]) => ({
      name: groupKey,
      headers: req.sheet.headers,
      rows,
    }));
    const trimmedBase = req.sourceBaseName.trim();
    const safeBase = trimmedBase ? sanitizeFileName(trimmedBase, '拆分结果') : '拆分结果';
    return [{ name: `${safeBase}_按列拆分多Sheet.xlsx`, bytes: await buildXlsxBytes({ sheets: sheetsToWrite }) }];
  }
  const trimmedBase = req.sourceBaseName.trim();
  const safeBase = trimmedBase ? sanitizeFileName(trimmedBase, '拆分结果') : '拆分结果';
  const usedNames = new Set<string>();
  const outputs: Array<{ name: string; bytes: Uint8Array }> = [];
  for (const [groupKey, rows] of buckets.entries()) {
    const cleanBase = groupKey.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 40) || '未分类';
    let uniqueName = cleanBase;
    let seq = 2;
    while (usedNames.has(uniqueName.toLowerCase())) {
      uniqueName = `${cleanBase}_${seq}`;
      seq += 1;
    }
    usedNames.add(uniqueName.toLowerCase());
    const bytes = await buildXlsxBytes({ sheets: [{ name: uniqueName, headers: req.sheet.headers, rows }] });
    outputs.push({ name: `${safeBase}_${uniqueName}.xlsx`, bytes });
  }
  return outputs;
}

function cleanAndMaskWorkbook(req: {
  sheets: readonly ExcelSheetDto[];
  activeSheetIdx: number;
  options: ExcelCleanOptionsDto;
  sampleLimit?: number;
}): {
  cleanedSheets: ExcelSheetDto[];
  total: ExcelCleanStatsDto;
  samples: ExcelCleanDiffSampleDto[];
} {
  const activeSheet = req.sheets[req.activeSheetIdx] ?? req.sheets[0];
  const selectedKeyHeader =
    typeof req.options.dedupeColIndex === 'number' && activeSheet
      ? activeSheet.headers[req.options.dedupeColIndex] ?? null
      : null;
  const cleanedSheets: ExcelSheetDto[] = [];
  const total: ExcelCleanStatsDto = {
    removedDuplicates: 0,
    removedEmptyRows: 0,
    removedEmptyCols: 0,
    trimmedCells: 0,
    maskedCells: 0,
  };
  req.sheets.forEach((s, idx) => {
    let sheetOpts = req.options;
    if (selectedKeyHeader !== null && idx !== req.activeSheetIdx) {
      const matchedIdx = s.headers.indexOf(selectedKeyHeader);
      sheetOpts = { ...req.options, dedupeColIndex: matchedIdx >= 0 ? matchedIdx : null };
    }
    const { cleaned, stats } = cleanAndMaskSingleSheet(s, sheetOpts);
    cleanedSheets.push(cleaned);
    total.removedDuplicates += stats.removedDuplicates;
    total.removedEmptyRows += stats.removedEmptyRows;
    total.removedEmptyCols += stats.removedEmptyCols;
    total.trimmedCells += stats.trimmedCells;
    total.maskedCells += stats.maskedCells;
  });
  const samples = activeSheet ? buildCleanDiffSamplesForSheet(activeSheet, req.options, req.sampleLimit ?? 4) : [];
  return { cleanedSheets, total, samples };
}

async function buildInvoiceSummaryXlsx(req: {
  rows: Array<{
    seq: number;
    fileName: string;
    invoiceNo: string;
    invoiceDate: string;
    buyer: string;
    seller: string;
    amount: number;
    note: string;
  }>;
  totalAmount: number;
  rmbUppercase: string;
}): Promise<Uint8Array> {
  const WorkbookCtor = await resolveWorkbookCtor();
  const workbook = new WorkbookCtor();
  const sheet = workbook.addWorksheet('发票报销汇总表');
  sheet.columns = [
    { header: '序号', key: 'seq', width: 8 },
    { header: '来源文件名', key: 'fileName', width: 28 },
    { header: '发票号码', key: 'invoiceNo', width: 24 },
    { header: '开票日期', key: 'invoiceDate', width: 14 },
    { header: '购买方', key: 'buyer', width: 26 },
    { header: '销售方', key: 'seller', width: 26 },
    { header: '价税合计 (元)', key: 'amount', width: 16 },
    { header: '备注', key: 'note', width: 32 },
  ];
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
  header.alignment = { vertical: 'middle', horizontal: 'center' };
  header.height = 24;

  req.rows.forEach((rec, index) => {
    const row = sheet.addRow(rec);
    row.getCell('amount').numFmt = '¥#,##0.00';
    if (index % 2 === 1) row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
  });
  const totalRow = sheet.addRow({
    seq: '合计',
    fileName: `共 ${req.rows.length} 张发票`,
    invoiceNo: '',
    invoiceDate: '',
    buyer: '',
    seller: '',
    amount: req.totalAmount,
    note: `人民币大写：${req.rmbUppercase}`,
  });
  totalRow.font = { bold: true, size: 11 };
  totalRow.getCell('amount').numFmt = '¥#,##0.00';
  totalRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
  return writeWorkbookToBytes(workbook);
}

export const EXCEL_WORKER_HANDLERS = {
  parseSpreadsheet,
  buildXlsxBytes,
  exportSheetFormat,
  precheckMergeHeaders,
  mergeSpreadsheets,
  splitSheetByColumn,
  cleanAndMaskWorkbook,
  buildInvoiceSummaryXlsx,
};

export type ExcelWorkerHandlers = typeof EXCEL_WORKER_HANDLERS;
