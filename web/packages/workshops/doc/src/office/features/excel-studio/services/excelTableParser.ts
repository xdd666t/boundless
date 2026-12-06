import { createOfficeFileFromBytes, type OfficeFileItem } from '../../../business';
import { loadExcelWorkerClient } from '../../../shared/office-engines';
import type { ExcelConvertTarget, ParsedTableSheet } from '../types';

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0];

function hasOleMagic(bytes?: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < 4) return false;
  return OLE_MAGIC.every((b, idx) => bytes[idx] === b);
}

export function classifyExcelError(err: unknown, fileName?: string, bytes?: Uint8Array): string {
  const lowerName = (fileName ?? '').toLowerCase();
  if (lowerName.endsWith('.xls') && !lowerName.endsWith('.xlsx')) {
    return '检测到旧版二进制 .xls 格式，本地离线引擎仅支持 .xlsx / .csv / .tsv / .json，请用 Excel / WPS 另存为 .xlsx 后重试';
  }
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (hasOleMagic(bytes) || /encrypted|password|cfb|drm|protected/i.test(raw)) {
    return '该 Excel 工作簿可能已加密打开保护或为旧版二进制格式，请先解除打开密码或另存为标准 .xlsx 后再载入';
  }
  if (lowerName.endsWith('.json') || /json|unexpected token/i.test(raw)) {
    return '无法解析此 JSON 表格文件（格式不合法或内容为空），请确认内容为标准 JSON 数组或对象后重试';
  }
  if (/central directory|zip|corrupt|invalid|unexpected|eof|xml|parse|end of data/i.test(raw)) {
    return '无法解析此表格文件（文件可能已损坏、内容为空或非标准 .xlsx 压缩包），请确认文件完整后重试';
  }
  return '无法解析当前表格文件，请确认文件完整且为有效的 .xlsx / .csv / .tsv / .json 后重试';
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

function normalizeRowsGrid(rawRows: string[][], sheetName: string, headerRowNumber = 1): ParsedTableSheet {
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

export function reSliceSheetWithHeaderRow(sheet: ParsedTableSheet, headerRowNumber: number): ParsedTableSheet {
  const safeRow = Math.min(5, Math.max(1, Math.floor(headerRowNumber || 1)));
  const grid = sheet.rawGrid ?? (sheet.headers.length > 0 ? [sheet.headers, ...sheet.rows] : []);
  return normalizeRowsGrid(grid, sheet.name, safeRow);
}

export async function parseSpreadsheetFile(file: OfficeFileItem): Promise<ParsedTableSheet[]> {
  try {
    if (
      file.extension === 'xlsx' &&
      (file.bytes.byteLength < 4 || file.bytes[0] !== 0x50 || file.bytes[1] !== 0x4b)
    ) {
      throw new Error('invalid zip central directory for xlsx');
    }
    const { excelWorkerClient } = await loadExcelWorkerClient();
    return await excelWorkerClient.call('parseSpreadsheet', {
      bytes: file.bytes,
      extension: file.extension,
      fileName: file.name,
    });
  } catch (err) {
    throw new Error(classifyExcelError(err, file.name, file.bytes));
  }
}

export function sanitizeExcelSheetName(raw: string, used: Set<string>): string {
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

export async function buildXlsxFromSheets(
  sheets: readonly ParsedTableSheet[],
  fileName: string
): Promise<OfficeFileItem> {
  const { excelWorkerClient } = await loadExcelWorkerClient();
  const bytes = await excelWorkerClient.call('buildXlsxBytes', { sheets });
  return createOfficeFileFromBytes({ name: fileName, bytes, sourceLabel: 'Excel 工坊' });
}

export async function exportSheetFormatAsync(params: {
  sheet: ParsedTableSheet;
  target: ExcelConvertTarget | 'tsv';
  includeUtf8Bom?: boolean;
  signal?: AbortSignal;
}): Promise<{ bytes: Uint8Array; text: string }> {
  const { excelWorkerClient } = await loadExcelWorkerClient();
  return excelWorkerClient.call(
    'exportSheetFormat',
    {
      sheet: params.sheet,
      target: params.target,
      includeUtf8Bom: params.includeUtf8Bom,
    },
    { signal: params.signal }
  );
}

export async function sheetToCsvBytes(sheet: ParsedTableSheet, includeUtf8Bom: boolean): Promise<Uint8Array> {
  const res = await exportSheetFormatAsync({ sheet, target: 'csv', includeUtf8Bom });
  return res.bytes;
}

export function sheetToJsonText(sheet: ParsedTableSheet): string {
  const list = sheet.rows.map((row) => {
    const obj: Record<string, string> = {};
    sheet.headers.forEach((h, i) => { obj[h] = row[i] ?? ''; });
    return obj;
  });
  return JSON.stringify(list, null, 2);
}

export function sheetToMarkdownTable(sheet: ParsedTableSheet): string {
  if (sheet.headers.length === 0) return '';
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const head = `| ${sheet.headers.map(esc).join(' | ')} |`;
  const sep = `| ${sheet.headers.map(() => '---').join(' | ')} |`;
  const body = sheet.rows.map((r) => `| ${sheet.headers.map((_, i) => esc(r[i] ?? '')).join(' | ')} |`);
  return [head, sep, ...body].join('\n');
}

export function sheetToTsvText(sheet: ParsedTableSheet): string {
  if (sheet.headers.length === 0) return '';
  const escCell = (val: string) => (/[\t\r\n"]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val);
  const allRows = [sheet.headers, ...sheet.rows];
  return allRows
    .map((row) => sheet.headers.map((_, i) => escCell(row[i] ?? '')).join('\t'))
    .join('\n');
}
