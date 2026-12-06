import type { DiffComputationResult, DiffOptions } from '../types';
import { docDiffWorkerClient } from '../workers/docDiffClient';

export {
  buildDiffChangeTableMarkdown,
  buildFoldedRowBlocks,
  buildFoldedUnifiedItems,
  extractKeyNumericTokens,
  hasKeyNumericDifference,
  normalizePunctuation,
} from './docDiffHelpers';

export async function computeDocumentDiff(
  textA: string,
  textB: string,
  options: DiffOptions,
  signal?: AbortSignal
): Promise<DiffComputationResult> {
  return docDiffWorkerClient.call('computeDiff', { textA, textB, options }, { signal, hardAbort: true });
}

export async function buildDiffReportsAsync(params: {
  nameA: string;
  nameB: string;
  result: DiffComputationResult;
  signal?: AbortSignal;
}): Promise<{ htmlBytes: Uint8Array; mdBytes: Uint8Array; mdText: string; changeTableMd: string }> {
  return docDiffWorkerClient.call(
    'buildReports',
    { nameA: params.nameA, nameB: params.nameB, result: params.result },
    { signal: params.signal }
  );
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function buildDiffHtmlReport(params: {
  nameA: string;
  nameB: string;
  result: DiffComputationResult;
}): string {
  const { nameA, nameB, result } = params;
  const bodyHtml = result.segments
    .map((seg) => {
      const safe = escapeHtml(seg.text).replace(/\n/g, '<br/>');
      if (seg.kind === 'add') return `<ins style="background:#dcfce7;color:#166534;text-decoration:none;font-weight:600;padding:0 2px;border-radius:3px;">${safe}</ins>`;
      if (seg.kind === 'remove') return `<del style="background:#fee2e2;color:#991b1b;padding:0 2px;border-radius:3px;">${safe}</del>`;
      return `<span>${safe}</span>`;
    })
    .join('');

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>文档差异比对报告</title>` +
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
}

export function buildDiffMarkdownReport(params: {
  nameA: string;
  nameB: string;
  result: DiffComputationResult;
}): string {
  const { nameA, nameB, result } = params;
  const header = [
    '# 文档差异比对报告',
    `- **基准文档 A**：${nameA}`,
    `- **对比文档 B**：${nameB}`,
    `- **统计**：相似度 **${result.similarityPct}%** ｜ 新增 **+${result.addedCount}** 字 ｜ 删除 **-${result.removedCount}** 字`,
    '---',
  ].join('\n');
  const body = result.segments
    .map((seg) => {
      if (seg.kind === 'add') return `**[+${seg.text}]**`;
      if (seg.kind === 'remove') return `~~${seg.text}~~`;
      return seg.text;
    })
    .join('');
  return `${header}\n\n${body}\n`;
}
