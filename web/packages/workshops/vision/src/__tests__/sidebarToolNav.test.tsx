import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DEFAULT_TOOL_NAV_ORDER } from '../business';
import { SidebarFooterDock } from '../app/shell/sidebar/SidebarFooterDock';
import { SidebarToolNav } from '../app/shell/sidebar/SidebarToolNav';
import { createPictureStore, PictureStoreProvider } from '../app/store/usePictureStore';
import { PlatformProvider, type MoteVisionExtras } from '../shared/platform';

describe('vision-ui SidebarToolNav', () => {
  afterEach(() => {
    cleanup();
  });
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

  it('hides 系统设置 button in SidebarFooterDock when host does not support settings route', () => {
    const store = createPictureStore();
    const makeExtras = (canOpenSettings: boolean): MoteVisionExtras =>
      ({
        isDesktopNative: false,
        canOpenSettings,
        openEngineHub: vi.fn(),
        openMoteSettings: vi.fn(),
        openCommandPalette: vi.fn(),
      }) as unknown as MoteVisionExtras;

    const { rerender } = render(
      <PictureStoreProvider store={store}>
        <PlatformProvider extras={makeExtras(false)}>
          <SidebarFooterDock />
        </PlatformProvider>
      </PictureStoreProvider>
    );
    expect(screen.queryByRole('button', { name: '系统设置' })).toBeNull();

    rerender(
      <PictureStoreProvider store={store}>
        <PlatformProvider extras={makeExtras(true)}>
          <SidebarFooterDock />
        </PlatformProvider>
      </PictureStoreProvider>
    );
    expect(screen.getByRole('button', { name: '系统设置' })).toBeTruthy();
  });
});
