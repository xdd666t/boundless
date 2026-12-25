import React, { useMemo } from 'react';
import {
  Copy,
  Cpu,
  Download,
  Inbox,
  Loader2,
  RefreshCw,
  Save,
  ScanText,
  Sparkles,
  Square,
} from 'lucide-react';
import {
  buildOutputFileName,
  ImageCompareCanvas,
  InspectorToggleButton,
  SidebarToggleButton,
  WorkspaceAssetQuickSwitcher,
  WorkspaceFooter,
  WorkspaceHeader,
  WorkspaceTitle,
  WorkshopOutputHandoffBar,
} from '../../../business';
import { EmptyDropState } from '../../../shared/ui';
import { cn } from '../../../shared/utils';
import type { AiUpscaleHostPort } from '../contracts';
import { formatUpscaleSummary, useAiUpscaleController } from '../hooks/useAiUpscaleController';
import { computeEffectiveUpscaleFactor } from '../types';
import { UpscaleEngineSetupCard } from './UpscaleEngineSetupCard';
import { UpscaleInspectorPanel } from './UpscaleInspectorPanel';

export interface AiUpscaleWorkspaceProps {
  port: AiUpscaleHostPort;
}

export const AiUpscaleWorkspace: React.FC<AiUpscaleWorkspaceProps> = ({ port }) => {
  const ctrl = useAiUpscaleController(port);
  const activeAsset = port.activeAsset;
  const activeOutput = activeAsset?.output?.toolId === 'upscale' ? activeAsset.output : null;
  const hasSelection = port.selectedAssetIds.length > 0;
  const batchTargets = useMemo(
    () => (hasSelection ? port.assets.filter((a) => port.selectedAssetIds.includes(a.id)) : port.assets),
    [port.assets, port.selectedAssetIds, hasSelection]
  );

  const effectiveFactor = computeEffectiveUpscaleFactor(ctrl.settings.scale, ctrl.settings.doubleUpscale);

  const handleSaveCurrent = () => {
    if (!activeAsset) return;
    const out = activeOutput;
    const bytes = out ? out.bytes : activeAsset.originalBytes;
    const ext = out ? out.format : activeAsset.format || 'png';
    const fileName = buildOutputFileName(activeAsset.name, ext, out ? '{name}_upscaled' : '{name}', 1);
    void port.onSaveBytes(bytes, fileName, ext);
  };

  const handleCopyCurrent = () => {
    if (!activeAsset) return;
    const out = activeOutput;
    void port.onCopyBytes(out ? out.bytes : activeAsset.originalBytes, out ? out.mimeType : activeAsset.mimeType);
  };

  const handleReplaceSource = () => {
    if (!activeAsset || !activeOutput) return;
    port.onReplaceSource(activeAsset.id, {
      bytes: activeOutput.bytes,
      format: activeOutput.format,
      mimeType: activeOutput.mimeType,
      width: activeOutput.width || activeAsset.width,
      height: activeOutput.height || activeAsset.height,
    });
    port.onPushToast('已用超分高清图覆盖当前源图，可继续压图、调色或裁剪', 'success');
  };

  return (
    <main className="relative flex min-w-0 flex-1 flex-col bg-canvas">
      <SidebarToggleButton collapsed={port.sidebarCollapsed} onToggle={port.onToggleSidebar} />

      <WorkspaceHeader>
        <div className="flex min-w-0 items-center gap-2">
          <WorkspaceTitle
            title="GPU AI 超分"
            activeTool="upscale"
            orderedToolIds={port.orderedToolIds}
            showToolSwitcher={port.sidebarCollapsed}
            onSelectTool={port.onSelectTool}
            onOpenOnlineSearch={port.onOpenOnlineSearch}
          />
          <WorkspaceAssetQuickSwitcher
            assets={port.assets}
            activeAsset={activeAsset}
            onSelectAsset={port.onSelectAsset}
            onSelectAdjacent={port.onSelectAdjacent}
            onRemoveAsset={port.onRemoveAsset}
            onImportFiles={port.onImportFiles}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => ctrl.extras?.openEngineHub('upscayl-ncnn')}
            data-testid="upscale-engine-pill"
            title={
              !ctrl.extras?.isDesktopNative
                ? '当前为纯 Web 模式，未连接本地引擎'
                : ctrl.availability.upscaylReady
                  ? `Upscayl Vulkan 引擎就绪（${ctrl.models.length} 个模型可用）`
                  : '点击管理 Upscayl Vulkan GPU 引擎'
            }
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface/80 px-2.5 text-[11px] font-medium text-ink-muted transition hover:border-accent/45 hover:text-ink"
          >
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                ctrl.availability.upscaylReady ? 'bg-success' : 'bg-warning'
              )}
            />
            <Cpu className="h-3 w-3" />
            <span className="hidden sm:inline">
              {!ctrl.extras?.isDesktopNative
                ? '未连接本地引擎'
                : ctrl.availability.upscaylReady
                  ? `Vulkan 就绪 · ${ctrl.models.length} 模型`
                  : 'Upscayl 未安装'}
            </span>
          </button>

          {port.onToggleInspector && (
            <InspectorToggleButton
              collapsed={Boolean(port.inspectorCollapsed)}
              onToggle={port.onToggleInspector}
            />
          )}

          <button
            type="button"
            onClick={port.onOpenExport}
            className="upm-btn-primary h-7 shrink-0 whitespace-nowrap px-2.5 py-0 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden md:inline">导出中心</span>
          </button>
        </div>
      </WorkspaceHeader>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* 中央绝对主权画布 */}
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
          {!ctrl.loadingAvail && !ctrl.availability.upscaylReady && activeAsset && (
            <UpscaleEngineSetupCard
              compact
              nativeBackend={Boolean(ctrl.extras?.isDesktopNative)}
              installProgress={ctrl.installProgress}
              onInstallEngine={() => void ctrl.installEngine()}
              onBindLocalBinary={() => void ctrl.bindLocalBinary()}
              onOpenEngineHub={() => ctrl.extras?.openEngineHub('upscayl-ncnn')}
            />
          )}

          {activeAsset ? (
            <div className="relative flex min-h-0 flex-1 flex-col p-3">
              <WorkshopOutputHandoffBar
                asset={activeAsset}
                currentTool="upscale"
                onAdoptAsSource={port.onPromoteOutputToSource}
                onClearOutput={port.onClearOutput}
                onPushToast={port.onPushToast}
              />

              <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-line/85 bg-surface/40">
                <ImageCompareCanvas
                  beforeUrl={activeAsset.originalUrl}
                  afterUrl={activeOutput?.blobUrl ?? null}
                  beforeLabel={`原图 ${activeAsset.width}×${activeAsset.height}`}
                  afterLabel={
                    activeOutput
                      ? `超分 ${activeOutput.width}×${activeOutput.height} (${effectiveFactor}×)`
                      : '待超分'
                  }
                  width={activeAsset.width}
                  height={activeAsset.height}
                  afterWidth={activeOutput?.width}
                  afterHeight={activeOutput?.height}
                  className="h-full w-full"
                />

                {/* GPU 推理实时悬浮玻璃态胶囊 */}
                {ctrl.activeJob && (
                  <div
                    data-testid="upscale-progress-pill"
                    className="nm-animate-modal pointer-events-auto absolute bottom-4 left-1/2 z-20 flex w-[min(420px,90%)] -translate-x-1/2 items-center gap-3 rounded-2xl border border-accent/40 bg-surface/95 px-4 py-2.5 shadow-modal backdrop-blur-md"
                  >
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent-ink" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="truncate font-semibold text-ink">{ctrl.activeJob.stage}</span>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-accent-ink">
                          {ctrl.activeJob.progress}% · {ctrl.elapsedSec}s
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                        <div
                          style={{ width: `${Math.max(4, ctrl.activeJob.progress)}%` }}
                          className="h-full rounded-full bg-accent transition-all duration-200"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void ctrl.cancelUpscale()}
                      className="upm-btn-danger shrink-0 px-2 py-1 text-[10.5px]"
                    >
                      <Square className="h-2.5 w-2.5 fill-current" />
                      中止
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-6">
              {!ctrl.loadingAvail && !ctrl.availability.upscaylReady && (
                <UpscaleEngineSetupCard
                  nativeBackend={Boolean(ctrl.extras?.isDesktopNative)}
                  installProgress={ctrl.installProgress}
                  onInstallEngine={() => void ctrl.installEngine()}
                  onBindLocalBinary={() => void ctrl.bindLocalBinary()}
                  onOpenEngineHub={() => ctrl.extras?.openEngineHub('upscayl-ncnn')}
                />
              )}
              <EmptyDropState
                onImportFiles={port.onImportFiles}
                onPasteClipboard={port.onPasteClipboard}
                onOpenOnlineSearch={port.onOpenOnlineSearch}
                onLoadDemoSample={port.onLoadDemoSample}
              />
            </div>
          )}
        </div>

        {/* 右侧可折叠专业参数检查器 */}
        {!port.inspectorCollapsed && (
          <UpscaleInspectorPanel
            activeAsset={activeAsset}
            batchCount={batchTargets.length}
            hasSelection={hasSelection}
            upscaylReady={ctrl.availability.upscaylReady}
            models={ctrl.models}
            settings={ctrl.settings}
            activeJob={ctrl.activeJob}
            onUpdateSettings={ctrl.updateSettings}
            onPickCustomDir={() => void ctrl.pickCustomModelsDir()}
            onClearCustomDir={ctrl.clearCustomModelsDir}
            onRunSingle={() => activeAsset && void ctrl.runUpscale([activeAsset], 'single')}
            onRunBatch={() => void ctrl.runUpscale(batchTargets, 'batch')}
            onCancelJob={() => void ctrl.cancelUpscale()}
          />
        )}
      </div>

      {/* 底部 40px 统一状态与动作栏 */}
      <WorkspaceFooter>
        <div className="flex min-w-0 items-center gap-2 font-mono text-[11px] tabular-nums">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
          {activeAsset ? (
            <span className="truncate text-ink">
              {formatUpscaleSummary(activeAsset)}
              {activeOutput ? ` · ${ctrl.selectedModel.displayName}` : ' · 准备就绪'}
            </span>
          ) : (
            <span className="truncate text-ink-subtle">
              Upscayl-NCNN Vulkan GPU 本地离线超分 · 导入或拖入图片即可开启 {effectiveFactor}× 无损重建
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {activeAsset && (
            <>
              {activeOutput && (
                <button
                  type="button"
                  onClick={handleReplaceSource}
                  className="upm-btn-secondary h-7 whitespace-nowrap px-2 py-0 text-2xs"
                  title="用高清超分图替换当前源图，以便继续压缩、调色或裁切"
                >
                  <RefreshCw className="h-3 w-3" />
                  覆盖源图
                </button>
              )}
              {ctrl.extras && (
                <>
                  {ctrl.extras.canOpenFileTray !== false && (
                    <button
                      type="button"
                      onClick={() => void ctrl.pinOutputToTray()}
                      className="upm-btn-secondary hidden h-7 whitespace-nowrap px-2 py-0 text-2xs sm:inline-flex"
                      title="存入全局暂存箱"
                    >
                      <Inbox className="h-3 w-3 text-accent-ink" />
                      暂存箱
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void ctrl.relayOutputToOcr()}
                    className="upm-btn-secondary hidden h-7 whitespace-nowrap px-2 py-0 text-2xs lg:inline-flex"
                    title="清晰超分后直通 PaddleOCR 离线识字"
                  >
                    <ScanText className="h-3 w-3" />
                    送往 OCR
                  </button>
                </>
              )}
              <button type="button" onClick={handleCopyCurrent} className="upm-btn-secondary h-7 whitespace-nowrap px-2 py-0 text-2xs">
                <Copy className="h-3 w-3" />
                复制
              </button>
              <button type="button" onClick={handleSaveCurrent} className="upm-btn-primary h-7 whitespace-nowrap px-2.5 py-0 text-2xs">
                <Save className="h-3 w-3" />
                另存为
              </button>
            </>
          )}
          <span className="font-mono text-ink-subtle tabular-nums">队列 {port.assets.length} 张</span>
        </div>
      </WorkspaceFooter>
    </main>
  );
};
