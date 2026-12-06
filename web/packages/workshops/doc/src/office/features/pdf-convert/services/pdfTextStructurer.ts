import type { PositionedPdfTextItem } from '../../../shared/office-engines/pdfjs';
import type {
  PageStructuredContent,
  PdfConvertLoadError,
  ScanDetectionSummary,
  StructuredBlock,
} from '../types';

interface VisualLine {
  y: number;
  fontSize: number;
  text: string;
}

function shouldInsertSpace(prev: string, next: string, gapPt: number, fontSize: number): boolean {
  if (!prev || !next) return false;
  if (/\s$/.test(prev) || /^\s/.test(next)) return false;
  const isCjk = /[\u4e00-\u9fff]$/.test(prev) && /^[\u4e00-\u9fff]/.test(next);
  if (isCjk) return gapPt > fontSize * 0.65;
  return gapPt > fontSize * 0.22;
}

function joinLineRuns(runs: PositionedPdfTextItem[]): string {
  const sorted = [...runs].sort((a, b) => a.x - b.x);
  let out = '';
  let prevEndX = 0;
  let prevHeight = 12;
  for (const run of sorted) {
    const clean = run.text;
    if (!clean) continue;
    const gap = run.x - prevEndX;
    if (out && shouldInsertSpace(out, clean, gap, Math.max(8, prevHeight))) out += ' ';
    out += clean;
    prevEndX = run.x + run.width;
    prevHeight = run.height || prevHeight;
  }
  return out.replace(/[ \t]+/g, ' ').trim();
}

function groupIntoVisualLines(items: readonly PositionedPdfTextItem[]): VisualLine[] {
  const valid = items.filter((i) => i.text.trim().length > 0);
  if (valid.length === 0) return [];
  const sorted = [...valid].sort((a, b) => b.y - a.y || a.x - b.x);

  const buckets: Array<{ y: number; runs: PositionedPdfTextItem[] }> = [];
  for (const item of sorted) {
    const tol = Math.max(3, (item.height || 12) * 0.48);
    const existing = buckets.find((b) => Math.abs(b.y - item.y) <= tol);
    if (existing) existing.runs.push(item);
    else buckets.push({ y: item.y, runs: [item] });
  }

  return buckets
    .sort((a, b) => b.y - a.y)
    .map((bucket) => {
      const avgFont =
        bucket.runs.reduce((sum, r) => sum + (r.height || 12), 0) / bucket.runs.length;
      return { y: bucket.y, fontSize: avgFont, text: joinLineRuns(bucket.runs) };
    })
    .filter((line) => line.text.length > 0);
}

function computeMedianFontSize(lines: readonly VisualLine[]): number {
  const sizes = lines.map((l) => l.fontSize).sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)] || 12;
}

export function clusterPageTextItems(
  items: readonly PositionedPdfTextItem[]
): StructuredBlock[] {
  const lines = groupIntoVisualLines(items);
  if (lines.length === 0) return [];
  const median = computeMedianFontSize(lines);
  const blocks: StructuredBlock[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const ratio = line.fontSize / Math.max(6, median);
    const isShortHeading = line.text.length <= 64;
    if (ratio >= 1.45 && isShortHeading) {
      blocks.push({ kind: 'heading1', text: line.text });
      continue;
    }
    if (ratio >= 1.2 && isShortHeading) {
      blocks.push({ kind: 'heading2', text: line.text });
      continue;
    }

    const prevLine = i > 0 ? lines[i - 1] : null;
    const prevBlock = blocks[blocks.length - 1];
    const gapY = prevLine ? Math.abs(prevLine.y - line.y) : Infinity;
    const canMerge =
      prevBlock?.kind === 'paragraph' &&
      gapY <= median * 1.9 &&
      !/[。！？.!?：:]$/.test(prevBlock.text);

    if (canMerge) {
      const joiner = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]$/.test(prevBlock.text) ? '' : ' ';
      prevBlock.text = `${prevBlock.text}${joiner}${line.text}`;
    } else {
      blocks.push({ kind: 'paragraph', text: line.text });
    }
  }
  return blocks;
}

export function buildMarkdownFromPages(
  pages: readonly PageStructuredContent[],
  includePageHeadings: boolean
): string {
  const chunks: string[] = [];
  for (const page of pages) {
    const lines: string[] = [];
    if (includePageHeadings) lines.push(`## 第 ${page.pageNum} 页`);
    for (const block of page.blocks) {
      if (block.kind === 'heading1') {
        lines.push(includePageHeadings ? `### ${block.text}` : `# ${block.text}`);
      } else if (block.kind === 'heading2') {
        lines.push(includePageHeadings ? `#### ${block.text}` : `## ${block.text}`);
      } else {
        lines.push(block.text);
      }
    }
    if (lines.length > 0) chunks.push(lines.join('\n\n'));
  }
  return chunks.join('\n\n---\n\n');
}

export function buildPlainTextFromPages(
  pages: readonly PageStructuredContent[],
  includePageHeadings: boolean
): string {
  return pages
    .map((page) => {
      const body = page.blocks.map((b) => b.text).join('\n\n');
      return includePageHeadings ? `=== 第 ${page.pageNum} 页 ===\n${body}` : body;
    })
    .filter((s) => s.trim().length > 0)
    .join('\n\n');
}

export function detectScannedPages(
  pages: readonly PageStructuredContent[]
): ScanDetectionSummary {
  const totalPages = pages.length;
  const emptyTextPages = pages.filter((p) => p.plainText.trim().length === 0).length;
  const effectiveTextPages = totalPages - emptyTextPages;
  const isLikelyScanned =
    totalPages > 0 && (effectiveTextPages === 0 || emptyTextPages / totalPages >= 0.8);
  return { totalPages, emptyTextPages, effectiveTextPages, isLikelyScanned };
}

export function classifyConvertPdfError(err: unknown): PdfConvertLoadError {
  const errName = (err as { name?: string })?.name ?? '';
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (errName === 'PasswordException' || /password|encrypt|decrypt/i.test(raw)) {
    return {
      code: 'encrypted',
      message: '该 PDF 已加密保护，请先前往「PDF 安全锁」解密后再执行转换。',
    };
  }
  if (
    errName === 'InvalidPDFException' ||
    /invalid|corrupt|header|startxref|eof|structure|parse|unexpected|stream/i.test(raw)
  ) {
    return {
      code: 'corrupted',
      message: 'PDF 文件结构受损或非标准格式，无法解析转换（可尝试前往「PDF 压缩与修复」执行结构修复）。',
    };
  }
  return {
    code: 'unknown',
    message: '无法解析或转换当前 PDF 文档，请确认文件完整有效后重试。',
  };
}
