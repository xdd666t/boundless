export interface PageRangeParseResult {
  pages: number[];
  groups: number[][];
  error: string | null;
}

function parseSingleToken(
  token: string,
  maxPage: number
): { group: number[]; error: string | null } {
  const clean = token.trim();
  if (!clean) return { group: [], error: null };

  const rangeMatch = /^(\d+)\s*[-~–—]\s*(\d+)$/.exec(clean);
  if (rangeMatch) {
    const start = Number.parseInt(rangeMatch[1], 10);
    const end = Number.parseInt(rangeMatch[2], 10);
    if (start < 1 || end < 1 || start > maxPage || end > maxPage) {
      return { group: [], error: `页码范围「${clean}」超出 1-${maxPage}` };
    }
    if (start > end) {
      return { group: [], error: `页码范围「${clean}」起始页不能大于结束页` };
    }
    const group: number[] = [];
    for (let p = start; p <= end; p += 1) group.push(p);
    return { group, error: null };
  }

  if (/^\d+$/.test(clean)) {
    const page = Number.parseInt(clean, 10);
    if (page < 1 || page > maxPage) {
      return { group: [], error: `页码「${page}」超出 1-${maxPage}` };
    }
    return { group: [page], error: null };
  }

  return { group: [], error: `无法识别的页码格式「${clean}」，示例：1-3, 5, 8-10` };
}

export function parsePageRanges(input: string, maxPage: number): PageRangeParseResult {
  if (maxPage <= 0) return { pages: [], groups: [], error: '文档暂无页面' };
  const normalized = input.replace(/[，、；;]/g, ',').trim();
  if (!normalized) return { pages: [], groups: [], error: null };

  const tokens = normalized.split(',').map((t) => t.trim()).filter(Boolean);
  const groups: number[][] = [];
  const uniqueSet = new Set<number>();
  const orderedPages: number[] = [];

  for (const token of tokens) {
    const parsed = parseSingleToken(token, maxPage);
    if (parsed.error) return { pages: [], groups: [], error: parsed.error };
    if (parsed.group.length === 0) continue;
    groups.push(parsed.group);
    for (const p of parsed.group) {
      if (!uniqueSet.has(p)) {
        uniqueSet.add(p);
        orderedPages.push(p);
      }
    }
  }

  return { pages: orderedPages, groups, error: null };
}

export function formatPagesToRangeText(pages: readonly number[]): string {
  const sorted = Array.from(new Set(pages.filter((p) => Number.isInteger(p) && p > 0))).sort(
    (a, b) => a - b
  );
  if (sorted.length === 0) return '';

  const parts: string[] = [];
  let start = sorted[0];
  let end = sorted[0];

  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      parts.push(start === end ? `${start}` : `${start}-${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  parts.push(start === end ? `${start}` : `${start}-${end}`);
  return parts.join(', ');
}

export function splitPagesIntoChunks(totalPages: number, chunkSize: number): number[][] {
  if (totalPages <= 0) return [];
  const step = Math.max(1, Math.floor(chunkSize));
  const groups: number[][] = [];
  for (let start = 1; start <= totalPages; start += step) {
    const end = Math.min(totalPages, start + step - 1);
    const group: number[] = [];
    for (let p = start; p <= end; p += 1) group.push(p);
    groups.push(group);
  }
  return groups;
}

export function splitPagesOddEven(totalPages: number): { odd: number[]; even: number[] } {
  const odd: number[] = [];
  const even: number[] = [];
  for (let p = 1; p <= totalPages; p += 1) {
    if (p % 2 === 1) odd.push(p);
    else even.push(p);
  }
  return { odd, even };
}
