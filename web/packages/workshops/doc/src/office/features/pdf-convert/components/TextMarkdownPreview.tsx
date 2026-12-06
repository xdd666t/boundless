import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { createOfficeFileFromBytes, OutputActionBar, type OfficeFileItem, type ToolId } from '../../../business';
import { usePlatform } from '../../../shared/platform';
import { ToggleSwitch } from '../../../shared/ui';
import { cn, stripFileExtension } from '../../../shared/utils';
import { buildMarkdownFromPages, buildPlainTextFromPages } from '../services/pdfTextStructurer';
import type { PageStructuredContent } from '../types';

export interface TextMarkdownPreviewProps {
  pages: readonly PageStructuredContent[];
  sourceName: string;
  onAddToTray: (files: OfficeFileItem[]) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onToast: (text: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const TextMarkdownPreview: React.FC<TextMarkdownPreviewProps> = ({
  pages,
  sourceName,
  onAddToTray,
  onRelayToTool,
  onToast,
}) => {
  const bridge = usePlatform();
  const [format, setFormat] = useState<'md' | 'txt'>('md');
  const [includePageHeadings, setIncludePageHeadings] = useState(true);
  const [activePage, setActivePage] = useState<'all' | number>('all');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setActivePage('all');
  }, [pages]);

  const displayedPages = useMemo(
    () => (activePage === 'all' ? pages : pages.filter((p) => p.pageNum === activePage)),
    [pages, activePage]
  );

  const textOutput = useMemo(
    () =>
      format === 'md'
        ? buildMarkdownFromPages(displayedPages, includePageHeadings)
        : buildPlainTextFromPages(displayedPages, includePageHeadings),
    [displayedPages, format, includePageHeadings]
  );

  const outputFile = useMemo(() => {
    const encoder = new TextEncoder();
    const pageTag = activePage === 'all' ? '' : `_p${activePage}`;
    return createOfficeFileFromBytes({
      name: `${stripFileExtension(sourceName)}${pageTag}.${format}`,
      bytes: encoder.encode(textOutput),
      sourceLabel: 'PDF 转换',
    });
  }, [sourceName, activePage, format, textOutput]);

  const handleCopy = async () => {
    try {
      await bridge.copyText(textOutput);
      setCopied(true);
      onToast(activePage === 'all' ? '已复制全文到剪贴板' : `已复制第 ${activePage} 页内容到剪贴板`, 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('无法访问剪贴板，请直接手动复制或导出文件', 'warning');
    }
  };

  const copyLabel = copied ? '已复制' : activePage === 'all' ? '一键复制全文' : `复制第 ${activePage} 页`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {([
            { id: 'md', label: 'Markdown (.md)' },
            { id: 'txt', label: '纯文本 (.txt)' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFormat(tab.id)}
              className={cn(
                'whitespace-nowrap rounded-lg border px-2.5 py-1 text-2xs font-semibold transition',
                format === tab.id
                  ? 'border-accent bg-accent text-accent-contrast'
                  : 'border-line bg-sidebar/50 text-ink-muted hover:text-ink'
              )}
            >
              {tab.label}
            </button>
          ))}

          {pages.length > 1 && (
            pages.length <= 8 ? (
              <div className="flex items-center gap-1 border-l border-line pl-2">
                <button
                  type="button"
                  onClick={() => setActivePage('all')}
                  className={cn(
                    'whitespace-nowrap rounded-md px-2 py-0.5 text-3xs font-semibold transition',
                    activePage === 'all'
                      ? 'bg-accent-soft text-accent-ink'
                      : 'text-ink-muted hover:bg-surface-hover'
                  )}
                >
                  全部
                </button>
                {pages.map((p) => (
                  <button
                    key={p.pageNum}
                    type="button"
                    onClick={() => setActivePage(p.pageNum)}
                    className={cn(
                      'whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-3xs font-semibold transition',
                      activePage === p.pageNum
                        ? 'bg-accent-soft text-accent-ink'
                        : 'text-ink-muted hover:bg-surface-hover'
                    )}
                  >
                    P{p.pageNum}
                  </button>
                ))}
              </div>
            ) : (
              <select
                aria-label="按页筛选预览"
                value={activePage === 'all' ? 'all' : String(activePage)}
                onChange={(e) => setActivePage(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                className="om-input w-auto py-1 text-2xs"
              >
                <option value="all">全部（{pages.length} 页）</option>
                {pages.map((p) => (
                  <option key={p.pageNum} value={String(p.pageNum)}>
                    第 {p.pageNum} 页
                  </option>
                ))}
              </select>
            )
          )}
        </div>

        <div className="flex items-center gap-2">
          <ToggleSwitch
            checked={includePageHeadings}
            onChange={setIncludePageHeadings}
            label="保留页码标题"
            className="border-0 bg-transparent px-1 py-0"
          />
          <button type="button" onClick={() => void handleCopy()} className="om-btn-secondary whitespace-nowrap px-2.5 py-1 text-2xs">
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5 text-accent-ink" />}
            {copyLabel}
          </button>
        </div>
      </div>

      <textarea
        readOnly
        value={textOutput || '（未能从此 PDF 中提取到文本层，若为纯扫描件建议使用「PDF → Word 高保真嵌入」或「PDF 转图片」）'}
        className="h-64 w-full resize-y rounded-2xl border border-line bg-surface p-3.5 font-mono text-xs leading-relaxed text-ink focus:border-accent focus:outline-none"
      />

      <OutputActionBar
        outputs={[outputFile]}
        currentToolId="pdf-convert"
        onSaveToTray={onAddToTray}
        onRelayToTool={onRelayToTool}
        onSaved={(msg) => onToast(msg, 'success')}
      />
      <div className="flex items-center gap-1.5 text-3xs text-ink-subtle">
        <Download className="h-3 w-3" />
        {activePage === 'all'
          ? `共提取 ${pages.length} 页 · ${textOutput.length} 字符`
          : `当前显示第 ${activePage} 页 · ${textOutput.length} 字符（共 ${pages.length} 页）`}
      </div>
    </div>
  );
};
