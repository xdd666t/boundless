import type { OfficeFileItem } from '../../../business';
import {
  loadMammothEngine,
  loadPdfJsEngine,
  loadPdfRenderWorkerClient,
} from '../../../shared/office-engines';

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0];

function hasOleMagic(bytes?: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < 4) return false;
  return OLE_MAGIC.every((b, idx) => bytes[idx] === b);
}

export function classifyDocDiffError(err: unknown, fileName: string, bytes?: Uint8Array): string {
  const lower = fileName.toLowerCase();
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (lower.endsWith('.pdf')) {
    if (/password|encrypt/i.test(raw)) {
      return `「${fileName}」已加密保护，请先前往「PDF 安全锁」解密后再载入比对`;
    }
    return `无法解析 PDF 文档「${fileName}」（文件可能已损坏或结构不完整），请确认文件正常后重试`;
  }
  if (lower.endsWith('.doc') && !lower.endsWith('.docx')) {
    return `「${fileName}」为旧版 .doc 格式，请先另存为标准 .docx 后再比对`;
  }
  if (hasOleMagic(bytes) || /password|encrypt|cfb|drm/i.test(raw)) {
    return `「${fileName}」可能已加密保护，请解除打开密码后重新载入`;
  }
  if (/central directory|zip|corrupt|invalid|unexpected|eof|xml|parse/i.test(raw)) {
    return `无法解析文档「${fileName}」（文件可能已损坏或非标准压缩包），请确认文件完整后重试`;
  }
  return `无法读取文档「${fileName}」，请确认格式受支持且文件未损坏`;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function stripInlineTags(fragment: string): string {
  return decodeHtmlEntities(fragment.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ''))
    .replace(/[ \t\r\n]+/g, ' ')
    .trim();
}

function convertHtmlTableToLines(tableHtml: string): string {
  const rowMatches = tableHtml.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
  const lines: string[] = [];
  for (const rowHtml of rowMatches) {
    const cellMatches = rowHtml.match(/<t[hd]\b[^>]*>[\s\S]*?<\/t[hd]>/gi) ?? [];
    if (cellMatches.length === 0) continue;
    const cells = cellMatches.map((cell) => stripInlineTags(cell));
    if (cells.some((c) => c.length > 0)) {
      lines.push(cells.join(' | '));
    }
  }
  return lines.length > 0 ? `\n${lines.join('\n')}\n` : '\n';
}

export function htmlToComparablePlainText(html: string): string {
  const withTables = html.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (m) => convertHtmlTableToLines(m));
  const withBlocks = withTables
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|section|article|tr)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '');

  const decoded = decodeHtmlEntities(withBlocks).replace(/\r\n/g, '\n');
  return decoded
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatSortedPdfLines(items: readonly { text: string; x: number; y: number; height: number }[]): string {
  const sorted = [...items].sort((a, b) => (Math.abs(b.y - a.y) > 4 ? b.y - a.y : a.x - b.x));
  const lines: string[] = [];
  let lastY: number | null = null;
  for (const it of sorted) {
    if (lastY !== null && Math.abs(lastY - it.y) > Math.max(4, it.height * 0.6)) lines.push('\n');
    lines.push(it.text);
    lastY = it.y;
  }
  return lines.join('').trim();
}

async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    const res = await pdfRenderWorkerClient.call('extractPdfTextPages', { bytes, cMapConfig });
    return res.pages
      .map((p) => formatSortedPdfLines(p.items))
      .filter(Boolean)
      .join('\n\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  const { openPdfJsDocument, extractPdfPageTextItems } = await loadPdfJsEngine();
  const doc = await openPdfJsDocument(bytes);
  const pageTexts: string[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const items = await extractPdfPageTextItems(page);
      page.cleanup();
      pageTexts.push(formatSortedPdfLines(items));
    }
    return pageTexts.filter(Boolean).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  } finally {
    await doc.destroy();
  }
}

export async function extractComparableText(file: OfficeFileItem): Promise<string> {
  try {
    if (file.extension === 'docx') {
      const { convertDocxToHtml, extractDocxRawText } = await loadMammothEngine();
      const html = await convertDocxToHtml(file.bytes);
      const structured = htmlToComparablePlainText(html);
      if (structured) return structured;
      return (await extractDocxRawText(file.bytes)).replace(/\n{3,}/g, '\n\n').trim();
    }
    if (file.extension === 'pdf') {
      return await extractPdfText(file.bytes);
    }
    const utf8 = new TextDecoder('utf-8').decode(file.bytes);
    if (utf8.includes('\uFFFD')) {
      try {
        return new TextDecoder('gb18030').decode(file.bytes).replace(/^\uFEFF/, '').trim();
      } catch {
        return utf8.replace(/^\uFEFF/, '').trim();
      }
    }
    return utf8.replace(/^\uFEFF/, '').trim();
  } catch (err) {
    throw new Error(classifyDocDiffError(err, file.name, file.bytes));
  }
}
