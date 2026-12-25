import React from 'react';
import { Copy, Download, Maximize, RefreshCw, Save, Scissors } from 'lucide-react';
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
import { formatBytes, formatDimensions } from '../../../shared/utils';
import type { CropResizeHostPort } from '../contracts';
import {
  INITIAL_CROP_STATE,
  useCropResizeController,
} from '../hooks/useCropResizeController';
import {
  finalizeCroppedCanvas,
  resolvePadDimensions,
  runAutoTrim,
  runLanczosResize,
  runPadCanvas,
} from '../services/cropResizeService';
import type { CropResizeRunResult, CropResizeTab } from '../types';
import { CropPanel } from './CropPanel';
import { CropStageCanvas } from './CropStageCanvas';
import { ResizeTrimPanel } from './ResizeTrimPanel';

const CROP_TABS: ReadonlyArray<AdaptiveTabItem<CropResizeTab>> = [
  { id: 'crop', label: '裁剪', title: '精准裁剪、证件照模板、拉直与蒙版', icon: <Scissors className="h-3.5 w-3.5 shrink-0" /> },
  { id: 'resize', label: '缩放裁边', title: '高清抗锯齿缩放、智能裁边与画布扩边', icon: <Maximize className="h-3.5 w-3.5 shrink-0" /> },
];

const CropResizeFooter: React.FC<{
  activeAsset: ImageAsset | null;
  assetsCount: number;
  lastResult: CropResizeRunResult | null;
  onReplaceSource: () => void;
  onCopy: () => void;
  onSave: () => void;
}> = ({ activeAsset, assetsCount, lastResult, onReplaceSource, onCopy, onSave }) => (
  <WorkspaceFooter>
    <div className="truncate font-mono text-2xs tabular-nums">
      {activeAsset
        ? lastResult
          ? `原图 ${formatBytes(activeAsset.originalSize)} · ${formatDimensions(activeAsset.width, activeAsset.height)} → ${formatDimensions(lastResult.width, lastResult.height)} · 输出 ${formatBytes(lastResult.bytes.byteLength)}`
          : `${activeAsset.name} · ${formatDimensions(activeAsset.width, activeAsset.height)} · 原图 ${formatBytes(activeAsset.originalSize)}`
        : '支持自由/比例/证件照裁剪、无级拉直、蒙版与高清抗锯齿缩放'}
    </div>
    <div className="flex shrink-0 items-center gap-1.5">
      {activeAsset && lastResult && (
        <>
          <button type="button" onClick={onReplaceSource} className="upm-btn-secondary h-7 whitespace-nowrap px-2 py-0 text-2xs">
            <RefreshCw className="h-3 w-3" />
            覆盖源图
          </button>
          <button type="button" onClick={onCopy} className="upm-btn-secondary h-7 whitespace-nowrap px-2 py-0 text-2xs">
            <Copy className="h-3 w-3" />
            复制
          </button>
          <button type="button" onClick={onSave} className="upm-btn-primary h-7 whitespace-nowrap px-2 py-0 text-2xs">
            <Save className="h-3 w-3" />
            另存为
          </button>
        </>
      )}
      <span className="font-mono text-ink-subtle tabular-nums">队列 {assetsCount} 张</span>
    </div>
  </WorkspaceFooter>
);

const CropResizeHeader: React.FC<{
  tab: CropResizeTab;
  port: CropResizeHostPort;
  onChangeTab: (t: CropResizeTab) => void;
}> = ({ tab, port, onChangeTab }) => (
  <WorkspaceHeader>
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <WorkspaceTitle
        title="裁剪缩放"
        activeTool={port.activeTool ?? 'crop'}
        orderedToolIds={port.orderedToolIds}
        showToolSwitcher={port.sidebarCollapsed}
        onSelectTool={port.onSelectTool}
        onOpenOnlineSearch={port.onOpenOnlineSearch}
      />
      <AdaptiveTabBar
        items={CROP_TABS}
        activeId={tab}
        onChange={onChangeTab}
        ariaLabel="裁剪缩放子视图"
        overflowButtonAriaLabel="更多裁剪缩放标签"
      />
    </div>
    <div className="flex shrink-0 items-center gap-1.5">
      <WorkspaceAssetQuickSwitcher
        assets={port.assets}
        activeAsset={port.activeAsset}
        onSelectAsset={port.onSelectAsset}
        onSelectAdjacent={port.onSelectAdjacent}
        onRemoveAsset={port.onRemoveAsset}
        onImportFiles={port.onImportFiles}
      />
      {port.onToggleInspector && (
        <InspectorToggleButton
          collapsed={Boolean(port.inspectorCollapsed)}
          onToggle={port.onToggleInspector}
        />
      )}
      <button type="button" disabled={port.assets.length === 0} onClick={port.onOpenExport} className="upm-btn-primary h-7 shrink-0 whitespace-nowrap px-2.5 py-0 text-xs">
        <Download className="h-3.5 w-3.5" />
        导出中心
      </button>
    </div>
  </WorkspaceHeader>
);

export interface CropResizeWorkspaceProps {
  port: CropResizeHostPort;
}

export const CropResizeWorkspace: React.FC<CropResizeWorkspaceProps> = ({ port }) => {
  const { activeAsset } = port;
  const c = useCropResizeController(port);
  const srcW = activeAsset?.width || 1000;
  const srcH = activeAsset?.height || 1000;
  const inspectorCollapsed = Boolean(port.inspectorCollapsed);
  const outputAfter = c.lastResult ?? activeAsset?.output ?? null;
  const crossToolAfterLabel =
    !c.lastResult && activeAsset?.output
      ? resolveCrossToolOutputLabel('crop', activeAsset.output, formatBytes(activeAsset.output.size))
      : null;

  return (
    <main className="relative flex min-w-0 flex-1 flex-col bg-canvas">
      <SidebarToggleButton collapsed={port.sidebarCollapsed} onToggle={port.onToggleSidebar} />
      <CropResizeHeader tab={c.tab} port={port} onChangeTab={c.setTab} />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col">
          {!activeAsset ? (
            <EmptyDropState
              onImportFiles={port.onImportFiles}
              onPasteClipboard={port.onPasteClipboard}
              onOpenOnlineSearch={port.onOpenOnlineSearch}
              onLoadDemoSample={port.onLoadDemoSample}
            />
          ) : (
            <>
              <WorkshopOutputHandoffBar
                asset={activeAsset}
                currentTool="crop"
                onAdoptAsSource={port.onPromoteOutputToSource ?? port.onReplaceSource}
                onClearOutput={port.onClearOutput}
                onPushToast={port.onPushToast}
              />
              {c.tab === 'crop' ? (
                <CropStageCanvas
                  activeAsset={activeAsset}
                  cropperRef={c.cropperRef}
                  cropStageRef={c.cropStageRef}
                  cropState={c.cropState}
                  cropPreviewMode={c.cropPreviewMode}
                  lastResult={c.lastResult}
                  onChangeCoords={c.setCoords}
                  onReturnToEdit={() => c.setCropPreviewMode('edit')}
                />
              ) : (
                <ImageCompareCanvas
                  beforeUrl={activeAsset.originalUrl}
                  afterUrl={outputAfter?.blobUrl}
                  beforeLabel={`原图 ${formatDimensions(activeAsset.width, activeAsset.height)}`}
                  afterLabel={
                    crossToolAfterLabel ??
                    (outputAfter ? `结果 ${formatDimensions(outputAfter.width, outputAfter.height)}` : '缩放/裁边结果')
                  }
                  width={activeAsset.width}
                  height={activeAsset.height}
                  afterWidth={outputAfter?.width}
                  afterHeight={outputAfter?.height}
                />
              )}
            </>
          )}
        </div>

        {!inspectorCollapsed && (c.tab === 'crop' ? (
          <CropPanel
            state={c.cropState}
            coords={c.coords}
            activeOp={c.activeOp}
            disabled={!activeAsset}
            onSelectPreset={c.handleSelectPreset}
            onChangeStraighten={c.handleStraighten}
            onRotate90={(d) => { c.setCropPreviewMode('edit'); c.cropperRef.current?.rotateImage(d); }}
            onFlip={(h, v) => { c.setCropPreviewMode('edit'); c.cropperRef.current?.flipImage(h, v); }}
            onToggleGrid={c.handleToggleGrid}
            onChangeMask={c.handleChangeMask}
            onChangeCoords={(patch) => {
              const next = { ...c.coords, ...patch };
              c.setCoords(next);
              c.cropperRef.current?.setCoordinates(next);
            }}
            onResetCrop={() => {
              c.setCropPreviewMode('edit');
              c.lastStraightenRef.current = 0;
              c.setCropState(INITIAL_CROP_STATE);
              c.cropperRef.current?.reset();
            }}
            onApplyCrop={() => {
              const canvas = c.cropperRef.current?.getCanvas();
              if (canvas) {
                void c.runAsyncOp('crop', () =>
                  finalizeCroppedCanvas(canvas, {
                    maskShape: c.cropState.maskShape,
                    maskRadiusPercent: c.cropState.maskRadiusPercent,
                    targetWidth: c.cropState.targetWidth,
                    targetHeight: c.cropState.targetHeight,
                  })
                );
              }
            }}
          />
        ) : (
          <ResizeTrimPanel
            subTab={c.resizeSubTab}
            onChangeSubTab={c.setResizeSubTab}
            state={c.resizeState}
            srcWidth={srcW}
            srcHeight={srcH}
            activeOp={c.activeOp}
            disabled={!activeAsset}
            batchCount={c.batchCount}
            hasSelection={c.hasSelection}
            batchProgress={c.batchProgress}
            onChange={c.patchResizeState}
            onChangeWidth={(w) => c.setResizeState((s) => ({ ...s, width: w, height: s.lockAspect ? Math.max(1, Math.round((w * srcH) / srcW)) : s.height }))}
            onChangeHeight={(h) => c.setResizeState((s) => ({ ...s, height: h, width: s.lockAspect ? Math.max(1, Math.round((h * srcW) / srcH)) : s.width }))}
            onSwapDimensions={() => c.setResizeState((s) => ({ ...s, width: s.height, height: s.width, lockAspect: s.width === s.height ? s.lockAspect : false }))}
            onApplyPercent={(pct) => c.setResizeState((s) => ({ ...s, percent: pct, width: Math.max(1, Math.round((srcW * pct) / 100)), height: Math.max(1, Math.round((srcH * pct) / 100)) }))}
            onApplyLongEdge={(edge) => {
              const ratio = edge / Math.max(srcW, srcH);
              c.setResizeState((s) => ({ ...s, longEdge: edge, width: Math.max(1, Math.round(srcW * ratio)), height: Math.max(1, Math.round(srcH * ratio)) }));
            }}
            onRunResize={() => void c.runAsyncOp('resize', () => runLanczosResize(activeAsset!, { width: c.resizeState.width, height: c.resizeState.height, method: c.resizeState.method, linearRGB: c.resizeState.linearRGB }))}
            onRunBatchResize={() => void c.handleRunBatchResize()}
            onCancelBatchResize={c.handleCancelBatchResize}
            onExportSlicesZip={() => void c.handleExportSlicesZip()}
            onRunAutoTrim={() => void c.runAsyncOp('trim', () => runAutoTrim(activeAsset!, { tolerance: c.resizeState.trimTolerance, padding: c.resizeState.trimPadding, mode: c.resizeState.trimMode }))}
            onRunPadCanvas={() => {
              const dims = resolvePadDimensions(srcW, srcH, c.resizeState.padRatio, c.resizeState.padWidth, c.resizeState.padHeight);
              void c.runAsyncOp('pad', () => runPadCanvas(activeAsset!, { targetWidth: dims.width, targetHeight: dims.height, backgroundColor: c.resizeState.padBackground }));
            }}
          />
        ))}
      </div>

      <CropResizeFooter
        activeAsset={activeAsset}
        assetsCount={port.assets.length}
        lastResult={c.lastResult}
        onReplaceSource={() => {
          if (!activeAsset || !c.lastResult) return;
          port.onReplaceSource(activeAsset.id, {
            bytes: c.lastResult.bytes, format: c.lastResult.format, mimeType: c.lastResult.mimeType,
            width: c.lastResult.width, height: c.lastResult.height,
          });
          port.onPushToast('已覆盖当前源图，可直接前往压缩或调色工坊继续处理', 'success');
        }}
        onCopy={() => c.lastResult && void port.onCopyBytes(c.lastResult.bytes, c.lastResult.mimeType)}
        onSave={() => activeAsset && c.lastResult && void port.onSaveBytes(c.lastResult.bytes, buildOutputFileName(activeAsset.name, c.lastResult.format, '{name}_crop', 1), c.lastResult.format)}
      />
    </main>
  );
};
