import React, { useEffect } from 'react';
import { Code2, Copy, Download, Grid3x3, RefreshCw, Repeat, Save } from 'lucide-react';
import {
  buildOutputFileName,
  ImageCompareCanvas,
  InspectorToggleButton,
  resolveCrossToolOutputLabel,
  SidebarToggleButton,
  WorkspaceAssetQuickSwitcher,
  WorkspaceFooter,
  WorkspaceHeader,
  WorkspaceTitle,
  WorkshopOutputHandoffBar,
  type ImageAsset,
} from '../../../business';
import { AdaptiveTabBar, EmptyDropState, type AdaptiveTabItem } from '../../../shared/ui';
import { cn, formatBytes, formatPercentDelta } from '../../../shared/utils';
import type { FormatFactoryHostPort } from '../contracts';
import { useFormatFactoryPrefs } from '../hooks/useFormatFactoryPrefs';
import { useFormatFactoryRunner } from '../hooks/useFormatFactoryRunner';
import {
  NON_BROWSER_PREVIEW_FORMATS,
  type FormatFactoryTab,
} from '../types';
import { BatchConvertTab } from './BatchConvertTab';
import { IconKitTab } from './IconKitTab';
import { PdfBase64Tab } from './PdfBase64Tab';

const TABS: ReadonlyArray<AdaptiveTabItem<FormatFactoryTab>> = [
  { id: 'convert', label: '互转', title: '10 种主流与专业格式 · 本地极速转换', icon: <Repeat className="h-3.5 w-3.5 shrink-0" /> },
  { id: 'icons', label: '图标', title: 'Favicon / App 多尺寸图标套件 ZIP', icon: <Grid3x3 className="h-3.5 w-3.5 shrink-0" /> },
  { id: 'pdf-base64', label: 'PDF·码', title: '多图合并 PDF 与 Base64 / SVG 双向工坊', icon: <Code2 className="h-3.5 w-3.5 shrink-0" /> },
];

export interface FormatFactoryWorkspaceProps {
  port: FormatFactoryHostPort;
}

const FormatFactoryFooterBar: React.FC<{
  activeAsset: ImageAsset | null;
  assetsCount: number;
  port: FormatFactoryHostPort;
}> = ({ activeAsset, assetsCount, port }) => {
  const output = activeAsset?.output ?? null;
  const sizeIncreased = Boolean(activeAsset && output && output.size > activeAsset.originalSize);
  const sizeReduced = Boolean(activeAsset && output && output.size < activeAsset.originalSize);

  return (
    <WorkspaceFooter>
      <div className="min-w-0 truncate font-mono text-2xs tabular-nums">
        {activeAsset ? (
          output ? (
            <span>
              原图 {activeAsset.format.toUpperCase()} {formatBytes(activeAsset.originalSize)} →{' '}
              <strong className="text-ink">
                {output.format.toUpperCase()} {formatBytes(output.size)}
              </strong>{' '}
              <span
                className={cn(
                  'font-semibold',
                  sizeReduced ? 'text-success' : sizeIncreased ? 'text-warning' : 'text-ink-subtle'
                )}
              >
                ({formatPercentDelta(activeAsset.originalSize, output.size)})
              </span>
            </span>
          ) : (
            `${activeAsset.name} · ${activeAsset.format.toUpperCase()} · 原图 ${formatBytes(activeAsset.originalSize)}`
          )
        ) : (
          '支持 PNG / JPG / WebP / AVIF / JXL / QOI / TIFF / BMP / ICO / SVG 本地互转，支持 HEIC 导入与多图合并 PDF'
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {activeAsset && output && (
          <>
            {port.onReplaceSource && (
              <button
                type="button"
                onClick={() => {
                  port.onReplaceSource?.(activeAsset.id, {
                    bytes: output.bytes,
                    format: output.format,
                    mimeType: output.mimeType,
                    width: output.width,
                    height: output.height,
                  });
                  port.onPushToast(`已将 ${output.format.toUpperCase()} 转换结果覆盖当前源图`, 'success');
                }}
                className="upm-btn-secondary whitespace-nowrap px-2 py-0.5 text-2xs"
              >
                <RefreshCw className="h-3 w-3" />
                覆盖源图
              </button>
            )}
            <button
              type="button"
              onClick={() => void port.onCopyBytes(output.bytes, output.mimeType)}
              className="upm-btn-secondary whitespace-nowrap px-2 py-0.5 text-2xs"
            >
              <Copy className="h-3 w-3" />
              复制
            </button>
            <button
              type="button"
              onClick={() =>
                void port.onSaveBytes(
                  output.bytes,
                  buildOutputFileName(activeAsset.name, output.format, '{name}', 1),
                  output.format
                )
              }
              className="upm-btn-primary whitespace-nowrap px-2 py-0.5 text-2xs"
            >
              <Save className="h-3 w-3" />
              另存为
            </button>
          </>
        )}
        <span className="font-mono text-ink-subtle tabular-nums">队列 {assetsCount} 张</span>
      </div>
    </WorkspaceFooter>
  );
};

export const FormatFactoryWorkspace: React.FC<FormatFactoryWorkspaceProps> = ({ port }) => {
  const { activeAsset, assets, selectedAssetIds } = port;
  const { tab, selectTab, options, setOptions, updateOptions } = useFormatFactoryPrefs(port);

  useEffect(() => {
    if (activeAsset && activeAsset.format !== 'svg' && options.targetFormat === 'svg') {
      setOptions((prev) => ({ ...prev, targetFormat: 'webp' }));
    }
  }, [activeAsset?.id, activeAsset?.format, options.targetFormat, setOptions]);

  const hasSelection = selectedAssetIds.length > 0;
  const batchTargets = hasSelection
    ? assets.filter((a) => selectedAssetIds.includes(a.id))
    : assets;

  const runner = useFormatFactoryRunner(port, options, batchTargets);
  const inspectorCollapsed = Boolean(port.inspectorCollapsed);
  const isOpaqueTarget = options.targetFormat === 'jpg' || options.targetFormat === 'bmp';
  const output = activeAsset?.output ?? null;
  const isCompatPreview = Boolean(
    output && NON_BROWSER_PREVIEW_FORMATS.has(output.format.toLowerCase())
  );
  const crossToolLabel = output
    ? resolveCrossToolOutputLabel('format', output, formatBytes(output.size))
    : null;
  const afterLabel =
    crossToolLabel ?? (output ? `转换后 (${output.format.toUpperCase()})` : '转换结果');

  return (
    <main className="relative flex min-w-0 flex-1 flex-col bg-canvas">
      <SidebarToggleButton collapsed={port.sidebarCollapsed} onToggle={port.onToggleSidebar} />

      <WorkspaceHeader>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <WorkspaceTitle
            title="格式转换"
            activeTool={port.activeTool ?? 'format'}
            orderedToolIds={port.orderedToolIds}
            showToolSwitcher={port.sidebarCollapsed}
            onSelectTool={port.onSelectTool}
            onOpenOnlineSearch={port.onOpenOnlineSearch}
          />
          <AdaptiveTabBar
            items={TABS}
            activeId={tab}
            onChange={selectTab}
            ariaLabel="格式转换子视图"
            overflowButtonAriaLabel="更多格式转换标签"
          />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <WorkspaceAssetQuickSwitcher
            assets={assets}
            activeAsset={activeAsset}
            onSelectAsset={port.onSelectAsset}
            onSelectAdjacent={port.onSelectAdjacent}
            onRemoveAsset={port.onRemoveAsset}
            onImportFiles={port.onImportFiles}
          />
          {tab !== 'pdf-base64' && port.onToggleInspector && (
            <InspectorToggleButton
              collapsed={inspectorCollapsed}
              onToggle={port.onToggleInspector}
            />
          )}
          <button
            type="button"
            disabled={assets.length === 0}
            onClick={port.onOpenExport}
            className="upm-btn-primary shrink-0 whitespace-nowrap py-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            导出中心
          </button>
        </div>
      </WorkspaceHeader>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {tab === 'convert' && (
          <>
            <div className="flex min-w-0 flex-1 flex-col">
              {activeAsset ? (
                <>
                  <WorkshopOutputHandoffBar
                    asset={activeAsset}
                    currentTool="format"
                    onAdoptAsSource={port.onPromoteOutputToSource ?? port.onReplaceSource}
                    onClearOutput={port.onClearOutput}
                    onPushToast={port.onPushToast}
                  />
                  <ImageCompareCanvas
                    beforeUrl={activeAsset.originalUrl}
                    afterUrl={output?.blobUrl}
                    beforeLabel={`原图 (${activeAsset.format.toUpperCase()})`}
                    afterLabel={afterLabel}
                    width={activeAsset.width}
                    height={activeAsset.height}
                    afterWidth={output?.width}
                    afterHeight={output?.height}
                    backdropColor={isOpaqueTarget ? options.backgroundColor : null}
                    overlay={
                      isCompatPreview && output ? (
                        <div
                          data-testid="compat-preview-badge"
                          className="pointer-events-none absolute bottom-14 left-3 z-20 rounded-lg border border-white/15 bg-slate-950/85 px-2.5 py-1 text-3xs font-medium text-amber-200"
                        >
                          PNG 兼容预览（实际导出为标准 {output.format.toUpperCase()} 文件）
                        </div>
                      ) : undefined
                    }
                  />
                </>
              ) : (
                <EmptyDropState
                  onImportFiles={port.onImportFiles}
                  onPasteClipboard={port.onPasteClipboard}
                  onOpenOnlineSearch={port.onOpenOnlineSearch}
                  onLoadDemoSample={port.onLoadDemoSample}
                />
              )}
            </div>
            {!inspectorCollapsed && (
              <BatchConvertTab
                activeAsset={activeAsset}
                options={options}
                busy={runner.busy}
                batchCount={batchTargets.length}
                hasSelection={hasSelection}
                batchProgress={runner.batchProgress}
                onChange={updateOptions}
                onConvertSingle={() => void runner.handleConvertSingle()}
                onConvertBatch={() => void runner.handleConvertBatch()}
                onCancelBatch={runner.handleCancelBatch}
              />
            )}
          </>
        )}

        {tab === 'icons' && (
          <IconKitTab
            activeAsset={activeAsset}
            inspectorCollapsed={inspectorCollapsed}
            onImportFiles={port.onImportFiles}
            onPasteClipboard={port.onPasteClipboard}
            onOpenOnlineSearch={port.onOpenOnlineSearch}
            onLoadDemoSample={port.onLoadDemoSample}
            onSaveBytes={port.onSaveBytes}
            onCopyText={port.onCopyText}
            onPushToast={port.onPushToast}
          />
        )}

        {tab === 'pdf-base64' && (
          <PdfBase64Tab
            assets={assets}
            activeAsset={activeAsset}
            onImportFiles={port.onImportFiles}
            onPasteClipboard={port.onPasteClipboard}
            onOpenOnlineSearch={port.onOpenOnlineSearch}
            onLoadDemoSample={port.onLoadDemoSample}
            onGoCompress={port.onSelectTool ? () => port.onSelectTool?.('compress') : undefined}
            onReorderAssets={port.onReorderAssets}
            onSaveBytes={port.onSaveBytes}
            onCopyText={port.onCopyText}
            onImportDataUrl={port.onImportDataUrl}
            onImportSvgCode={port.onImportSvgCode}
            onPushToast={port.onPushToast}
          />
        )}
      </div>

      <FormatFactoryFooterBar activeAsset={activeAsset} assetsCount={assets.length} port={port} />
    </main>
  );
};
