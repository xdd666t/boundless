import {
  formatPagesToRangeText,
  parsePageRanges,
  splitPagesIntoChunks,
  splitPagesOddEven,
} from '../../../business';
import type {
  LoadedPdfSource,
  PageCardItem,
  SplitExportConfig,
  SplitPreviewGroup,
  SplitPreviewPageTag,
  SplitPreviewResult,
} from '../types';

export function interleaveTwoSourceCards(
  cards: readonly PageCardItem[],
  sourceAId: string,
  sourceBId: string,
  reverseSecond: boolean
): PageCardItem[] {
  const listA = cards.filter((c) => c.sourceId === sourceAId);
  const rawB = cards.filter((c) => c.sourceId === sourceBId);
  const listB = reverseSecond ? [...rawB].reverse() : rawB;
  const others = cards.filter((c) => c.sourceId !== sourceAId && c.sourceId !== sourceBId);

  const result: PageCardItem[] = [];
  const maxLen = Math.max(listA.length, listB.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (i < listA.length) result.push(listA[i]);
    if (i < listB.length) result.push(listB[i]);
  }
  return [...result, ...others];
}

export function sortSourcesNaturally(sources: readonly LoadedPdfSource[]): LoadedPdfSource[] {
  return [...sources].sort((a, b) =>
    a.file.name.localeCompare(b.file.name, 'zh-CN', { numeric: true, sensitivity: 'base' })
  );
}

export function reorderCardsBySourceOrder(
  cards: readonly PageCardItem[],
  orderedSources: readonly LoadedPdfSource[]
): PageCardItem[] {
  const buckets = new Map<string, PageCardItem[]>();
  for (const src of orderedSources) buckets.set(src.sourceId, []);
  const leadingBlanks: PageCardItem[] = [];
  let lastBucketKey: string | null = null;

  for (const card of cards) {
    if (card.sourceId && buckets.has(card.sourceId)) {
      buckets.get(card.sourceId)!.push(card);
      lastBucketKey = card.sourceId;
    } else if (lastBucketKey && buckets.has(lastBucketKey)) {
      buckets.get(lastBucketKey)!.push(card);
    } else {
      leadingBlanks.push(card);
    }
  }

  return [
    ...leadingBlanks,
    ...orderedSources.flatMap((src) => buckets.get(src.sourceId) ?? []),
  ];
}

export function applyRangeToggleSelection(
  cards: readonly PageCardItem[],
  anchorUid: string | null,
  targetUid: string
): PageCardItem[] {
  const targetIdx = cards.findIndex((c) => c.uid === targetUid);
  if (targetIdx === -1) return [...cards];
  const anchorIdx = anchorUid ? cards.findIndex((c) => c.uid === anchorUid) : -1;
  if (anchorIdx === -1) {
    return cards.map((c) => (c.uid === targetUid ? { ...c, selected: !c.selected } : c));
  }
  const start = Math.min(anchorIdx, targetIdx);
  const end = Math.max(anchorIdx, targetIdx);
  const targetSelected = !cards[targetIdx].selected;
  return cards.map((c, idx) =>
    idx >= start && idx <= end ? { ...c, selected: targetSelected } : c
  );
}

export function formatPdfPagesError(fileName: string, err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (/password|encrypt|decrypt/i.test(raw)) {
    return `「${fileName}」已加密保护，请先前往「PDF 安全锁」解密后再编排`;
  }
  if (/header|invalid|corrupt|startxref|eof|pdf|parse|unexpected|stream/i.test(raw)) {
    return `「${fileName}」文件损坏或非标准 PDF，无法解析（可尝试「PDF 压缩与修复」中的结构修复）`;
  }
  return `无法解析「${fileName}」，请确认该文件为完整有效的 PDF 文档`;
}

function buildGroupSummary(
  groups: readonly SplitPreviewGroup[],
  excludedCount: number,
  mode: SplitExportConfig['mode'],
  total: number
): string {
  if (total === 0) return '画布暂无可拆分页面';
  if (mode === 'selected') {
    const count = groups[0]?.pageNumbers.length ?? 0;
    return count > 0
      ? `预计导出 1 份：已选页（${count} 页）`
      : '请先在画布中勾选至少 1 页再提取';
  }
  if (mode === 'odd-even' && total < 2) {
    return '当前仅 1 页，将导出奇数页 1 份 PDF';
  }
  if (groups.length === 0) return '暂无可拆分的分卷';
  const maxShow = 3;
  const parts = groups.slice(0, maxShow).map((g) => {
    const span = formatPagesToRangeText(g.pageNumbers).replace(/,\s*/g, '/');
    return `${g.label} (P${span}, ${g.pageNumbers.length}页)`;
  });
  const suffix = groups.length > maxShow ? ` · …共 ${groups.length} 份` : '';
  const tail = excludedCount > 0 ? ` · 另有 ${excludedCount} 页未包含` : '';
  return `预计拆出 ${groups.length} 份：${parts.join(' · ')}${suffix}${tail}`;
}

function buildRangesPreviewGroups(
  rangeText: string,
  total: number
): { groups: SplitPreviewGroup[]; error: string | null } {
  const trimmed = rangeText.trim();
  if (!trimmed) return { groups: [], error: '请输入至少一个拆分页面区间（如 1-3, 4-6）' };
  const parsed = parsePageRanges(trimmed, total);
  if (parsed.error) return { groups: [], error: parsed.error };
  if (parsed.groups.length === 0) {
    return { groups: [], error: '请输入至少一个拆分页面区间（如 1-3, 4-6）' };
  }
  return {
    groups: parsed.groups.map((pageNumbers, index) => ({
      index,
      label: `卷 ${index + 1}`,
      pageNumbers,
      colorIndex: index,
    })),
    error: null,
  };
}

function buildPreviewGroupsByMode(
  cards: readonly PageCardItem[],
  config: SplitExportConfig
): { groups: SplitPreviewGroup[]; error: string | null } {
  const total = cards.length;
  if (total === 0) return { groups: [], error: null };
  if (config.mode === 'ranges') return buildRangesPreviewGroups(config.rangeText, total);

  if (config.mode === 'selected') {
    const pageNumbers = cards.flatMap((c, idx) => (c.selected ? [idx + 1] : []));
    return {
      groups: pageNumbers.length > 0 ? [{ index: 0, label: '已选页', pageNumbers, colorIndex: 0 }] : [],
      error: null,
    };
  }
  if (config.mode === 'chunk') {
    const step = Math.max(1, Math.min(total, Math.floor(config.chunkSize) || 1));
    const chunks = splitPagesIntoChunks(total, step);
    return {
      groups: chunks.map((pageNumbers, index) => ({ index, label: `卷 ${index + 1}`, pageNumbers, colorIndex: index })),
      error: null,
    };
  }
  if (config.mode === 'odd-even') {
    const { odd, even } = splitPagesOddEven(total);
    const groups: SplitPreviewGroup[] = [];
    if (odd.length > 0) groups.push({ index: 0, label: '奇数份', pageNumbers: odd, colorIndex: 0 });
    if (even.length > 0) groups.push({ index: groups.length, label: '偶数份', pageNumbers: even, colorIndex: 1 });
    return { groups, error: null };
  }
  return {
    groups: cards.map((_, index) => ({ index, label: `卷 ${index + 1}`, pageNumbers: [index + 1], colorIndex: index })),
    error: null,
  };
}

export function computeSplitPreviewGroups(
  cards: readonly PageCardItem[],
  config: SplitExportConfig
): SplitPreviewResult {
  const total = cards.length;
  const { groups, error } = buildPreviewGroupsByMode(cards, config);
  const pageGroupMap = new Map<number, SplitPreviewPageTag>();

  for (const group of groups) {
    for (const pageNum of group.pageNumbers) {
      if (!pageGroupMap.has(pageNum)) {
        pageGroupMap.set(pageNum, {
          groupIndex: group.index,
          label: group.label,
          colorIndex: group.colorIndex,
        });
      }
    }
  }

  const includedCount = pageGroupMap.size;
  const excludedCount = Math.max(0, total - includedCount);
  const summaryText = error ? '' : buildGroupSummary(groups, excludedCount, config.mode, total);

  return { groups, pageGroupMap, includedCount, excludedCount, error, summaryText };
}
