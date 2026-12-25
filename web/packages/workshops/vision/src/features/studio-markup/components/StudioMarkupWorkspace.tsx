import React from 'react';
import {
  Check,
  Copy,
  Download,
  EyeOff,
  Frame,
  Layers,
  Loader2,
  PenTool,
  Redo2,
  RefreshCw,
  Save,
  Stamp,
  Undo2,
  X,
} from 'lucide-react';
import {
  InspectorToggleButton,
  SidebarToggleButton,
  WorkspaceAssetQuickSwitcher,
  WorkspaceFooter,
  WorkspaceHeader,
  WorkspaceTitle,
  WorkshopOutputHandoffBar,
} from '../../../business';
import { AdaptiveTabBar, EmptyDropState, type AdaptiveTabItem } from '../../../shared/ui';
import { formatBytes } from '../../../shared/utils';
import type { StudioMarkupHostPort } from '../contracts';
import { useStudioMarkupController } from '../hooks/useStudioMarkupController';
import { getNextStepNumber, hasBadgeStepGap } from '../services/markupHistory';
import type { MarkupMode } from '../types';
import { MarkupAnnotatePanel, MarkupPrivacyPanel } from './MarkupAnnotatePanel';
import { MarkupCanvasStage } from './MarkupCanvasStage';
import { MarkupMockupPanel } from './MarkupMockupPanel';
import { MarkupWatermarkPanel } from './MarkupWatermarkPanel';

const MODE_TABS: ReadonlyArray<AdaptiveTabItem<MarkupMode>> = [
  { id: 'watermark', label: '水印', icon: <Stamp className="h-3.5 w-3.5 shrink-0" /> },
  { id: 'privacy', label: '打码', icon: <EyeOff className="h-3.5 w-3.5 shrink-0" /> },
  { id: 'annotate', label: '标注', icon: <PenTool className="h-3.5 w-3.5 shrink-0" /> },
  { id: 'mockup', label: '套壳', icon: <Frame className="h-3.5 w-3.5 shrink-0" /> },
];

const MarkupHeaderBar: React.FC<{
  port: StudioMarkupHostPort;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}> = (p) => (
  <WorkspaceHeader>
    <WorkspaceTitle
      title="水印标注"
      subtitle="· 四层自由叠加 · 原分辨率高清导出"
      activeTool={p.port.activeTool ?? 'markup'}
      orderedToolIds={p.port.orderedToolIds}
      showToolSwitcher={p.port.sidebarCollapsed}
      onSelectTool={p.port.onSelectTool}
      onOpenOnlineSearch={p.port.onOpenOnlineSearch}
    />
    <div className="flex shrink-0 items-center gap-1.5">
      <div
        role="group"
        aria-label="撤销重做"
        className="inline-flex h-7 shrink-0 items-center overflow-hidden rounded-lg border border-line/85 bg-surface-muted/70"
      >
        <button
          type="button"
          disabled={!p.canUndo}
          onClick={p.onUndo}
          className="upm-icon-btn h-7 w-7 rounded-none disabled:opacity-35"
          title="撤销 (Ctrl+Z)"
          aria-label="撤销"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <div className="h-3.5 w-[1px] bg-line/80" />
        <button
          type="button"
          disabled={!p.canRedo}
          onClick={p.onRedo}
          className="upm-icon-btn h-7 w-7 rounded-none disabled:opacity-35"
          title="重做 (Ctrl+Y)"
          aria-label="重做"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <WorkspaceAssetQuickSwitcher
        assets={p.port.assets}
        activeAsset={p.port.activeAsset}
        onSelectAsset={p.port.onSelectAsset}
        onSelectAdjacent={p.port.onSelectAdjacent}
        onRemoveAsset={p.port.onRemoveAsset}
        onImportFiles={p.port.onImportFiles}
      />
      {p.port.onToggleInspector && (
        <InspectorToggleButton
          collapsed={Boolean(p.port.inspectorCollapsed)}
          onToggle={p.port.onToggleInspector}
        />
      )}
      <button type="button" disabled={p.port.assets.length === 0} onClick={p.port.onOpenExport} className="upm-btn-primary h-7 shrink-0 whitespace-nowrap px-2.5 py-0 text-xs">
        <Download className="h-3.5 w-3.5" />
        导出中心
      </button>
    </div>
  </WorkspaceHeader>
);

const MarkupFooterBar: React.FC<{
  assetsCount: number;
  originalSize: number;
  watermarkCount: number;
  privacyCount: number;
  annotationCount: number;
  mockupEnabled: boolean;
  hasAsset: boolean;
  busy: boolean;
  onReplace: () => void;
  onCopy: () => void;
  onSave: () => void;
}> = (p) => (
  <WorkspaceFooter>
    <div className="truncate font-mono text-2xs text-ink-subtle tabular-nums">
      {p.hasAsset && p.originalSize > 0 ? `原图 ${formatBytes(p.originalSize)} · ` : ''}
      图层：水印 {p.watermarkCount} · 打码 {p.privacyCount} · 标注 {p.annotationCount} · 套壳 {p.mockupEnabled ? '开启' : '关闭'}
    </div>
    <div className="flex shrink-0 items-center gap-1.5">
      {p.hasAsset && (
        <>
          <button type="button" disabled={p.busy} onClick={p.onReplace} className="upm-btn-secondary h-7 whitespace-nowrap px-2 py-0 text-2xs">
            <RefreshCw className="h-3 w-3" />
            覆盖源图
          </button>
          <button type="button" disabled={p.busy} onClick={p.onCopy} className="upm-btn-secondary h-7 whitespace-nowrap px-2 py-0 text-2xs">
            <Copy className="h-3 w-3" />
            复制
          </button>
          <button type="button" disabled={p.busy} onClick={p.onSave} className="upm-btn-primary h-7 whitespace-nowrap px-2 py-0 text-2xs">
            <Save className="h-3 w-3" />
            另存为
          </button>
        </>
      )}
      <span className="font-mono text-ink-subtle tabular-nums">队列 {p.assetsCount} 张</span>
    </div>
  </WorkspaceFooter>
);

export interface StudioMarkupWorkspaceProps {
  port: StudioMarkupHostPort;
}

export const StudioMarkupWorkspace: React.FC<StudioMarkupWorkspaceProps> = ({ port }) => {
  const { activeAsset } = port;
  const c = useStudioMarkupController(port);

  return (
    <main className="relative flex min-w-0 flex-1 flex-col bg-canvas">
      <SidebarToggleButton collapsed={port.sidebarCollapsed} onToggle={port.onToggleSidebar} />
      <MarkupHeaderBar
        port={port}
        canUndo={c.history.past.length > 0}
        canRedo={c.history.future.length > 0}
        onUndo={c.handleUndo}
        onRedo={c.handleRedo}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col">
          {activeAsset ? (
            <>
              <WorkshopOutputHandoffBar
                asset={activeAsset}
                currentTool="markup"
                onAdoptAsSource={port.onPromoteOutputToSource ?? port.onReplaceSource}
                onClearOutput={port.onClearOutput}
                onPushToast={port.onPushToast}
              />
              <MarkupCanvasStage
                sourceImg={c.sourceImg}
                scene={c.scene}
                mode={c.mode}
                recommendedTheme={c.recommendedTheme}
                privacyKind={c.privacyKind}
                privacyStrength={c.privacyStrength}
                annotateTool={c.annotateTool}
                annotateColor={c.annotateColor}
                annotateStroke={c.annotateStroke}
                annotateFontSize={c.annotateFontSize}
                annotateText={c.annotateText}
                selectedId={c.selectedId}
                inlineEdit={c.inlineEdit}
                onSelectId={c.handleSelectId}
                onCommitScene={c.commit}
                onStartInlineEdit={c.setInlineEdit}
                onCommitInlineEdit={c.onCommitInlineEdit}
                onCancelInlineEdit={() => c.setInlineEdit(null)}
                onDuplicateSelected={c.handleDuplicateSelected}
                onDeleteSelected={c.handleDeleteSelected}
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

        {!port.inspectorCollapsed && (
          <aside aria-label="水印标注参数面板" className="flex w-[240px] min-[960px]:w-[268px] shrink-0 flex-col overflow-hidden border-l border-line/80 bg-sidebar/45">
            <div className="shrink-0 border-b border-line/80 p-2">
              <AdaptiveTabBar
                items={MODE_TABS}
                activeId={c.mode}
                onChange={c.setMode}
                ariaLabel="水印标注模式切换"
                itemClassName="px-2 py-1"
              />
            </div>

            <div className="nm-scroll-stable min-h-0 flex-1 overflow-y-auto p-2.5">
              {c.mode === 'watermark' && (
                <MarkupWatermarkPanel
                  tiled={c.scene.tiled}
                  selectedWatermark={c.selectedWatermark}
                  disabled={!activeAsset}
                  onUpdateTiled={c.onUpdateTiled}
                  onAddTextWatermark={c.onAddTextWatermark}
                  onAddImageWatermark={c.onAddImageWatermark}
                  onSnapNineGrid={c.onSnapNineGrid}
                  onUpdateSelectedWatermark={c.onUpdateSelectedWatermark}
                />
              )}
              {c.mode === 'privacy' && (
                <MarkupPrivacyPanel
                  kind={c.privacyKind}
                  strength={c.privacyStrength}
                  count={c.scene.privacies.length}
                  editingSelected={Boolean(c.selectedPrivacy)}
                  onChangeKind={c.onChangePrivacyKind}
                  onChangeStrength={c.onChangePrivacyStrength}
                  onClearPrivacies={() => c.commit({ ...c.scene, privacies: [] })}
                />
              )}
              {c.mode === 'annotate' && (
                <MarkupAnnotatePanel
                  tool={c.annotateTool}
                  color={c.annotateColor}
                  strokeWidth={c.annotateStroke}
                  fontSize={c.annotateFontSize}
                  text={c.annotateText}
                  nextStepNumber={getNextStepNumber(c.scene)}
                  count={c.scene.annotations.length}
                  hasBadgeGap={hasBadgeStepGap(c.scene)}
                  editingSelectedKind={c.selectedAnnotation?.kind ?? null}
                  onChangeTool={c.setAnnotateTool}
                  onChangeColor={c.onChangeAnnotateColor}
                  onChangeStroke={c.onChangeAnnotateStroke}
                  onChangeFontSize={c.onChangeAnnotateFontSize}
                  onChangeText={c.onChangeAnnotateText}
                  onRenumberBadges={c.onRenumberBadges}
                  onClearAnnotations={() => c.commit({ ...c.scene, annotations: [] })}
                />
              )}
              {c.mode === 'mockup' && (
                <MarkupMockupPanel
                  mockup={c.scene.mockup}
                  adaptivePalette={c.adaptivePalette}
                  disabled={!activeAsset}
                  onUpdateMockup={c.onUpdateMockup}
                  onOneClickSmartMockup={c.onOneClickSmartMockup}
                  onSelectAdaptiveBackground={c.onSelectAdaptiveBackground}
                />
              )}
            </div>

            <div className="shrink-0 space-y-1.5 border-t border-line/80 bg-sidebar/95 p-2.5">
              {c.batchProgress && (
                <div className="space-y-1 rounded-lg border border-line bg-canvas/85 px-2 py-1.5">
                  <div className="flex items-center justify-between text-3xs text-ink-muted">
                    <span>批量同步中 {c.batchProgress.done}/{c.batchProgress.total}</span>
                    <button type="button" onClick={c.cancelBatch} className="inline-flex items-center gap-0.5 text-danger hover:underline">
                      <X className="h-3 w-3" />
                      取消
                    </button>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{ width: `${Math.round((c.batchProgress.done / Math.max(1, c.batchProgress.total)) * 100)}%` }}
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={!activeAsset || c.busy}
                onClick={() => void c.runExport('apply')}
                className="upm-btn-primary w-full py-1.5 text-xs"
              >
                {c.busy && !c.batchProgress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {c.busy && !c.batchProgress ? '原分辨率合成中...' : '应用到当前图'}
              </button>

              {c.canBatchSync && (
                <button
                  type="button"
                  disabled={c.busy}
                  data-testid="markup-batch-sync-btn"
                  onClick={() => void c.runBatchSync()}
                  className="upm-btn-secondary w-full py-1.5 text-2xs"
                >
                  <Layers className="h-3.5 w-3.5" />
                  {c.hasPartialSelection
                    ? `同步水印/套壳至已选 (${c.batchTargets.length} 张)`
                    : `同步水印/套壳至队列 (${c.batchTargets.length} 张)`}
                </button>
              )}
            </div>
          </aside>
        )}
      </div>

      <MarkupFooterBar
        assetsCount={port.assets.length}
        originalSize={activeAsset?.originalSize ?? 0}
        watermarkCount={c.scene.watermarks.length + (c.scene.tiled.enabled ? 1 : 0)}
        privacyCount={c.scene.privacies.length}
        annotationCount={c.scene.annotations.length}
        mockupEnabled={c.scene.mockup.enabled}
        hasAsset={Boolean(activeAsset)}
        busy={c.busy}
        onReplace={() => void c.runExport('replace')}
        onCopy={() => void c.runExport('copy')}
        onSave={() => void c.runExport('save')}
      />
    </main>
  );
};
