import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createOfficeFileFromBytes,
  FileDropZone,
  OutputActionBar,
  parsePageRanges,
  useConsumePendingFiles,
  useToolPreferences,
  type OfficeFileItem,
} from '../../../business';
import { ProgressBar } from '../../../shared/ui';
import { stripFileExtension } from '../../../shared/utils';
import type { PdfConvertWorkspaceProps } from '../contracts';
import {
  buildEditableDocxBytes,
  buildVisualDocxFromPdf,
  convertPdfToPptx,
  extractEmbeddedImagesFromPdf,
  extractStructuredPagesFromPdf,
  probePdfPageCount,
  revokeExtractedImageUrls,
} from '../services/pdfConvertEngines';
import { classifyConvertPdfError, detectScannedPages } from '../services/pdfTextStructurer';
import type {
  ConvertProgress,
  ConvertTarget,
  ExtractedImageItem,
  PageStructuredContent,
  PdfConvertLoadError,
  PptAspectMode,
  PptScalePreset,
  ScanDetectionSummary,
  WordConvertMode,
} from '../types';
import { ConvertOptionsPanel } from './ConvertOptionsPanel';
import { ConvertErrorCard, ScannedPdfGuideBanner } from './ConvertStatusBanners';
import { ConvertTargetCards } from './ConvertTargetCards';
import { ExtractedImagesGrid } from './ExtractedImagesGrid';
import { TextMarkdownPreview } from './TextMarkdownPreview';

interface ConvertTaskOutcome {
  binaryOutput?: OfficeFileItem;
  pages?: PageStructuredContent[];
  images?: ExtractedImageItem[];
  scanSummary?: ScanDetectionSummary;
  historyOutputs: string[];
  historySummary: string;
  toastMessage?: string;
  toastLevel?: 'success' | 'warning';
}

async function executeWordTarget(params: {
  sourceFile: OfficeFileItem;
  wordMode: WordConvertMode;
  selectedPages?: number[];
  onProgress: (p: ConvertProgress) => void;
  signal: AbortSignal;
}): Promise<ConvertTaskOutcome> {
  const { sourceFile, wordMode, selectedPages, onProgress, signal } = params;
  const base = stripFileExtension(sourceFile.name);
  if (wordMode === 'visual') {
    const bytes = await buildVisualDocxFromPdf({ bytes: sourceFile.bytes, title: base, selectedPages, onProgress, signal });
    const out = createOfficeFileFromBytes({ name: `${base}_高保真.docx`, bytes, sourceLabel: 'PDF 转 Word' });
    return { binaryOutput: out, historyOutputs: [out.name], historySummary: '转 Word (高保真原版式)', toastMessage: '高保真 Word (.docx) 生成完成！', toastLevel: 'success' };
  }
  const pages = await extractStructuredPagesFromPdf({ bytes: sourceFile.bytes, selectedPages, onProgress, signal });
  const scanSummary = detectScannedPages(pages);
  if (scanSummary.isLikelyScanned && scanSummary.effectiveTextPages === 0) {
    return {
      scanSummary,
      historyOutputs: [],
      historySummary: '',
      toastMessage: '检测到该文档疑似纯扫描件（无文字层），建议改用高保真原版式 Word',
      toastLevel: 'warning',
    };
  }
  const bytes = await buildEditableDocxBytes(pages, base, signal);
  const out = createOfficeFileFromBytes({ name: `${base}.docx`, bytes, sourceLabel: 'PDF 转 Word' });
  return {
    binaryOutput: out,
    scanSummary: scanSummary.isLikelyScanned ? scanSummary : undefined,
    historyOutputs: [out.name],
    historySummary: '转 Word (可编辑排版)',
    toastMessage: scanSummary.isLikelyScanned ? '大部分页面无文字层，建议改用高保真原版式 Word' : 'Word (.docx) 生成完成！',
    toastLevel: scanSummary.isLikelyScanned ? 'warning' : 'success',
  };
}

async function executeConvertTarget(params: {
  sourceFile: OfficeFileItem;
  target: ConvertTarget;
  wordMode: WordConvertMode;
  pptAspect: PptAspectMode;
  pptScale: PptScalePreset;
  includeSpeakerNotes: boolean;
  selectedPages?: number[];
  onProgress: (p: ConvertProgress) => void;
  signal: AbortSignal;
}): Promise<ConvertTaskOutcome> {
  const { sourceFile, target, wordMode, pptAspect, pptScale, includeSpeakerNotes, selectedPages, onProgress, signal } = params;
  const base = stripFileExtension(sourceFile.name);

  if (target === 'word') {
    return executeWordTarget({ sourceFile, wordMode, selectedPages, onProgress, signal });
  }
  if (target === 'ppt') {
    const bytes = await convertPdfToPptx({ bytes: sourceFile.bytes, sourceName: sourceFile.name, aspect: pptAspect, scale: pptScale, includeSpeakerNotes, selectedPages, onProgress, signal });
    const out = createOfficeFileFromBytes({ name: `${base}.pptx`, bytes, sourceLabel: 'PDF 转 PPT' });
    return {
      binaryOutput: out,
      historyOutputs: [out.name],
      historySummary: `转 PPT (${pptAspect}, ${pptScale}x${includeSpeakerNotes ? ', 含演讲者备注' : ''})`,
      toastMessage: includeSpeakerNotes ? 'PPT (.pptx) 生成完成，已自动写入演讲者备注！' : 'PPT (.pptx) 生成完成！',
      toastLevel: 'success',
    };
  }
  if (target === 'text') {
    const pages = await extractStructuredPagesFromPdf({ bytes: sourceFile.bytes, selectedPages, onProgress, signal });
    const scanSummary = detectScannedPages(pages);
    return {
      pages,
      scanSummary: scanSummary.isLikelyScanned ? scanSummary : undefined,
      historyOutputs: scanSummary.effectiveTextPages > 0 ? [`${base}.md`] : [],
      historySummary: `提取 ${pages.length} 页结构化文本`,
      toastMessage: scanSummary.isLikelyScanned ? '检测到大部分页面无文字层，疑似纯扫描件' : `已提取 ${pages.length} 页文本内容`,
      toastLevel: scanSummary.isLikelyScanned ? 'warning' : 'success',
    };
  }
  const images = await extractEmbeddedImagesFromPdf({ bytes: sourceFile.bytes, sourceName: sourceFile.name, selectedPages, onProgress, signal });
  return {
    images,
    historyOutputs: images.map((i) => i.file.name),
    historySummary: `无损提取 ${images.length} 张内嵌原图`,
    toastMessage: images.length > 0 ? `已无损提取 ${images.length} 张去重原图` : undefined,
    toastLevel: 'success',
  };
}

interface PdfConvertPersistedPrefs extends Record<string, unknown> {
  target: ConvertTarget;
  wordMode: WordConvertMode;
  pptAspect: PptAspectMode;
  pptScale: PptScalePreset;
  includeSpeakerNotes: boolean;
  hideTinyImages: boolean;
}

const DEFAULT_PDF_CONVERT_PREFS: PdfConvertPersistedPrefs = {
  target: 'word',
  wordMode: 'editable',
  pptAspect: '16x9',
  pptScale: 2,
  includeSpeakerNotes: true,
  hideTinyImages: false,
};

function sanitizePdfConvertPrefs(
  raw: Record<string, unknown>,
  d: PdfConvertPersistedPrefs
): PdfConvertPersistedPrefs {
  const validTargets: readonly ConvertTarget[] = ['word', 'ppt', 'text', 'images'];
  return {
    target: validTargets.includes(raw.target as ConvertTarget) ? (raw.target as ConvertTarget) : d.target,
    wordMode: raw.wordMode === 'editable' || raw.wordMode === 'visual' ? raw.wordMode : d.wordMode,
    pptAspect: raw.pptAspect === '16x9' || raw.pptAspect === 'auto' ? raw.pptAspect : d.pptAspect,
    pptScale: raw.pptScale === 1.5 || raw.pptScale === 2 ? raw.pptScale : d.pptScale,
    includeSpeakerNotes: typeof raw.includeSpeakerNotes === 'boolean' ? raw.includeSpeakerNotes : d.includeSpeakerNotes,
    hideTinyImages: typeof raw.hideTinyImages === 'boolean' ? raw.hideTinyImages : d.hideTinyImages,
  };
}

export const PdfConvertWorkspace: React.FC<PdfConvertWorkspaceProps> = ({
  pendingFiles,
  onConsumePendingFiles,
  trayFiles,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const [sourceFile, setSourceFile] = useState<OfficeFileItem | null>(null);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [probing, setProbing] = useState(false);
  const [loadError, setLoadError] = useState<PdfConvertLoadError | null>(null);
  const [prefs, updatePrefs] = useToolPreferences('pdf-convert', DEFAULT_PDF_CONVERT_PREFS, sanitizePdfConvertPrefs);
  const { target, wordMode, pptAspect, pptScale, includeSpeakerNotes, hideTinyImages } = prefs;
  const [pageRangeText, setPageRangeText] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ConvertProgress | null>(null);
  const [binaryOutput, setBinaryOutput] = useState<OfficeFileItem | null>(null);
  const [structuredPages, setStructuredPages] = useState<PageStructuredContent[] | null>(null);
  const [extractedImages, setExtractedImages] = useState<ExtractedImageItem[]>([]);
  const [scannedImages, setScannedImages] = useState(false);
  const [scanNotice, setScanNotice] = useState<ScanDetectionSummary | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const imagesRef = useRef<ExtractedImageItem[]>([]);
  const loadSeqRef = useRef(0);
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearOutputs = useCallback(() => {
    abortRef.current?.abort();
    revokeExtractedImageUrls(imagesRef.current);
    imagesRef.current = [];
    setBinaryOutput(null);
    setStructuredPages(null);
    setExtractedImages([]);
    setScannedImages(false);
    setScanNotice(null);
  }, []);

  useEffect(() => {
    if (unmountTimerRef.current !== null) {
      clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
    return () => {
      unmountTimerRef.current = setTimeout(() => {
        abortRef.current?.abort();
        revokeExtractedImageUrls(imagesRef.current);
        imagesRef.current = [];
        unmountTimerRef.current = null;
      }, 0);
    };
  }, []);

  const handleLoadPdf = useCallback((files: readonly OfficeFileItem[]) => {
    if (running) return;
    const pdf = files.find((f) => f.extension === 'pdf');
    if (!pdf) return;
    clearOutputs();
    setLoadError(null);
    setPageRangeText('');
    setTotalPages(null);
    setSourceFile(pdf);
    setProbing(true);
    const seq = ++loadSeqRef.current;
    void probePdfPageCount(pdf.bytes)
      .then((count) => { if (loadSeqRef.current === seq) setTotalPages(count); })
      .catch((err) => { if (loadSeqRef.current === seq) setLoadError(classifyConvertPdfError(err)); })
      .finally(() => { if (loadSeqRef.current === seq) setProbing(false); });
  }, [clearOutputs, running]);

  useConsumePendingFiles(pendingFiles, onConsumePendingFiles, handleLoadPdf);

  const parsedRange = useMemo(() => {
    if (!pageRangeText.trim()) return { pages: undefined as number[] | undefined, error: null as string | null };
    const res = parsePageRanges(pageRangeText, Math.max(1, totalPages ?? 1));
    return { pages: res.error ? undefined : res.pages, error: res.error };
  }, [pageRangeText, totalPages]);

  const runConvert = async (override?: { target: ConvertTarget; wordMode: WordConvertMode }) => {
    if (!sourceFile || running || loadError || parsedRange.error) return;
    const execTarget = override?.target ?? target;
    const execWordMode = override?.wordMode ?? wordMode;
    clearOutputs();
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const outcome = await executeConvertTarget({
        sourceFile, target: execTarget, wordMode: execWordMode, pptAspect, pptScale,
        includeSpeakerNotes, selectedPages: parsedRange.pages, onProgress: setProgress, signal: controller.signal,
      });
      if (controller.signal.aborted) {
        if (outcome.images) revokeExtractedImageUrls(outcome.images);
        onToast('已取消转换任务', 'info');
        return;
      }
      if (outcome.binaryOutput) setBinaryOutput(outcome.binaryOutput);
      if (outcome.pages) setStructuredPages(outcome.pages);
      if (outcome.scanSummary) setScanNotice(outcome.scanSummary);
      if (outcome.images) {
        imagesRef.current = outcome.images;
        setExtractedImages(outcome.images);
        setScannedImages(true);
      }
      if (outcome.historyOutputs.length > 0) {
        onRecordHistory({
          toolId: 'pdf-convert', toolName: 'PDF 转换与原图提取',
          inputNames: [sourceFile.name], outputNames: outcome.historyOutputs,
          summary: outcome.historySummary, status: 'success',
        });
      }
      if (outcome.toastMessage) onToast(outcome.toastMessage, outcome.toastLevel ?? 'success');
    } catch (err) {
      if (controller.signal.aborted || (err as Error)?.name === 'AbortError') {
        onToast('已取消转换任务', 'info');
      } else {
        const classified = classifyConvertPdfError(err);
        setLoadError(classified);
        onToast(classified.message, 'error');
      }
    } finally {
      setRunning(false);
      setProgress(null);
    }
  };

  return (
    <div className="space-y-3">
      <ConvertTargetCards
        selected={target}
        compact={Boolean(sourceFile)}
        disabled={running}
        onSelect={(t) => { updatePrefs({ target: t }); clearOutputs(); }}
      />

      <FileDropZone
        acceptedExtensions={['pdf']}
        trayFiles={trayFiles}
        onFilesSelected={handleLoadPdf}
        onRejectedFiles={(names) => onToast(`仅支持 PDF 文档，已忽略：${names.join(', ')}`, 'warning')}
        title={sourceFile ? `当前文档：${sourceFile.name}${totalPages ? `（${totalPages} 页）` : ''}` : '拖入或点击选择一份 PDF 文档'}
        subtitle="支持转换为可编辑 Word / 演示 PPT / Markdown，或无损提取 PDF 内嵌原图"
        compact={Boolean(sourceFile)}
      />

      {sourceFile && loadError && (
        <ConvertErrorCard
          error={loadError}
          onUnlock={() => onRelayToTool('pdf-security', [sourceFile])}
          onRepair={() => onRelayToTool('pdf-compress', [sourceFile])}
          onClear={() => { clearOutputs(); setLoadError(null); setSourceFile(null); setTotalPages(null); }}
        />
      )}

      {sourceFile && !loadError && (
        <ConvertOptionsPanel
          target={target}
          wordMode={wordMode}
          pptAspect={pptAspect}
          pptScale={pptScale}
          includeSpeakerNotes={includeSpeakerNotes}
          totalPages={totalPages}
          pageRangeText={pageRangeText}
          rangeError={parsedRange.error}
          running={running}
          probing={probing}
          onChangeWordMode={(m) => { updatePrefs({ wordMode: m }); clearOutputs(); }}
          onChangePptAspect={(a) => { updatePrefs({ pptAspect: a }); clearOutputs(); }}
          onChangePptScale={(s) => { updatePrefs({ pptScale: s }); clearOutputs(); }}
          onChangeSpeakerNotes={(v) => { updatePrefs({ includeSpeakerNotes: v }); clearOutputs(); }}
          onChangePageRange={(v) => { setPageRangeText(v); clearOutputs(); }}
          onConvert={() => void runConvert()}
        />
      )}

      {running && progress && (
        <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
          <ProgressBar
            value={Math.round((progress.current / Math.max(1, progress.total)) * 100)}
            label={progress.stage}
            detail={`${progress.current}/${progress.total}`}
            className="flex-1"
          />
          <button type="button" onClick={() => abortRef.current?.abort()} className="om-btn-secondary px-2.5 py-1 text-xs">
            取消
          </button>
        </div>
      )}

      {scanNotice && sourceFile && (
        <ScannedPdfGuideBanner
          summary={scanNotice}
          onRelayToOcr={() => onRelayToTool('doc-ocr', [sourceFile])}
          onSwitchVisualWord={() => {
            updatePrefs({ target: 'word', wordMode: 'visual' });
            void runConvert({ target: 'word', wordMode: 'visual' });
          }}
          onRelayToImages={() => onRelayToTool('pdf-to-image', [sourceFile])}
        />
      )}

      {binaryOutput && (
        <OutputActionBar
          outputs={[binaryOutput]}
          currentToolId="pdf-convert"
          onSaveToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onSaved={(msg) => onToast(msg, 'success')}
        />
      )}

      {structuredPages && sourceFile && (
        <TextMarkdownPreview
          pages={structuredPages}
          sourceName={sourceFile.name}
          onAddToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onToast={onToast}
        />
      )}

      <ExtractedImagesGrid
        images={extractedImages}
        sourceFile={sourceFile}
        hasScanned={scannedImages}
        hideTinyIcons={hideTinyImages}
        onChangeHideTinyIcons={(v) => updatePrefs({ hideTinyImages: v })}
        onAddToTray={onAddToTray}
        onRelayToTool={onRelayToTool}
        onToast={onToast}
      />
    </div>
  );
};
