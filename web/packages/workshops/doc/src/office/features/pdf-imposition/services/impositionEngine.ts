import { createOfficeFileFromBytes, type OfficeFileItem } from '../../../business';
import {
  loadExcelWorkerClient,
  loadPdfJsEngine,
  loadPdfLibWorkerClient,
  loadPdfRenderWorkerClient,
} from '../../../shared/office-engines';
import { stripFileExtension } from '../../../shared/utils';
import type { ImpositionOptions, InvoiceRecord, SkippedImpositionFile } from '../types';
import { computeGridSlotsAndCutLines, getImpositionSheetSpec } from './impositionGeometry';
import {
  classifyImpositionPdfError,
  findDuplicateInvoiceNumbers,
  formatRmbUppercase,
} from './invoiceFinancialUtils';
import { parseInvoiceMetadataFromText, sumInvoiceAmounts } from './invoiceParser';

function joinTextItemsPreservingLines(items: readonly { text: string; x: number; y: number }[]): string {
  if (items.length === 0) return '';
  const sorted = [...items].sort((a, b) => (Math.abs(b.y - a.y) > 4 ? b.y - a.y : a.x - b.x));
  const lines: string[] = [];
  let currentY = sorted[0].y;
  let currentLine: string[] = [];
  for (const item of sorted) {
    if (Math.abs(item.y - currentY) > 4 && currentLine.length > 0) {
      lines.push(currentLine.join(' '));
      currentLine = [];
      currentY = item.y;
    }
    currentLine.push(item.text);
  }
  if (currentLine.length > 0) lines.push(currentLine.join(' '));
  return lines.join('\n');
}

export async function extractInvoiceFromPdf(file: OfficeFileItem): Promise<InvoiceRecord> {
  try {
    const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
      await loadPdfRenderWorkerClient();
    if (canUseOffscreenRenderWorker()) {
      const cMapConfig = await resolveWorkerCMapConfig();
      const res = await pdfRenderWorkerClient.call('extractPdfTextPages', {
        bytes: file.bytes,
        pageNumbers: [1],
        cMapConfig,
      });
      const items = res.pages[0]?.items ?? [];
      const meta = parseInvoiceMetadataFromText(joinTextItemsPreservingLines(items), file.name);
      return { fileId: file.id, pageCount: res.totalPages, parseStatus: 'ok', ...meta };
    }
    const { openPdfJsDocument, extractPdfPageTextItems } = await loadPdfJsEngine();
    const doc = await openPdfJsDocument(file.bytes);
    try {
      const page = await doc.getPage(1);
      const items = await extractPdfPageTextItems(page);
      page.cleanup();
      const meta = parseInvoiceMetadataFromText(joinTextItemsPreservingLines(items), file.name);
      return { fileId: file.id, pageCount: doc.numPages, parseStatus: 'ok', ...meta };
    } finally {
      await doc.destroy();
    }
  } catch (err) {
    const classified = classifyImpositionPdfError(err);
    return {
      fileId: file.id,
      fileName: file.name,
      pageCount: 0,
      parseStatus: classified.status,
      parseError: classified.message,
      invoiceNo: '',
      invoiceDate: '',
      amount: 0,
      buyer: '',
      seller: '',
    };
  }
}

export async function buildImposedPdf(
  files: readonly OfficeFileItem[],
  options: ImpositionOptions
): Promise<{
  file: OfficeFileItem;
  sheetCount: number;
  totalInputPages: number;
  skippedFiles: SkippedImpositionFile[];
}> {
  if (files.length === 0) throw new Error('请先添加至少一份 PDF 发票或文档');
  const spec = getImpositionSheetSpec(options.layout);
  const { slots, cutLines } = computeGridSlotsAndCutLines(spec, options.marginPt, options.gapPt);
  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();

  const res = await pdfLibWorkerClient.call('buildImposedPdf', {
    files: files.map((f) => ({ fileName: f.name, stem: stripFileExtension(f.name), bytes: f.bytes })),
    sheetWidth: spec.sheetWidth,
    sheetHeight: spec.sheetHeight,
    perSheet: spec.perSheet,
    slots,
    cutLines,
    drawCutLines: options.drawCutLines,
    autoRotate: options.autoRotate,
    printFileNameLabel: options.printFileNameLabel,
  });

  let encryptedCount = 0;
  const skippedFiles: SkippedImpositionFile[] = res.skippedFiles.map((s) => {
    const classified = classifyImpositionPdfError(new Error(s.rawError));
    if (classified.status === 'encrypted') encryptedCount += 1;
    return { fileName: s.fileName, reason: classified.message };
  });

  if (res.totalInputPages === 0) {
    throw new Error(
      encryptedCount === files.length
        ? '所选 PDF 均已加密保护，请先前往「PDF 安全锁」解密后再拼版'
        : '没有可拼版的有效 PDF 文件，请检查并移除损坏或加密文档'
    );
  }

  const tag = options.layout === '4up-landscape' ? '4合1' : '2合1';
  const file = createOfficeFileFromBytes({
    name: `发票拼版_${tag}_${res.sheetCount}页A4.pdf`,
    bytes: res.bytes,
    sourceLabel: '发票拼版',
  });
  return { file, sheetCount: res.sheetCount, totalInputPages: res.totalInputPages, skippedFiles };
}

function resolveRowNote(rec: InvoiceRecord, duplicateNos: ReadonlySet<string>): string {
  const tags: string[] = [];
  if (rec.parseStatus === 'corrupted') tags.push('文件已损坏');
  if (rec.parseStatus === 'encrypted') tags.push('加密文件');
  if (rec.invoiceNo.trim() && duplicateNos.has(rec.invoiceNo.trim())) tags.push('重复票号');
  if (rec.pageCount > 1) tags.push(`${rec.pageCount}页文档`);
  return tags.join(' / ');
}

export async function exportInvoiceSummaryXlsx(records: readonly InvoiceRecord[]): Promise<OfficeFileItem> {
  const { duplicateNos } = findDuplicateInvoiceNumbers(records);
  const totalAmount = sumInvoiceAmounts(records);
  const rows = records.map((rec, index) => ({
    seq: index + 1,
    fileName: rec.fileName,
    invoiceNo: rec.invoiceNo || '-',
    invoiceDate: rec.invoiceDate || '-',
    buyer: rec.buyer || '-',
    seller: rec.seller || '-',
    amount: rec.amount,
    note: resolveRowNote(rec, duplicateNos),
  }));
  const { excelWorkerClient } = await loadExcelWorkerClient();
  const bytes = await excelWorkerClient.call('buildInvoiceSummaryXlsx', {
    rows,
    totalAmount,
    rmbUppercase: formatRmbUppercase(totalAmount),
  });
  return createOfficeFileFromBytes({
    name: `发票报销汇总表_${records.length}张.xlsx`,
    bytes,
    sourceLabel: '发票拼版',
  });
}
