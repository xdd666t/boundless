import React from 'react';
import {
  Check,
  Copy,
  Download,
  Layers,
  Loader2,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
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
  type ColorPreset,
} from '../../../business';
import { EmptyDropState } from '../../../shared/ui';
import { cn, formatBytes } from '../../../shared/utils';
import type { ColorAdjustments, FilmStylePreset } from '../../../shared/webgl';
import type { ColorRetouchHostPort } from '../contracts';
import { useColorRetouchController } from '../hooks/useColorRetouchController';
import type { ColorRetouchTab } from '../types';
import { ColorPreviewStage } from './ColorPreviewStage';
import { ColorSlidersTab } from './ColorSlidersTab';
import { FilmPresetsTab } from './FilmPresetsTab';

export interface ColorRetouchWorkspaceProps {
  port: ColorRetouchHostPort;
}

const ColorRetouchFooter: React.FC<{
  assetName: string | null;
  assetsCount: number;
  originalSize: number;
  width: number;
  height: number;
  engineMode: 'webgl2' | 'canvas2d';
  untouched: boolean;
  busy: boolean;
  onResetAll: () => void;
  onReplace: () => void;
  onCopy: () => void;
  onSave: () => void;
}> = (p) => (
  <WorkspaceFooter>
    <div className="flex min-w-0 items-center gap-2 truncate text-2xs">
      <button
        type="button"
        disabled={!p.assetName || p.untouched || p.busy}
        onClick={p.onResetAll}
        className="upm-btn-secondary h-7 shrink-0 whitespace-nowrap px-2 py-0 text-2xs"
      >
        <RotateCcw className="h-3 w-3" />
        重置全部
      </button>
      <span className="truncate font-mono text-ink-subtle tabular-nums">
        {p.assetName
          ? `${p.assetName} · 原图 ${formatBytes(p.originalSize)}`
          : '按住 Space 或 \\ 瞬切原图对比'}
      </span>
    </div>
    <div className="flex shrink-0 items-center gap-1.5">
      {p.assetName && (
        <>
          <span
            data-testid="color-engine-badge"
            className="hidden items-center gap-1 rounded-md border border-line/80 bg-surface-muted/70 px-1.5 py-0.5 font-mono text-3xs text-ink-subtle md:inline-flex"
          >
            <Layers className="h-2.5 w-2.5 text-accent-ink" />
            {p.engineMode === 'webgl2' ? 'GPU 加速' : '兼容渲染'}
            {p.width > 0 && p.height > 0 && ` · ${p.width}×${p.height}`}
          </span>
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

const ColorRetouchHeader: React.FC<{ port: ColorRetouchHostPort }> = ({ port }) => (
  <WorkspaceHeader>
    <WorkspaceTitle
      title="专业调色"
      subtitle="· GPU 实时光影 · 10 套胶片预设"
      activeTool={port.activeTool ?? 'color'}
      orderedToolIds={port.orderedToolIds}
      showToolSwitcher={port.sidebarCollapsed}
      onSelectTool={port.onSelectTool}
      onOpenOnlineSearch={port.onOpenOnlineSearch}
    />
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

interface ColorInspectorProps {
  tab: ColorRetouchTab;
  adjustments: ColorAdjustments;
  activePresetId: string | null;
  presetIntensity: number;
  thumbnails: Record<string, string>;
  customPresets: ColorPreset[];
  hasAsset: boolean;
  untouched: boolean;
  busy: boolean;
  savingPreset: boolean;
  batchCount: number;
  hasPartialSelection: boolean;
  batchProgress: { done: number; total: number } | null;
  onChangeTab: (t: ColorRetouchTab) => void;
  onAutoEnhance: () => void;
  onChangeField: (k: keyof ColorAdjustments, v: number) => void;
  onResetField: (k: keyof ColorAdjustments) => void;
  onResetGroup: (keys: ReadonlyArray<keyof ColorAdjustments>) => void;
  onChangePresetIntensity: (v: number) => void;
  onApplyBuiltIn: (p: FilmStylePreset) => void;
  onApplyCustom: (p: ColorPreset) => void;
  onSavePreset: (name: string) => Promise<boolean>;
  onDeleteCustomPreset: (id: string) => Promise<void>;
  onApplyOutput: () => void;
  onBatchSync: () => void;
  onCancelBatch: () => void;
}

const ColorRetouchInspectorAside: React.FC<ColorInspectorProps> = (p) => (
  <aside
    aria-label="调色参数面板"
    className="flex w-[240px] min-[960px]:w-[264px] shrink-0 flex-col overflow-hidden border-l border-line/80 bg-sidebar/45"
  >
    <div className="shrink-0 border-b border-line/80 p-2.5">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-muted/80 p-0.5">
        <button
          type="button"
          onClick={() => p.onChangeTab('adjust')}
          className={cn(
            'flex items-center justify-center gap-1 whitespace-nowrap rounded-md py-1.5 text-2xs font-medium transition',
            p.tab === 'adjust' ? 'bg-surface font-semibold text-accent-ink shadow-soft' : 'text-ink-muted hover:text-ink'
          )}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          光影精调
        </button>
        <button
          type="button"
          onClick={() => p.onChangeTab('presets')}
          className={cn(
            'flex items-center justify-center gap-1 whitespace-nowrap rounded-md py-1.5 text-2xs font-medium transition',
            p.tab === 'presets' ? 'bg-surface font-semibold text-accent-ink shadow-soft' : 'text-ink-muted hover:text-ink'
          )}
        >
          <Palette className="h-3.5 w-3.5" />
          胶片预设
        </button>
      </div>
    </div>

    <div className="nm-scroll-stable min-h-0 flex-1 overflow-y-auto p-2.5">
      {p.tab === 'adjust' ? (
        <ColorSlidersTab
          adjustments={p.adjustments}
          disabled={!p.hasAsset}
          onAutoEnhance={p.onAutoEnhance}
          onChangeField={p.onChangeField}
          onResetField={p.onResetField}
          onResetGroup={p.onResetGroup}
        />
      ) : (
        <FilmPresetsTab
          activePresetId={p.activePresetId}
          presetIntensity={p.presetIntensity}
          thumbnails={p.thumbnails}
          customPresets={p.customPresets}
          disabled={!p.hasAsset}
          savingPreset={p.savingPreset}
          onChangePresetIntensity={p.onChangePresetIntensity}
          onApplyBuiltIn={p.onApplyBuiltIn}
          onApplyCustom={p.onApplyCustom}
          onSaveCurrentPreset={p.onSavePreset}
          onDeleteCustomPreset={p.onDeleteCustomPreset}
        />
      )}
    </div>

    <div className="shrink-0 space-y-1.5 border-t border-line/80 bg-sidebar/95 p-2.5">
      {p.batchProgress && (
        <div className="space-y-1 rounded-lg border border-line bg-canvas/85 px-2 py-1.5">
          <div className="flex items-center justify-between text-3xs text-ink-muted">
            <span>批量同步中 {p.batchProgress.done}/{p.batchProgress.total}</span>
            <button type="button" onClick={p.onCancelBatch} className="inline-flex items-center gap-0.5 text-danger hover:underline">
              <X className="h-3 w-3" />
              取消
            </button>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-surface-muted">
            <div
              className="h-full bg-accent transition-all"
              style={{ width: `${Math.round((p.batchProgress.done / Math.max(1, p.batchProgress.total)) * 100)}%` }}
            />
          </div>
        </div>
      )}

      <button
        type="button"
        disabled={!p.hasAsset || p.busy}
        onClick={p.onApplyOutput}
        className="upm-btn-primary w-full py-1.5 text-xs"
      >
        {p.busy && !p.batchProgress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
        {p.busy && !p.batchProgress ? '全分辨率渲染中...' : '应用到当前图'}
      </button>

      {p.batchCount > 1 && !p.untouched && (
        <button
          type="button"
          disabled={p.busy}
          onClick={p.onBatchSync}
          data-testid="color-batch-sync-btn"
          className="upm-btn-secondary w-full py-1.5 text-2xs"
        >
          <Layers className="h-3.5 w-3.5" />
          {p.hasPartialSelection ? `同步至已选 (${p.batchCount} 张)` : `同步至队列 (${p.batchCount} 张)`}
        </button>
      )}
    </div>
  </aside>
);

export const ColorRetouchWorkspace: React.FC<ColorRetouchWorkspaceProps> = ({ port }) => {
  const { activeAsset, colorPresets } = port;
  const c = useColorRetouchController(port);

  return (
    <main className="relative flex min-w-0 flex-1 flex-col bg-canvas">
      <SidebarToggleButton collapsed={port.sidebarCollapsed} onToggle={port.onToggleSidebar} />
      <ColorRetouchHeader port={port} />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col">
          {activeAsset ? (
            <>
              <WorkshopOutputHandoffBar
                asset={activeAsset}
                currentTool="color"
                onAdoptAsSource={port.onPromoteOutputToSource ?? port.onReplaceSource}
                onClearOutput={port.onClearOutput}
                onPushToast={port.onPushToast}
              />
              <ColorPreviewStage
                originalUrl={activeAsset.originalUrl}
                previewImageData={c.previewData}
                thumbImageData={c.thumbData}
                adjustments={c.draft.adjustments}
                width={activeAsset.width}
                height={activeAsset.height}
                initialHistCollapsed={port.initialHistCollapsed}
                onRememberHistCollapsed={port.onRememberHistCollapsed}
                onEngineModeChange={c.setEngineMode}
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
          <ColorRetouchInspectorAside
            tab={c.tab}
            adjustments={c.draft.adjustments}
            activePresetId={c.draft.activePresetId}
            presetIntensity={c.draft.presetIntensity}
            thumbnails={c.thumbnails}
            customPresets={colorPresets}
            hasAsset={Boolean(activeAsset)}
            untouched={c.untouched}
            busy={c.busy}
            savingPreset={c.savingPreset}
            batchCount={c.batchTargets.length}
            hasPartialSelection={c.hasPartialSelection}
            batchProgress={c.batchProgress}
            onChangeTab={c.setTab}
            onAutoEnhance={c.handleAutoEnhance}
            onChangeField={c.handleChangeField}
            onResetField={c.handleResetField}
            onResetGroup={c.handleResetGroup}
            onChangePresetIntensity={c.handleChangePresetIntensity}
            onApplyBuiltIn={c.handleApplyBuiltIn}
            onApplyCustom={c.handleApplyCustom}
            onSavePreset={c.handleSavePreset}
            onDeleteCustomPreset={c.handleDeleteCustomPreset}
            onApplyOutput={() => void c.runExportAction('apply')}
            onBatchSync={() => void c.runBatchSync()}
            onCancelBatch={c.cancelBatch}
          />
        )}
      </div>

      <ColorRetouchFooter
        assetName={activeAsset?.name ?? null}
        assetsCount={port.assets.length}
        originalSize={activeAsset?.originalSize ?? 0}
        width={activeAsset?.width ?? 0}
        height={activeAsset?.height ?? 0}
        engineMode={c.engineMode}
        untouched={c.untouched}
        busy={c.busy}
        onResetAll={c.handleResetAll}
        onReplace={() => void c.runExportAction('replace')}
        onCopy={() => void c.runExportAction('copy')}
        onSave={() => void c.runExportAction('save')}
      />
    </main>
  );
};
