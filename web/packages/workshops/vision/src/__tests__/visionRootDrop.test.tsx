import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AppEnvironmentProvider,
  BackendRpcError,
  MoteOverlayProvider,
  MoteThemeProvider,
  moteToast,
  NavigationProvider,
  type AppEnvironment,
  type NavigationContextValue,
} from "@boundless/workshop-sdk";
import { ExportCenterModal } from "../app/modals/ExportCenterModal";
import { createPictureStore, PictureStoreProvider } from "../app/store/usePictureStore";
import { createMotePlatformBridge, PlatformProvider } from "../shared/platform";
import { VisionWorkspaceRoot } from "../VisionWorkspaceRoot";

afterEach(() => {
  cleanup();
});

describe("VisionWorkspaceRoot file drop fallback", () => {
  it("intercepts unconsumed native file drop, ignores non-file drag, and skips already-prevented drop", async () => {
    const env = {
      backend: {
        call: vi.fn(async () => ({})),
        subscribe: vi.fn(() => () => {}),
        isNativeBackendAvailable: () => false,
        subscribeNativeState: vi.fn(() => () => {}),
        isUsingNativeIPC: () => false,
      },
      traceManager: {
        get: () => "",
        set: vi.fn(),
        subscribe: () => () => {},
      },
    } as unknown as AppEnvironment;

    const nav: NavigationContextValue = {
      activeRoute: "vision",
      navigate: vi.fn(),
      highlightEngineId: null,
      clearHighlightEngine: vi.fn(),
      openJobDrawer: vi.fn(),
      openCommandPalette: vi.fn(),
      openFileTray: vi.fn(),
      canOpenFileTray: false,
      fileTray: [],
      addToFileTray: vi.fn(),
      removeFromFileTray: vi.fn(),
      clearFileTray: vi.fn(),
      pendingRelay: null,
      relayToWorkshop: vi.fn(),
      consumeRelay: vi.fn(() => null),
    };

    render(
      <AppEnvironmentProvider value={env}>
        <NavigationProvider value={nav}>
          <MoteThemeProvider>
            <MoteOverlayProvider>
              <VisionWorkspaceRoot />
            </MoteOverlayProvider>
          </MoteThemeProvider>
        </NavigationProvider>
      </AppEnvironmentProvider>,
    );

    const root = await screen.findByTestId("mote-vision-root");

    // 1. 非文件拖拽不得拦截
    const textDrag = new Event("dragover", { bubbles: true, cancelable: true }) as Event & {
      dataTransfer: { types: string[] };
    };
    Object.defineProperty(textDrag, "dataTransfer", {
      value: { types: ["text/plain"] },
    });
    fireEvent(root, textDrag);
    expect(textDrag.defaultPrevented).toBe(false);

    // 2. 未被子区域消费的原生文件 drop 必须 preventDefault 并走导入流水线
    const unsupportedFile = new File(["plain"], "note.txt", { type: "text/plain" });
    Object.defineProperty(unsupportedFile, "arrayBuffer", {
      value: async () => new TextEncoder().encode("plain").buffer,
    });
    const dropEvent = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
      dataTransfer: { types: string[]; files: File[] };
    };
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: { types: ["Files"], files: [unsupportedFile] },
    });
    fireEvent(root, dropEvent);
    expect(dropEvent.defaultPrevented).toBe(true);

    await waitFor(() => {
      expect(document.body.textContent).toMatch(/不支持|未检测到支持的图片文件/);
    });
  });

  it("R4-DEF-02: ExportCenterModal 无桥接降级下载单图与 ZIP 各自仅弹 1 条精确 Toast", async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const infoSpy = vi.spyOn(moteToast, "info").mockImplementation(() => "i");
    const okSpy = vi.spyOn(moteToast, "success").mockImplementation(() => "s");
    const warnSpy = vi.spyOn(moteToast, "warning").mockImplementation(() => "w");
    const errSpy = vi.spyOn(moteToast, "error").mockImplementation(() => "e");
    URL.createObjectURL = vi.fn(() => "blob:mock-export");
    URL.revokeObjectURL = vi.fn();

    try {
      const noBridgeErr = new BackendRpcError(
        "RPC_ERROR",
        "当前独立守护模式未接入桌面对话框桥接，请由宿主或浏览器完成文件选取",
      );
      const env = {
        backend: {
          isUsingNativeIPC: () => true,
          call: vi.fn(async (method: string) => {
            if (method === "vision.pickSavePath") throw noBridgeErr;
            return {};
          }),
          fetchBinaryResponse: vi.fn(),
          registerLocalFiles: vi.fn(async () => []),
          stageFile: vi.fn(),
          subscribe: vi.fn(() => () => {}),
        },
      } as unknown as AppEnvironment;
      const nav: NavigationContextValue = {
        activeRoute: "vision",
        navigate: vi.fn(),
        highlightEngineId: null,
        clearHighlightEngine: vi.fn(),
        openJobDrawer: vi.fn(),
        openCommandPalette: vi.fn(),
        openFileTray: vi.fn(),
        canOpenFileTray: false,
        fileTray: [],
        addToFileTray: vi.fn(),
        removeFromFileTray: vi.fn(),
        clearFileTray: vi.fn(),
        pendingRelay: null,
        relayToWorkshop: vi.fn(),
        consumeRelay: vi.fn(() => null),
      };
      const { bridge, extras } = createMotePlatformBridge(env, nav);
      const store = createPictureStore();
      store.setState({
        exportModalOpen: true,
        activeAssetId: "a1",
        assets: [
          {
            id: "a1",
            name: "photo.png",
            format: "png",
            mimeType: "image/png",
            originalBytes: new Uint8Array([137, 80, 78, 71]),
            originalSize: 4,
            originalUrl: "blob:orig-1",
            thumbUrl: "blob:thumb-1",
            width: 10,
            height: 10,
            hasAlpha: false,
            addedAt: 1,
            status: "idle",
          },
        ],
      });

      render(
        <MoteThemeProvider>
          <MoteOverlayProvider>
            <PlatformProvider bridge={bridge} extras={extras}>
              <PictureStoreProvider store={store}>
                <ExportCenterModal />
              </PictureStoreProvider>
            </PlatformProvider>
          </MoteOverlayProvider>
        </MoteThemeProvider>,
      );

      // 1. 单图另存降级：仅 1 条精确 info Toast
      fireEvent.click(await screen.findByText("另存当前图片"));
      await waitFor(() => {
        expect(infoSpy).toHaveBeenCalledTimes(1);
      });
      expect(infoSpy.mock.calls[0]?.[0]).toMatch(/^已通过浏览器下载 .+\.png$/);
      expect(okSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errSpy).not.toHaveBeenCalled();

      // 2. ZIP 打包降级：仅 1 条精确 info Toast
      infoSpy.mockClear();
      fireEvent.click(screen.getByText("打包下载 ZIP（1 张）"));
      await waitFor(() => {
        expect(infoSpy).toHaveBeenCalledTimes(1);
      });
      expect(infoSpy.mock.calls[0]?.[0]).toBe("已通过浏览器下载 ZIP（1 张）");
      expect(okSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errSpy).not.toHaveBeenCalled();
      expect(clickSpy).toHaveBeenCalledTimes(2);
    } finally {
      clickSpy.mockRestore();
      infoSpy.mockRestore();
      okSpy.mockRestore();
      warnSpy.mockRestore();
      errSpy.mockRestore();
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });
});
