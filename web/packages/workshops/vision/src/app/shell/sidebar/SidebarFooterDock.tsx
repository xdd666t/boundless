import React from 'react';
import {
  ChartLine,
  Cpu,
  Download,
  FolderInput,
  Settings,
} from 'lucide-react';
import { usePictureStore } from '../../store/usePictureStore';
import { useMoteVisionExtras } from '../../../shared/platform';
import { formatBytes } from '../../../shared/utils';

export const SidebarFooterDock: React.FC = () => {
  const extras = useMoteVisionExtras();
  const assets = usePictureStore((s) => s.assets);
  const exportedOutputAtByAssetId = usePictureStore((s) => s.exportedOutputAtByAssetId);
  const setImportModalOpen = usePictureStore((s) => s.setImportModalOpen);
  const setExportModalOpen = usePictureStore((s) => s.setExportModalOpen);
  const setStatsModalOpen = usePictureStore((s) => s.setStatsModalOpen);

  const processedAssets = assets.filter((a) => a.output !== null);
  const unexportedAssets = processedAssets.filter(
    (a) => a.output !== null && (exportedOutputAtByAssetId[a.id] ?? -1) < a.output.createdAt
  );
  const savedBytes = processedAssets.reduce(
    (sum, a) => sum + Math.max(0, a.originalSize - (a.output?.size ?? a.originalSize)),
    0
  );
  const exportTitle =
    unexportedAssets.length > 0
      ? `导出中心（${unexportedAssets.length} 张待导出 · 省下 ${formatBytes(savedBytes)}）`
      : processedAssets.length > 0
        ? `导出中心（已处理 ${processedAssets.length} 张 · 均已导出）`
        : '导出中心（另存 / 批量目录 / ZIP / 跨工坊接力）';

  return (
    <div className="relative shrink-0 bg-sidebar/90">
      {/* 5-key equal-width Dock, h-10 pixel-aligned with WorkspaceFooter */}
      <div
        data-sidebar-footer-bar="true"
        className="flex h-10 items-center justify-between gap-0.5 border-t border-line/80 px-1.5"
      >
        <button
          type="button"
          onClick={() => setImportModalOpen(true)}
          className="flex h-7 flex-1 items-center justify-center rounded-lg text-ink-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink active:scale-95"
          title="导入中心（选图 / 粘贴 / Base64 / SVG）"
          aria-label="导入中心"
        >
          <FolderInput className="h-[15px] w-[15px]" strokeWidth={1.85} />
        </button>

        <button
          type="button"
          onClick={() => setExportModalOpen(true)}
          className="relative flex h-7 flex-1 items-center justify-center rounded-lg text-ink-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink active:scale-95"
          title={exportTitle}
          aria-label="导出中心"
        >
          <Download className="h-[15px] w-[15px]" strokeWidth={1.85} />
          {unexportedAssets.length > 0 && (
            <span
              data-testid="dock-export-badge"
              className="pointer-events-none absolute right-0.5 top-0 flex h-[14px] min-w-[14px] items-center justify-center rounded-full bg-[#15803D] px-1 font-mono text-[9px] font-bold leading-none text-white tabular-nums shadow-sm"
            >
              {unexportedAssets.length > 99 ? '99+' : unexportedAssets.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setStatsModalOpen(true)}
          className="flex h-7 flex-1 items-center justify-center rounded-lg text-ink-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink active:scale-95"
          title="效率战绩统计"
          aria-label="效率战绩统计"
        >
          <ChartLine className="h-[15px] w-[15px]" strokeWidth={1.85} />
        </button>

        {extras && (
          <button
            type="button"
            onClick={() => extras.openEngineHub('upscayl-ncnn')}
            className="flex h-7 flex-1 items-center justify-center rounded-lg text-ink-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink active:scale-95"
            title={extras.isDesktopNative ? '引擎中心（管理 Upscayl Vulkan GPU / ExifTool）' : '引擎中心（需连接本地引擎后使用）'}
            aria-label="引擎中心"
          >
            <Cpu className="h-[15px] w-[15px]" strokeWidth={1.85} />
          </button>
        )}

        {extras && extras.canOpenSettings !== false && (
          <button
            type="button"
            onClick={() => extras.openMoteSettings()}
            className="flex h-7 flex-1 items-center justify-center rounded-lg text-ink-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink active:scale-95"
            title="外观与系统设置"
            aria-label="系统设置"
          >
            <Settings className="h-[15px] w-[15px]" strokeWidth={1.85} />
          </button>
        )}
      </div>
    </div>
  );
};
