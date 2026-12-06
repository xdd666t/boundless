import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { DEFAULT_TOOL_NAV_ORDER } from '../business';
import { SidebarToolNav } from '../app/shell/sidebar/SidebarToolNav';

describe('vision-ui SidebarToolNav', () => {
  it('renders GPU AI 超分 cleanly without a redundant GPU pill badge', () => {
    const moreBtnRef = React.createRef<HTMLButtonElement>();
    const { container } = render(
      <SidebarToolNav
        navOpen
        activeTool="upscale"
        orderedToolIds={[...DEFAULT_TOOL_NAV_ORDER]}
        navMenuOpen={false}
        navMoreBtnRef={moreBtnRef}
        draggingToolId={null}
        draggingQueueAssetId={null}
        navReorderDropTarget={null}
        onToggleNavOpen={vi.fn()}
        onToggleNavMoreMenu={vi.fn()}
        onSelectTool={vi.fn()}
        onDropAssetToTool={vi.fn()}
        onNavItemDragStart={vi.fn()}
        onNavItemDragOver={vi.fn()}
        onNavItemDrop={vi.fn()}
        onNavItemDragEnd={vi.fn()}
        onNavItemKeyDown={vi.fn()}
        onNavContainerDragOver={vi.fn()}
        onNavContainerDragLeave={vi.fn()}
        onNavContainerDrop={vi.fn()}
      />
    );

    const upscaleBtn = container.querySelector('[data-nav-item="upscale"]');
    expect(upscaleBtn).toBeTruthy();
    expect(upscaleBtn?.textContent).toBe('GPU AI 超分');
  });
});
