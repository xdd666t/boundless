import { PDFDocument, type LoadOptions, type SaveOptions } from '@cantoo/pdf-lib';

export interface PdfLibLoadConfig {
  password?: string;
  ignoreEncryption?: boolean;
}

export async function loadPdfDocument(
  bytes: Uint8Array,
  config: PdfLibLoadConfig = {}
): Promise<PDFDocument> {
  const options: LoadOptions = {
    ignoreEncryption: config.ignoreEncryption ?? false,
    ...(config.password ? { password: config.password } : {}),
  };
  try {
    return await PDFDocument.load(bytes, options);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/encrypted|password/i.test(message)) {
      throw new Error('该 PDF 已加密，请先提供正确密码或在「PDF 安全」工坊解密后再操作');
    }
    throw new Error(`无法解析 PDF 文档：${message}`);
  }
}

export async function savePdfDocument(
  doc: PDFDocument,
  options: SaveOptions = {}
): Promise<Uint8Array> {
  return doc.save({
    useObjectStreams: true,
    ...options,
  });
}

export async function createBlankPdf(pageSize: [number, number] = [595.28, 841.89]): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  doc.addPage(pageSize);
  return doc;
}

export async function getPdfPageCount(bytes: Uint8Array, password?: string): Promise<number> {
  const doc = await loadPdfDocument(bytes, { password, ignoreEncryption: !password });
  return doc.getPageCount();
}
