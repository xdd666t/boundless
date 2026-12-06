import {
  createOfficeFileFromBytes,
  parsePageRanges,
  splitPagesIntoChunks,
  splitPagesOddEven,
  type OfficeFileItem,
} from '../../../business';
import {
  loadPdfJsEngine,
  loadPdfLibWorkerClient,
  loadPdfRenderWorkerClient,
} from '../../../shared/office-engines';
import { buildOutputFileName, stripFileExtension, toArrayBufferCopy } from '../../../shared/utils';
import type { LoadedPdfSource, PageCardItem, SplitExportConfig } from '../types';

export async function renderSourceThumbnails(params: {
  source: LoadedPdfSource;
  onThumb: (sourcePageIndex: number, thumbUrl: string) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    await pdfRenderWorkerClient.call(
      'renderPagesBatch',
      {
        bytes: params.source.file.bytes,
        maxWidthPx: 200,
        maxScale: 0.42,
        format: 'image/jpeg',
        quality: 0.72,
        background: '#ffffff',
        streamPages: true,
        cMapConfig,
      },
      {
        signal: params.signal,
        onProgress: (evt: { kind?: string; item?: { pageNum: number; bytes: Uint8Array } }) => {
          if (evt.kind === 'page' && evt.item) {
            const blob = new Blob([toArrayBufferCopy(evt.item.bytes)], { type: 'image/jpeg' });
            params.onThumb(evt.item.pageNum - 1, URL.createObjectURL(blob));
          }
        },
      }
    );
    return;
  }

  const { openPdfJsDocument, renderPdfPageToCanvas } = await loadPdfJsEngine();
  const doc = await openPdfJsDocument(params.source.file.bytes);
  try {
    for (let i = 0; i < doc.numPages; i += 1) {
      if (params.signal?.aborted) break;
      const page = await doc.getPage(i + 1);
      const vp = page.getViewport({ scale: 1 });
      const scale = Math.min(0.42, 200 / Math.max(vp.width, 1));
      const canvas = await renderPdfPageToCanvas(page, { scale, background: '#ffffff' });
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('缩略图生成失败'))), 'image/jpeg', 0.72);
      });
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
      params.onThumb(i, URL.createObjectURL(blob));
    }
  } finally {
    await doc.destroy();
  }
}

export async function renderHighResSinglePage(
  bytes: Uint8Array,
  pageIndex: number,
  rotation: 0 | 90 | 180 | 270 = 0
): Promise<string> {
  const { canUseOffscreenRenderWorker, pdfRenderWorkerClient, resolveWorkerCMapConfig } =
    await loadPdfRenderWorkerClient();
  if (canUseOffscreenRenderWorker()) {
    const cMapConfig = await resolveWorkerCMapConfig();
    const res = await pdfRenderWorkerClient.call('renderSinglePage', {
      bytes,
      pageNum: pageIndex + 1,
      scale: 1.8,
      format: 'image/jpeg',
      quality: 0.9,
      background: '#ffffff',
      rotation,
      useDocCache: true,
      cMapConfig,
    });
    return URL.createObjectURL(new Blob([toArrayBufferCopy(res.bytes)], { type: 'image/jpeg' }));
  }

  const { openPdfJsDocument, renderPdfPageToCanvas } = await loadPdfJsEngine();
  const doc = await openPdfJsDocument(bytes);
  try {
    const page = await doc.getPage(pageIndex + 1);
    const canvas = await renderPdfPageToCanvas(page, {
      scale: 1.8,
      background: '#ffffff',
      rotation,
    });
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('高清预览失败'))), 'image/jpeg', 0.9);
    });
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
    return URL.createObjectURL(blob);
  } finally {
    await doc.destroy();
  }
}

function serializeCards(cards: readonly PageCardItem[]) {
  return cards.map((card) => ({
    kind: card.kind,
    sourceId: card.sourceId,
    sourcePageIndex: card.sourcePageIndex,
    rotation: card.rotation,
  }));
}

export async function buildMergedPdf(params: {
  sources: readonly LoadedPdfSource[];
  cards: readonly PageCardItem[];
  outputName?: string;
}): Promise<OfficeFileItem> {
  if (params.cards.length === 0) throw new Error('当前画布暂无可导出的页面');
  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
  const [bytes] = await pdfLibWorkerClient.call('assemblePdfGroups', {
    sources: params.sources.map((s) => ({ sourceId: s.sourceId, bytes: s.file.bytes })),
    groups: [{ cards: serializeCards(params.cards) }],
  });
  const baseName = params.sources[0]?.file.name ?? 'document.pdf';
  const defaultName =
    params.sources.length > 1
      ? `合并文档_${params.cards.length}页.pdf`
      : buildOutputFileName(baseName, 'edited', 'pdf');

  return createOfficeFileFromBytes({
    name: params.outputName || defaultName,
    bytes,
    sourceToolId: 'pdf-pages',
    sourceLabel: 'PDF 页面工坊',
    meta: { pageCount: params.cards.length },
  });
}

function buildSplitGroups(
  cards: readonly PageCardItem[],
  config: SplitExportConfig
): Array<{ label: string; slice: PageCardItem[] }> {
  const total = cards.length;
  if (config.mode === 'selected') {
    const picked = cards.filter((c) => c.selected);
    if (picked.length === 0) throw new Error('请先勾选至少 1 页再提取');
    return [{ label: 'selected', slice: picked }];
  }
  if (config.mode === 'ranges') {
    const parsed = parsePageRanges(config.rangeText, total);
    if (parsed.error) throw new Error(parsed.error);
    if (parsed.groups.length === 0) throw new Error('请输入至少一个拆分页面区间（如 1-3, 4-6）');
    return parsed.groups.map((group) => ({
      label: group.length === 1 ? `p${group[0]}` : `p${group[0]}-${group[group.length - 1]}`,
      slice: group.map((p) => cards[p - 1]),
    }));
  }
  if (config.mode === 'chunk') {
    const groups = splitPagesIntoChunks(total, config.chunkSize);
    return groups.map((group, idx) => ({
      label: `part${idx + 1}_p${group[0]}-${group[group.length - 1]}`,
      slice: group.map((p) => cards[p - 1]),
    }));
  }
  if (config.mode === 'odd-even') {
    const { odd, even } = splitPagesOddEven(total);
    const out: Array<{ label: string; slice: PageCardItem[] }> = [];
    if (odd.length > 0) out.push({ label: 'odd_pages', slice: odd.map((p) => cards[p - 1]) });
    if (even.length > 0) out.push({ label: 'even_pages', slice: even.map((p) => cards[p - 1]) });
    return out;
  }
  const pad = String(total).length;
  return cards.map((card, idx) => ({
    label: `p${String(idx + 1).padStart(pad, '0')}`,
    slice: [card],
  }));
}

export function allocateUniquePdfFileName(
  stem: string,
  label: string,
  usedNames: Map<string, number>
): string {
  const baseKey = `${stem}_${label}`;
  const count = (usedNames.get(baseKey) ?? 0) + 1;
  usedNames.set(baseKey, count);
  return count === 1 ? `${baseKey}.pdf` : `${baseKey}_${count}.pdf`;
}

export async function buildSplitPdfs(params: {
  sources: readonly LoadedPdfSource[];
  cards: readonly PageCardItem[];
  config: SplitExportConfig;
}): Promise<OfficeFileItem[]> {
  if (params.cards.length === 0) throw new Error('当前画布暂无可拆分的页面');
  const groups = buildSplitGroups(params.cards, params.config);
  const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
  const groupBytesList = await pdfLibWorkerClient.call('assemblePdfGroups', {
    sources: params.sources.map((s) => ({ sourceId: s.sourceId, bytes: s.file.bytes })),
    groups: groups.map((g) => ({ cards: serializeCards(g.slice) })),
  });
  const stem = stripFileExtension(params.sources[0]?.file.name ?? 'document');
  const usedNames = new Map<string, number>();

  return groups.map((group, idx) =>
    createOfficeFileFromBytes({
      name: allocateUniquePdfFileName(stem, group.label, usedNames),
      bytes: groupBytesList[idx],
      sourceToolId: 'pdf-pages',
      sourceLabel: 'PDF 智能拆分',
      meta: { pageCount: group.slice.length },
    })
  );
}
