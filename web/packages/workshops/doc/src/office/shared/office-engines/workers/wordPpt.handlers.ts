import * as docx from 'docx';
import mammothBrowser from 'mammoth/mammoth.browser.js';
import PptxGenJS from 'pptxgenjs';
import { stripFileExtension, toArrayBufferCopy } from '../../utils/fileFormat';
import {
  buildMarkdownDocxChildren,
  type DocxBlock,
  type DocxStylePresetDto,
} from './wordPptMarkdown.helpers';

interface MammothBrowserApi {
  convertToHtml: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
  extractRawText: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
}

function resolveMammothApi(): MammothBrowserApi {
  const mod = mammothBrowser as unknown as Partial<MammothBrowserApi> & { default?: MammothBrowserApi };
  return typeof mod.convertToHtml === 'function' ? (mod as MammothBrowserApi) : mod.default!;
}

function resolvePptxCtor(): typeof PptxGenJS {
  const mod = PptxGenJS as unknown as { default?: typeof PptxGenJS };
  return mod.default ?? PptxGenJS;
}

function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  const chunks: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return `data:${mime};base64,${btoa(chunks.join(''))}`;
}

function isLightHex(bgHex: string): boolean {
  const hex = bgHex.replace(/^#/, '');
  if (hex.length !== 6) return false;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 >= 160;
}

async function convertDocxWithMammoth(req: {
  bytes: Uint8Array;
  needHtml: boolean;
  needText: boolean;
}): Promise<{ html: string; text: string }> {
  const api = resolveMammothApi();
  const [htmlRes, textRes] = await Promise.all([
    req.needHtml ? api.convertToHtml({ arrayBuffer: toArrayBufferCopy(req.bytes) }) : Promise.resolve({ value: '' }),
    req.needText ? api.extractRawText({ arrayBuffer: toArrayBufferCopy(req.bytes) }) : Promise.resolve({ value: '' }),
  ]);
  return { html: htmlRes.value ?? '', text: textRes.value ?? '' };
}

async function buildDocxFromMarkdown(req: {
  markdown: string;
  preset: DocxStylePresetDto;
  title: string;
}): Promise<Uint8Array> {
  const children = buildMarkdownDocxChildren(req.markdown, req.preset);
  const doc = new docx.Document({ title: req.title, sections: [{ children }] });
  return new Uint8Array(await docx.Packer.pack(doc, 'uint8array'));
}

async function mergeMarkdownSectionsToDocx(req: {
  sections: Array<{ headingTitle: string; markdown: string }>;
  insertPageBreak: boolean;
  insertFileHeading: boolean;
  preset: DocxStylePresetDto;
  docTitle: string;
}): Promise<Uint8Array> {
  const allChildren: DocxBlock[] = [];
  req.sections.forEach((sec, idx) => {
    if (idx > 0 && req.insertPageBreak) {
      allChildren.push(new docx.Paragraph({ children: [new docx.PageBreak()] }));
    }
    if (req.insertFileHeading) {
      allChildren.push(
        new docx.Paragraph({
          heading: docx.HeadingLevel.HEADING_1,
          spacing: { before: 200, after: 140 },
          children: [new docx.TextRun({ text: sec.headingTitle, bold: true, size: 30 })],
        })
      );
    }
    allChildren.push(...buildMarkdownDocxChildren(sec.markdown, req.preset));
  });
  const doc = new docx.Document({ title: req.docTitle, sections: [{ children: allChildren }] });
  return new Uint8Array(await docx.Packer.pack(doc, 'uint8array'));
}

async function buildEditableDocxFromPages(req: {
  pages: Array<{ blocks: Array<{ kind: 'heading1' | 'heading2' | 'paragraph'; text: string }> }>;
  title: string;
}): Promise<Uint8Array> {
  const children: docx.Paragraph[] = [];
  req.pages.forEach((page, pageIdx) => {
    if (pageIdx > 0) children.push(new docx.Paragraph({ children: [new docx.PageBreak()] }));
    if (page.blocks.length === 0) {
      children.push(new docx.Paragraph({ children: [new docx.TextRun({ text: '（本页无可提取文字，可能是扫描图片页）', color: '888888' })] }));
      return;
    }
    for (const block of page.blocks) {
      if (block.kind === 'heading1') {
        children.push(new docx.Paragraph({ text: block.text, heading: docx.HeadingLevel.HEADING_1, spacing: { before: 200, after: 120 } }));
      } else if (block.kind === 'heading2') {
        children.push(new docx.Paragraph({ text: block.text, heading: docx.HeadingLevel.HEADING_2, spacing: { before: 160, after: 80 } }));
      } else {
        children.push(new docx.Paragraph({ children: [new docx.TextRun({ text: block.text, size: 22 })], spacing: { after: 120 } }));
      }
    }
  });
  const doc = new docx.Document({ title: req.title, sections: [{ children }] });
  return new Uint8Array(await docx.Packer.pack(doc, 'uint8array'));
}

async function buildVisualDocxFromPngs(req: {
  pages: Array<{ pngBytes: Uint8Array; widthPt: number; heightPt: number }>;
  title: string;
}): Promise<Uint8Array> {
  const children: docx.Paragraph[] = [];
  req.pages.forEach((p, idx) => {
    const targetH = Math.round((580 * p.heightPt) / Math.max(1, p.widthPt));
    if (idx > 0) children.push(new docx.Paragraph({ children: [new docx.PageBreak()] }));
    children.push(
      new docx.Paragraph({
        children: [new docx.ImageRun({ data: p.pngBytes, transformation: { width: 580, height: targetH }, type: 'png' })],
      })
    );
  });
  const doc = new docx.Document({ title: req.title, sections: [{ children }] });
  return new Uint8Array(await docx.Packer.pack(doc, 'uint8array'));
}

async function buildPptxFromSlides(req: {
  slides: Array<{
    imageDataUrl?: string;
    imageBytes?: Uint8Array;
    mime?: string;
    widthPt: number;
    heightPt: number;
    speakerNotes: string;
  }>;
  aspect: '16x9' | 'auto';
  title: string;
}): Promise<Uint8Array> {
  const PptxCtor = resolvePptxCtor();
  const pptx = new PptxCtor();
  pptx.title = req.title;
  let slideW = 10;
  let slideH = 5.625;
  if (req.aspect === 'auto' && req.slides[0]) {
    const ratio = req.slides[0].widthPt / Math.max(1, req.slides[0].heightPt);
    slideW = ratio >= 1 ? 10 : Math.max(5, Number((7.5 * ratio).toFixed(3)));
    slideH = ratio >= 1 ? Math.max(4, Number((10 / ratio).toFixed(3))) : 7.5;
    pptx.defineLayout({ name: 'PDF_AUTO', width: slideW, height: slideH });
    pptx.layout = 'PDF_AUTO';
  } else {
    pptx.layout = 'LAYOUT_16x9';
  }
  for (const item of req.slides) {
    const slide = pptx.addSlide();
    const imgRatio = item.widthPt / Math.max(1, item.heightPt);
    const boxRatio = slideW / slideH;
    const drawW = imgRatio >= boxRatio ? slideW : slideH * imgRatio;
    const drawH = imgRatio >= boxRatio ? slideW / imgRatio : slideH;
    const data = item.imageDataUrl ?? bytesToDataUrl(item.imageBytes!, item.mime ?? 'image/png');
    slide.addImage({ data, x: (slideW - drawW) / 2, y: (slideH - drawH) / 2, w: drawW, h: drawH });
    if (item.speakerNotes.trim()) slide.addNotes(item.speakerNotes.trim());
  }
  const raw = await pptx.write({ outputType: 'uint8array' });
  return raw instanceof Uint8Array ? new Uint8Array(raw) : new Uint8Array(raw as ArrayBuffer);
}

async function buildPptxFromImages(req: {
  files: Array<{ name: string; bytes: Uint8Array; mimeType: string }>;
  layout: '16x9' | '4x3';
  fitMode: 'contain' | 'cover';
  backgroundColor: string;
  showFileNameCaption: boolean;
  title?: string;
  generateCover?: boolean;
  showPageNumber?: boolean;
}): Promise<Uint8Array> {
  const PptxCtor = resolvePptxCtor();
  const pptx = new PptxCtor();
  pptx.layout = req.layout === '4x3' ? 'LAYOUT_4x3' : 'LAYOUT_16x9';
  const slideW = 10;
  const slideH = req.layout === '4x3' ? 7.5 : 5.625;
  const bgHex = req.backgroundColor.replace(/^#/, '');
  const light = isLightHex(bgHex);
  const cleanTitle = req.title?.trim() || '';
  const totalSlides = req.files.length + (req.generateCover ? 1 : 0);

  if (req.generateCover) {
    const cover = pptx.addSlide();
    cover.background = { color: bgHex };
    cover.addShape(pptx.ShapeType.rect, { x: 0.9, y: slideH * 0.34, w: 0.75, h: 0.08, fill: { color: '2563EB' }, line: { color: '2563EB' } });
    cover.addText(cleanTitle || '图文汇报演示', { x: 0.9, y: slideH * 0.38, w: slideW - 1.8, h: 1.1, fontSize: 32, bold: true, color: light ? '0F172A' : 'F8FAFC', valign: 'middle' });
    cover.addText(`共 ${req.files.length} 页图文内容 · 由 Mote Office 工坊本地生成`, { x: 0.9, y: slideH * 0.58, w: slideW - 1.8, h: 0.45, fontSize: 13, color: light ? '64748B' : '94A3B8' });
  }
  req.files.forEach((file, idx) => {
    const pageNum = idx + 1 + (req.generateCover ? 1 : 0);
    const pageLabel = req.showPageNumber ? `${pageNum}/${totalSlides}` : undefined;
    const slide = pptx.addSlide();
    slide.background = { color: bgHex };
    const bottomReserve = req.showFileNameCaption || pageLabel ? 0.45 : 0;
    slide.addImage({
      data: bytesToDataUrl(file.bytes, file.mimeType || 'image/png'),
      x: 0.25,
      y: 0.2,
      w: slideW - 0.5,
      h: slideH - 0.4 - bottomReserve,
      sizing: { type: req.fitMode === 'cover' ? 'cover' : 'contain', w: slideW - 0.5, h: slideH - 0.4 - bottomReserve },
    });
    if (req.showFileNameCaption) {
      slide.addText(stripFileExtension(file.name), { x: 0.4, y: slideH - 0.42, w: slideW - 1.6, h: 0.3, fontSize: 11, align: 'center', color: light ? '334155' : 'E2E8F0' });
    }
    if (pageLabel) {
      slide.addText(pageLabel, { x: slideW - 1.25, y: slideH - 0.38, w: 1.0, h: 0.26, fontSize: 10, align: 'right', color: light ? '64748B' : '94A3B8' });
    }
  });
  const raw = await pptx.write({ outputType: 'uint8array' });
  return raw instanceof Uint8Array ? new Uint8Array(raw) : new Uint8Array(raw as ArrayBuffer);
}

export const WORD_PPT_WORKER_HANDLERS = {
  convertDocxWithMammoth,
  buildDocxFromMarkdown,
  mergeMarkdownSectionsToDocx,
  buildEditableDocxFromPages,
  buildVisualDocxFromPngs,
  buildPptxFromSlides,
  buildPptxFromImages,
};

export type WordPptWorkerHandlers = typeof WORD_PPT_WORKER_HANDLERS;
