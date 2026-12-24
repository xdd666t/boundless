import React from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { cn } from '../../shared/utils';

export const WORKSPACE_HEADER_HEIGHT_CLASS = 'h-[50px]';
export const WORKSPACE_FOOTER_HEIGHT_CLASS = 'h-10';
const SIDEBAR_TOGGLE_LEFT_PADDING_CLASS = 'pl-3.5';
const WORKSPACE_HEADER_LEFT_PADDING_WITH_TOGGLE = 'pl-[3.125rem]';

export interface SidebarToggleButtonProps {
  collapsed: boolean;
  onToggle: () => void;
  className?: string;
  testId?: string;
  /** 嵌入顶栏正常 Flex 流渲染，彻底避免窄窗绝对定位重叠 */
  inline?: boolean;
}

export const SidebarToggleButton: React.FC<SidebarToggleButtonProps> = ({
  collapsed,
  onToggle,
  className,
  testId = 'doc-sidebar-toggle',
  inline = false,
}) => {
  const label = collapsed ? '展开侧栏' : '收起侧栏';
  const tooltip = `${label} (Ctrl+B)`;

  const button = (
    <button
      type="button"
      data-testid={testId}
      onClick={onToggle}
      className={cn(
        'om-icon-btn pointer-events-auto h-7 w-7 shrink-0',
        inline && className
      )}
      title={tooltip}
      aria-label={label}
      aria-expanded={!collapsed}
    >
      {collapsed ? (
        <PanelLeftOpen className="h-4 w-4" strokeWidth={1.85} />
      ) : (
        <PanelLeftClose className="h-4 w-4" strokeWidth={1.85} />
      )}
    </button>
  );

  if (inline) {
    return button;
  }

  return (
    <div
      className={cn(
        'pointer-events-none absolute left-0 top-0 z-10 flex items-center border-b border-transparent',
        WORKSPACE_HEADER_HEIGHT_CLASS,
        SIDEBAR_TOGGLE_LEFT_PADDING_CLASS,
        className
      )}
    >
      {button}
    </div>
  );
};

export interface WorkspaceHeaderProps extends React.HTMLAttributes<HTMLElement> {
  layout?: 'between' | 'centered';
  children: React.ReactNode;
}

export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  layout = 'between',
  className,
  children,
  ...rest
}) => (
  <header
    {...rest}
    className={cn(
      'shrink-0 border-b border-line/80 bg-canvas/95 py-1.5 pr-4',
      layout === 'centered'
        ? 'om-workspace-header-container flex items-center'
        : 'flex items-center justify-between gap-2',
      WORKSPACE_HEADER_HEIGHT_CLASS,
      WORKSPACE_HEADER_LEFT_PADDING_WITH_TOGGLE,
      className
    )}
  >
    {layout === 'centered' ? (
      <div className="om-workspace-header-grid grid w-full items-center gap-3">
        {children}
      </div>
    ) : (
      children
    )}
  </header>
);

export interface WorkspaceFooterBarProps extends React.HTMLAttributes<HTMLElement> {
  children: React.ReactNode;
}

export const WorkspaceFooterBar: React.FC<WorkspaceFooterBarProps> = ({
  className,
  children,
  ...rest
}) => (
  <footer
    {...rest}
    data-workspace-footer-bar="true"
    className={cn(
      'flex shrink-0 items-center justify-between gap-2 border-t border-line/80 bg-sidebar/40 px-4 py-1 text-xs text-ink-muted',
      WORKSPACE_FOOTER_HEIGHT_CLASS,
      className
    )}
  >
    {children}
  </footer>
);
