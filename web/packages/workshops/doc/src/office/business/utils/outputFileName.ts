import type { ExportNamingMode } from '../entities/types';

const COMMON_ACTION_SUFFIX_RE =
  /(?:_(?:edited|compressed|unlocked|encrypted|watermarked|stamped|cleaned|merged|masked|scrubbed|imposed|converted|outputs|bundle))+$/i;

const TIMESTAMP_SUFFIX_RE = /_\d{8}-\d{6}$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatTimestampSuffix(date: Date): string {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `${y}${m}${d}-${hh}${mm}${ss}`;
}

function splitFileName(fileName: string): { stem: string; ext: string } {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return { stem: fileName, ext: '' };
  return {
    stem: fileName.slice(0, dot),
    ext: fileName.slice(dot),
  };
}

export function applyExportNamingRule(
  fileName: string,
  namingMode: ExportNamingMode,
  now: Date = new Date()
): string {
  const clean = fileName.trim();
  if (!clean || namingMode === 'suffix') return fileName;

  const { stem, ext } = splitFileName(clean);
  if (namingMode === 'timestamp') {
    if (TIMESTAMP_SUFFIX_RE.test(stem)) return clean;
    return `${stem}_${formatTimestampSuffix(now)}${ext}`;
  }

  const stripped = stem.replace(COMMON_ACTION_SUFFIX_RE, '').trim();
  return stripped ? `${stripped}${ext}` : clean;
}
