import { createOfficeFileFromBytes, type OfficeFileItem } from '../../../business';
import {
  loadArchiveWorkerClient,
  loadMammothEngine,
  loadWordPptWorkerClient,
} from '../../../shared/office-engines';
import { getFileExtension, sanitizeFileName, stripFileExtension, toArrayBufferCopy } from '../../../shared/utils';
import type {
  SkippedWordFile,
  WordConvertedTexts,
  WordMediaAsset,
  WordMergeOutcome,
  WordStylePreset,
} from '../types';
import { buildDocxFromMarkdown } from './markdownToDocx';
import { classifyWordError } from './wordMarkdownHelpers';

const IMAGE_EXT_SET = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg']);

export async function renderDocxPreviewInto(
  bytes: Uint8Array,
  container: HTMLElement
): Promise<void> {
  const { renderAsync } = await import('docx-preview');
  container.innerHTML = '';
  await renderAsync(toArrayBufferCopy(bytes), container, undefined, {
    inWrapper: false,
    ignoreWidth: false,
    ignoreHeight: false,
    breakPages: true,
    className: 'om-docx-preview',
  });
}

function htmlTableToGfmMarkdown(tableNode: HTMLElement): string {
  const rows = Array.from(tableNode.querySelectorAll('tr'));
  if (rows.length === 0) return '';
  const matrix = rows.map((tr) =>
    Array.from(tr.querySelectorAll('th, td')).map((cell) =>
      (cell.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')
    )
  );
  const colCount = Math.max(...matrix.map((r) => r.length), 1);
  const normalized = matrix.map((r) => Array.from({ length: colCount }, (_, i) => r[i] ?? ''));
  const header = `| ${normalized[0].join(' | ')} |`;
  const sep = `| ${normalized[0].map(() => '---').join(' | ')} |`;
  const body = normalized.slice(1).map((r) => `| ${r.join(' | ')} |`);
  return `\n\n${[header, sep, ...body].join('\n')}\n\n`;
}

export async function convertHtmlToMarkdown(html: string): Promise<string> {
  const [{ default: DOMPurify }, { default: TurndownService }] = await Promise.all([
    import('dompurify'),
    import('turndown'),
  ]);
  const safeHtml = DOMPurify.sanitize(html);
  const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
  td.addRule('gfmTable', {
    filter: (node) => node.nodeName === 'TABLE',
    replacement: (_content, node) => htmlTableToGfmMarkdown(node as HTMLElement),
  });
  return td.turndown(safeHtml).trim();
}

export async function convertDocxAllTextFormats(bytes: Uint8Array): Promise<WordConvertedTexts> {
  const [{ convertDocxToHtmlAndText }, { default: DOMPurify }] = await Promise.all([
    loadMammothEngine(),
    import('dompurify'),
  ]);
  const { html: rawHtml, text: plainText } = await convertDocxToHtmlAndText(bytes);
  const cleanHtml = DOMPurify.sanitize(rawHtml);
  const markdown = await convertHtmlToMarkdown(cleanHtml);
  return { cleanHtml, markdown, plainText: plainText.trim() };
}

export function printCleanHtmlAsPdf(cleanHtml: string, title: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  const doc = iframe.contentDocument ?? win?.document;
  if (!doc || !win) {
    iframe.remove();
    throw new Error('无法初始化隔离打印视图');
  }
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    win.removeEventListener('afterprint', cleanup);
    window.removeEventListener('afterprint', cleanup);
    clearTimeout(fallbackTimer);
    iframe.remove();
  };
  const fallbackTimer = setTimeout(cleanup, 60_000);
  win.addEventListener('afterprint', cleanup, { once: true });
  window.addEventListener('afterprint', cleanup, { once: true });

  doc.open();
  doc.write(
    `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title>` +
      `<style>body{font-family:"Microsoft YaHei",system-ui,sans-serif;line-height:1.7;color:#111827;padding:24px;max-width:820px;margin:0 auto;}table{border-collapse:collapse;width:100%;margin:12px 0;}td,th{border:1px solid #cbd5e1;padding:6px 10px;}img{max-width:100%;}</style>` +
      `</head><body>${cleanHtml}</body></html>`
  );
  doc.close();
  win.focus();
  win.print();
}

export async function mergeDocxFilesWithReport(params: {
  files: readonly OfficeFileItem[];
  insertPageBreak: boolean;
  insertFileHeading: boolean;
  preset?: WordStylePreset;
  outputFileName?: string;
}): Promise<WordMergeOutcome> {
  if (params.files.length < 2) throw new Error('请至少添加 2 份 .docx 文档进行合并');
  const sections: Array<{ headingTitle: string; markdown: string }> = [];
  const skippedFiles: SkippedWordFile[] = [];

  for (const file of params.files) {
    try {
      const converted = await convertDocxAllTextFormats(file.bytes);
      sections.push({
        headingTitle: stripFileExtension(file.name),
        markdown: converted.markdown || converted.plainText,
      });
    } catch (err) {
      skippedFiles.push({ fileName: file.name, reason: classifyWordError(err, file.name, file.bytes) });
    }
  }

  const mergedCount = sections.length;
  if (mergedCount < 2) {
    const names = skippedFiles.map((s) => s.fileName).join('、');
    throw new Error(
      mergedCount === 0
        ? `待合并文档均已损坏或无法解析：${names}`
        : `已检测到损坏文档（${names}），剩余有效文档不足 2 份，请移除损坏文档或补充有效 .docx 后重试`
    );
  }

  const defaultBase = `合并文档_${mergedCount}份`;
  const trimmedOutput = params.outputFileName?.trim();
  const baseName = trimmedOutput ? sanitizeFileName(trimmedOutput, defaultBase) : defaultBase;
  const finalName = baseName.toLowerCase().endsWith('.docx') ? baseName : `${baseName}.docx`;

  const { wordPptWorkerClient } = await loadWordPptWorkerClient();
  const bytes = await wordPptWorkerClient.call('mergeMarkdownSectionsToDocx', {
    sections,
    insertPageBreak: params.insertPageBreak,
    insertFileHeading: params.insertFileHeading,
    preset: params.preset ?? 'modern',
    docTitle: stripFileExtension(finalName),
  });
  return {
    file: createOfficeFileFromBytes({ name: finalName, bytes, sourceLabel: 'Word 合并' }),
    mergedCount,
    skippedFiles,
  };
}

export async function mergeDocxFiles(params: {
  files: readonly OfficeFileItem[];
  insertPageBreak: boolean;
  insertFileHeading: boolean;
  preset?: WordStylePreset;
  outputFileName?: string;
}): Promise<OfficeFileItem> {
  const outcome = await mergeDocxFilesWithReport(params);
  return outcome.file;
}

export async function extractWordMediaAssets(
  bytes: Uint8Array,
  sourceName: string
): Promise<WordMediaAsset[]> {
  let entries: Array<{ name: string; data: Uint8Array }>;
  try {
    const { archiveWorkerClient } = await loadArchiveWorkerClient();
    entries = await archiveWorkerClient.call('extractZip', { bytes, prefixFilter: 'word/media/' });
  } catch (err) {
    throw new Error(classifyWordError(err, sourceName, bytes));
  }
  const baseName = stripFileExtension(sourceName);
  const assets: WordMediaAsset[] = [];

  for (const { name: entryPath, data } of entries) {
    const rawName = entryPath.slice(entryPath.lastIndexOf('/') + 1);
    const ext = getFileExtension(rawName);
    if (!IMAGE_EXT_SET.has(ext) || data.byteLength === 0) continue;
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const file = createOfficeFileFromBytes({ name: `${baseName}_${rawName}`, bytes: copy, sourceLabel: 'Word 原图提取' });
    const blob = new Blob([toArrayBufferCopy(copy)], { type: file.mimeType || 'image/png' });
    assets.push({
      id: `${entryPath}-${copy.byteLength}`,
      name: rawName,
      extension: ext,
      previewUrl: URL.createObjectURL(blob),
      file,
    });
  }
  return assets;
}

export { buildDocxFromMarkdown };
