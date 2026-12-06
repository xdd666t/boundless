import type { OfficeFileItem } from '../../../business';

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0];

export function hasOleBinaryMagic(bytes?: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < 4) return false;
  return OLE_MAGIC.every((b, idx) => bytes[idx] === b);
}

export function classifyWordError(err: unknown, fileName?: string, bytes?: Uint8Array): string {
  const lowerName = (fileName ?? '').toLowerCase();
  if (lowerName.endsWith('.doc') && !lowerName.endsWith('.docx')) {
    return '检测到旧版二进制 .doc 格式，本地离线引擎仅支持 .docx，请用 Word/WPS 另存为 .docx 后再试';
  }
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (hasOleBinaryMagic(bytes) || /encrypted|password|cfb|drm/i.test(raw)) {
    return '该 Word 文档可能已加密保护或为旧版二进制 .doc，请解除打开密码或另存为标准 .docx 后再载入';
  }
  if (/central directory|zip|corrupt|invalid|unexpected|eof|document\.xml|xml|parse/i.test(raw)) {
    return '无法解析此 .docx 文档（文件可能已损坏、内容为空或非标准压缩包），请确认文件完整后重试';
  }
  return '无法解析当前 Word 文档，请确认该文件为有效的 .docx 文件后重试';
}

export function isLikelyHtmlInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('<')) return false;
  const hasClosingBlockTag =
    /<\/(?:html|body|div|p|h[1-6]|table|ul|ol|li|section|article|blockquote)\s*>/i.test(trimmed);
  if (!hasClosingBlockTag) return false;
  const hasMarkdownSyntax = /^(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s+|\|.+\|)/m.test(trimmed);
  return !hasMarkdownSyntax;
}

export function countReadableMarkdownWords(markdown: string): number {
  const stripped = markdown
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/^```[^\n]*\n?|\n?```$/g, ''))
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+|(?:[-*_]){3,}\s*$)/gm, '')
    .replace(/[*_~`|]/g, '')
    .replace(/\s+/g, '');
  return stripped.length;
}

export function extractFirstH1Title(markdown: string): string | null {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, '');
  const match = withoutCode.match(/^\s*#\s+(.+?)\s*$/m);
  if (!match?.[1]) return null;
  const cleaned = match[1]
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~`#]/g, '')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28)
    .trim();
  return cleaned || null;
}

export async function renderMarkdownPreviewHtml(markdown: string): Promise<string> {
  const [{ marked }, { default: DOMPurify }] = await Promise.all([
    import('marked'),
    import('dompurify'),
  ]);
  const rawHtml = await marked.parse(markdown, { gfm: true, breaks: false });
  return DOMPurify.sanitize(typeof rawHtml === 'string' ? rawHtml : '');
}

export function sortOfficeFilesNaturally(files: readonly OfficeFileItem[]): OfficeFileItem[] {
  return [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  );
}
