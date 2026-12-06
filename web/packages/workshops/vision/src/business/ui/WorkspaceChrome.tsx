import React from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { cn } from '../../shared/utils';
import type { ImageAsset, ToolId } from '../entities/imageAsset';

export interface WorkspaceChromePort {
  activeTool?: ToolId;
  orderedToolIds?: readonly ToolId[];
  sidebarCollapsed: boolean;
  inspectorCollapsed?: boolean;
  isOnlineSearchActive?: boolean;
  onToggleSidebar: () => void;
  onToggleInspector?: () => void;
  onSelectTool?: (tool: ToolId) => void;
  onOpenOnlineSearch?: () => void;
  onSelectAsset?: (id: string) => void;
  onSelectAdjacent?: (delta: -1 | 1) => void;
  onRemoveAsset?: (id: string) => void;
  onClearOutput?: (id: string) => void;
  onPromoteOutputToSource?: (
    assetId: string,
    next: { bytes: Uint8Array; format: string; mimeType: string; width: number; height: number }
  ) => void;
  onLoadDemoSample?: () => void;
  activeAsset?: ImageAsset | null;
}

export const WORKSPACE_HEADER_HEIGHT_CLASS = 'h-[50px]';
export const WORKSPACE_FOOTER_HEIGHT_CLASS = 'h-10';
const SIDEBAR_TOGGLE_LEFT_PADDING_CLASS = 'pl-3.5';
const WORKSPACE_HEADER_LEFT_PADDING_WITH_TOGGLE = 'pl-[3.125rem]';

export interface SidebarToggleButtonProps {
  collapsed: boolean;
  onToggle: () => void;
  className?: string;
}

export const SidebarToggleButton: React.FC<SidebarToggleButtonProps> = ({
  collapsed,
  onToggle,
  className,
}) => {
  const label = collapsed ? '展开侧边栏 (Ctrl+B)' : '收起侧边栏 (Ctrl+B)';

  return (
    <div
      className={cn(
        'pointer-events-none absolute left-0 top-0 z-10 flex items-center border-b border-transparent',
        WORKSPACE_HEADER_HEIGHT_CLASS,
        SIDEBAR_TOGGLE_LEFT_PADDING_CLASS,
        className
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        className="upm-icon-btn pointer-events-auto h-7 w-7 shrink-0"
        title={label}
        aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
        aria-expanded={!collapsed}
      >
        {collapsed ? (
          <PanelLeftOpen className="h-4 w-4" strokeWidth={1.85} />
        ) : (
          <PanelLeftClose className="h-4 w-4" strokeWidth={1.85} />
        )}
      </button>
    </div>
  );
};

export interface WorkspaceHeaderProps extends React.HTMLAttributes<HTMLElement> {
  children: React.ReactNode;
  withSidebarToggle?: boolean;
}

export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  className,
  children,
  withSidebarToggle = true,
  ...rest
}) => (
  <header
    {...rest}
    className={cn(
      'flex shrink-0 items-center justify-between gap-2 border-b border-line/80 bg-canvas/95 pr-4',
      WORKSPACE_HEADER_HEIGHT_CLASS,
      withSidebarToggle ? WORKSPACE_HEADER_LEFT_PADDING_WITH_TOGGLE : 'pl-4',
      className
    )}
  >
    {children}
  </header>
);

export interface WorkspaceFooterProps extends React.HTMLAttributes<HTMLElement> {
  children: React.ReactNode;
}

export const WorkspaceFooter: React.FC<WorkspaceFooterProps> = ({
  className,
  children,
  ...rest
}) => (
  <footer
    {...rest}
    data-workspace-footer-bar="true"
    className={cn(
      'flex shrink-0 items-center justify-between gap-2 border-t border-line/80 bg-canvas/95 px-3 text-2xs text-ink-muted',
      WORKSPACE_FOOTER_HEIGHT_CLASS,
      className
    )}
  >
    {children}
  </footer>
);
