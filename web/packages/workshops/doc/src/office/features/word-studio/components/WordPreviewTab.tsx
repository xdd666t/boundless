import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Images, Printer, ZoomIn, ZoomOut } from 'lucide-react';
import { createOfficeFileFromBytes, OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { cn, stripFileExtension } from '../../../shared/utils';
import { classifyWordError } from '../services/wordMarkdownHelpers';
import {
  convertDocxAllTextFormats,
  printCleanHtmlAsPdf,
  renderDocxPreviewInto,
} from '../services/wordStudioEngine';
import type { WordConvertedTexts, WordTextExportKind } from '../types';

export interface WordPreviewTabProps {
  sourceFile: OfficeFileItem;
  mediaCount?: number;
  zoom?: number;
  onChangeZoom?: (next: number) => void;
  onJumpToMedia?: () => void;
  onLoadError?: (message: string) => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory?: (entry: { toolId: ToolId; toolName: string; inputNames: string[]; outputNames: string[]; summary: string; status: 'success' | 'error' }) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

const WordTextExportPane: React.FC<{
  exportKind: WordTextExportKind;
  activeText: string;
  copied: boolean;
  outputFile: OfficeFileItem | null;
  sourceName: string;
  onChangeKind: (kind: WordTextExportKind) => void;
  onCopy: () => void;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory?: WordPreviewTabProps['onRecordHistory'];
  onToast: WordPreviewTabProps['onToast'];
}> = ({
  exportKind,
  activeText,
  copied,
  outputFile,
  sourceName,
  onChangeKind,
  onCopy,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => (
  <div className="space-y-2.5 rounded-2xl border border-line bg-surface p-3.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5">
        {([
          { id: 'markdown', label: 'Markdown (.md)' },
          { id: 'html', label: '净化 HTML' },
          { id: 'text', label: '纯文本 (.txt)' },
        ] as const).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onChangeKind(item.id)}
            className={cn(
              'whitespace-nowrap rounded-lg border px-2.5 py-1 text-2xs font-semibold transition',
              exportKind === item.id
                ? 'border-accent bg-accent text-accent-contrast'
                : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
            )}
          >
            {item.label}
          </button>
        ))}
      </div>
      <button type="button" onClick={onCopy} className="om-btn-secondary px-2.5 py-1 text-2xs">
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5 text-accent-ink" />}
        {copied ? '已复制' : '一键复制'}
      </button>
    </div>
    <textarea
      readOnly
      value={activeText}
      className="h-72 w-full resize-y rounded-xl border border-line bg-sidebar/40 p-3 font-mono text-2xs leading-relaxed text-ink focus:outline-none"
    />
    {outputFile && (
      <OutputActionBar
        outputs={[outputFile]}
        currentToolId="word-studio"
        passivePreview
        onSaveToTray={onAddToTray}
        onRelayToTool={onRelayToTool}
        onSaved={(msg) => {
          onRecordHistory?.({
            toolId: 'word-studio',
            toolName: 'Word 文档工坊',
            inputNames: [sourceName],
            outputNames: [outputFile.name],
            summary: `Word 导出 ${exportKind.toUpperCase()} 文本`,
            status: 'success',
          });
          onToast(msg, 'success');
        }}
      />
    )}
  </div>
);

export const WordPreviewTab: React.FC<WordPreviewTabProps> = ({
  sourceFile,
  mediaCount = 0,
  zoom: controlledZoom,
  onChangeZoom,
  onJumpToMedia,
  onLoadError,
  onAddToTray,
  onRelayToTool,
  onRecordHistory,
  onToast,
}) => {
  const bridge = usePlatform();
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const previewHostRef = useRef<HTMLDivElement | null>(null);
  const [subView, setSubView] = useState<'paper' | 'text'>('paper');
  const [localZoom, setLocalZoom] = useState(100);
  const zoom = controlledZoom ?? localZoom;
  const setZoom = (nextOrFn: number | ((prev: number) => number)) => {
    const next = typeof nextOrFn === 'function' ? nextOrFn(zoom) : nextOrFn;
    if (onChangeZoom) onChangeZoom(next);
    else setLocalZoom(next);
  };
  const [naturalSize, setNaturalSize] = useState({ width: 794, height: 420 });
  const [viewportWidth, setViewportWidth] = useState(760);
  const [rendering, setRendering] = useState(false);
  const [converted, setConverted] = useState<WordConvertedTexts | null>(null);
  const [exportKind, setExportKind] = useState<WordTextExportKind>('markdown');
  const [copied, setCopied] = useState(false);

  const measureRenderedPaper = useCallback(() => {
    const host = previewHostRef.current;
    if (!host) return;
    const section = host.querySelector('section') as HTMLElement | null;
    const w = Math.max(320, section?.offsetWidth || host.scrollWidth || 794);
    const h = Math.max(240, host.scrollHeight || section?.offsetHeight || 420);
    setNaturalSize({ width: w, height: h });
  }, []);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => setViewportWidth(Math.max(320, el.clientWidth));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [subView]);

  useEffect(() => {
    let cancelled = false;
    if (previewHostRef.current) previewHostRef.current.innerHTML = '';
    setRendering(true);
    setConverted(null);
    const run = async () => {
      try {
        const textPromise = convertDocxAllTextFormats(sourceFile.bytes);
        await new Promise<void>((resolve) => {
          if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
          else setTimeout(resolve, 0);
        });
        if (cancelled) return;
        const previewPromise = previewHostRef.current
          ? renderDocxPreviewInto(sourceFile.bytes, previewHostRef.current).then(() => {
              if (!cancelled) requestAnimationFrame(() => { if (!cancelled) measureRenderedPaper(); });
            })
          : Promise.resolve();
        const [texts] = await Promise.all([textPromise, previewPromise]);
        if (!cancelled) setConverted(texts);
      } catch (err) {
        if (!cancelled) {
          if (previewHostRef.current) previewHostRef.current.innerHTML = '';
          const msg = classifyWordError(err, sourceFile.name, sourceFile.bytes);
          if (onLoadError) onLoadError(msg);
          else onToast(msg, 'error');
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    };
    void run();
    return () => { cancelled = true; };
  }, [sourceFile, onLoadError, onToast, measureRenderedPaper]);

  const activeText = useMemo(() => {
    if (!converted) return '';
    if (exportKind === 'html') return converted.cleanHtml;
    if (exportKind === 'text') return converted.plainText;
    return converted.markdown;
  }, [converted, exportKind]);

  const outputFile = useMemo(() => {
    if (!converted) return null;
    const ext = exportKind === 'markdown' ? 'md' : exportKind === 'html' ? 'html' : 'txt';
    return createOfficeFileFromBytes({
      name: `${stripFileExtension(sourceFile.name)}.${ext}`,
      bytes: new TextEncoder().encode(activeText),
      sourceLabel: 'Word 工坊',
    });
  }, [converted, exportKind, sourceFile.name, activeText]);

  const handleCopy = async () => {
    if (!activeText) return;
    try {
      await bridge.copyText(activeText);
      setCopied(true);
      onToast('已复制导出文本到剪贴板', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('剪贴板不可用，请直接保存文件', 'warning');
    }
  };

  const handlePrint = () => {
    if (!converted) return;
    try {
      const title = stripFileExtension(sourceFile.name);
      printCleanHtmlAsPdf(converted.cleanHtml, title);
      onRecordHistory?.({
        toolId: 'word-studio',
        toolName: 'Word 文档工坊',
        inputNames: [sourceFile.name],
        outputNames: [`${title}.pdf`],
        summary: '打印 / 另存为 PDF',
        status: 'success',
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : '打印预览失败', 'error');
    }
  };

  const charCount = converted ? converted.plainText.replace(/\s+/g, '').length : 0;
  const fitScale = Math.min(1, Math.max(0.35, (viewportWidth - 36) / Math.max(320, naturalSize.width)));
  const effectiveScale = fitScale * (zoom / 100);
  const scaledW = Math.ceil(naturalSize.width * effectiveScale);
  const scaledH = Math.ceil(naturalSize.height * effectiveScale);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-line bg-sidebar/60 p-0.5 text-2xs">
            {([
              { id: 'paper', label: '高保真纸张预览' },
              { id: 'text', label: '文本导出 (MD/HTML/TXT)' },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubView(item.id)}
                className={cn(
                  'whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition',
                  subView === item.id ? 'bg-accent text-accent-contrast shadow-sm' : 'text-ink-muted hover:text-ink'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          {rendering ? (
            <span className="text-3xs text-ink-subtle">解析渲染中...</span>
          ) : (
            <div className="flex items-center gap-1.5 text-3xs text-ink-subtle">
              <span className="font-mono tabular-nums">约 {charCount} 字</span>
              <span>·</span>
              {mediaCount > 0 && onJumpToMedia ? (
                <button
                  type="button"
                  onClick={onJumpToMedia}
                  className="inline-flex items-center gap-1 rounded bg-accent-soft px-1.5 py-0.5 font-medium text-accent-ink hover:bg-accent/20"
                >
                  <Images className="h-3 w-3" />
                  {mediaCount} 张内嵌图
                </button>
              ) : (
                <span>{mediaCount} 张内嵌图</span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          {subView === 'paper' && (
            <>
              <button type="button" onClick={() => setZoom((z) => Math.max(60, z - 15))} className="om-icon-btn h-7 w-7" aria-label="缩小预览">
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(100)}
                title="点击重置缩放至 100%"
                aria-label="重置缩放至 100%"
                className="w-11 rounded px-1 py-0.5 text-center font-mono text-2xs text-ink-muted tabular-nums hover:bg-surface-hover hover:text-ink"
              >
                {zoom}%
              </button>
              <button type="button" onClick={() => setZoom((z) => Math.min(150, z + 15))} className="om-icon-btn h-7 w-7" aria-label="放大预览">
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button type="button" disabled={!converted} onClick={handlePrint} className="om-btn-primary ml-1 px-3 py-1 text-2xs">
            <Printer className="h-3.5 w-3.5" />
            打印 / 另存 PDF
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        className={cn(
          'max-h-[460px] w-full overflow-auto rounded-2xl border border-line bg-sidebar/70 p-4',
          subView !== 'paper' && 'hidden'
        )}
      >
        <div className="mx-auto" style={{ width: scaledW, minHeight: scaledH }}>
          <div
            ref={previewHostRef}
            className="om-docx-paper-host text-slate-900"
            style={{ width: naturalSize.width, transform: `scale(${effectiveScale})`, transformOrigin: 'top left' }}
          />
        </div>
      </div>

      {subView === 'text' && converted && (
        <WordTextExportPane
          exportKind={exportKind}
          activeText={activeText}
          copied={copied}
          outputFile={outputFile}
          sourceName={sourceFile.name}
          onChangeKind={setExportKind}
          onCopy={() => void handleCopy()}
          onAddToTray={onAddToTray}
          onRelayToTool={onRelayToTool}
          onRecordHistory={onRecordHistory}
          onToast={onToast}
        />
      )}
    </div>
  );
};
