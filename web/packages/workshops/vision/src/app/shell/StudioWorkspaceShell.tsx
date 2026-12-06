import React, { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import {
  SidebarToggleButton,
  TOOL_META_MAP,
  WorkspaceHeader,
  WorkspaceTitle,
  type ToolId,
} from '../../business';
import { CompressLabWorkspace } from '../../features/compress-lab';
import { useWorkshopPorts } from '../adapters/useWorkshopPorts';
import { usePictureStore } from '../store/usePictureStore';

interface PreloadableWorkshop<P> extends React.FC<P> {
  preload: () => Promise<void>;
}

function createPreloadableWorkshop<P extends object>(
  loader: () => Promise<React.ComponentType<P>>
): PreloadableWorkshop<P> {
  let resolved: React.ComponentType<P> | null = null;
  let inflight: Promise<void> | null = null;
  const preload = (): Promise<void> => {
    if (resolved) return Promise.resolve();
    if (!inflight) {
      inflight = loader()
        .then((Comp) => {
          resolved = Comp;
        })
        .catch(() => {
          inflight = null;
        });
    }
    return inflight;
  };
  const LazyInner = React.lazy(async () => {
    const Comp = resolved ?? (await loader());
    resolved = Comp;
    return { default: Comp };
  });
  const WorkshopComponent: PreloadableWorkshop<P> = Object.assign(
    (props: P) => (resolved ? React.createElement(resolved, props) : <LazyInner {...props} />),
    { preload }
  );
  return WorkshopComponent;
}

const LazyFormatFactory = createPreloadableWorkshop(() =>
  import('../../features/format-factory').then((m) => m.FormatFactoryWorkspace)
);
const LazyCropResize = createPreloadableWorkshop(() =>
  import('../../features/crop-resize').then((m) => m.CropResizeWorkspace)
);
const LazyColorRetouch = createPreloadableWorkshop(() =>
  import('../../features/color-retouch').then((m) => m.ColorRetouchWorkspace)
);
const LazyStudioMarkup = createPreloadableWorkshop(() =>
  import('../../features/studio-markup').then((m) => m.StudioMarkupWorkspace)
);
const LazyComposeToolbox = createPreloadableWorkshop(() =>
  import('../../features/compose-toolbox').then((m) => m.ComposeToolboxWorkspace)
);
const LazyPipelineBatch = createPreloadableWorkshop(() =>
  import('../../features/pipeline-batch').then((m) => m.PipelineBatchWorkspace)
);
const LazyAiUpscale = createPreloadableWorkshop(() =>
  import('../../features/ai-upscale').then((m) => m.AiUpscaleWorkspace)
);
const LazyOnlineSearch = createPreloadableWorkshop(() =>
  import('../../features/online-search').then((m) => m.OnlineSearchWorkspace)
);

const WORKSHOP_PRELOADERS: Record<ToolId, () => Promise<void>> = {
  compress: () => Promise.resolve(),
  format: LazyFormatFactory.preload,
  crop: LazyCropResize.preload,
  color: LazyColorRetouch.preload,
  markup: LazyStudioMarkup.preload,
  toolbox: LazyComposeToolbox.preload,
  pipeline: LazyPipelineBatch.preload,
  upscale: LazyAiUpscale.preload,
};

export function preloadWorkspaceModule(
  activeView: 'tool' | 'search',
  activeTool: ToolId
): Promise<void> {
  if (activeView === 'search') return LazyOnlineSearch.preload();
  return WORKSHOP_PRELOADERS[activeTool]();
}

const WorkshopLoadingFallback: React.FC<{
  sidebarCollapsed: boolean;
  activeView: 'tool' | 'search';
  activeTool: ToolId;
  orderedToolIds?: readonly ToolId[];
  onToggleSidebar: () => void;
  onSelectTool?: (tool: ToolId) => void;
  onOpenOnlineSearch?: () => void;
}> = ({
  sidebarCollapsed,
  activeView,
  activeTool,
  orderedToolIds,
  onToggleSidebar,
  onSelectTool,
  onOpenOnlineSearch,
}) => (
  <main className="relative flex min-w-0 flex-1 flex-col bg-canvas">
    <SidebarToggleButton collapsed={sidebarCollapsed} onToggle={onToggleSidebar} />
    <WorkspaceHeader>
      <WorkspaceTitle
        title={activeView === 'search' ? '全网搜图' : TOOL_META_MAP[activeTool].label}
        activeTool={activeTool}
        orderedToolIds={orderedToolIds}
        showToolSwitcher={sidebarCollapsed}
        isOnlineSearchActive={activeView === 'search'}
        onSelectTool={onSelectTool}
        onOpenOnlineSearch={onOpenOnlineSearch}
      />
    </WorkspaceHeader>
    <div className="flex min-h-0 flex-1 items-center justify-center text-xs text-ink-muted">
      <Loader2 className="mr-2 h-4 w-4 animate-spin text-accent-ink" />
      正在加载工坊模块...
    </div>
  </main>
);

export interface StudioWorkspaceShellProps {
  onImportFiles: () => void;
  onPasteClipboard: () => void;
}

export const StudioWorkspaceShell: React.FC<StudioWorkspaceShellProps> = ({
  onImportFiles,
  onPasteClipboard,
}) => {
  const activeView = usePictureStore((s) => s.activeView);
  const activeTool = usePictureStore((s) => s.activeTool);
  const ports = useWorkshopPorts(onImportFiles, onPasteClipboard);
  const chrome = ports.compressPort;

  return (
    <Suspense
      fallback={
        <WorkshopLoadingFallback
          sidebarCollapsed={chrome.sidebarCollapsed}
          activeView={activeView}
          activeTool={activeTool}
          orderedToolIds={chrome.orderedToolIds}
          onToggleSidebar={chrome.onToggleSidebar}
          onSelectTool={chrome.onSelectTool}
          onOpenOnlineSearch={chrome.onOpenOnlineSearch}
        />
      }
    >
      {activeView === 'search' ? (
        <LazyOnlineSearch port={ports.onlineSearchPort} />
      ) : (
        <>
          {activeTool === 'compress' && <CompressLabWorkspace port={ports.compressPort} />}
          {activeTool === 'format' && <LazyFormatFactory port={ports.formatPort} />}
          {activeTool === 'crop' && <LazyCropResize port={ports.cropPort} />}
          {activeTool === 'color' && <LazyColorRetouch port={ports.colorPort} />}
          {activeTool === 'markup' && <LazyStudioMarkup port={ports.markupPort} />}
          {activeTool === 'toolbox' && <LazyComposeToolbox port={ports.toolboxPort} />}
          {activeTool === 'pipeline' && <LazyPipelineBatch port={ports.pipelinePort} />}
          {activeTool === 'upscale' && <LazyAiUpscale port={ports.upscalePort} />}
        </>
      )}
    </Suspense>
  );
};
