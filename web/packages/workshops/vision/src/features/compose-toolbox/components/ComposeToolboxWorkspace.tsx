import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Diff,
  Download,
  Film,
  Grid3x3,
  LayoutGrid,
  Palette,
} from 'lucide-react';
import {
  InspectorToggleButton,
  pictureEventBus,
  SidebarToggleButton,
  WorkspaceAssetQuickSwitcher,
  WorkspaceFooter,
  WorkspaceHeader,
  WorkspaceTitle,
  type ImageAsset,
} from '../../../business';
import { AdaptiveTabBar, type AdaptiveTabItem } from '../../../shared/ui';
import { formatBytes, formatDimensions } from '../../../shared/utils';
import type { ComposeToolboxHostPort } from '../contracts';
import type { ToolboxTabId } from '../types';
import { CollageTab } from './CollageTab';
import { DiffPlaceholderTab } from './DiffPlaceholderTab';
import { ExifStudioTab } from './ExifStudioTab';
import { GifStudioTab } from './GifStudioTab';
import { GridSliceTab } from './GridSliceTab';
import { PaletteQrTab } from './PaletteQrTab';

const TOOLBOX_TABS: ReadonlyArray<AdaptiveTabItem<ToolboxTabId>> = [
  { id: 'collage', label: '拼图', title: '长图拼接与自定义宫格拼图', icon: <LayoutGrid className="h-3 w-3 shrink-0" /> },
  { id: 'slice', label: '切图', title: 'M×N 网格切图并打包 ZIP', icon: <Grid3x3 className="h-3 w-3 shrink-0" /> },
  { id: 'gif', label: 'GIF', title: 'GIF 拆帧优化与多图合成', icon: <Film className="h-3 w-3 shrink-0" /> },
  { id: 'exif', label: 'EXIF', title: 'EXIF 透视与一键隐私洗图', icon: <Camera className="h-3 w-3 shrink-0" /> },
  { id: 'palette-qr', label: '色板 / QR', title: '主色调提取与二维码识别生成', icon: <Palette className="h-3 w-3 shrink-0" /> },
  { id: 'diff-placeholder', label: 'Diff', title: '像素级 Diff 走查与占位图生成', icon: <Diff className="h-3 w-3 shrink-0" /> },
];

function buildToolboxFooterSummary(
  tab: ToolboxTabId,
  assets: readonly ImageAsset[],
  activeAsset: ImageAsset | null
): string {
  if (tab === 'collage') {
    if (assets.length >= 2) return '拖拽右侧卡片自由调整顺序 · 实时预览拼接画布';
    if (assets.length === 1) return '再导入至少 1 张图片即可拼接长图或宫格';
    return '导入多张图片即可拼接长图或自定义宫格拼图';
  }
  if (tab === 'slice') {
    return activeAsset
      ? `${activeAsset.name} · ${formatDimensions(activeAsset.width, activeAsset.height)} · 原图 ${formatBytes(activeAsset.originalSize)}`
      : '导入单张图片即可按九宫格或自定义网格切图打包';
  }
  if (tab === 'gif') {
    if (activeAsset?.format.toLowerCase() === 'gif') {
      return `拆帧优化：${activeAsset.name} · ${formatDimensions(activeAsset.width, activeAsset.height)} · 原图 ${formatBytes(activeAsset.originalSize)}`;
    }
    return assets.length >= 2
      ? `多图合成模式 · 队列 ${assets.length} 张可拖拽排帧合成 GIF`
      : '支持 GIF 动图拆帧抽帧瘦身，或多图拖拽排帧合成动图';
  }
  if (tab === 'exif') {
    return activeAsset
      ? `${activeAsset.name} · 原图 ${formatBytes(activeAsset.originalSize)} · 本地检测拍摄参数与隐私脱敏`
      : '导入照片即可透视拍摄参数并一键批量清除隐私信息';
  }
  if (tab === 'palette-qr') {
    return activeAsset
      ? `${activeAsset.name} · 原图 ${formatBytes(activeAsset.originalSize)} · 8 阶主色调提取与二维码工坊`
      : '可直接生成美化二维码，导入图片可提取主色调与扫码';
  }
  return activeAsset
    ? `${activeAsset.name} · 原图 ${formatBytes(activeAsset.originalSize)} · 队列 ${assets.length} 张可用于双图对比或占位图`
    : '导入两张图可进行像素差异走查，无图也可直接生成占位图';
}

export interface ComposeToolboxWorkspaceProps {
  port: ComposeToolboxHostPort;
}

export const ComposeToolboxWorkspace: React.FC<ComposeToolboxWorkspaceProps> = ({ port }) => {
  const [tab, setTab] = useState<ToolboxTabId>(port.initialSubTab ?? 'collage');
  const userTouchedTabRef = useRef(false);
  const rememberSubTabRef = useRef(port.onRememberSubTab);
  rememberSubTabRef.current = port.onRememberSubTab;

  useEffect(() => {
    if (!userTouchedTabRef.current && port.initialSubTab) {
      setTab(port.initialSubTab);
    }
  }, [port.initialSubTab]);

  useEffect(() => {
    const valid = new Set<ToolboxTabId>(['collage', 'slice', 'gif', 'exif', 'palette-qr', 'diff-placeholder']);
    const applySub = (p: { toolId: string; subTab: string }) => {
      if (p.toolId === 'toolbox' && valid.has(p.subTab as ToolboxTabId)) {
        const next = p.subTab as ToolboxTabId;
        userTouchedTabRef.current = true;
        setTab(next);
        rememberSubTabRef.current?.({ toolbox: next });
      }
    };
    const pending = pictureEventBus.consumeSticky('tool:navigate-subtab');
    if (pending) applySub(pending);
    return pictureEventBus.on('tool:navigate-subtab', applySub);
  }, []);

  const handleSelectTab = (next: ToolboxTabId) => {
    userTouchedTabRef.current = true;
    setTab(next);
    port.onRememberSubTab?.({ toolbox: next });
  };

  const inspectorCollapsed = Boolean(port.inspectorCollapsed);
  const hasInspectorPanel = tab !== 'exif';

  return (
    <main className="relative flex min-w-0 flex-1 flex-col bg-canvas">
      <SidebarToggleButton collapsed={port.sidebarCollapsed} onToggle={port.onToggleSidebar} />

      <WorkspaceHeader>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <WorkspaceTitle
            title="图像工具箱"
            activeTool={port.activeTool ?? 'toolbox'}
            orderedToolIds={port.orderedToolIds}
            showToolSwitcher={port.sidebarCollapsed}
            onSelectTool={port.onSelectTool}
            onOpenOnlineSearch={port.onOpenOnlineSearch}
          />
          <AdaptiveTabBar
            items={TOOLBOX_TABS}
            activeId={tab}
            onChange={handleSelectTab}
            ariaLabel="图像工具箱子功能"
            itemClassName="px-1.5"
            overflowButtonAriaLabel="更多工具箱子项"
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
          {hasInspectorPanel && port.onToggleInspector && (
            <InspectorToggleButton
              collapsed={inspectorCollapsed}
              onToggle={port.onToggleInspector}
            />
          )}
          <button
            type="button"
            disabled={port.assets.length === 0}
            onClick={port.onOpenExport}
            className="upm-btn-primary h-7 shrink-0 whitespace-nowrap px-2.5 py-0 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            导出中心
          </button>
        </div>
      </WorkspaceHeader>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {tab === 'collage' && (
          <CollageTab
            assets={port.assets}
            inspectorCollapsed={inspectorCollapsed}
            initialMode={port.initialToolboxDefaults?.collageMode}
            onRememberMode={(collageMode) => port.onRememberToolboxDefaults?.({ collageMode })}
            onImportFiles={port.onImportFiles}
            onPasteClipboard={port.onPasteClipboard}
            onOpenOnlineSearch={port.onOpenOnlineSearch}
            onLoadDemoSample={port.onLoadDemoSample}
            onImportGeneratedBytes={port.onImportGeneratedBytes}
            onSaveBytes={port.onSaveBytes}
            onCopyBytes={port.onCopyBytes}
            onPushToast={port.onPushToast}
          />
        )}
        {tab === 'slice' && (
          <GridSliceTab
            activeAsset={port.activeAsset}
            inspectorCollapsed={inspectorCollapsed}
            initialSquareCell={port.initialToolboxDefaults?.sliceSquare}
            onRememberSquareCell={(sliceSquare) => port.onRememberToolboxDefaults?.({ sliceSquare })}
            onImportFiles={port.onImportFiles}
            onPasteClipboard={port.onPasteClipboard}
            onOpenOnlineSearch={port.onOpenOnlineSearch}
            onLoadDemoSample={port.onLoadDemoSample}
            onImportGeneratedBytes={port.onImportGeneratedBytes}
            onSaveBytes={port.onSaveBytes}
            onCopyBytes={port.onCopyBytes}
            onPushToast={port.onPushToast}
          />
        )}
        {tab === 'gif' && (
          <GifStudioTab
            assets={port.assets}
            activeAsset={port.activeAsset}
            inspectorCollapsed={inspectorCollapsed}
            onImportFiles={port.onImportFiles}
            onPasteClipboard={port.onPasteClipboard}
            onOpenOnlineSearch={port.onOpenOnlineSearch}
            onLoadDemoSample={port.onLoadDemoSample}
            onImportGeneratedBytes={port.onImportGeneratedBytes}
            onSaveBytes={port.onSaveBytes}
            onPushToast={port.onPushToast}
          />
        )}
        {tab === 'exif' && (
          <ExifStudioTab
            assets={port.assets}
            activeAsset={port.activeAsset}
            selectedAssetIds={port.selectedAssetIds ?? []}
            onImportFiles={port.onImportFiles}
            onPasteClipboard={port.onPasteClipboard}
            onOpenOnlineSearch={port.onOpenOnlineSearch}
            onLoadDemoSample={port.onLoadDemoSample}
            onApplyOutput={port.onApplyOutput}
            onReplaceSource={port.onReplaceSource}
            onSaveBytes={port.onSaveBytes}
            onCopyBytes={port.onCopyBytes}
            onCopyText={port.onCopyText}
            onPushToast={port.onPushToast}
          />
        )}
        {tab === 'palette-qr' && (
          <PaletteQrTab
            assets={port.assets}
            activeAsset={port.activeAsset}
            inspectorCollapsed={inspectorCollapsed}
            initialView={port.initialPaletteQrTab}
            onRememberView={(toolboxPaletteQr) => port.onRememberSubTab?.({ toolboxPaletteQr })}
            initialPaletteFmt={port.initialToolboxDefaults?.paletteFmt}
            onRememberPaletteFmt={(paletteFmt) => port.onRememberToolboxDefaults?.({ paletteFmt })}
            onImportFiles={port.onImportFiles}
            onPasteClipboard={port.onPasteClipboard}
            onOpenOnlineSearch={port.onOpenOnlineSearch}
            onLoadDemoSample={port.onLoadDemoSample}
            onImportGeneratedBytes={port.onImportGeneratedBytes}
            onSaveBytes={port.onSaveBytes}
            onCopyBytes={port.onCopyBytes}
            onCopyText={port.onCopyText}
            onPushToast={port.onPushToast}
          />
        )}
        {tab === 'diff-placeholder' && (
          <DiffPlaceholderTab
            assets={port.assets}
            inspectorCollapsed={inspectorCollapsed}
            initialView={port.initialDiffTab}
            onRememberView={(toolboxDiff) => port.onRememberSubTab?.({ toolboxDiff })}
            onImportFiles={port.onImportFiles}
            onPasteClipboard={port.onPasteClipboard}
            onOpenOnlineSearch={port.onOpenOnlineSearch}
            onLoadDemoSample={port.onLoadDemoSample}
            onImportGeneratedBytes={port.onImportGeneratedBytes}
            onSaveBytes={port.onSaveBytes}
            onCopyBytes={port.onCopyBytes}
            onPushToast={port.onPushToast}
          />
        )}
      </div>

      <WorkspaceFooter>
        <div
          data-testid="toolbox-context-footer"
          className="truncate font-mono text-2xs text-ink-subtle tabular-nums"
        >
          {buildToolboxFooterSummary(tab, port.assets, port.activeAsset)}
        </div>
        <div className="shrink-0 font-mono text-ink-subtle tabular-nums">
          队列 {port.assets.length} 张
        </div>
      </WorkspaceFooter>
    </main>
  );
};
