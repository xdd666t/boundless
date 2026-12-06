import { diffArrays, diffLines } from 'diff';
import type { DiffComputationResult, DiffInlineSpan, DiffOptions, DiffRowPair, DiffSegment } from '../types';
import {
  buildDiffChangeTableMarkdown,
  hasKeyNumericDifference,
  normalizePunctuation,
} from '../services/docDiffHelpers';

function tokenizeCjkWords(text: string): string[] {
  const matches = text.match(/[\u4e00-\u9fff]|[A-Za-z0-9_]+|\r?\n|[ \t]+|[^\s\u4e00-\u9fffA-Za-z0-9_]/g);
  return matches ?? [];
}

function normalizeForCompare(text: string, options: DiffOptions): string {
  let out = text.replace(/\r\n/g, '\n');
  if (options.ignorePunctuation) out = normalizePunctuation(out);
  if (options.ignoreWhitespace) out = out.replace(/[ \t]+/g, ' ').replace(/ +\n/g, '\n');
  if (options.ignoreCase) out = out.toLowerCase();
  return out;
}

function computeInlineRowSpans(
  leftText: string,
  rightText: string
): { leftSpans: DiffInlineSpan[]; rightSpans: DiffInlineSpan[] } {
  const parts = diffArrays(tokenizeCjkWords(leftText), tokenizeCjkWords(rightText));
  const leftSpans: DiffInlineSpan[] = [];
  const rightSpans: DiffInlineSpan[] = [];
  for (const p of parts) {
    const chunk = p.value.join('');
    if (p.removed) leftSpans.push({ kind: 'remove', text: chunk });
    else if (p.added) rightSpans.push({ kind: 'add', text: chunk });
    else {
      leftSpans.push({ kind: 'equal', text: chunk });
      rightSpans.push({ kind: 'equal', text: chunk });
    }
  }
  return { leftSpans, rightSpans };
}

function appendModifiedPair(params: {
  removedLines: string[];
  addedLines: string[];
  granularity: DiffOptions['granularity'];
  counters: { leftNo: number; rightNo: number; changeIdx: number };
  rows: DiffRowPair[];
  numericChangeIndices: number[];
}): void {
  const { removedLines, addedLines, granularity, counters, rows, numericChangeIndices } = params;
  const maxLen = Math.max(removedLines.length, addedLines.length);
  const thisChange = counters.changeIdx++;
  let blockHasNumeric = false;
  for (let k = 0; k < maxLen; k += 1) {
    const l = removedLines[k];
    const r = addedLines[k];
    const spans =
      granularity === 'word-cjk' && l !== undefined && r !== undefined
        ? computeInlineRowSpans(l, r)
        : undefined;
    const numericChanged = hasKeyNumericDifference(l ?? '', r ?? '');
    if (numericChanged) blockHasNumeric = true;
    rows.push({
      id: `r-${rows.length}`,
      leftLineNo: l !== undefined ? counters.leftNo++ : undefined,
      rightLineNo: r !== undefined ? counters.rightNo++ : undefined,
      leftText: l ?? '',
      rightText: r ?? '',
      leftSpans: spans?.leftSpans,
      rightSpans: spans?.rightSpans,
      kind: 'modify',
      changeIndex: k === 0 ? thisChange : undefined,
      hasNumericChange: numericChanged,
    });
  }
  if (blockHasNumeric) numericChangeIndices.push(thisChange);
}

function buildSideBySideRows(
  lineParts: Array<{ value: string; added?: boolean; removed?: boolean }>,
  granularity: DiffOptions['granularity']
): { rows: DiffRowPair[]; rowChangeCount: number; numericChangeIndices: number[] } {
  const rows: DiffRowPair[] = [];
  const numericChangeIndices: number[] = [];
  const counters = { leftNo: 1, rightNo: 1, changeIdx: 0 };

  for (let i = 0; i < lineParts.length; i += 1) {
    const part = lineParts[i];
    const lines = part.value.replace(/\n$/, '').split('\n');
    if (part.removed && lineParts[i + 1]?.added) {
      const addedLines = lineParts[i + 1].value.replace(/\n$/, '').split('\n');
      appendModifiedPair({ removedLines: lines, addedLines, granularity, counters, rows, numericChangeIndices });
      i += 1;
      continue;
    }
    const thisChange = part.added || part.removed ? counters.changeIdx++ : undefined;
    let blockHasNumeric = false;
    lines.forEach((line, k) => {
      const leftText = part.added ? '' : line;
      const rightText = part.removed ? '' : line;
      const numericChanged = part.added || part.removed ? hasKeyNumericDifference(leftText, rightText) : false;
      if (numericChanged) blockHasNumeric = true;
      rows.push({
        id: `r-${rows.length}`,
        leftLineNo: part.added ? undefined : counters.leftNo++,
        rightLineNo: part.removed ? undefined : counters.rightNo++,
        leftText,
        rightText,
        kind: part.added ? 'add' : part.removed ? 'remove' : 'equal',
        changeIndex: k === 0 ? thisChange : undefined,
        hasNumericChange: numericChanged || undefined,
      });
    });
    if (thisChange !== undefined && blockHasNumeric) numericChangeIndices.push(thisChange);
  }
  return { rows, rowChangeCount: counters.changeIdx, numericChangeIndices };
}

function collectDiffSegments(
  parts: Array<{ value: string | string[]; added?: boolean; removed?: boolean }>
): { segments: DiffSegment[]; addedChars: number; removedChars: number; equalChars: number; segmentChangeCount: number } {
  const segments: DiffSegment[] = [];
  let addedChars = 0;
  let removedChars = 0;
  let equalChars = 0;
  let segmentChangeCount = 0;
  for (const part of parts) {
    const chunk = Array.isArray(part.value) ? part.value.join('') : part.value;
    if (part.added) {
      addedChars += chunk.length;
      segments.push({ kind: 'add', text: chunk, changeIndex: segmentChangeCount++ });
    } else if (part.removed) {
      removedChars += chunk.length;
      segments.push({ kind: 'remove', text: chunk, changeIndex: segmentChangeCount++ });
    } else {
      equalChars += chunk.length;
      segments.push({ kind: 'equal', text: chunk });
    }
  }
  return { segments, addedChars, removedChars, equalChars, segmentChangeCount };
}

function computeDiff(req: { textA: string; textB: string; options: DiffOptions }): DiffComputationResult {
  const normA = normalizeForCompare(req.textA, req.options);
  const normB = normalizeForCompare(req.textB, req.options);

  const lineParts = diffLines(normA, normB, { ignoreWhitespace: req.options.ignoreWhitespace });
  const { rows, rowChangeCount, numericChangeIndices } = buildSideBySideRows(lineParts, req.options.granularity);
  const rawParts =
    req.options.granularity === 'word-cjk'
      ? diffArrays(tokenizeCjkWords(normA), tokenizeCjkWords(normB))
      : lineParts;
  const { segments, addedChars, removedChars, equalChars, segmentChangeCount } = collectDiffSegments(rawParts);

  const denom = Math.max(1, equalChars * 2 + addedChars + removedChars);
  const similarityPct = normA === normB ? 100 : Math.round(((equalChars * 2) / denom) * 100);
  return {
    segments,
    rows,
    addedCount: addedChars,
    removedCount: removedChars,
    rowChangeCount,
    segmentChangeCount,
    numericChangeIndices,
    totalChanges: Math.max(segmentChangeCount, rowChangeCount),
    similarityPct,
  };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildReports(req: { nameA: string; nameB: string; result: DiffComputationResult }): {
  htmlBytes: Uint8Array;
  mdBytes: Uint8Array;
  mdText: string;
  changeTableMd: string;
} {
  const { nameA, nameB, result } = req;
  const bodyHtml = result.segments
    .map((seg) => {
      const safe = escapeHtml(seg.text).replace(/\n/g, '<br/>');
      if (seg.kind === 'add') return `<ins style="background:#dcfce7;color:#166534;text-decoration:none;font-weight:600;padding:0 2px;border-radius:3px;">${safe}</ins>`;
      if (seg.kind === 'remove') return `<del style="background:#fee2e2;color:#991b1b;padding:0 2px;border-radius:3px;">${safe}</del>`;
      return `<span>${safe}</span>`;
    })
    .join('');
  const html =
    `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>文档差异比对报告</title>` +
    `<style>body{font-family:"Microsoft YaHei",system-ui,sans-serif;background:#f8fafc;color:#0f172a;padding:32px;margin:0;}` +
    `.card{max-width:920px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;box-shadow:0 4px 16px rgba(15,23,42,.05);}` +
    `.meta{display:flex;flex-wrap:wrap;gap:12px;margin:12px 0 20px;font-size:13px;color:#475569;}` +
    `.pill{background:#f1f5f9;padding:4px 10px;border-radius:999px;font-weight:600;}` +
    `.content{line-height:1.9;font-size:14px;white-space:pre-wrap;word-break:break-word;border-top:1px solid #e2e8f0;padding-top:18px;}</style></head>` +
    `<body><div class="card"><h1 style="margin:0;font-size:20px;">合同与文档差异比对报告</h1>` +
    `<div class="meta"><span class="pill">基准文档 A：${escapeHtml(nameA)}</span><span class="pill">对比文档 B：${escapeHtml(nameB)}</span>` +
    `<span class="pill" style="background:#dcfce7;color:#166534;">新增 +${result.addedCount} 字</span>` +
    `<span class="pill" style="background:#fee2e2;color:#991b1b;">删除 -${result.removedCount} 字</span>` +
    `<span class="pill">相似度 ${result.similarityPct}%</span></div>` +
    `<div class="content">${bodyHtml}</div></div></body></html>`;
  const mdHeader = [
    '# 文档差异比对报告',
    `- **基准文档 A**：${nameA}`,
    `- **对比文档 B**：${nameB}`,
    `- **统计**：相似度 **${result.similarityPct}%** ｜ 新增 **+${result.addedCount}** 字 ｜ 删除 **-${result.removedCount}** 字`,
    '---',
  ].join('\n');
  const mdBody = result.segments
    .map((seg) => (seg.kind === 'add' ? `**[+${seg.text}]**` : seg.kind === 'remove' ? `~~${seg.text}~~` : seg.text))
    .join('');
  const mdText = `${mdHeader}\n\n${mdBody}\n`;
  const changeTableMd = buildDiffChangeTableMarkdown({ nameA, nameB, result });
  const enc = new TextEncoder();
  return { htmlBytes: enc.encode(html), mdBytes: enc.encode(mdText), mdText, changeTableMd };
}

export const DOC_DIFF_WORKER_HANDLERS = {
  computeDiff,
  buildReports,
};

export type DocDiffWorkerHandlers = typeof DOC_DIFF_WORKER_HANDLERS;
