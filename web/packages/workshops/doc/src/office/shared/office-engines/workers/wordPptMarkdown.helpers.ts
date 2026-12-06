import * as docx from 'docx';
import { marked, type Tokens } from 'marked';

export type DocxStylePresetDto = 'modern' | 'official' | 'academic';

interface PresetStyleSpec {
  bodyFont: string;
  headingColor: string;
  h1Color: string;
  h1Center: boolean;
  h1BottomRuleColor?: string;
  bodySizeHalfPt: number;
  lineSpacing: number;
  firstLineIndentTwips: number;
  tableStyle: DocxStylePresetDto;
}

const PRESET_SPECS: Record<DocxStylePresetDto, PresetStyleSpec> = {
  modern: {
    bodyFont: 'Microsoft YaHei',
    headingColor: '1D4ED8',
    h1Color: '0F172A',
    h1Center: false,
    bodySizeHalfPt: 22,
    lineSpacing: 320,
    firstLineIndentTwips: 0,
    tableStyle: 'modern',
  },
  official: {
    bodyFont: 'FangSong',
    headingColor: '1F2937',
    h1Color: 'B91C1C',
    h1Center: true,
    h1BottomRuleColor: 'B91C1C',
    bodySizeHalfPt: 28,
    lineSpacing: 400,
    firstLineIndentTwips: 640,
    tableStyle: 'official',
  },
  academic: {
    bodyFont: 'SimSun',
    headingColor: '1E293B',
    h1Color: '0F172A',
    h1Center: true,
    bodySizeHalfPt: 21,
    lineSpacing: 300,
    firstLineIndentTwips: 440,
    tableStyle: 'academic',
  },
};

type InlineRun = docx.TextRun | docx.ImageRun | docx.ExternalHyperlink;
export type DocxBlock = docx.Paragraph | docx.Table;

const INLINE_PATTERN =
  /(!\[[^\]]*\]\([^)]+\)|\[[^\]]+\]\([^)]+\)|\*\*\*[^*]+\*\*\*|___[^_]+___|~~[^~]+~~|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|`[^`]+`)/g;
const SAFE_LINK_RE = /^(?:https?:\/\/|mailto:)/i;
const DEPTH_BULLETS = ['• ', '◦ ', '▪ '] as const;
const DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|gif|bmp);base64,([A-Za-z0-9+/=\s]+)$/i;

function sanitizePlainText(text: string): string {
  return text.replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/gi, '[图片]');
}

function readImageDimensions(bytes: Uint8Array, type: 'png' | 'jpg' | 'gif' | 'bmp'): { width: number; height: number } {
  if (type === 'png' && bytes.length >= 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: Math.max(1, view.getUint32(16, false)), height: Math.max(1, view.getUint32(20, false)) };
  }
  if (type === 'gif' && bytes.length >= 10) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: Math.max(1, view.getUint16(6, true)), height: Math.max(1, view.getUint16(8, true)) };
  }
  if (type === 'jpg' && bytes.length >= 4) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) break;
      const marker = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)) {
        const h = (bytes[i + 5] << 8) | bytes[i + 6];
        const w = (bytes[i + 7] << 8) | bytes[i + 8];
        if (w > 0 && h > 0) return { width: w, height: h };
      }
      if (len < 2) break;
      i += 2 + len;
    }
  }
  return { width: 480, height: 320 };
}

function decodeMarkdownDataUrlImage(src: string): {
  bytes: Uint8Array;
  type: 'png' | 'jpg' | 'gif' | 'bmp';
  width: number;
  height: number;
} | null {
  const m = src.trim().match(DATA_IMAGE_RE);
  if (!m) return null;
  try {
    const rawType = m[1].toLowerCase();
    const type: 'png' | 'jpg' | 'gif' | 'bmp' = rawType === 'jpeg' ? 'jpg' : (rawType as 'png' | 'jpg' | 'gif' | 'bmp');
    const clean = m[2].replace(/\s+/g, '');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const dims = readImageDimensions(bytes, type);
    const scale = dims.width > 540 ? 540 / dims.width : 1;
    return {
      bytes,
      type,
      width: Math.max(16, Math.round(dims.width * scale)),
      height: Math.max(16, Math.round(dims.height * scale)),
    };
  } catch {
    return null;
  }
}

function buildMatchedInlineRun(token: string, spec: PresetStyleSpec): InlineRun {
  if (token.startsWith('![')) {
    const imgMatch = token.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    const decoded = imgMatch ? decodeMarkdownDataUrlImage(imgMatch[2]) : null;
    if (decoded) {
      return new docx.ImageRun({
        data: decoded.bytes,
        transformation: { width: decoded.width, height: decoded.height },
        type: decoded.type,
      });
    }
    return new docx.TextRun({
      text: `[图片: ${imgMatch?.[1]?.trim() || '内嵌图片'}]`,
      italics: true,
      font: spec.bodyFont,
      size: spec.bodySizeHalfPt,
      color: '64748B',
    });
  }
  if (token.startsWith('[')) {
    const m = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    const label = sanitizePlainText(m?.[1] ?? token);
    const href = (m?.[2] ?? '').trim();
    if (SAFE_LINK_RE.test(href)) {
      return new docx.ExternalHyperlink({
        link: href,
        children: [
          new docx.TextRun({
            text: label,
            color: '2563EB',
            underline: { type: docx.UnderlineType.SINGLE },
            font: spec.bodyFont,
            size: spec.bodySizeHalfPt,
          }),
        ],
      });
    }
    return new docx.TextRun({ text: label, font: spec.bodyFont, size: spec.bodySizeHalfPt });
  }
  if (token.startsWith('***') || token.startsWith('___')) {
    return new docx.TextRun({ text: sanitizePlainText(token.slice(3, -3)), bold: true, italics: true, font: spec.bodyFont, size: spec.bodySizeHalfPt });
  }
  if (token.startsWith('~~')) {
    return new docx.TextRun({ text: sanitizePlainText(token.slice(2, -2)), strike: true, font: spec.bodyFont, size: spec.bodySizeHalfPt });
  }
  if (token.startsWith('**') || token.startsWith('__')) {
    return new docx.TextRun({ text: sanitizePlainText(token.slice(2, -2)), bold: true, font: spec.bodyFont, size: spec.bodySizeHalfPt });
  }
  if (token.startsWith('*')) {
    return new docx.TextRun({ text: sanitizePlainText(token.slice(1, -1)), italics: true, font: spec.bodyFont, size: spec.bodySizeHalfPt });
  }
  return new docx.TextRun({ text: sanitizePlainText(token.slice(1, -1)), font: 'Consolas', size: Math.max(18, spec.bodySizeHalfPt - 2), color: 'B91C1C' });
}

function buildInlineRuns(rawText: string, spec: PresetStyleSpec): InlineRun[] {
  const runs: InlineRun[] = [];
  const pattern = new RegExp(INLINE_PATTERN.source, 'g');
  let lastIdx = 0;
  let match = pattern.exec(rawText);
  while (match) {
    if (match.index > lastIdx) {
      runs.push(new docx.TextRun({ text: sanitizePlainText(rawText.slice(lastIdx, match.index)), font: spec.bodyFont, size: spec.bodySizeHalfPt }));
    }
    runs.push(buildMatchedInlineRun(match[0], spec));
    lastIdx = match.index + match[0].length;
    match = pattern.exec(rawText);
  }
  if (lastIdx < rawText.length) {
    runs.push(new docx.TextRun({ text: sanitizePlainText(rawText.slice(lastIdx)), font: spec.bodyFont, size: spec.bodySizeHalfPt }));
  }
  return runs.length > 0 ? runs : [new docx.TextRun({ text: sanitizePlainText(rawText), font: spec.bodyFont, size: spec.bodySizeHalfPt })];
}

function buildTableBlock(token: Tokens.Table, spec: PresetStyleSpec): docx.Table {
  if (spec.tableStyle === 'academic') {
    const none = { style: docx.BorderStyle.NONE, size: 0, color: 'auto' };
    const thick = { style: docx.BorderStyle.SINGLE, size: 12, color: '0F172A' };
    const thin = { style: docx.BorderStyle.SINGLE, size: 6, color: '0F172A' };
    const headerCells = token.header.map(
      (cell) =>
        new docx.TableCell({
          borders: { top: none, bottom: thin, left: none, right: none },
          children: [new docx.Paragraph({ spacing: { before: 60, after: 60 }, children: [new docx.TextRun({ text: sanitizePlainText(cell.text), bold: true, font: spec.bodyFont, size: spec.bodySizeHalfPt })] })],
        })
    );
    const bodyRows = token.rows.map(
      (row) =>
        new docx.TableRow({
          children: row.map(
            (cell) =>
              new docx.TableCell({
                borders: { top: none, bottom: none, left: none, right: none },
                children: [new docx.Paragraph({ spacing: { before: 40, after: 40 }, children: buildInlineRuns(cell.text, spec) })],
              })
          ),
        })
    );
    return new docx.Table({
      width: { size: 100, type: docx.WidthType.PERCENTAGE },
      borders: { top: thick, bottom: thick, left: none, right: none, insideHorizontal: none, insideVertical: none },
      rows: [new docx.TableRow({ tableHeader: true, children: headerCells }), ...bodyRows],
    });
  }
  const isOfficial = spec.tableStyle === 'official';
  const headerFill = isOfficial ? 'F1F5F9' : 'EFF6FF';
  const borderColor = isOfficial ? '1F2937' : 'CBD5E1';
  const line = { style: docx.BorderStyle.SINGLE, size: 4, color: borderColor };
  const headerCells = token.header.map(
    (cell) =>
      new docx.TableCell({
        shading: { type: docx.ShadingType.CLEAR, fill: headerFill, color: 'auto' },
        children: [new docx.Paragraph({ spacing: { before: 60, after: 60 }, children: [new docx.TextRun({ text: sanitizePlainText(cell.text), bold: true, font: spec.bodyFont, size: spec.bodySizeHalfPt })] })],
      })
  );
  const bodyRows = token.rows.map(
    (row) =>
      new docx.TableRow({
        children: row.map((cell) => new docx.TableCell({ children: [new docx.Paragraph({ spacing: { before: 40, after: 40 }, children: buildInlineRuns(cell.text, spec) })] })),
      })
  );
  return new docx.Table({
    width: { size: 100, type: docx.WidthType.PERCENTAGE },
    borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line },
    rows: [new docx.TableRow({ tableHeader: true, children: headerCells }), ...bodyRows],
  });
}

function appendListToken(listTok: Tokens.List, spec: PresetStyleSpec, children: DocxBlock[], depth: number): void {
  const startNum = typeof listTok.start === 'number' ? listTok.start : 1;
  listTok.items.forEach((item, idx) => {
    const subTokens = item.tokens ?? [];
    const textParts = subTokens
      .filter((t) => t.type !== 'list' && t.type !== 'space')
      .map((t) => String((t as { text?: string }).text ?? '').trim())
      .filter(Boolean);
    let text = textParts.length > 0 ? textParts.join(' ') : (String(item.text ?? '').split(/\r?\n/)[0]?.trim() ?? '');
    let prefix = listTok.ordered ? `${startNum + idx}. ` : DEPTH_BULLETS[Math.min(2, depth)];
    if (item.task) prefix = item.checked ? '☑ ' : '☐ ';
    else if (/^\[([ xX])\]\s+/.test(text)) {
      const m = text.match(/^\[([ xX])\]\s+(.*)$/);
      if (m) {
        prefix = m[1].toLowerCase() === 'x' ? '☑ ' : '☐ ';
        text = m[2];
      }
    }
    children.push(new docx.Paragraph({ indent: { left: 420 + depth * 360 }, spacing: { after: 80, line: spec.lineSpacing }, children: buildInlineRuns(`${prefix}${text}`, spec) }));
    for (const sub of subTokens) {
      if (sub.type === 'list') appendListToken(sub as Tokens.List, spec, children, Math.min(2, depth + 1));
    }
  });
}

export function buildMarkdownDocxChildren(markdown: string, preset: DocxStylePresetDto): DocxBlock[] {
  const tokens = marked.lexer(markdown, { gfm: true });
  const spec = PRESET_SPECS[preset];
  const children: DocxBlock[] = [];
  const headingLevels = [docx.HeadingLevel.HEADING_1, docx.HeadingLevel.HEADING_2, docx.HeadingLevel.HEADING_3, docx.HeadingLevel.HEADING_4];

  for (const token of tokens) {
    if (token.type === 'heading') {
      const h = token as Tokens.Heading;
      const isH1 = h.depth === 1;
      children.push(
        new docx.Paragraph({
          heading: headingLevels[Math.min(3, Math.max(0, h.depth - 1))],
          alignment: isH1 && spec.h1Center ? docx.AlignmentType.CENTER : docx.AlignmentType.LEFT,
          border: isH1 && spec.h1BottomRuleColor ? { bottom: { style: docx.BorderStyle.SINGLE, size: 12, color: spec.h1BottomRuleColor, space: 6 } } : undefined,
          spacing: { before: isH1 ? 260 : 180, after: 140 },
          children: [new docx.TextRun({ text: sanitizePlainText(h.text), bold: true, font: spec.bodyFont, color: isH1 ? spec.h1Color : spec.headingColor, size: Math.max(spec.bodySizeHalfPt + 2, 34 - h.depth * 3) })],
        })
      );
    } else if (token.type === 'hr') {
      children.push(new docx.Paragraph({ border: { bottom: { style: docx.BorderStyle.SINGLE, size: 6, color: spec.h1BottomRuleColor ?? 'CBD5E1', space: 1 } }, spacing: { before: 120, after: 140 }, children: [] }));
    } else if (token.type === 'paragraph') {
      children.push(new docx.Paragraph({ indent: spec.firstLineIndentTwips > 0 ? { firstLine: spec.firstLineIndentTwips } : undefined, spacing: { after: 140, line: spec.lineSpacing }, children: buildInlineRuns(String((token as Tokens.Paragraph).text ?? ''), spec) }));
    } else if (token.type === 'list') {
      appendListToken(token as Tokens.List, spec, children, 0);
    } else if (token.type === 'blockquote') {
      children.push(new docx.Paragraph({ indent: { left: 480 }, border: { left: { style: docx.BorderStyle.SINGLE, size: 12, color: '3B82F6', space: 8 } }, shading: { type: docx.ShadingType.CLEAR, fill: 'F8FAFC', color: 'auto' }, spacing: { before: 100, after: 120, line: spec.lineSpacing }, children: buildInlineRuns(String((token as Tokens.Blockquote).text ?? '').trim(), spec) }));
    } else if (token.type === 'code') {
      for (const line of String((token as Tokens.Code).text ?? '').split(/\r?\n/)) {
        children.push(new docx.Paragraph({ shading: { type: docx.ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' }, indent: { left: 240, right: 240 }, spacing: { after: 40 }, children: [new docx.TextRun({ text: line || ' ', font: 'Consolas', size: 19, color: '0F172A' })] }));
      }
    } else if (token.type === 'table') {
      children.push(buildTableBlock(token as Tokens.Table, spec));
    }
  }
  if (children.length === 0) {
    children.push(new docx.Paragraph({ children: buildInlineRuns(markdown.trim() || ' ', spec) }));
  }
  return children;
}
