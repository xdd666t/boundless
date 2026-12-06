import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createOfficeFileFromBytes,
  createOfficeFileFromNativeFile,
  FileDropZone,
  formatRejectedFilesNotice,
  getCompatibleToolsForExtension,
  OutputActionBar,
  useConsumePendingFiles,
  useToolPreferences,
  useWorkflowRuntime,
  type OfficeFileItem,
} from '../../../business';
import { isEditableEventTarget, useDeferredUnmount } from '../../../shared/hooks';
import { usePlatform } from '../../../shared/platform';
import { cn, getFileExtension } from '../../../shared/utils';
import type { PdfPagesWorkspaceProps } from '../contracts';
import { usePdfPagesCanvas } from '../hooks/usePdfPagesCanvas';
import {
  buildMergedPdf,
  buildSplitPdfs,
  renderHighResSinglePage,
} from '../services/pdfPagesEngine';
import { computeSplitPreviewGroups } from '../services/pdfPagesTransforms';
import type { PageCardItem, SplitMode } from '../types';
import { PageCardGrid } from './PageCardGrid';
import { PagePreviewLightbox, type PagePreviewState } from './PagePreviewLightbox';
import { SourceFilesStrip } from './SourceFilesStrip';
import { SplitExportPanel } from './SplitExportPanel';

function hasOpenModalOverlay(): boolean {
  return Boolean(document.querySelector('[aria-modal="true"]'));
}

interface PdfPagesPersistedPrefs extends Record<string, unknown> {
  splitMode: SplitMode;
  chunkSize: number;
  showSplitPreview: boolean;
}

const DEFAULT_PDF_PAGES_PREFS: PdfPagesPersistedPrefs = {
  splitMode: 'selected',
  chunkSize: 2,
  showSplitPreview: true,
};

function sanitizePdfPagesPrefs(
  raw: Record<string, unknown>,
  defaults: PdfPagesPersistedPrefs
): PdfPagesPersistedPrefs {
  const validModes: readonly SplitMode[] = ['selected', 'ranges', 'chunk', 'odd-even', 'single'];
  const splitMode = validModes.includes(raw.splitMode as SplitMode) ? (raw.splitMode as SplitMode) : defaults.splitMode;
  const chunkSize =
    typeof raw.chunkSize === 'number' && Number.isFinite(raw.chunkSize)
      ? Math.min(999, Math.max(1, Math.round(raw.chunkSize)))
      : defaults.chunkSize;
  const showSplitPreview = typeof raw.showSplitPreview === 'boolean' ? raw.showSplitPreview : defaults.showSplitPreview;
  return { splitMode, chunkSize, showSplitPreview };
}

async function classifyIncomingFiles(
  items: readonly { name: string; readBytes: () => Promise<Uint8Array> }[]
): Promise<{ accepted: OfficeFileItem[]; routable: OfficeFileItem[]; unsupported: string[] }> {
  const accepted: OfficeFileItem[] = [];
  const routable: OfficeFileItem[] = [];
  const unsupported: string[] = [];
  for (const entry of items) {
    const ext = getFileExtension(entry.name);
    if (ext === 'pdf') {
      accepted.push(createOfficeFileFromBytes({ name: entry.name, bytes: await entry.readBytes(), sourceToolId: 'local' }));
    } else if (getCompatibleToolsForExtension(ext, 'pdf-pages').length > 0) {
      routable.push(createOfficeFileFromBytes({ name: entry.name, bytes: await entry.readBytes(), sourceToolId: 'local' }));
    } else {
      unsupported.push(entry.name);
    }
  }
  return { accepted, routable, unsupported };
}

function useCanvasKeyboardShortcuts(params: {
  enabled: boolean;
  canUndo: boolean;
  selectedCount: number;
  hasPreview: boolean;
  onUndo: () => void;
  onDeleteSelected: () => void;
}) {
  const { enabled, canUndo, selectedCount, hasPreview, onUndo, onDeleteSelected } = params;
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (hasPreview || isEditableEventTarget(e.target) || hasOpenModalOverlay()) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        if (!canUndo) return;
        e.preventDefault();
        onUndo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedCount > 0) {
        e.preventDefault();
        onDeleteSelected();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, canUndo, selectedCount, hasPreview, onUndo, onDeleteSelected]);
}

function isFileDragEvent(e: React.DragEvent): boolean {
  return Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));
}

function useHighResPagePreview(
  isWorkspaceActive: boolean,
  onToast: PdfPagesWorkspaceProps['onToast']
) {
  const [previewState, setPreviewState] = useState<PagePreviewState | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const previewSeqRef = useRef(0);

  const revokeCurrentUrl = useCallback(() => {
    previewSeqRef.current += 1;
    if (!previewUrlRef.current) return;
    URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
  }, []);

  const closePreview = useCallback(() => {
    revokeCurrentUrl();
    setPreviewState(null);
  }, [revokeCurrentUrl]);

  useDeferredUnmount(revokeCurrentUrl);
  useEffect(() => { if (!isWorkspaceActive) closePreview(); }, [isWorkspaceActive, closePreview]);

  const openPreviewCard = useCallback(
    async (sources: readonly { sourceId: string; file: OfficeFileItem }[], card: PageCardItem) => {
      const src = sources.find((s) => s.sourceId === card.sourceId);
      if (!src) return;
      const seq = ++previewSeqRef.current;
      try {
        const url = await renderHighResSinglePage(src.file.bytes, card.sourcePageIndex, card.rotation);
        if (seq !== previewSeqRef.current) { URL.revokeObjectURL(url); return; }
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = url;
        const rotText = card.rotation !== 0 ? `（已旋转 ${card.rotation}°）` : '';
        setPreviewState({ url, label: `${src.file.name} · 第 ${card.sourcePageIndex + 1} 页${rotText}` });
      } catch {
        if (seq === previewSeqRef.current) onToast('高清预览渲染失败', 'error');
      }
    },
    [onToast]
  );

  return { previewState, closePreview, openPreviewCard };
}

export const PdfPagesWorkspace: React.FC<PdfPagesWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const bridge = usePlatform();
  const { isWorkspaceActive = true, onSmartRouteFiles } = useWorkflowRuntime();
  const [outputs, setOutputs] = useState<OfficeFileItem[]>([]);
  const clearOutputs = useCallback(() => setOutputs([]), []);
  const canvas = usePdfPagesCanvas(onToast, clearOutputs);

  const [prefs, updatePrefs] = useToolPreferences('pdf-pages', DEFAULT_PDF_PAGES_PREFS, sanitizePdfPagesPrefs);
  const { splitMode, chunkSize, showSplitPreview } = prefs;
  const [rangeText, setRangeText] = useState('1-2');
  const [busy, setBusy] = useState(false);
  const [canvasDragOver, setCanvasDragOver] = useState(false);
  const userEditedRangeRef = useRef(false);
  const { previewState, closePreview, openPreviewCard } = useHighResPagePreview(isWorkspaceActive, onToast);

  useEffect(() => {
    if (userEditedRangeRef.current || canvas.cards.length === 0) return;
    setRangeText(canvas.cards.length === 1 ? '1' : '1-2');
  }, [canvas.cards.length]);

  const handlePendingPdfs = useCallback(
    (incoming: OfficeFileItem[]) => {
      clearOutputs();
      void canvas.addPdfFiles(incoming);
    },
    [canvas.addPdfFiles, clearOutputs]
  );

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, handlePendingPdfs);

  const selectedCount = useMemo(
    () => canvas.cards.filter((c) => c.selected).length,
    [canvas.cards]
  );

  const availableTrayPdfs = useMemo(() => {
    const loadedIds = new Set(canvas.sources.map((s) => s.file.id));
    return trayFiles.filter((f) => f.extension === 'pdf' && !loadedIds.has(f.id));
  }, [trayFiles, canvas.sources]);

  const splitPreview = useMemo(
    () => computeSplitPreviewGroups(canvas.cards, { mode: splitMode, rangeText, chunkSize }),
    [canvas.cards, splitMode, rangeText, chunkSize]
  );

  useCanvasKeyboardShortcuts({
    enabled: isWorkspaceActive && canvas.sources.length > 0,
    canUndo: canvas.canUndo,
    selectedCount,
    hasPreview: Boolean(previewState),
    onUndo: canvas.undo,
    onDeleteSelected: () => {
      canvas.deleteSelected();
      onToast(`已删除 ${selectedCount} 页，可按 Ctrl+Z 撤销`, 'info');
    },
  });

  const dispatchClassified = (res: { accepted: OfficeFileItem[]; routable: OfficeFileItem[]; unsupported: string[] }) => {
    if (res.accepted.length > 0) void canvas.addPdfFiles(res.accepted);
    if (res.routable.length > 0) {
      if (onSmartRouteFiles) onSmartRouteFiles(res.routable, 'wrong-format');
      else onToast(formatRejectedFilesNotice('PDF', res.routable.map((f) => f.name)), 'warning');
    }
    if (res.unsupported.length > 0) onToast(formatRejectedFilesNotice('PDF', res.unsupported), 'warning');
  };

  const handleBrowseMore = async () => {
    const picked = await bridge.openFileDialog({
      title: '追加 PDF 文档',
      multiple: true,
      binary: true,
      filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
    });
    const res = await classifyIncomingFiles(
      picked
        .filter((i) => Boolean(i.bytes))
        .map((i) => ({ name: i.fileName, readBytes: async () => i.bytes! }))
    );
    dispatchClassified(res);
  };

  const handleDropNativeFiles = async (fileList: FileList) => {
    const res = await classifyIncomingFiles(
      Array.from(fileList).map((raw) => ({
        name: raw.name,
        readBytes: async () => (await createOfficeFileFromNativeFile(raw, 'local')).bytes,
      }))
    );
    dispatchClassified(res);
  };

  const runExport = async (kind: 'merge' | 'split') => {
    if (busy) return;
    setBusy(true);
    try {
      const files =
        kind === 'merge'
          ? [await buildMergedPdf({ sources: canvas.sources, cards: canvas.cards })]
          : await buildSplitPdfs({
              sources: canvas.sources,
              cards: canvas.cards,
              config: { mode: splitMode, rangeText, chunkSize },
            });
      setOutputs(files);
      onRecordHistory({
        toolId: 'pdf-pages',
        toolName: 'PDF 页面工坊',
        inputNames: canvas.sources.map((s) => s.file.name),
        outputNames: files.map((f) => f.name),
        summary: kind === 'merge' ? `合并编排导出 ${canvas.cards.length} 页 PDF` : `智能拆分导出 ${files.length} 份 PDF`,
        status: 'success',
      });
      onToast(kind === 'merge' ? `已生成 ${files[0].name}` : `拆分完成，共生成 ${files.length} 份 PDF`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '导出失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (canvas.sources.length === 0) {
    return (
      <FileDropZone
        acceptedExtensions={['pdf']}
        multiple
        title="拖入 1 份或多份 PDF，可视化混排合并与智能拆分"
        subtitle="缩略图拖拽重排 · 旋转/复制/插空白页 · 双面扫描交叉穿插 · 5 种智能拆分模式"
        trayFiles={trayFiles}
        onFilesSelected={(files) => { clearOutputs(); void canvas.addPdfFiles(files); }}
        onRejectedFiles={(names) => onToast(formatRejectedFilesNotice('PDF', names), 'warning')}
      />
    );
  }

  return (
    <div
      onDragOver={(e) => {
        if (!isFileDragEvent(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!canvasDragOver) setCanvasDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setCanvasDragOver(false);
      }}
      onDrop={(e) => {
        if (!isFileDragEvent(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setCanvasDragOver(false);
        if (e.dataTransfer.files?.length) void handleDropNativeFiles(e.dataTransfer.files);
      }}
      className={cn(
        'space-y-4 rounded-2xl transition-shadow',
        canvasDragOver && 'ring-2 ring-accent ring-offset-2 ring-offset-canvas'
      )}
    >
      <SourceFilesStrip
        sources={canvas.sources}
        totalCanvasPages={canvas.cards.length}
        selectedCount={selectedCount}
        canUndo={canvas.canUndo}
        undoCount={canvas.undoCount}
        trayPdfCount={availableTrayPdfs.length}
        onAddMorePdf={() => void handleBrowseMore()}
        onAddFromTray={() => void canvas.addPdfFiles(availableTrayPdfs)}
        onDropNativeFiles={(list) => void handleDropNativeFiles(list)}
        onReorderSources={canvas.reorderSources}
        onSortSourcesNaturally={canvas.sortSourcesByName}
        onInterleaveSources={canvas.interleaveSources}
        onRemoveSource={canvas.removeSource}
        onUndo={canvas.undo}
        onResetOriginalPages={canvas.resetOriginal}
        onSelectAll={canvas.selectAll}
        onClearSelection={canvas.clearSelection}
        onInvertSelection={canvas.invertSelection}
        onSelectOdd={canvas.selectOddPages}
        onSelectEven={canvas.selectEvenPages}
        onRotateSelected={canvas.rotateSelected}
        onDeleteSelected={canvas.deleteSelected}
      />

      <PageCardGrid
        sources={canvas.sources}
        cards={canvas.cards}
        splitPreview={splitPreview}
        showSplitPreview={showSplitPreview && splitMode !== 'selected'}
        onReorder={canvas.reorderCards}
        onToggleSelect={canvas.toggleSelect}
        onRotate={canvas.rotateCard}
        onDuplicate={canvas.duplicateCard}
        onInsertBlankAfter={canvas.insertBlankAfter}
        onInsertStandaloneBlank={canvas.insertStandaloneBlank}
        onResetOriginalPages={canvas.resetOriginal}
        onDelete={canvas.deleteCard}
        onPreview={(card) => void openPreviewCard(canvas.sources, card)}
      />

      <SplitExportPanel
        totalPages={canvas.cards.length}
        selectedCount={selectedCount}
        splitMode={splitMode}
        rangeText={rangeText}
        chunkSize={chunkSize}
        splitPreview={splitPreview}
        showSplitPreview={showSplitPreview}
        busy={busy}
        onChangeSplitMode={(m) => { updatePrefs({ splitMode: m }); clearOutputs(); }}
        onChangeRangeText={(val) => { userEditedRangeRef.current = true; setRangeText(val); clearOutputs(); }}
        onChangeChunkSize={(val) => { updatePrefs({ chunkSize: val }, { immediate: false }); clearOutputs(); }}
        onToggleSplitPreview={() => updatePrefs({ showSplitPreview: !showSplitPreview })}
        onExportMerged={() => void runExport('merge')}
        onExportSplit={() => void runExport('split')}
      />

      {outputs.length > 0 && (
        <OutputActionBar
          outputs={outputs}
          currentToolId="pdf-pages"
          zipFileName="pdf_split_outputs.zip"
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, 'success')}
        />
      )}

      <PagePreviewLightbox previewState={previewState} onClose={closePreview} />
    </div>
  );
};
