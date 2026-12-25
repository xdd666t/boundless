import React, { useCallback } from 'react';
import { Download } from 'lucide-react';
import {
  ImageCompareCanvas,
  InspectorToggleButton,
  resolveCrossToolOutputLabel,
  SidebarToggleButton,
  WorkspaceAssetQuickSwitcher,
  WorkspaceHeader,
  WorkspaceTitle,
  WorkshopOutputHandoffBar,
} from '../../../business';
import { EmptyDropState } from '../../../shared/ui';
import { formatBytes } from '../../../shared/utils';
import type { CompressLabHostPort } from '../contracts';
import { useCompressLabController } from '../hooks/useCompressLabController';
import { normalizeFormatKey } from '../services/compressFormatHelpers';
import { CompressControlPanel } from './CompressControlPanel';
import { CompressFooterBar } from './CompressFooterBar';

export interface CompressLabWorkspaceProps {
  port: CompressLabHostPort;
}

export const CompressLabWorkspace: React.FC<CompressLabWorkspaceProps> = ({ port }) => {
  const { activeAsset, assets } = port;
  const ctrl = useCompressLabController(port);

  const isKeptOriginal = Boolean(ctrl.preview?.keptOriginal);
  const activeOutputUrl = isKeptOriginal
    ? null
    : (ctrl.preview?.blobUrl ?? activeAsset?.output?.blobUrl ?? null);
  const activeOutputSize = isKeptOriginal
    ? null
    : (ctrl.preview?.size ?? activeAsset?.output?.size ?? null);
  const activeHeatmapUrl = isKeptOriginal ? null : (ctrl.preview?.heatmapUrl ?? null);
  const activeOutputWidth = isKeptOriginal
    ? undefined
    : (ctrl.preview?.width ?? activeAsset?.output?.width);
  const activeOutputHeight = isKeptOriginal
    ? undefined
    : (ctrl.preview?.height ?? activeAsset?.output?.height);
  const crossToolLabel =
    !ctrl.preview && activeOutputSize !== null
      ? resolveCrossToolOutputLabel('compress', activeAsset?.output, formatBytes(activeOutputSize))
      : null;
  const afterLabel =
    crossToolLabel ?? (activeOutputSize !== null ? `压缩后 · ${formatBytes(activeOutputSize)}` : '压缩后');
  const inspectorCollapsed = Boolean(port.inspectorCollapsed);
  const isSvgAsset = Boolean(activeAsset && normalizeFormatKey(activeAsset.format) === 'svg');
  const canRequestHeatmap = Boolean(ctrl.preview && !isKeptOriginal && !isSvgAsset);

  const onRunCompress = useCallback(() => { void ctrl.handleRunCompress(); }, [ctrl.handleRunCompress]);
  const onRunTargetSize = useCallback((kb: number) => { void ctrl.handleRunTargetSize(kb); }, [ctrl.handleRunTargetSize]);
  const onRunArena = useCallback(() => { void ctrl.handleRunArena(); }, [ctrl.handleRunArena]);
  const onRunBatch = useCallback(() => { void ctrl.handleRunBatch(); }, [ctrl.handleRunBatch]);
  const onRequestHeatmap = useCallback(() => { void ctrl.handleRequestHeatmap(); }, [ctrl.handleRequestHeatmap]);
  const onCopyFooter = useCallback((b: Uint8Array, m: string) => { void port.onCopyBytes(b, m); }, [port.onCopyBytes]);
  const onSaveFooter = useCallback((b: Uint8Array, n: string, e: string) => { void port.onSaveBytes(b, n, e); }, [port.onSaveBytes]);

  return (
    <main className="relative flex min-w-0 flex-1 flex-col bg-canvas">
      <SidebarToggleButton collapsed={port.sidebarCollapsed} onToggle={port.onToggleSidebar} />

      <WorkspaceHeader>
        <WorkspaceTitle
          title="智能压缩"
          subtitle="· JPG / PNG / WebP / AVIF 智能体积瘦身与画质对比"
          activeTool={port.activeTool ?? 'compress'}
          orderedToolIds={port.orderedToolIds}
          showToolSwitcher={port.sidebarCollapsed}
          onSelectTool={port.onSelectTool}
          onOpenOnlineSearch={port.onOpenOnlineSearch}
        />
        <div className="flex shrink-0 items-center gap-1.5">
          <WorkspaceAssetQuickSwitcher
            assets={assets}
            activeAsset={activeAsset}
            onSelectAsset={port.onSelectAsset}
            onSelectAdjacent={port.onSelectAdjacent}
            onRemoveAsset={port.onRemoveAsset}
            onImportFiles={port.onImportFiles}
          />
          {port.onToggleInspector && (
            <InspectorToggleButton
              collapsed={inspectorCollapsed}
              onToggle={port.onToggleInspector}
            />
          )}
          <button
            type="button"
            disabled={assets.length === 0}
            onClick={port.onOpenExport}
            className="upm-btn-primary h-7 shrink-0 whitespace-nowrap px-2.5 py-0 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            导出中心
          </button>
        </div>
      </WorkspaceHeader>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col">
          {activeAsset ? (
            <>
              <WorkshopOutputHandoffBar
                asset={activeAsset}
                currentTool="compress"
                onAdoptAsSource={port.onPromoteOutputToSource ?? port.onReplaceSource}
                onClearOutput={port.onClearOutput}
                onPushToast={port.onPushToast}
              />
              <ImageCompareCanvas
                beforeUrl={activeAsset.originalUrl}
                afterUrl={activeOutputUrl}
                heatmapUrl={activeHeatmapUrl}
                canRequestHeatmap={canRequestHeatmap}
                heatmapBusy={ctrl.heatmapBusy}
                onRequestHeatmap={onRequestHeatmap}
                diffRatio={ctrl.preview?.diffRatio}
                beforeLabel={`原图 · ${formatBytes(activeAsset.originalSize)}`}
                afterLabel={afterLabel}
                width={activeAsset.width}
                height={activeAsset.height}
                afterWidth={activeOutputWidth}
                afterHeight={activeOutputHeight}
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
          <CompressControlPanel
            params={ctrl.params}
            effectiveEngine={ctrl.effectiveEngine}
            isSvgAsset={isSvgAsset}
            activePreset={ctrl.activePreset}
            livePreview={ctrl.livePreview}
            autoPreviewEligible={ctrl.autoPreviewEligible}
            livePreviewBusy={ctrl.livePreviewBusy}
            targetKb={ctrl.targetKb}
            busy={ctrl.busy}
            arenaBusy={ctrl.arenaBusy}
            isProcessing={ctrl.isProcessing}
            batchProgress={ctrl.batchProgress}
            batchCount={ctrl.batchTargetsCount}
            isPartialBatch={ctrl.isPartialBatch}
            arenaResults={ctrl.arenaResults}
            arenaRunSeq={ctrl.arenaRunSeq}
            activeArenaEngine={ctrl.activeArenaEngine}
            disabled={!activeAsset}
            onChangeParams={ctrl.handleChangeParams}
            onApplyPreset={ctrl.handleApplyPreset}
            onToggleLivePreview={ctrl.handleToggleLivePreview}
            onChangeTargetKb={ctrl.setTargetKb}
            onRunCompress={onRunCompress}
            onRunTargetSize={onRunTargetSize}
            onRunArena={onRunArena}
            onAdoptArena={ctrl.handleAdoptArena}
            onRunBatch={onRunBatch}
            onCancelBatch={ctrl.handleCancelBatch}
          />
        )}
      </div>

      <CompressFooterBar
        activeAsset={activeAsset}
        assetsCount={assets.length}
        preview={ctrl.preview}
        isProcessing={ctrl.isProcessing}
        canReplaceSource={Boolean(port.onReplaceSource)}
        onRunArena={onRunArena}
        onCopy={onCopyFooter}
        onReplaceSource={ctrl.handleReplaceSource}
        onSave={onSaveFooter}
      />
    </main>
  );
};
