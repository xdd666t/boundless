import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SignJWT } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AppEnvironmentProvider,
  createMoteQueryClient,
  MoteOverlayProvider,
  moteToast,
  MoteThemeProvider,
  NavigationProvider,
  type AppEnvironment,
  type NavigationContextValue,
} from "@boundless/workshop-sdk";
import { JwtRegexCronStudio } from "../dev/JwtRegexCronStudio";
import { FilesAndLanTab } from "../FilesAndLanTab";
import { DiskCleanupStudio } from "../studios/DiskCleanupStudio";
import { RipgrepSearchStudio } from "../studios/RipgrepSearchStudio";

vi.mock("../dev/CodeMirrorEditor", () => ({
  CodeMirrorEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange?: (next: string) => void;
  }) => (
    <textarea
      data-testid="mock-codemirror"
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
}));

afterEach(() => {
  cleanup();
});

function createEnv(nativeAvailable = true, customCall?: (method: string, params?: Record<string, unknown>) => Promise<unknown>) {
  const traceMap = new Map<string, string>();
  const traceListeners = new Set<() => void>();
  const call = vi.fn(async (method: string, params?: Record<string, unknown>) => {
    if (customCall) return customCall(method, params);
    if (method === "sys.lanShareStatus") {
      return { running: false, shareDir: "", url: "", pinCode: "", allowUpload: false, fileCount: 0 };
    }
    return {};
  });
  const env = {
    backend: {
      call,
      subscribe: vi.fn(() => () => {}),
      isNativeBackendAvailable: () => nativeAvailable,
      subscribeNativeState: vi.fn(() => () => {}),
    },
    traceManager: {
      get: (k: string) => traceMap.get(k) ?? "",
      set: (k: string, v: string) => {
        traceMap.set(k, v);
        traceListeners.forEach((cb) => cb());
      },
      subscribe: (cb: () => void) => {
        traceListeners.add(cb);
        return () => {
          traceListeners.delete(cb);
        };
      },
    },
    queryClient: createMoteQueryClient(),
  } as unknown as AppEnvironment;

  const nav: NavigationContextValue = {
    activeRoute: "sysgeek",
    navigate: vi.fn(),
    highlightEngineId: null,
    clearHighlightEngine: vi.fn(),
    openJobDrawer: vi.fn(),
    openCommandPalette: vi.fn(),
    canOpenSettings: false,
    openFileTray: vi.fn(),
    fileTray: [],
    addToFileTray: vi.fn(),
    removeFromFileTray: vi.fn(),
    clearFileTray: vi.fn(),
    pendingRelay: null,
    relayToWorkshop: vi.fn(),
    consumeRelay: vi.fn(() => null),
  };

  return {
    env,
    nav,
    call,
    wrap: (node: React.ReactNode) =>
      render(
        <AppEnvironmentProvider value={env}>
          <NavigationProvider value={nav}>
            <MoteThemeProvider>
              <MoteOverlayProvider>{node}</MoteOverlayProvider>
            </MoteThemeProvider>
          </NavigationProvider>
        </AppEnvironmentProvider>,
      ),
  };
}

describe("sysgeek round 3 components", () => {
  it("guards age encryption with confirm passphrase mismatch warning and removes native <select>", async () => {
    const h = createEnv(true);
    const { container } = h.wrap(<FilesAndLanTab initialSub="age" />);
    await waitFor(() => {
      expect(h.call).toHaveBeenCalledWith("sys.lanShareStatus", {});
    });

    const passInput = screen.getByLabelText("age 口令");
    const confirmInput = screen.getByLabelText("确认口令");
    const encryptBtn = screen.getByRole("button", { name: "加密为 .age" }) as HTMLButtonElement;

    expect(encryptBtn.disabled).toBe(true);
    fireEvent.change(passInput, { target: { value: "alpha-123" } });
    fireEvent.change(confirmInput, { target: { value: "beta-456" } });
    expect(screen.getByTestId("age-pass-mismatch").textContent).toContain("两次口令不一致");
    expect(encryptBtn.disabled).toBe(true);

    fireEvent.change(confirmInput, { target: { value: "alpha-123" } });
    expect(screen.queryByTestId("age-pass-mismatch")).toBeNull();
    expect(encryptBtn.disabled).toBe(false);

    // 切换解密模式保持单口令输入框
    fireEvent.click(screen.getByRole("tab", { name: "解密模式" }));
    expect(screen.queryByLabelText("确认口令")).toBeNull();

    // 批量重命名子页不得使用原生 <select>
    fireEvent.click(screen.getByRole("button", { name: "批量重命名" }));
    expect(container.querySelector("select")).toBeNull();
  });

  it("shows pure-Web disconnected hint and disables native buttons across sysgeek native panels", () => {
    const h = createEnv(false);
    h.wrap(
      <>
        <FilesAndLanTab initialSub="lan" nativeAvailable={false} />
        <DiskCleanupStudio czkawkaReady={false} nativeAvailable={false} />
        <RipgrepSearchStudio ripgrepReady={false} nativeAvailable={false} />
      </>,
    );

    expect(screen.getByTestId("files-lan-native-unavailable").textContent).toContain("未连接本地引擎");
    expect(screen.getByTestId("cleanup-native-unavailable").textContent).toContain("未连接本地引擎");
    expect(screen.getByTestId("ripgrep-native-unavailable").textContent).toContain("未连接本地引擎");
    expect((screen.getByRole("button", { name: "开启扫码快传" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "开始扫描" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "立即检索" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/局域网内设备凭 PIN 可访问\/上传/)).toBeTruthy();
    expect(h.call).not.toHaveBeenCalledWith("sys.lanShareStatus", {});
  });

  it("warns in DiskCleanupStudio confirm dialog when all copies of a duplicate group are selected", async () => {
    const h = createEnv(true, async (method) => {
      if (method === "sys.scanDiskCleanup") {
        return {
          engineUsed: "builtin-sha256",
          reclaimableBytes: 1024,
          elapsedMs: 12,
          items: [
            { path: "D:\\dup\\a.bin", sizeBytes: 1024, groupId: "重复组 #1" },
            { path: "D:\\dup\\b.bin", sizeBytes: 1024, groupId: "重复组 #1" },
          ],
        };
      }
      return {};
    });

    h.wrap(<DiskCleanupStudio czkawkaReady={false} nativeAvailable />);
    fireEvent.change(screen.getByPlaceholderText("本地文件夹绝对路径..."), {
      target: { value: "D:\\dup" },
    });
    fireEvent.click(screen.getByRole("button", { name: "开始扫描" }));

    await screen.findByText("D:\\dup\\a.bin");
    fireEvent.click(screen.getByRole("button", { name: "全选" }));
    fireEvent.click(screen.getByRole("button", { name: "送入回收站 (2)" }));

    await waitFor(() => {
      expect(screen.getByText(/其中 1 组已勾选全部副本，移入回收站后将不保留任何一份/)).toBeTruthy();
    });
    expect(screen.queryByText(/Windows 回收站/)).toBeNull();
  });

  it("R3-DEF-01: JwtRegexCronStudio 签发 JWT 严格区分复制成功与失败提示", async () => {
    const signSpy = vi.spyOn(SignJWT.prototype, "sign").mockResolvedValue("mock.jwt.token");
    const toastSpy = vi.spyOn(moteToast, "success").mockImplementation(() => "s");
    const warnSpy = vi.spyOn(moteToast, "warning").mockImplementation(() => "w");
    const origClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

    try {
      // 1) 后端与浏览器剪贴板均失败 -> warning 提示，绝不假报成功
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: vi.fn(async () => { throw new Error("denied"); }) },
        configurable: true,
      });
      const failEnv = createEnv(true, async (method) => {
        if (method === "host.writeClipboard") throw new Error("no bridge");
        return {};
      });
      failEnv.wrap(<JwtRegexCronStudio initialSub="jwt" />);
      fireEvent.click(screen.getByRole("button", { name: "签发" }));
      await waitFor(() => {
        expect(warnSpy).toHaveBeenCalledWith(
          "JWT 已签发，但复制剪贴板失败，请手动复制",
          expect.anything(),
        );
      });
      expect(toastSpy).not.toHaveBeenCalled();

      cleanup();
      toastSpy.mockClear();
      warnSpy.mockClear();

      // 2) 复制成功 -> success 提示
      const okEnv = createEnv(true, async (method) => {
        if (method === "host.writeClipboard") return { ok: true };
        return {};
      });
      okEnv.wrap(<JwtRegexCronStudio initialSub="jwt" />);
      fireEvent.click(screen.getByRole("button", { name: "签发" }));
      await waitFor(() => {
        expect(toastSpy).toHaveBeenCalledWith(
          "JWT 已签发并复制到剪贴板",
          expect.anything(),
        );
      });
    } finally {
      if (origClipboard) {
        Object.defineProperty(navigator, "clipboard", origClipboard);
      }
      signSpy.mockRestore();
      toastSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});
