import type {
  DiffComputationResult,
  DiffRowPair,
  DiffSegment,
  FoldedDiffRowItem,
  FoldedUnifiedItem,
} from '../types';

const FULLWIDTH_PUNCT_MAP: Record<string, string> = {
  '：': ':',
  '，': ',',
  '。': '.',
  '；': ';',
  '？': '?',
  '！': '!',
  '（': '(',
  '）': ')',
  '【': '[',
  '】': ']',
  '“': '"',
  '”': '"',
  '‘': "'",
  '’': "'",
  '、': ',',
  '《': '<',
  '》': '>',
  '—': '-',
  '–': '-',
  '～': '~',
};

const FULLWIDTH_PUNCT_RE = /[：，。；？！（）【】“”‘’、《》—–～]/g;

const KEY_NUMERIC_TOKEN_RE =
  /\d{4}\s*年\s*\d{1,2}\s*月(?:\s*\d{1,2}\s*[日号])?|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|[¥￥$]\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:万元|亿元|千元|元))?|\d[\d,]*(?:\.\d+)?\s*(?:万元|亿元|千元|元|美元|人民币|%|％|‰|年|个月|月|周|日|天|工作日|小时)|\d[\d,]*(?:\.\d+)?/g;

export function normalizePunctuation(text: string): string {
  return text.replace(FULLWIDTH_PUNCT_RE, (ch) => FULLWIDTH_PUNCT_MAP[ch] ?? ch);
}

export function extractKeyNumericTokens(text: string): string[] {
  const matches = text.match(KEY_NUMERIC_TOKEN_RE);
  if (!matches) return [];
  return matches.map((tok) =>
    tok
      .replace(/\s+/g, '')
      .replace(/,/g, '')
      .replace(/￥/g, '¥')
      .replace(/％/g, '%')
  );
}

export function hasKeyNumericDifference(leftText: string, rightText: string): boolean {
  const leftTokens = extractKeyNumericTokens(leftText);
  const rightTokens = extractKeyNumericTokens(rightText);
  if (leftTokens.length === 0 && rightTokens.length === 0) return false;
  if (leftTokens.length !== rightTokens.length) return true;
  const sortedLeft = [...leftTokens].sort();
  const sortedRight = [...rightTokens].sort();
  return sortedLeft.some((tok, idx) => tok !== sortedRight[idx]);
}

export function buildFoldedRowBlocks(
  rows: readonly DiffRowPair[],
  contextLines = 2,
  expandedBlockIds?: ReadonlySet<string>,
  onlyNumeric = false
): FoldedDiffRowItem[] {
  const targetIndices: number[] = [];
  rows.forEach((row, idx) => {
    const isTarget = onlyNumeric ? Boolean(row.hasNumericChange) : row.kind !== 'equal';
    if (isTarget) targetIndices.push(idx);
  });
  if (targetIndices.length === 0) return [];

  const keep = new Array<boolean>(rows.length).fill(false);
  for (const idx of targetIndices) {
    const from = Math.max(0, idx - contextLines);
    const to = Math.min(rows.length - 1, idx + contextLines);
    for (let k = from; k <= to; k += 1) keep[k] = true;
  }

  const output: FoldedDiffRowItem[] = [];
  let i = 0;
  while (i < rows.length) {
    if (keep[i]) {
      output.push({ type: 'row', row: rows[i] });
      i += 1;
      continue;
    }
    const start = i;
    while (i < rows.length && !keep[i]) i += 1;
    const count = i - start;
    const id = `fold-${start}-${i - 1}`;
    if (expandedBlockIds?.has(id)) {
      for (let k = start; k < i; k += 1) output.push({ type: 'row', row: rows[k] });
    } else {
      output.push({ type: 'fold', id, count });
    }
  }
  return output;
}

const UNIFIED_CONTEXT_CHARS = 42;

export function buildFoldedUnifiedItems(
  segments: readonly DiffSegment[],
  expandedIds?: ReadonlySet<string>
): FoldedUnifiedItem[] {
  const hasChange = segments.some((s) => s.kind !== 'equal');
  if (!hasChange) return [];

  const items: FoldedUnifiedItem[] = [];
  segments.forEach((seg, idx) => {
    if (seg.kind !== 'equal') {
      items.push({ type: 'segment', segment: seg, key: `s-${idx}` });
      return;
    }
    const id = `ufold-${idx}`;
    const hasPrevChange = idx > 0;
    const hasNextChange = idx < segments.length - 1;
    const minFoldLen = (hasPrevChange ? UNIFIED_CONTEXT_CHARS : 0) + (hasNextChange ? UNIFIED_CONTEXT_CHARS : 0) + 24;
    if (seg.text.length <= minFoldLen || expandedIds?.has(id)) {
      items.push({ type: 'segment', segment: seg, key: `s-${idx}` });
      return;
    }
    const head = hasPrevChange ? seg.text.slice(0, UNIFIED_CONTEXT_CHARS) : '';
    const tail = hasNextChange ? seg.text.slice(seg.text.length - UNIFIED_CONTEXT_CHARS) : '';
    const middle = seg.text.slice(head.length, seg.text.length - tail.length);
    if (head) items.push({ type: 'segment', segment: { kind: 'equal', text: head }, key: `sh-${idx}` });
    items.push({ type: 'fold', id, charCount: middle.length, fullText: middle });
    if (tail) items.push({ type: 'segment', segment: { kind: 'equal', text: tail }, key: `st-${idx}` });
  });
  return items;
}

function escapeMdCell(text: string): string {
  const clean = text.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
  return clean || '（无）';
}

export function buildDiffChangeTableMarkdown(params: {
  nameA: string;
  nameB: string;
  result: DiffComputationResult;
}): string {
  const changedRows = params.result.rows.filter((r) => r.kind !== 'equal');
  const header = [
    `# 变更对照清单（${params.nameA} → ${params.nameB}）`,
    '',
    '| 位置 | 原文 A | 修订 B |',
    '| --- | --- | --- |',
  ];
  if (changedRows.length === 0) {
    return `${header.join('\n')}\n| - | 两份文档内容完全一致，未检测到差异 | - |\n`;
  }
  const body = changedRows.map((row) => {
    const posParts: string[] = [];
    if (row.leftLineNo !== undefined) posParts.push(`A:${row.leftLineNo}`);
    if (row.rightLineNo !== undefined) posParts.push(`B:${row.rightLineNo}`);
    const prefix = row.hasNumericChange ? '⚠ ' : '';
    const pos = `${prefix}${posParts.join(' / ') || '-'}`;
    return `| ${pos} | ${escapeMdCell(row.leftText)} | ${escapeMdCell(row.rightText)} |`;
  });
  return `${[...header, ...body].join('\n')}\n`;
}
