const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv;charset=utf-8',
  tsv: 'text/tab-separated-values;charset=utf-8',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  md: 'text/markdown;charset=utf-8',
  markdown: 'text/markdown;charset=utf-8',
  txt: 'text/plain;charset=utf-8',
  html: 'text/html;charset=utf-8',
  htm: 'text/html;charset=utf-8',
  json: 'application/json;charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  bmp: 'image/bmp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  zip: 'application/zip',
};

const INVALID_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  const precision = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(precision)} ${units[unitIdx]}`;
}

export function getFileExtension(fileName: string): string {
  const trimmed = String(fileName ?? '').trim();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === trimmed.length - 1) return '';
  return trimmed.slice(lastDot + 1).toLowerCase();
}

export function stripFileExtension(fileName: string): string {
  const trimmed = String(fileName ?? '').trim();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0) return trimmed;
  return trimmed.slice(0, lastDot);
}

export function sanitizeFileName(rawName: string, fallback = 'office-output'): string {
  const cleaned = String(rawName ?? '')
    .replace(INVALID_FILENAME_CHARS, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  if (!cleaned) return fallback;
  return cleaned.length > 180 ? cleaned.slice(0, 180).trim() : cleaned;
}

export function buildOutputFileName(baseName: string, suffix: string, extension: string): string {
  const stem = sanitizeFileName(stripFileExtension(baseName), 'document');
  const cleanSuffix = suffix ? sanitizeFileName(suffix, '') : '';
  const cleanExt = extension.replace(/^\./, '').toLowerCase();
  const joined = cleanSuffix ? `${stem}_${cleanSuffix}` : stem;
  return cleanExt ? `${joined}.${cleanExt}` : joined;
}

export function getMimeTypeByExtension(extOrFileName: string): string {
  const ext = extOrFileName.includes('.')
    ? getFileExtension(extOrFileName)
    : extOrFileName.replace(/^\./, '').toLowerCase();
  return MIME_BY_EXTENSION[ext] ?? 'application/octet-stream';
}

export function formatRelativeTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '刚刚';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} 天前`;
  const d = new Date(timestamp);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function toArrayBufferCopy(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

export function extractAssetFileName(assetUrl: string): string {
  const withoutHash = String(assetUrl ?? '').split('#')[0] ?? '';
  const withoutQuery = withoutHash.split('?')[0] ?? '';
  const segments = withoutQuery.replace(/\\/g, '/').split('/').filter(Boolean);
  return segments[segments.length - 1] ?? '';
}
