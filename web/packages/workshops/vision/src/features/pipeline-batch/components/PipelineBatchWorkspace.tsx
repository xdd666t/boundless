import React, { useEffect, useMemo, useState } from 'react';
import { Archive, Check, Download, FolderOutput } from 'lucide-react';
import {
  InspectorToggleButton,
  SidebarToggleButton,
  WorkspaceAssetQuickSwitcher,
  WorkspaceFooter,
  WorkspaceHeader,
  WorkspaceTitle,
  type PipelineRecipe,
} from '../../../business';
import { EmptyDropState } from '../../../shared/ui';
import type { PipelineBatchHostPort } from '../contracts';
import { usePipelineExecution } from '../hooks/usePipelineExecution';
import { usePipelineRecipeState } from '../hooks/usePipelineRecipeState';
import { buildPipelineExportFiles, buildPipelineZipBytesAsync } from '../services/pipelineRunnerService';
import { formatStepSummaryLabel } from '../services/renameAndRecipeService';
import type { PipelineItemResult } from '../types';
import { PipelineDryRunCard } from './PipelineDryRunCard';
import { PipelinePreviewLightbox } from './PipelinePreviewLightbox';
import { PipelineResultsTable } from './PipelineResultsTable';
import { PipelineSidebarPanel } from './PipelineSidebarPanel';

export interface PipelineBatchWorkspaceProps {
  port: PipelineBatchHostPort;
}

const PipelineWorkspaceHeaderBar: React.FC<{ port: PipelineBatchHostPort }> = ({ port }) => (
  <WorkspaceHeader>
    <WorkspaceTitle
      title="批量流水线"
      subtitle={`· 7 大积木自由编排 · 5 套大师配方 · ${port.workerConcurrency} 线程并发批处理`}
      activeTool={port.activeTool ?? 'pipeline'}
      orderedToolIds={port.orderedToolIds}
      showToolSwitcher={port.sidebarCollapsed}
      onSelectTool={port.onSelectTool}
      onOpenOnlineSearch={port.onOpenOnlineSearch}
    />
    <div className="flex shrink-0 items-center gap-1.5">
      <WorkspaceAssetQuickSwitcher
        assets={port.assets}
        activeAsset={port.activeAsset ?? port.assets[0] ?? null}
        onSelectAsset={port.onSelectAsset}
        onSelectAdjacent={port.onSelectAdjacent}
        onRemoveAsset={port.onRemoveAsset}
        onImportFiles={port.onImportFiles}
      />
      {port.onToggleInspector && (
        <InspectorToggleButton collapsed={Boolean(port.inspectorCollapsed)} onToggle={port.onToggleInspector} />
      )}
      <button type="button" disabled={port.assets.length === 0} onClick={port.onOpenExport} className="upm-btn-primary h-7 shrink-0 whitespace-nowrap px-2.5 py-0 text-xs">
        <Download className="h-3.5 w-3.5" />
        导出中心
      </button>
    </div>
  </WorkspaceHeader>
);

export const PipelineBatchWorkspace: React.FC<PipelineBatchWorkspaceProps> = ({ port }) => {
  const { assets, selectedAssetIds, recipes, colorPresets } = port;
  const recipeState = usePipelineRecipeState({
    recipes,
    initialRecipeId: port.initialRecipeId,
    defaultRenamePattern: port.defaultRenamePattern,
    onRememberRecipeId: port.onRememberRecipeId,
    onSaveRecipe: port.onSaveRecipe,
    onDeleteRecipe: port.onDeleteRecipe,
    onPushToast: port.onPushToast,
  });
  const { activeRecipeId, steps, renamePattern } = recipeState;
  const [sampleAssetId, setSampleAssetId] = useState<string | null>(port.activeAsset?.id ?? null);
  const [lightboxAssetId, setLightboxAssetId] = useState<string | null>(null);
  const [dryRunCollapsed, setDryRunCollapsed] = useState(false);

  const targets = useMemo(
    () => (selectedAssetIds.length > 0 ? assets.filter((a) => selectedAssetIds.includes(a.id)) : assets),
    [assets, selectedAssetIds]
  );

  useEffect(() => {
    if (port.activeAsset && targets.some((t) => t.id === port.activeAsset!.id)) {
      setSampleAssetId(port.activeAsset.id);
    }
  }, [port.activeAsset?.id, targets]);

  const sampleIndex = Math.max(0, targets.findIndex((a) => a.id === sampleAssetId));
  const sampleAsset = targets[sampleIndex] ?? targets[0] ?? null;

  const exec = usePipelineExecution({ port, targets, steps, renamePattern });

  const enabledSteps = steps.filter((s) => s.enabled);
  const completedResults = useMemo(
    () => exec.results.filter((r) => r.status === 'done' && r.outputBytes),
    [exec.results]
  );
  const lightboxIndex = lightboxAssetId
    ? completedResults.findIndex((r) => r.assetId === lightboxAssetId)
    : -1;

  const handleSelectSampleDelta = (delta: -1 | 1) => {
    if (targets.length <= 1) return;
    const nextIdx = (sampleIndex + delta + targets.length) % targets.length;
    setSampleAssetId(targets[nextIdx].id);
  };

  const handleExportFolder = async () => {
    if (completedResults.length === 0) return;
    const files = buildPipelineExportFiles(completedResults);
    const res = await port.onExportBatchToDirectory(files, '选择流水线批量导出目录');
    if (res) {
      if (res.savedCount > 0) {
        port.onMarkAssetsExported?.(completedResults.map((r) => r.assetId));
      }
      port.onPushToast(`已导出 ${res.savedCount} 张至 ${res.directory}`, 'success');
    }
  };

  const handleExportZip = async () => {
    if (completedResults.length === 0) return;
    const zipBytes = await buildPipelineZipBytesAsync(completedResults);
    const saved = await port.onSaveBytes(
      zipBytes,
      `pipeline_batch_${completedResults.length}imgs.zip`,
      'zip'
    );
    if (saved) {
      port.onMarkAssetsExported?.(completedResults.map((r) => r.assetId));
    }
  };

  const handleSaveSingleResult = async (item: PipelineItemResult) => {
    if (!item.outputBytes) return;
    await port.onSaveBytes(item.outputBytes, item.outputName, item.outputFormat);
  };

  const handleCopySingleResult = async (item: PipelineItemResult) => {
    if (!item.outputBytes || !port.onCopyBytes) return;
    await port.onCopyBytes(item.outputBytes, item.outputMimeType);
  };

  const handleRunDryRun = () => {
    setDryRunCollapsed(false);
    void exec.runDryRun(sampleAsset, sampleIndex);
  };

  const handleRunBatch = () => {
    setDryRunCollapsed(true);
    void exec.runBatch();
  };

  const sampleMetaList = useMemo(
    () => targets.slice(0, 2).map((a) => ({ name: a.name, width: a.width, height: a.height, format: a.format })),
    [targets]
  );
  const inspectorCollapsed = Boolean(port.inspectorCollapsed);

  return (
    <main className="relative flex min-w-0 flex-1 flex-col bg-canvas">
      <SidebarToggleButton collapsed={port.sidebarCollapsed} onToggle={port.onToggleSidebar} />
      <PipelineWorkspaceHeaderBar port={port} />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {assets.length === 0 ? (
            <EmptyDropState
              onImportFiles={port.onImportFiles}
              onPasteClipboard={port.onPasteClipboard}
              onOpenOnlineSearch={port.onOpenOnlineSearch}
              onLoadDemoSample={port.onLoadDemoSample}
            />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4">
              <PipelineDryRunCard
                sampleAsset={sampleAsset}
                sampleIndex={sampleIndex}
                totalSamples={targets.length}
                dryRunResult={exec.dryRunResult}
                dryRunning={exec.dryRunning}
                batchRunning={exec.running}
                canRun={enabledSteps.length > 0 && targets.length > 0}
                targetCount={targets.length}
                collapsed={dryRunCollapsed}
                onExpand={() => setDryRunCollapsed(false)}
                onSelectSampleDelta={handleSelectSampleDelta}
                onRunDryRun={handleRunDryRun}
                onRunBatch={handleRunBatch}
                onDismissResult={exec.dismissDryRun}
              />
              <PipelineResultsTable
                results={exec.results}
                running={exec.running}
                completedCount={exec.completedCount}
                totalCount={targets.length}
                onCancel={exec.cancelBatch}
                onInspectResult={(item) => setLightboxAssetId(item.assetId)}
              />
            </div>
          )}
        </div>

        {!inspectorCollapsed && (
          <PipelineSidebarPanel
            initialTab={port.initialSubTab}
            onRememberTab={port.onRememberSubTab}
            steps={steps}
            renamePattern={renamePattern}
            recipes={recipes}
            activeRecipeId={activeRecipeId}
            colorPresets={colorPresets}
            targetCount={targets.length}
            sampleAssets={sampleMetaList}
            running={exec.running}
            dryRunning={exec.dryRunning}
            onChangeSteps={recipeState.handleChangeSteps}
            onAddStep={recipeState.handleAddStep}
            onChangeRenamePattern={recipeState.setRenamePattern}
            onApplyRecipe={recipeState.applyRecipe}
            onSaveRecipe={async (name) => {
              const now = Date.now();
              const recipe: PipelineRecipe = {
                id: `recipe_${now.toString(36)}`,
                name,
                description: steps.filter((s) => s.enabled).map((s) => formatStepSummaryLabel(s, colorPresets)).join(' → ') || '自定义流水线配方',
                renamePattern, steps, builtIn: false, createdAt: now, updatedAt: now,
              };
              await recipeState.handleSaveCustomRecipe(recipe);
              port.onPushToast(`已保存自定义配方「${name}」`, 'success');
            }}
            onImportRecipe={port.onSaveRecipe}
            onDeleteRecipe={recipeState.handleDeleteCustomRecipe}
            onExportRecipeJson={async (json, name) => {
              await port.onSaveBytes(new TextEncoder().encode(json), name, 'json');
            }}
            onRunDryRun={handleRunDryRun}
            onRunBatch={handleRunBatch}
            onPushToast={port.onPushToast}
          />
        )}
      </div>

      <WorkspaceFooter>
        <div className="truncate font-mono text-2xs text-ink-subtle">
          已启用 {enabledSteps.length} 步 · 待处理 {targets.length} 张 · 已完成 {completedResults.length} 张
        </div>
        {completedResults.length > 0 && (
          <div className="flex shrink-0 items-center gap-1.5">
            {exec.syncedQueue && (
              <span
                data-testid="pipeline-synced-badge"
                className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-2xs font-medium text-success"
              >
                <Check className="h-3 w-3" />
                已同步队列
              </span>
            )}
            <button type="button" onClick={() => void handleExportFolder()} className="upm-btn-secondary whitespace-nowrap px-2 py-0.5 text-2xs">
              <FolderOutput className="h-3 w-3" />
              导出文件夹
            </button>
            <button type="button" onClick={() => void handleExportZip()} className="upm-btn-primary whitespace-nowrap px-2 py-0.5 text-2xs">
              <Archive className="h-3 w-3" />
              按重命名打包 ZIP
            </button>
          </div>
        )}
      </WorkspaceFooter>

      <PipelinePreviewLightbox
        items={completedResults}
        activeIndex={lightboxIndex}
        onClose={() => setLightboxAssetId(null)}
        onChangeIndex={(nextIdx) => setLightboxAssetId(completedResults[nextIdx]?.assetId ?? null)}
        onCopyResult={port.onCopyBytes ? (item) => void handleCopySingleResult(item) : undefined}
        onSaveResult={(item) => void handleSaveSingleResult(item)}
      />
    </main>
  );
};
