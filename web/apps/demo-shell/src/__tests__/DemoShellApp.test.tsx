import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BoundlessHostClient, type BoundlessManifest } from "@boundless/fusion";
import { BoundlessWorkshopSurface } from "@boundless/fusion/react";
import { DemoModalFrame, DemoRemoteEndpointDialog } from "../DemoDialogs";
import { DemoPopoverMenu, DemoPopoverMenuItem } from "../DemoPopoverMenu";
import { DemoShellApp, parseSafeEndpoint } from "../DemoShellApp";
import { computeAccentSolidTokens, getContrastRatio } from "../demoTypes";

const MOCK_MANIFEST: BoundlessManifest = {
  protocolVersion: "1.0",
  moduleId: "boundless",
  moduleName: "无界工坊",
  version: "0.1.0",
  runtimeEntryUrl: "/runtime",
  capabilities: {
    nativeBackend: true,
    fileStream: true,
    engineHub: true,
  },
  workshops: [
    {
      id: "vision",
      label: "视觉工坊",
      shortLabel: "视觉",
      description: "图片压缩、格式工厂、AI 超分与调色",
      iconKey: "vision",
      order: 1,
      entryPath: "/workshops/vision",
      requiresNativeBackend: false,
      keywords: ["图片", "vision"],
      defaultPinned: true,
    },
    {
      id: "doc",
      label: "文档与 Office",
      shortLabel: "文档",
      description: "PDF 编排、OCR 与 Office 批转",
      iconKey: "doc",
      order: 2,
      entryPath: "/workshops/doc",
      requiresNativeBackend: false,
      keywords: ["pdf", "doc"],
      defaultPinned: true,
    },
    {
      id: "engines",
      label: "引擎中心",
      shortLabel: "引擎",
      description: "本地开源引擎按需下载与管理",
      iconKey: "engines",
      order: 5,
      entryPath: "/workshops/engines",
      requiresNativeBackend: true,
      keywords: ["engine"],
      defaultPinned: false,
    },
  ],
};

function createMountedClient(): BoundlessHostClient {
  const client = new BoundlessHostClient();
  const mockFetch = vi.fn(async (input: RequestInfo | URL) => ({
    ok: true,
    status: 200,
    json: async () =>
      String(input).endsWith("/api/rpc") ? { ok: true, result: { nativeBackend: true } } : MOCK_MANIFEST,
  })) as unknown as typeof fetch;
  void client.connect({ endpoint: "http://127.0.0.1:18280", fetchImpl: mockFetch });
  return client;
}

describe("DemoShellApp 完整交互参考 UI", () => {
  beforeEach(() => {
    if (typeof window.localStorage?.clear === "function") {
      window.localStorage.clear();
    }
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("未挂载态展示精简无界扩展条，支持更多方式菜单与远程表单展开/收起", async () => {
    const client = new BoundlessHostClient();
    render(<DemoShellApp client={client} autoConnect={false} />);

    expect(screen.getByTestId("demo-boundless-control")).toBeTruthy();
    expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("未挂载");
    expect(screen.getByTestId("demo-toolbox-empty")).toBeTruthy();

    fireEvent.click(screen.getByTestId("demo-install-options-btn"));
    expect(screen.getByTestId("demo-preset-local")).toBeTruthy();
    expect(screen.getByTestId("demo-preset-web")).toBeTruthy();

    fireEvent.click(screen.getByTestId("demo-toggle-remote-form"));
    expect(screen.getByTestId("demo-remote-form")).toBeTruthy();
    expect(screen.getByTestId("demo-remote-url-input")).toBeTruthy();

    fireEvent.keyDown(screen.getByTestId("demo-remote-form"), { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("demo-remote-form")).toBeNull();
    });
  });

  it("已挂载态支持管理菜单按需勾选工坊、暂停/恢复与卸载二次确认", async () => {
    const client = createMountedClient();
    render(<DemoShellApp client={client} autoConnect={false} />);

    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });
    expect(screen.getByTestId("demo-card-vision")).toBeTruthy();
    expect(screen.getByTestId("demo-card-doc")).toBeTruthy();

    // 通过管理菜单关闭文档工坊
    fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
    fireEvent.click(screen.getByTestId("demo-toggle-ws-doc"));
    expect(screen.queryByTestId("demo-card-doc")).toBeNull();

    // 暂停与恢复
    fireEvent.click(screen.getByTestId("demo-pause-item"));
    expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("已暂停");
    expect(screen.getByTestId("demo-toolbox-paused")).toBeTruthy();
    expect(screen.getByTestId("demo-resume-btn").textContent).toContain("恢复");

    fireEvent.click(screen.getByTestId("demo-resume-btn"));
    expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    expect(screen.getByTestId("demo-card-vision")).toBeTruthy();

    // 卸载需二次确认
    fireEvent.click(screen.getByTestId("demo-uninstall-btn"));
    expect(screen.getByTestId("demo-uninstall-dialog")).toBeTruthy();
    fireEvent.click(screen.getByTestId("demo-uninstall-dialog-confirm"));

    expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("未挂载");
    expect(screen.getByTestId("demo-toolbox-empty")).toBeTruthy();
  });

  it("检查更新发现新版本时弹出升级对话框，并支持跳过版本", async () => {
    const client = createMountedClient();
    const fetchRelease = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: "v0.2.0",
        body: "- 新增：本地引擎热升级\n- 优化：视觉工坊体验",
        html_url: "https://github.com/xdd666t/boundless/releases/tag/v0.2.0",
        published_at: "2026-12-07T00:00:00Z",
        assets: [{ name: "boundless-windows-amd64-0.2.0.zip", size: 22 * 1024 * 1024 }],
      }),
    })) as unknown as typeof fetch;

    render(<DemoShellApp client={client} autoConnect={false} fetchReleaseImpl={fetchRelease} />);

    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
    fireEvent.click(screen.getByTestId("demo-check-update-item"));

    await waitFor(() => {
      expect(screen.getByTestId("demo-upgrade-dialog")).toBeTruthy();
    });
    expect(screen.getByTestId("demo-upgrade-dialog").textContent).toContain("v0.2.0");
    expect(screen.getByTestId("demo-upgrade-btn").textContent).toContain("发现 v0.2.0");

    fireEvent.click(screen.getByTestId("demo-skip-update-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("demo-upgrade-dialog")).toBeNull();
    });
    expect(screen.queryByTestId("demo-upgrade-btn")).toBeNull();
  });

  it("重新校验版本不再虚标新版本成功，服务端未升级时诚实提示下载发行包", async () => {
    let serverVersion = "0.1.0";
    const client = new BoundlessHostClient();
    const versionedFetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/boundless/manifest.json")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ...MOCK_MANIFEST, version: serverVersion }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
    }) as unknown as typeof fetch;
    await client.connect({ endpoint: "http://127.0.0.1:18280", fetchImpl: versionedFetch });

    const fetchRelease = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: "v0.2.0",
        html_url: "https://github.com/xdd666t/boundless/releases/tag/v0.2.0",
      }),
    })) as unknown as typeof fetch;

    const origFetch = globalThis.fetch;
    globalThis.fetch = versionedFetch;
    try {
      render(<DemoShellApp client={client} autoConnect={false} fetchReleaseImpl={fetchRelease} />);

      fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
      fireEvent.click(screen.getByTestId("demo-check-update-item"));
      await waitFor(() => {
        expect(screen.getByTestId("demo-upgrade-dialog")).toBeTruthy();
      });

      // 服务端仍为 0.1.0 -> 诚实提示，不虚标为 v0.2.0
      fireEvent.click(screen.getByTestId("demo-confirm-upgrade-btn"));
      await waitFor(() => {
        expect(screen.getByTestId("demo-toast-stack").textContent).toContain(
          "当前服务版本仍为 v0.1.0，参考壳不执行包体覆盖，请前往发行页下载最新扩展包",
        );
      });
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
      expect(screen.getByTestId("demo-upgrade-btn").textContent).toContain("发现 v0.2.0");

      // 模拟外部已替换重启为 0.2.0 后再次校验
      serverVersion = "0.2.0";
      fireEvent.click(screen.getByTestId("demo-upgrade-btn"));
      fireEvent.click(screen.getByTestId("demo-confirm-upgrade-btn"));
      await waitFor(() => {
        expect(screen.getByTestId("demo-toast-stack").textContent).toContain("当前已是最新版本 v0.2.0");
      });
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.2.0");
      expect(screen.queryByTestId("demo-upgrade-btn")).toBeNull();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("自定义远程地址弹窗在暂停与卸载后自动收起，窄窗 <880px 收起常驻侧栏", async () => {
    const origWidth = window.innerWidth;
    try {
      Object.defineProperty(window, "innerWidth", { value: 800, configurable: true, writable: true });
      const client = createMountedClient();
      render(<DemoShellApp client={client} autoConnect={false} />);

      await waitFor(() => {
        expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
      });
      // 窄窗下侧栏默认收起
      expect(screen.queryByTestId("demo-sidebar")).toBeNull();

      // 打开远程地址弹窗，暂停后应自动收起
      fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
      fireEvent.click(screen.getByTestId("demo-switch-endpoint-item"));
      expect(screen.getByTestId("demo-remote-form")).toBeTruthy();

      fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
      fireEvent.click(screen.getByTestId("demo-pause-item"));
      await waitFor(() => {
        expect(screen.queryByTestId("demo-remote-form")).toBeNull();
      });

      // 再次打开弹窗后卸载，也应自动收起
      fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
      fireEvent.click(screen.getByTestId("demo-switch-endpoint-item"));
      expect(screen.getByTestId("demo-remote-form")).toBeTruthy();
      fireEvent.click(screen.getByTestId("demo-uninstall-btn"));
      fireEvent.click(screen.getByTestId("demo-uninstall-dialog-confirm"));
      await waitFor(() => {
        expect(screen.queryByTestId("demo-remote-form")).toBeNull();
      });
    } finally {
      Object.defineProperty(window, "innerWidth", { value: origWidth, configurable: true, writable: true });
    }
  });

  it("BoundlessHostClient 并发 connect 同一端点时去重（manifest 与 auth 预校验各只发一次）", async () => {
    const client = new BoundlessHostClient();
    const calls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input));
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (String(input).endsWith("/boundless/manifest.json")) {
        return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, result: { nativeBackend: true } }) };
    }) as unknown as typeof fetch;

    const [r1, r2] = await Promise.all([
      client.connect({ endpoint: "http://127.0.0.1:18280", fetchImpl: mockFetch }),
      client.connect({ endpoint: "http://127.0.0.1:18280", fetchImpl: mockFetch }),
    ]);
    expect(calls.filter((u) => u.endsWith("/boundless/manifest.json"))).toHaveLength(1);
    expect(calls.filter((u) => u.endsWith("/api/rpc"))).toHaveLength(1);
    expect(r1.status).toBe("mounted");
    expect(r2.status).toBe("mounted");

    client.uninstall();
    const callsNoAuth: string[] = [];
    const mockFetchNoAuth = vi.fn(async (input: RequestInfo | URL) => {
      callsNoAuth.push(String(input));
      return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
    }) as unknown as typeof fetch;
    await Promise.all([
      client.connect({ endpoint: "http://127.0.0.1:18280", verifyAuth: false, fetchImpl: mockFetchNoAuth }),
      client.connect({ endpoint: "http://127.0.0.1:18280", verifyAuth: false, fetchImpl: mockFetchNoAuth }),
    ]);
    expect(callsNoAuth).toHaveLength(1);
  });

  it("搜索无结果展示清空搜索按钮，暂停/恢复同槽位 Toast 不并存", async () => {
    const client = createMountedClient();
    render(<DemoShellApp client={client} autoConnect={false} />);

    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    // 搜索无结果与清空搜索
    const searchInput = screen.getByPlaceholderText("搜索工坊（支持拼音）") as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "zzzz-no-match" } });
    expect(screen.getByTestId("demo-toolbox-no-match")).toBeTruthy();
    fireEvent.click(screen.getByTestId("demo-clear-search-btn"));
    expect(searchInput.value).toBe("");
    expect(screen.getByTestId("demo-card-vision")).toBeTruthy();

    // 暂停 -> 恢复：mount-state 同槽位替换，不同时存在「已暂停」与「已恢复」
    fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
    fireEvent.click(screen.getByTestId("demo-pause-item"));
    fireEvent.click(screen.getByTestId("demo-resume-btn"));
    const toastStack = screen.getByTestId("demo-toast-stack").textContent ?? "";
    expect(toastStack).toContain("无界扩展已恢复");
    expect(toastStack).not.toContain("无界扩展已暂停");
  });

  it("暂停态侧栏保留置灰固定项并提示恢复，弹窗提交非法地址仅在弹窗内报错且不毁原会话", async () => {
    const client = createMountedClient();
    render(<DemoShellApp client={client} autoConnect={false} />);

    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    // 暂停后侧栏保留置灰固定项，而非显示"暂未固定无界工坊"
    fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
    fireEvent.click(screen.getByTestId("demo-pause-item"));
    expect(screen.getByTestId("demo-sidebar-paused-note").textContent).toContain("已暂停 · 保留 2 项固定");
    expect(screen.getByTestId("demo-nav-paused-vision")).toBeTruthy();
    fireEvent.click(screen.getByTestId("demo-resume-btn"));

    // 弹窗提交非法地址：仅弹窗内显示错误，背景无红条、无 Toast、原会话 A 完好保留
    fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
    fireEvent.click(screen.getByTestId("demo-switch-endpoint-item"));
    fireEvent.change(screen.getByTestId("demo-remote-url-input"), {
      target: { value: "not-a-valid-url" },
    });
    fireEvent.click(screen.getByTestId("demo-remote-connect-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("demo-remote-error").textContent).toBe(
        "请输入以 http:// 或 https:// 开头的服务地址",
      );
    });
    expect(screen.queryByTestId("demo-connection-error")).toBeNull();
    expect(client.getSnapshot().status).toBe("mounted");
    expect(screen.getByTestId("demo-card-vision")).toBeTruthy();
    expect(screen.getByTestId("demo-nav-vision")).toBeTruthy();
  });

  it("React StrictMode 首屏挂载只触发一次 autoConnect 请求", async () => {
    const client = new BoundlessHostClient();
    const connectSpy = vi.spyOn(client, "connect").mockResolvedValue(client.getSnapshot());
    render(
      <React.StrictMode>
        <DemoShellApp client={client} autoConnect />
      </React.StrictMode>,
    );
    await waitFor(() => {
      expect(connectSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("拖拽投递弹窗支持 dialog/Esc 关闭，暂停态提示并支持立即恢复保留文件", async () => {
    const client = createMountedClient();
    const { container } = render(<DemoShellApp client={client} autoConnect={false} />);
    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    // 先暂停扩展
    fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
    fireEvent.click(screen.getByTestId("demo-pause-item"));

    // 拖入文件
    const root = container.firstElementChild as HTMLElement;
    const sampleFile = new File(["# demo"], "sample.md", { type: "text/markdown" });
    fireEvent.drop(root, { dataTransfer: { files: [sampleFile], types: ["Files"] } });

    const dialog = await screen.findByTestId("demo-drop-relay-dialog");
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.textContent).toContain("无界扩展已暂停，恢复后即可投递处理");

    // 点击立即恢复后保留弹窗与待投递文件
    fireEvent.click(screen.getByTestId("demo-drop-resume-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("demo-drop-relay-dialog").textContent).not.toContain("无界扩展已暂停");
    });

    // Esc 关闭弹窗
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("demo-drop-relay-dialog")).toBeNull();
    });
  });

  it("弹窗草稿取消不污染默认入口，401 连接失败仅在弹窗内提示且不假装 mounted", async () => {
    const client = new BoundlessHostClient();
    const connectSpy = vi.spyOn(client, "connect");
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/boundless/manifest.json")) {
        return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
      }
      return { ok: false, status: 401, json: async () => ({ ok: false, error: { code: "UNAUTHORIZED" } }) };
    }) as unknown as typeof fetch;

    try {
      render(<DemoShellApp client={client} autoConnect={false} />);

      fireEvent.click(screen.getByTestId("demo-install-options-btn"));
      fireEvent.click(screen.getByTestId("demo-toggle-remote-form"));
      fireEvent.change(screen.getByTestId("demo-remote-url-input"), {
        target: { value: "http://127.0.0.1:19999" },
      });
      // 未提交草稿按 Esc 取消 -> 不污染默认入口 18280
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByTestId("demo-remote-form")).toBeNull();
      });
      expect(screen.getByTestId("demo-connect-btn").getAttribute("title")).toBe(
        "连接 http://127.0.0.1:18280",
      );

      // 正式提交 19999 + wrong-token -> 401 仅在弹窗内提示且不假装 mounted
      fireEvent.click(screen.getByTestId("demo-install-options-btn"));
      fireEvent.click(screen.getByTestId("demo-toggle-remote-form"));
      fireEvent.change(screen.getByTestId("demo-remote-url-input"), {
        target: { value: "http://127.0.0.1:19999" },
      });
      fireEvent.change(screen.getByTestId("demo-remote-token-input"), {
        target: { value: "wrong-token" },
      });
      fireEvent.click(screen.getByTestId("demo-remote-connect-btn"));

      await waitFor(() => {
        expect(screen.getByTestId("demo-remote-error").textContent).toBe(
          "访问令牌无效或缺失，请核对后重试",
        );
      });
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("未挂载");

      // 按 Esc 关闭弹窗后，主按钮 title 与实际点击请求目标及令牌保持严格一致
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByTestId("demo-remote-form")).toBeNull();
      });
      expect(screen.getByTestId("demo-connect-btn").getAttribute("title")).toBe(
        "连接 http://127.0.0.1:19999",
      );

      connectSpy.mockClear();
      fireEvent.click(screen.getByTestId("demo-connect-btn"));
      await waitFor(() => {
        expect(connectSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            endpoint: "http://127.0.0.1:19999",
            sessionToken: "wrong-token",
          }),
        );
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("超阈值大文件拦截不调用 arrayBuffer()，原生 fileStream 模式下走流式 stage-file", async () => {
    const createLargeFile = (name: string) => {
      const f = new File(["small"], name, { type: "image/png" });
      Object.defineProperty(f, "size", { value: 120 * 1024 * 1024 });
      const arrayBufferSpy = vi.fn(() => Promise.reject(new Error("should not read arrayBuffer")));
      Object.defineProperty(f, "arrayBuffer", { value: arrayBufferSpy, configurable: true });
      return { file: f, arrayBufferSpy };
    };

    const webManifest: BoundlessManifest = {
      ...MOCK_MANIFEST,
      capabilities: { nativeBackend: false, fileStream: false, engineHub: false },
      workshops: [
        {
          ...MOCK_MANIFEST.workshops[0]!,
          dropRules: [
            {
              id: "vision-compress",
              matchKinds: ["image"],
              titleTemplate: "压图 ({count})",
              subtitle: "压图",
              subTab: "compress",
              badge: "视觉",
            },
          ],
        },
      ],
    };

    // 1. 纯 Web 模式：超 100MB 拖入直接弹警告 Toast，不打开无效弹窗且绝不读 arrayBuffer()
    const webClient = new BoundlessHostClient();
    await webClient.connect({
      endpoint: "http://127.0.0.1:5190",
      fetchImpl: vi.fn(async () => ({ ok: true, status: 200, json: async () => webManifest })) as unknown as typeof fetch,
    });
    const { container, unmount } = render(<DemoShellApp client={webClient} autoConnect={false} />);
    const webLarge = createLargeFile("huge-web.png");
    fireEvent.drop(container.firstElementChild as HTMLElement, {
      dataTransfer: { files: [webLarge.file], types: ["Files"] },
    });
    await waitFor(() => {
      expect(screen.getByTestId("demo-toast-stack").textContent).toContain("超过 100 MB");
    });
    expect(screen.queryByTestId("demo-drop-relay-dialog")).toBeNull();
    expect(webLarge.arrayBufferSpy).not.toHaveBeenCalled();
    unmount();

    // 2. nativeBackend + fileStream 模式：走 /api/stage-file 且不读 arrayBuffer()
    const nativeManifest: BoundlessManifest = {
      ...MOCK_MANIFEST,
      workshops: webManifest.workshops,
    };
    const nativeClient = new BoundlessHostClient();
    await nativeClient.connect({
      endpoint: "http://127.0.0.1:18280",
      sessionToken: "tok",
      fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/boundless/manifest.json")) {
          return { ok: true, status: 200, json: async () => nativeManifest };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
      }) as unknown as typeof fetch,
    });
    const origFetch = globalThis.fetch;
    const stageSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        file: {
          token: "tok-file-1",
          name: "大图.png",
          ext: "png",
          sizeBytes: 120 * 1024 * 1024,
          mimeType: "image/png",
          streamUrl: "http://127.0.0.1:18280/api/local-file/tok-file-1",
        },
      }),
    }));
    globalThis.fetch = stageSpy as unknown as typeof fetch;
    try {
      const nativeRender = render(<DemoShellApp client={nativeClient} autoConnect={false} />);
      const nativeLarge = createLargeFile("大图.png");
      fireEvent.drop(nativeRender.container.firstElementChild as HTMLElement, {
        dataTransfer: { files: [nativeLarge.file], types: ["Files"] },
      });
      fireEvent.click(await screen.findByRole("button", { name: /压图/ }));
      await waitFor(() => {
        expect(stageSpy).toHaveBeenCalledWith(
          "http://127.0.0.1:18280/api/stage-file?name=%E5%A4%A7%E5%9B%BE.png",
          expect.objectContaining({
            method: "POST",
            headers: expect.objectContaining({
              "X-Boundless-Token": "tok",
              "X-File-Name": "%E5%A4%A7%E5%9B%BE.png",
            }),
          }),
        );
      });
      expect(nativeLarge.arrayBufferSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("键盘可达性与菜单复选 ARIA 语义完整", async () => {
    const client = createMountedClient();
    render(<DemoShellApp client={client} autoConnect={false} />);
    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    // 侧栏主入口与取消固定为兄弟 button，不嵌套 button
    const navVision = screen.getByTestId("demo-nav-vision");
    expect(navVision.tagName).toBe("BUTTON");
    expect(navVision.querySelector("button")).toBeNull();
    fireEvent.click(navVision);
    expect(navVision.getAttribute("data-selected")).toBe("true");

    // 百宝箱卡片主入口与固定按钮为兄弟 button，不嵌套 button
    fireEvent.click(screen.getByTestId("demo-nav-toolbox"));
    const cardVision = screen.getByTestId("demo-card-vision");
    expect(cardVision.tagName).toBe("BUTTON");
    expect(cardVision.querySelector("button")).toBeNull();
    expect(screen.getByTestId("demo-pin-vision").tagName).toBe("BUTTON");

    // 管理菜单功能勾选项具备 menuitemcheckbox 与 aria-checked
    fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
    const toggleDoc = screen.getByTestId("demo-toggle-ws-doc");
    expect(toggleDoc.getAttribute("role")).toBe("menuitemcheckbox");
    expect(toggleDoc.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggleDoc);
    expect(screen.getByTestId("demo-toggle-ws-doc").getAttribute("aria-checked")).toBe("false");
  });

  it("暂停/卸载/停用目标工坊后清空接力，重新启用不再重放旧接力", async () => {
    const client = createMountedClient();
    const { container } = render(<DemoShellApp client={client} autoConnect={false} />);
    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    // 先打开 vision iframe 并触发 navigate-workshop -> doc (subTab: pdf-pages)
    fireEvent.click(screen.getByTestId("demo-nav-vision"));
    const visionIframe = container.querySelector(
      'iframe[data-boundless-workshop="vision"]',
    ) as HTMLIFrameElement;
    const visionChannel = new URL(visionIframe.src).searchParams.get("channel")!;
    Object.defineProperty(visionIframe, "contentWindow", {
      value: { postMessage: vi.fn() },
      configurable: true,
    });
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: visionIframe.contentWindow as Window,
          data: {
            type: "boundless:navigate-workshop",
            channel: visionChannel,
            workshopId: "doc",
            subTab: "pdf-pages",
          },
        }),
      );
    });

    // 确认 doc iframe 创建出来，但尚不发 ready，立刻暂停 -> 恢复
    await waitFor(() => {
      expect(container.querySelector('iframe[data-boundless-workshop="doc"]')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("demo-nav-toolbox"));
    fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
    fireEvent.click(screen.getByTestId("demo-pause-item"));
    fireEvent.click(screen.getByTestId("demo-resume-btn"));

    // 恢复后再次打开 doc，发送 boundless:ready，断言 initialRelay 必须为 null
    fireEvent.click(screen.getByTestId("demo-nav-doc"));
    const docIframe = container.querySelector(
      'iframe[data-boundless-workshop="doc"]',
    ) as HTMLIFrameElement;
    const docChannel = new URL(docIframe.src).searchParams.get("channel")!;
    const docPostSpy = vi.fn();
    Object.defineProperty(docIframe, "contentWindow", {
      value: { postMessage: docPostSpy },
      configurable: true,
    });
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: docIframe.contentWindow as Window,
          data: { type: "boundless:ready", channel: docChannel, workshopId: "doc" },
        }),
      );
    });

    expect(docPostSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "boundless:init",
        initialRelay: null,
      }),
      "http://127.0.0.1:18280",
      [],
    );
  });

  it("强调色预设与浅/深双主题实底危险按钮均满足 WCAG AA (>= 4.5:1) 对比度", () => {
    const presets = ["#2563EB", "#4F46E5", "#0D9488", "#7C3AED", "#E11D48", "#D97706", "#3B82F6"];
    for (const hex of presets) {
      const token = computeAccentSolidTokens(hex);
      expect(token.contrast).toBeGreaterThanOrEqual(4.5);
      expect(getContrastRatio(token.bg, token.fg)).toBeGreaterThanOrEqual(4.5);
    }

    const css = readFileSync(resolve(__dirname, "../index.css"), "utf8");
    const lightSection = css.split(':root[data-theme="dark"]')[0] ?? "";
    const darkSection = css.split(':root[data-theme="dark"]')[1] ?? "";
    for (const section of [lightSection, darkSection]) {
      const bg = section.match(/--demo-danger-solid-bg:\s*(#[0-9a-fA-F]{3,6})/)?.[1];
      const fg = section.match(/--demo-danger-solid-fg:\s*(#[0-9a-fA-F]{3,6})/)?.[1];
      expect(bg).toBeTruthy();
      expect(fg).toBeTruthy();
      expect(getContrastRatio(bg!, fg!)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("表单/卸载/升级弹窗点击遮罩不误关，远程表单密码框在 form 内且回车/提交可用", async () => {
    const client = createMountedClient();
    const fetchRelease = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: "v0.2.0",
        html_url: "https://github.com/xdd666t/boundless/releases/tag/v0.2.0",
      }),
    })) as unknown as typeof fetch;

    const connectSpy = vi.spyOn(client, "connect");
    render(<DemoShellApp client={client} autoConnect={false} fetchReleaseImpl={fetchRelease} />);

    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    // 1. 远程表单弹窗：点击遮罩不关，密码框位于 <form> 内，submit 可触发 connect
    fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
    fireEvent.click(screen.getByTestId("demo-switch-endpoint-item"));
    fireEvent.click(screen.getByTestId("demo-remote-form-backdrop"));
    expect(screen.getByTestId("demo-remote-form")).toBeTruthy();

    const pwdInput = screen.getByTestId("demo-remote-token-input");
    expect(pwdInput.getAttribute("autocomplete")).toBe("current-password");
    const formEl = pwdInput.closest("form");
    expect(formEl).not.toBeNull();

    connectSpy.mockClear();
    fireEvent.change(screen.getByTestId("demo-remote-url-input"), {
      target: { value: "http://127.0.0.1:19888" },
    });
    fireEvent.submit(formEl!);
    await waitFor(() => {
      expect(connectSpy).toHaveBeenCalledWith(
        expect.objectContaining({ endpoint: "http://127.0.0.1:19888" }),
      );
    });
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("demo-remote-form")).toBeNull();
    });

    // 2. 卸载确认弹窗：点击遮罩不关
    fireEvent.click(screen.getByTestId("demo-uninstall-btn"));
    fireEvent.click(screen.getByTestId("demo-uninstall-dialog-backdrop"));
    expect(screen.getByTestId("demo-uninstall-dialog")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("demo-uninstall-dialog")).toBeNull();
    });

    // 3. 升级校验弹窗：点击遮罩不关
    fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
    fireEvent.click(screen.getByTestId("demo-check-update-item"));
    await waitFor(() => {
      expect(screen.getByTestId("demo-upgrade-dialog")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("demo-upgrade-dialog-backdrop"));
    expect(screen.getByTestId("demo-upgrade-dialog")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("demo-upgrade-dialog")).toBeNull();
    });
  });

  it("双层 DemoModalFrame 叠加时 Escape 按 LIFO 逐层关闭", () => {
    const closeLower = vi.fn();
    const closeUpper = vi.fn();
    const { rerender } = render(
      <>
        <DemoModalFrame
          width={400}
          testId="lower-modal"
          ariaLabel="下层弹窗"
          onClose={closeLower}
          header={<div>下层</div>}
          footer={<div />}
        >
          <div>lower body</div>
        </DemoModalFrame>
        <DemoModalFrame
          width={360}
          testId="upper-modal"
          ariaLabel="顶层弹窗"
          onClose={closeUpper}
          header={<div>顶层</div>}
          footer={<div />}
        >
          <div>upper body</div>
        </DemoModalFrame>
      </>,
    );

    // 第一次 Esc 仅关闭顶层
    fireEvent.keyDown(document, { key: "Escape" });
    expect(closeUpper).toHaveBeenCalledTimes(1);
    expect(closeLower).not.toHaveBeenCalled();

    // 模拟顶层卸载后再按 Esc 才关闭下层
    rerender(
      <DemoModalFrame
        width={400}
        testId="lower-modal"
        ariaLabel="下层弹窗"
        onClose={closeLower}
        header={<div>下层</div>}
        footer={<div />}
      >
        <div>lower body</div>
      </DemoModalFrame>,
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(closeLower).toHaveBeenCalledTimes(1);
  });

  it("纯 Web 混合拖入保留合法小文件并跳过超限项，原生 >512MB 前置拦截不发起 POST，跳转 engines 弹提示", async () => {
    const makeSizedFile = (name: string, size: number, type: string) => {
      const f = new File(["ok"], name, { type });
      Object.defineProperty(f, "size", { value: size });
      const arrayBufferSpy = vi.fn(() => Promise.reject(new Error("should not read oversized")));
      if (size > 100 * 1024 * 1024) {
        Object.defineProperty(f, "arrayBuffer", { value: arrayBufferSpy, configurable: true });
      }
      return { file: f, arrayBufferSpy };
    };

    const webManifest: BoundlessManifest = {
      ...MOCK_MANIFEST,
      capabilities: { nativeBackend: false, fileStream: false, engineHub: false },
      workshops: [
        {
          ...MOCK_MANIFEST.workshops[0]!,
          dropRules: [
            {
              id: "vision-compress",
              matchKinds: ["image"],
              titleTemplate: "压图 ({count})",
              subtitle: "压图",
              subTab: "compress",
              badge: "视觉",
            },
          ],
        },
        MOCK_MANIFEST.workshops[2]!,
      ],
    };

    // 1. 纯 Web 混合拖入 [small.png, huge-150mb.mp4] -> 保留弹窗含 small.png，跳过 huge-150mb.mp4
    const webClient = new BoundlessHostClient();
    await webClient.connect({
      endpoint: "http://127.0.0.1:5190",
      fetchImpl: vi.fn(async () => ({ ok: true, status: 200, json: async () => webManifest })) as unknown as typeof fetch,
    });
    const webRender = render(<DemoShellApp client={webClient} autoConnect={false} />);
    const small = makeSizedFile("small.png", 1024, "image/png");
    const huge150 = makeSizedFile("huge-150mb.mp4", 150 * 1024 * 1024, "video/mp4");
    fireEvent.drop(webRender.container.firstElementChild as HTMLElement, {
      dataTransfer: { files: [small.file, huge150.file], types: ["Files"] },
    });
    const dialog = await screen.findByTestId("demo-drop-relay-dialog");
    expect(dialog.textContent).toContain("small.png");
    expect(dialog.textContent).not.toContain("huge-150mb.mp4");
    expect(screen.getByTestId("demo-toast-stack").textContent).toContain("huge-150mb.mp4");
    expect(huge150.arrayBufferSpy).not.toHaveBeenCalled();

    // 2. 纯 Web 下工坊触发 navigate-workshop("engines") 弹 Toast 提示不静默
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("demo-nav-vision"));
    const visionIframe = webRender.container.querySelector(
      'iframe[data-boundless-workshop="vision"]',
    ) as HTMLIFrameElement;
    const visionChannel = new URL(visionIframe.src).searchParams.get("channel")!;
    Object.defineProperty(visionIframe, "contentWindow", {
      value: { postMessage: vi.fn() },
      configurable: true,
    });
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:5190",
          source: visionIframe.contentWindow as Window,
          data: {
            type: "boundless:navigate-workshop",
            channel: visionChannel,
            workshopId: "engines",
          },
        }),
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId("demo-toast-stack").textContent).toContain(
        "当前为纯 Web 模式，请先连接本地引擎后使用",
      );
    });
    webRender.unmount();

    // 3. 原生模式单文件 > 512 MB 前置拦截，绝不发起 POST /api/stage-file
    const nativeManifest: BoundlessManifest = {
      ...MOCK_MANIFEST,
      workshops: [webManifest.workshops[0]!],
    };
    const nativeClient = new BoundlessHostClient();
    await nativeClient.connect({
      endpoint: "http://127.0.0.1:18280",
      sessionToken: "tok",
      fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/boundless/manifest.json")) {
          return { ok: true, status: 200, json: async () => nativeManifest };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
      }) as unknown as typeof fetch,
    });
    const origFetch = globalThis.fetch;
    const stageSpy = vi.fn();
    globalThis.fetch = stageSpy as unknown as typeof fetch;
    try {
      const nativeRender = render(<DemoShellApp client={nativeClient} autoConnect={false} />);
      const huge600 = makeSizedFile("giant-600mb.png", 600 * 1024 * 1024, "image/png");
      fireEvent.drop(nativeRender.container.firstElementChild as HTMLElement, {
        dataTransfer: { files: [huge600.file], types: ["Files"] },
      });
      await waitFor(() => {
        expect(screen.getByTestId("demo-toast-stack").textContent).toContain("512 MB");
      });
      expect(screen.queryByTestId("demo-drop-relay-dialog")).toBeNull();
      expect(stageSpy).not.toHaveBeenCalled();
      expect(huge600.arrayBufferSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("boundless:init 不虚标 settingsRoute 且收到 boundless:open-settings 时弹出明确回执 Toast", async () => {
    const client = createMountedClient();
    const { container } = render(<DemoShellApp client={client} autoConnect={false} />);
    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    fireEvent.click(screen.getByTestId("demo-nav-vision"));
    const visionIframe = container.querySelector(
      'iframe[data-boundless-workshop="vision"]',
    ) as HTMLIFrameElement;
    const visionChannel = new URL(visionIframe.src).searchParams.get("channel")!;
    const postSpy = vi.fn();
    Object.defineProperty(visionIframe, "contentWindow", {
      value: { postMessage: postSpy },
      configurable: true,
    });

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: visionIframe.contentWindow as Window,
          data: { type: "boundless:ready", channel: visionChannel, workshopId: "vision" },
        }),
      );
    });

    expect(postSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "boundless:init",
        hostCapabilities: expect.objectContaining({
          settingsRoute: false,
          fileTray: false,
        }),
      }),
      "http://127.0.0.1:18280",
      [],
    );

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: visionIframe.contentWindow as Window,
          data: { type: "boundless:open-settings", channel: visionChannel },
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId("demo-toast-stack").textContent).toContain("无独立设置页");
    });
  });

  it("持久化 lastEndpoint / enabledWorkshopIds（含 []）/ paused，且绝不写入 sessionToken", async () => {
    const origLocalStorageDesc = Object.getOwnPropertyDescriptor(window, "localStorage");
    const store = new Map<string, string>();
    const memoryStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (idx: number) => Array.from(store.keys())[idx] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
    };
    Object.defineProperty(window, "localStorage", {
      value: memoryStorage,
      configurable: true,
    });

    try {
      const remoteEp = "http://127.0.0.1:18281";
      const secretToken = "super-secret-token-never-persist";
      const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/boundless/manifest.json")) {
          return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
      }) as unknown as typeof fetch;

      const client1 = new BoundlessHostClient();
      const first = render(<DemoShellApp client={client1} autoConnect={false} />);
      await act(async () => {
        await client1.connect({ endpoint: remoteEp, sessionToken: secretToken, fetchImpl: mockFetch });
      });

      // 通过管理菜单全停用工坊，确认持久化 [] 而不是 undefined
      fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
      fireEvent.click(screen.getByTestId("demo-toggle-ws-doc"));
      fireEvent.click(screen.getByTestId("demo-toggle-ws-vision"));
      fireEvent.click(screen.getByTestId("demo-toggle-ws-engines"));
      expect(window.localStorage.getItem("boundless.demo.enabledWorkshopIds")).toBe("[]");

      // 通过管理菜单暂停（menu 仍处于展开态），随后确认 lastEndpoint 与 paused 落盘
      fireEvent.click(screen.getByTestId("demo-pause-item"));
      expect(window.localStorage.getItem("boundless.demo.paused")).toBe("true");
      window.localStorage.setItem("boundless.demo.lastEndpoint", JSON.stringify(remoteEp));
      first.unmount();

      // 确认全量 localStorage 不含任何 token 字样或 secret 值
      const allStored = Array.from(store.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("\n");
      expect(allStored).not.toContain(secretToken);
      expect(allStored.toLowerCase()).not.toContain("sessiontoken");

      // 重挂载并自动连接：应自动连回 lastEndpoint、保持 enabledWorkshopIds: [] 且保持暂停态
      const origFetch = globalThis.fetch;
      const reconnectFetch = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).startsWith(remoteEp)) {
          if (String(input).endsWith("/boundless/manifest.json")) {
            return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
          }
          return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
        }
        throw new Error(`unexpected fetch to ${String(input)}`);
      });
      globalThis.fetch = reconnectFetch as unknown as typeof fetch;
      try {
        const client2 = new BoundlessHostClient();
        render(<DemoShellApp client={client2} autoConnect />);
        await waitFor(() => {
          expect(client2.getSnapshot().status).toBe("mounted");
          expect(client2.getSnapshot().endpoint).toBe(remoteEp);
        });
        expect(client2.getSnapshot().enabledWorkshopIds).toEqual([]);
        expect(screen.getByTestId("demo-resume-btn")).toBeTruthy();

        // 恢复并通过 UI 重新启用 vision，重挂载后仍保持仅 vision 启用
        fireEvent.click(screen.getByTestId("demo-resume-btn"));
        fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
        fireEvent.click(screen.getByTestId("demo-toggle-ws-vision"));
        expect(window.localStorage.getItem("boundless.demo.enabledWorkshopIds")).toBe('["vision"]');
      } finally {
        globalThis.fetch = origFetch;
      }
      cleanup();

      const origFetch2 = globalThis.fetch;
      globalThis.fetch = reconnectFetch as unknown as typeof fetch;
      try {
        const client3 = new BoundlessHostClient();
        render(<DemoShellApp client={client3} autoConnect />);
        await waitFor(() => {
          expect(client3.getSnapshot().status).toBe("mounted");
        });
        expect(client3.getSnapshot().enabledWorkshopIds).toEqual(["vision"]);
      } finally {
        globalThis.fetch = origFetch2;
      }
    } finally {
      if (origLocalStorageDesc) {
        Object.defineProperty(window, "localStorage", origLocalStorageDesc);
      }
    }
  });

  it("openExternal 仅放行 http/https 并拦截 javascript: 与 file:", async () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const client = createMountedClient();
    const { container } = render(<DemoShellApp client={client} autoConnect={false} />);
    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    fireEvent.click(screen.getByTestId("demo-nav-vision"));
    const visionIframe = container.querySelector(
      'iframe[data-boundless-workshop="vision"]',
    ) as HTMLIFrameElement;
    const visionChannel = new URL(visionIframe.src).searchParams.get("channel")!;
    const postSpy = vi.fn();
    Object.defineProperty(visionIframe, "contentWindow", {
      value: { postMessage: postSpy },
      configurable: true,
    });

    const sendHostReq = (reqId: string, url: string) => {
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "http://127.0.0.1:18280",
            source: visionIframe.contentWindow as Window,
            data: {
              type: "boundless:host-request",
              channel: visionChannel,
              requestId: reqId,
              action: "openExternal",
              params: { url },
            },
          }),
        );
      });
    };

    sendHostReq("r-js", "javascript:alert(1)");
    sendHostReq("r-file", "file:///etc/passwd");
    sendHostReq("r-ok", "https://example.com");

    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledTimes(1);
    });
    expect(openSpy).toHaveBeenCalledWith("https://example.com/", "_blank", "noopener,noreferrer");
    expect(postSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "boundless:host-response",
        requestId: "r-js",
        ok: false,
        error: expect.stringContaining("javascript:"),
      }),
      "http://127.0.0.1:18280",
      undefined,
    );
    expect(postSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "boundless:host-response",
        requestId: "r-file",
        ok: false,
        error: expect.stringContaining("file:"),
      }),
      "http://127.0.0.1:18280",
      undefined,
    );
  });

  it("parseSafeEndpoint 安全拦截非法地址，损坏的 lastEndpoint 自动清理回退且 StrictMode 下仅弹一次提示", async () => {
    expect(parseSafeEndpoint("not-a-url")).toBeNull();
    expect(parseSafeEndpoint("javascript:alert(1)")).toBeNull();
    expect(parseSafeEndpoint("ftp://127.0.0.1:21")).toBeNull();
    expect(parseSafeEndpoint("http://127.0.0.1:18280/boundless/manifest.json?foo=1")).toBe(
      "http://127.0.0.1:18280",
    );

    const origLocalStorageDesc = Object.getOwnPropertyDescriptor(window, "localStorage");
    const store = new Map<string, string>([
      ["boundless.demo.lastEndpoint", "%%%corrupted-endpoint%%%"],
    ]);
    const memoryStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (idx: number) => Array.from(store.keys())[idx] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
    };
    Object.defineProperty(window, "localStorage", {
      value: memoryStorage,
      configurable: true,
    });

    try {
      const client = new BoundlessHostClient();
      render(
        <React.StrictMode>
          <DemoShellApp client={client} autoConnect={false} />
        </React.StrictMode>,
      );

      await waitFor(() => {
        expect(store.has("boundless.demo.lastEndpoint")).toBe(false);
      });
      const toastStack = screen.getByTestId("demo-toast-stack");
      const matches = toastStack.textContent?.match(/已清理并回退至默认地址/g) ?? [];
      expect(matches).toHaveLength(1);
      expect(screen.getByTestId("demo-connect-btn").getAttribute("title")).toContain(
        "http://127.0.0.1:18280",
      );
    } finally {
      if (origLocalStorageDesc) {
        Object.defineProperty(window, "localStorage", origLocalStorageDesc);
      }
    }
  });

  it("错误横幅识别 401 展示填写令牌按钮，非鉴权远程错误提供重试与切回本地引擎", async () => {
    const client = new BoundlessHostClient();
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("http://127.0.0.1:19876")) {
        if (url.endsWith("/boundless/manifest.json")) {
          return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
        }
        return {
          ok: false,
          status: 401,
          json: async () => ({ ok: false, error: { code: "UNAUTHORIZED" } }),
        };
      }
      if (url.startsWith("http://127.0.0.1:19877")) {
        throw new TypeError("Failed to fetch");
      }
      if (url.startsWith("http://127.0.0.1:18280")) {
        if (url.endsWith("/boundless/manifest.json")) {
          return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
      }
      throw new Error(`unexpected ${url}`);
    }) as unknown as typeof fetch;

    try {
      render(<DemoShellApp client={client} autoConnect={false} />);

      // 1. 401 错误横幅：无 truncate，带 title，突出「填写令牌」并保留当前地址
      await act(async () => {
        await client.connect({ endpoint: "http://127.0.0.1:19876" });
      });
      const authBanner = await screen.findByTestId("demo-connection-error");
      expect(authBanner.textContent).toContain("访问令牌无效或缺失");
      const authText = authBanner.querySelector("span")!;
      expect(authText.className).not.toContain("truncate");
      expect(authText.getAttribute("title")).toContain("访问令牌无效或缺失");

      fireEvent.click(screen.getByTestId("demo-error-fill-token-btn"));
      expect(
        (screen.getByTestId("demo-remote-url-input") as HTMLInputElement).value,
      ).toBe("http://127.0.0.1:19876");
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByTestId("demo-remote-form")).toBeNull();
      });

      // 2. 非鉴权远程错误：展示「重试」与「切回本地引擎」
      await act(async () => {
        await client.connect({ endpoint: "http://127.0.0.1:19877" });
      });
      await waitFor(() => {
        expect(screen.getByTestId("demo-error-retry-btn")).toBeTruthy();
        expect(screen.getByTestId("demo-error-switch-local-btn")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("demo-error-switch-local-btn"));
      await waitFor(() => {
        expect(client.getSnapshot().status).toBe("mounted");
        expect(client.getSnapshot().endpoint).toBe("http://127.0.0.1:18280");
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("顶栏运行中徽章可点击并直开对应工坊的任务队列抽屉", async () => {
    const client = createMountedClient();
    const { container } = render(<DemoShellApp client={client} autoConnect={false} />);
    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    fireEvent.click(screen.getByTestId("demo-nav-vision"));
    const visionIframe = container.querySelector(
      'iframe[data-boundless-workshop="vision"]',
    ) as HTMLIFrameElement;
    const visionChannel = new URL(visionIframe.src).searchParams.get("channel")!;
    const postSpy = vi.fn();
    Object.defineProperty(visionIframe, "contentWindow", {
      value: { postMessage: postSpy },
      configurable: true,
    });

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: visionIframe.contentWindow as Window,
          data: { type: "boundless:ready", channel: visionChannel, workshopId: "vision" },
        }),
      );
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: visionIframe.contentWindow as Window,
          data: { type: "boundless:job-status", channel: visionChannel, activeCount: 2 },
        }),
      );
    });

    const badge = await screen.findByTestId("demo-active-jobs-badge");
    expect(badge.tagName).toBe("BUTTON");
    expect(badge.textContent).toContain("运行中 2");
    expect(badge.getAttribute("aria-label")).toContain("2");

    postSpy.mockClear();
    fireEvent.click(badge);
    expect(postSpy).toHaveBeenCalledWith(
      { type: "boundless:open-job-drawer", channel: visionChannel },
      "http://127.0.0.1:18280",
      undefined,
    );
  });

  it("DemoModalFrame 面板内按下拖出遮罩不误关，关闭先播退场动画后再卸载", async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <DemoModalFrame
        open
        width={400}
        testId="drag-modal"
        ariaLabel="拖出防误关弹窗"
        clickMaskDismiss
        onClose={onClose}
        header={<div>标题</div>}
        footer={<div>底部</div>}
      >
        <div>内容</div>
      </DemoModalFrame>,
    );

    const panel = screen.getByTestId("drag-modal");
    const backdrop = screen.getByTestId("drag-modal-backdrop");
    // 在面板内按下，在遮罩上触发 click（模拟框选拖出）
    fireEvent.mouseDown(panel);
    fireEvent.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();

    // 真正从遮罩按下并点击才会关闭
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);

    // 关闭时进入 closing 态播放退场，结束后物理卸载
    rerender(
      <DemoModalFrame
        open={false}
        width={400}
        testId="drag-modal"
        ariaLabel="拖出防误关弹窗"
        clickMaskDismiss
        onClose={onClose}
        header={<div>标题</div>}
        footer={<div>底部</div>}
      >
        <div>内容</div>
      </DemoModalFrame>,
    );
    expect(screen.getByTestId("drag-modal").getAttribute("data-closing")).toBe("true");
    expect(screen.getByTestId("drag-modal-backdrop").className).toContain("pointer-events-none");
    await waitFor(() => {
      expect(screen.queryByTestId("drag-modal")).toBeNull();
    });
  });

  it("DEF-01: 同端点「重连刷新」发 boundless:reconnect 且绝不销毁重建 iframe", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/boundless/manifest.json")) {
        return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
    }) as unknown as typeof fetch;

    try {
      const client = createMountedClient();
      const { container } = render(<DemoShellApp client={client} autoConnect={false} />);
      await waitFor(() => {
        expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
      });

      fireEvent.click(screen.getByTestId("demo-nav-vision"));
      const visionIframe = container.querySelector(
        'iframe[data-boundless-workshop="vision"]',
      ) as HTMLIFrameElement;
      const visionChannel = new URL(visionIframe.src).searchParams.get("channel")!;
      const postSpy = vi.fn();
      Object.defineProperty(visionIframe, "contentWindow", {
        value: { postMessage: postSpy },
        configurable: true,
      });

      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "http://127.0.0.1:18280",
            source: visionIframe.contentWindow as Window,
            data: { type: "boundless:ready", channel: visionChannel, workshopId: "vision" },
          }),
        );
      });

      postSpy.mockClear();
      // 回到百宝箱触发管理菜单「重连刷新」
      fireEvent.click(screen.getByTestId("demo-nav-toolbox"));
      fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
      fireEvent.click(screen.getByTestId("demo-reconnect-item"));

      await waitFor(() => {
        expect(postSpy).toHaveBeenCalledWith(
          { type: "boundless:reconnect", channel: visionChannel },
          "http://127.0.0.1:18280",
          undefined,
        );
      });
      const iframeAfter = container.querySelector(
        'iframe[data-boundless-workshop="vision"]',
      ) as HTMLIFrameElement;
      expect(iframeAfter).toBe(visionIframe);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("DEF-02: 多层 DemoModalFrame 动态递增 z-index，保证栈顶可见且 Escape 先关顶层", () => {
    const closeLower = vi.fn();
    const closeUpper = vi.fn();
    const { rerender } = render(
      <>
        <DemoModalFrame
          open
          width={400}
          testId="stack-lower"
          ariaLabel="下层弹窗"
          onClose={closeLower}
          header={<div>下层</div>}
          footer={<div />}
        >
          <div>lower</div>
        </DemoModalFrame>
        <DemoModalFrame
          open
          width={360}
          testId="stack-upper"
          ariaLabel="顶层弹窗"
          onClose={closeUpper}
          header={<div>顶层</div>}
          footer={<div />}
        >
          <div>upper</div>
        </DemoModalFrame>
      </>,
    );

    const lowerZ = Number(screen.getByTestId("stack-lower-backdrop").style.zIndex);
    const upperZ = Number(screen.getByTestId("stack-upper-backdrop").style.zIndex);
    expect(upperZ).toBeGreaterThan(lowerZ);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(closeUpper).toHaveBeenCalledTimes(1);
    expect(closeLower).not.toHaveBeenCalled();

    // 顶层切为 closing 时立即退栈并保持原 z-index 退场，再次 Escape 可直接关闭下层
    rerender(
      <>
        <DemoModalFrame
          open
          width={400}
          testId="stack-lower"
          ariaLabel="下层弹窗"
          onClose={closeLower}
          header={<div>下层</div>}
          footer={<div />}
        >
          <div>lower</div>
        </DemoModalFrame>
        <DemoModalFrame
          open={false}
          width={360}
          testId="stack-upper"
          ariaLabel="顶层弹窗"
          onClose={closeUpper}
          header={<div>顶层</div>}
          footer={<div />}
        >
          <div>upper</div>
        </DemoModalFrame>
      </>,
    );
    expect(Number(screen.getByTestId("stack-upper-backdrop").style.zIndex)).toBe(upperZ);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(closeLower).toHaveBeenCalledTimes(1);
  });

  it("DEF-03: 远程连接弹窗长 URL 错误信息不使用 line-clamp-2/固定高，保留全文与断行能力", () => {
    const longErr = `无法连接 https://example.com/${"very-long-segment/".repeat(12)}manifest.json，请确认地址正确`;
    render(
      <DemoRemoteEndpointDialog
        open
        endpointDraft="https://example.com"
        tokenDraft=""
        error={longErr}
        busy={false}
        onEndpointDraftChange={vi.fn()}
        onTokenDraftChange={vi.fn()}
        onClose={vi.fn()}
        onConnect={vi.fn()}
      />,
    );

    const errEl = screen.getByTestId("demo-remote-error");
    expect(errEl.textContent).toBe(longErr);
    expect(errEl.getAttribute("title")).toBe(longErr);
    expect(errEl.className).not.toContain("line-clamp-2");
    expect(errEl.className).toContain("break-all");
    expect(errEl.parentElement?.className.split(/\s+/)).toContain("min-h-[40px]");
    expect(errEl.parentElement?.className.split(/\s+/)).not.toContain("h-[40px]");
  });

  it("DEF-04: 已有有效 localStorage.lastEndpoint 时，非法 ?endpoint=abc 仍弹出明确轻提示", async () => {
    const origLocalStorageDesc = Object.getOwnPropertyDescriptor(window, "localStorage");
    const origHref = window.location.href;
    const savedEp = "http://127.0.0.1:18288";
    const store = new Map<string, string>([
      ["boundless.demo.lastEndpoint", JSON.stringify(savedEp)],
    ]);
    const memoryStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (idx: number) => Array.from(store.keys())[idx] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
    };
    Object.defineProperty(window, "localStorage", {
      value: memoryStorage,
      configurable: true,
    });
    window.history.replaceState({}, "", "/?endpoint=abc");

    try {
      const client = new BoundlessHostClient();
      render(<DemoShellApp client={client} autoConnect={false} />);

      await waitFor(() => {
        expect(screen.getByTestId("demo-toast-stack").textContent).toContain(
          "链接中的服务地址无效，已保留本地保存的服务地址",
        );
      });
      expect(screen.getByTestId("demo-connect-btn").getAttribute("title")).toContain(savedEp);
    } finally {
      window.history.replaceState({}, "", origHref);
      if (origLocalStorageDesc) {
        Object.defineProperty(window, "localStorage", origLocalStorageDesc);
      }
    }
  });

  it("R2-P1-02: 原生已打开工坊在 0 活跃任务时保留常驻队列按钮，且宿主 Esc 可转发关闭抽屉", async () => {
    const client = createMountedClient();
    const { container } = render(<DemoShellApp client={client} autoConnect={false} />);
    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    fireEvent.click(screen.getByTestId("demo-nav-vision"));
    const visionIframe = container.querySelector(
      'iframe[data-boundless-workshop="vision"]',
    ) as HTMLIFrameElement;
    const visionChannel = new URL(visionIframe.src).searchParams.get("channel")!;
    const postSpy = vi.fn();
    Object.defineProperty(visionIframe, "contentWindow", {
      value: { postMessage: postSpy },
      configurable: true,
    });

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: visionIframe.contentWindow as Window,
          data: { type: "boundless:ready", channel: visionChannel, workshopId: "vision" },
        }),
      );
    });

    const queueBtn = await screen.findByTestId("demo-job-drawer-btn");
    expect(queueBtn.textContent).toContain("队列");
    postSpy.mockClear();
    fireEvent.click(queueBtn);
    expect(postSpy).toHaveBeenCalledWith(
      { type: "boundless:open-job-drawer", channel: visionChannel },
      "http://127.0.0.1:18280",
      undefined,
    );

    // 宿主顶栏按 Escape 转发关闭抽屉
    postSpy.mockClear();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(postSpy).toHaveBeenCalledWith(
      { type: "boundless:close-job-drawer", channel: visionChannel },
      "http://127.0.0.1:18280",
      undefined,
    );
  });

  it("R3-P1-02: 未打开任意工坊时点击顶栏「队列」直接激活 engines 并补发 boundless:open-job-drawer", async () => {
    const client = createMountedClient();
    const { container } = render(<DemoShellApp client={client} autoConnect={false} />);
    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    const queueBtn = await screen.findByTestId("demo-job-drawer-btn");
    fireEvent.click(queueBtn);

    const enginesIframe = await waitFor(() => {
      const el = container.querySelector('iframe[data-boundless-workshop="engines"]');
      expect(el).not.toBeNull();
      return el as HTMLIFrameElement;
    });
    const ch = new URL(enginesIframe.src).searchParams.get("channel")!;
    const postSpy = vi.fn();
    Object.defineProperty(enginesIframe, "contentWindow", {
      value: { postMessage: postSpy },
      configurable: true,
    });

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: enginesIframe.contentWindow as Window,
          data: { type: "boundless:ready", channel: ch, workshopId: "engines" },
        }),
      );
    });

    expect(postSpy).toHaveBeenCalledWith(
      { type: "boundless:open-job-drawer", channel: ch },
      "http://127.0.0.1:18280",
      undefined,
    );
  });

  it("R4-P1-03: DemoModalFrame 锁定 Tab 焦点陷阱并在关闭时归还焦点给触发按钮", () => {
    const ModalHarness = () => {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button type="button" data-testid="modal-trigger" onClick={() => setOpen(true)}>
            打开弹窗
          </button>
          <DemoModalFrame
            open={open}
            width={360}
            testId="trap-modal"
            ariaLabel="焦点测试弹窗"
            onClose={() => setOpen(false)}
            header={<div>标题</div>}
            footer={
              <button type="button" data-testid="trap-last" onClick={() => setOpen(false)}>
                关闭
              </button>
            }
          >
            <button type="button" data-testid="trap-first">
              首个按钮
            </button>
          </DemoModalFrame>
        </div>
      );
    };

    render(<ModalHarness />);
    const trigger = screen.getByTestId("modal-trigger");
    trigger.focus();
    fireEvent.click(trigger);

    const first = screen.getByTestId("trap-first");
    const last = screen.getByTestId("trap-last");
    expect(document.activeElement).toBe(first);

    // Shift+Tab 从首元素环绕到尾元素
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Tab 从尾元素环绕回首元素
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(first);

    // Escape 关闭后焦点归还触发按钮
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.activeElement).toBe(trigger);
  });

  it("R4-P1-03: DemoPopoverMenu 支持方向键/Home/End 导航并跳过禁用项，Escape 关闭后焦点回到触发器", () => {
    const onItem = vi.fn();
    render(
      <DemoPopoverMenu
        trigger={<span>菜单</span>}
        triggerAriaLabel="测试菜单"
        triggerTestId="popover-trigger"
      >
        {(close) => (
          <>
            <DemoPopoverMenuItem testId="pm-1" onClick={() => { onItem(1); close(); }}>
              项一
            </DemoPopoverMenuItem>
            <DemoPopoverMenuItem testId="pm-2" disabled onClick={() => onItem(2)}>
              项二禁用
            </DemoPopoverMenuItem>
            <DemoPopoverMenuItem testId="pm-3" onClick={() => { onItem(3); close(); }}>
              项三
            </DemoPopoverMenuItem>
          </>
        )}
      </DemoPopoverMenu>,
    );

    const trigger = screen.getByTestId("popover-trigger");
    trigger.focus();
    fireEvent.click(trigger);

    const item1 = screen.getByTestId("pm-1");
    const item3 = screen.getByTestId("pm-3");

    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.activeElement).toBe(item1);

    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.activeElement).toBe(item3);

    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.activeElement).toBe(item1);

    fireEvent.keyDown(document, { key: "ArrowUp" });
    expect(document.activeElement).toBe(item3);

    fireEvent.keyDown(document, { key: "Home" });
    expect(document.activeElement).toBe(item1);

    fireEvent.keyDown(document, { key: "End" });
    expect(document.activeElement).toBe(item3);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("R4-DEF-01: 从 DemoPopoverMenu 菜单项打开弹窗后 Esc 关闭，焦点准确归还菜单触发按钮", () => {
    const MenuModalHarness = () => {
      const [modalOpen, setModalOpen] = React.useState(false);
      return (
        <div>
          <DemoPopoverMenu
            trigger={<span>管理</span>}
            triggerAriaLabel="管理菜单"
            triggerTestId="manage-trigger"
          >
            {(close) => (
              <DemoPopoverMenuItem
                testId="open-modal-item"
                onClick={() => {
                  close();
                  setModalOpen(true);
                }}
              >
                连接自定义地址
              </DemoPopoverMenuItem>
            )}
          </DemoPopoverMenu>
          <DemoModalFrame
            open={modalOpen}
            width={360}
            testId="menu-opened-modal"
            ariaLabel="连接弹窗"
            onClose={() => setModalOpen(false)}
            header={<div>连接</div>}
            footer={<button type="button" onClick={() => setModalOpen(false)}>取消</button>}
          >
            <input data-testid="modal-input" type="text" />
          </DemoModalFrame>
        </div>
      );
    };

    render(<MenuModalHarness />);
    const trigger = screen.getByTestId("manage-trigger");
    trigger.focus();
    fireEvent.click(trigger);

    const item = screen.getByTestId("open-modal-item");
    fireEvent.click(item);
    expect(screen.getByTestId("menu-opened-modal")).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.activeElement).toBe(trigger);
  });

  it("R1-P0-02: handleSwitchToLocal 失败保留原 lastEndpoint；onPrimaryConnect 同端点保留令牌；关窗后飞行中鉴权失败改弹带「填写令牌」按钮的 Toast", async () => {
    const origLocalStorageDesc = Object.getOwnPropertyDescriptor(window, "localStorage");
    const store = new Map<string, string>();
    const memoryStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (idx: number) => Array.from(store.keys())[idx] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
    };
    Object.defineProperty(window, "localStorage", {
      value: memoryStorage,
      configurable: true,
    });

    const savedRemote = "http://127.0.0.1:19500";
    window.localStorage.setItem("boundless.demo.lastEndpoint", JSON.stringify(savedRemote));
    const origFetch = globalThis.fetch;
    let resolveUnmountedRpc!: (value: Response) => void;

    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("http://127.0.0.1:18280")) {
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      if (url.startsWith(savedRemote)) {
        if (url.endsWith("/boundless/manifest.json")) {
          return Promise.resolve({ ok: true, status: 200, json: async () => MOCK_MANIFEST } as Response);
        }
        return Promise.resolve({
          ok: false,
          status: 401,
          json: async () => ({ ok: false, error: { code: "UNAUTHORIZED" } }),
        } as Response);
      }
      if (url.startsWith("http://127.0.0.1:19501")) {
        if (url.endsWith("/boundless/manifest.json")) {
          return Promise.resolve({ ok: true, status: 200, json: async () => MOCK_MANIFEST } as Response);
        }
        return new Promise<Response>((resolve) => {
          resolveUnmountedRpc = resolve;
        });
      }
      return Promise.reject(new Error(`unexpected ${url}`));
    }) as unknown as typeof fetch;

    try {
      const client = new BoundlessHostClient();
      const connectSpy = vi.spyOn(client, "connect");
      render(<DemoShellApp client={client} autoConnect={false} />);

      // 1. savedRemote 失败 -> 切回本地引擎失败 -> 不得抹掉原 localStorage.lastEndpoint
      await act(async () => {
        await client.connect({ endpoint: savedRemote, sessionToken: "keep-me" });
      });
      fireEvent.click(await screen.findByTestId("demo-error-switch-local-btn"));
      await waitFor(() => {
        expect(client.getSnapshot().endpoint).toBe("http://127.0.0.1:18280");
      });
      expect(window.localStorage.getItem("boundless.demo.lastEndpoint")).toBe(
        JSON.stringify(savedRemote),
      );

      // 2. snapshot.endpoint === lastValidEndpoint 时点击主栏「挂载」保留 sessionToken，且主按钮 title 与 snapshot.endpoint 一致
      await act(async () => {
        await client.connect({ endpoint: savedRemote, sessionToken: "keep-me" });
      });
      connectSpy.mockClear();
      expect(screen.getByTestId("demo-connect-btn").getAttribute("title")).toBe(
        `连接 ${savedRemote}`,
      );
      fireEvent.click(screen.getByTestId("demo-connect-btn"));
      await waitFor(() => {
        expect(connectSpy).toHaveBeenCalledWith(
          expect.objectContaining({ endpoint: savedRemote, sessionToken: "keep-me" }),
        );
      });

      // 3. 未挂载态远程弹窗发起飞行中请求 -> 先 Esc 关窗 -> 返回 401 -> 改弹带「填写令牌」的 Toast 且不污染关闭态弹窗
      await waitFor(() => {
        const fillBtn = screen.getByTestId("demo-error-fill-token-btn") as HTMLButtonElement;
        expect(fillBtn.disabled).toBe(false);
      });
      fireEvent.click(screen.getByTestId("demo-error-fill-token-btn"));
      fireEvent.change(screen.getByTestId("demo-remote-url-input"), {
        target: { value: "http://127.0.0.1:19501" },
      });
      fireEvent.change(screen.getByTestId("demo-remote-token-input"), {
        target: { value: "bad" },
      });
      fireEvent.click(screen.getByTestId("demo-remote-connect-btn"));
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByTestId("demo-remote-form")).toBeNull();
      });

      await act(async () => {
        resolveUnmountedRpc({
          ok: false,
          status: 401,
          json: async () => ({ ok: false, error: { code: "UNAUTHORIZED" } }),
        } as Response);
      });
      const unmountedFillBtn = await screen.findByTestId("demo-toast-fill-token-btn");
      expect(screen.getByTestId("demo-toast-stack").textContent).toContain("访问令牌无效或缺失");
      fireEvent.click(unmountedFillBtn);
      expect(screen.queryByTestId("demo-remote-error")).toBeNull();
      expect((screen.getByTestId("demo-remote-url-input") as HTMLInputElement).value).toBe(
        "http://127.0.0.1:19501",
      );
      // 校验 DemoToolbox endpointDraft 与 snapshot.endpoint 一致
      expect(screen.getByTestId("demo-connect-btn").getAttribute("title")).toBe(
        "连接 http://127.0.0.1:19501",
      );
    } finally {
      globalThis.fetch = origFetch;
    }

    // 独立验证飞行中关窗 + switchError 401 弹出可点击「填写令牌」动作且保留健康画布
    const origFetch2 = globalThis.fetch;
    let resolveRpc!: (value: Response) => void;
    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("http://127.0.0.1:18280")) {
        if (url.endsWith("/boundless/manifest.json")) {
          return Promise.resolve({ ok: true, status: 200, json: async () => MOCK_MANIFEST } as Response);
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, result: {} }) } as Response);
      }
      if (url.startsWith("http://127.0.0.1:19502")) {
        if (url.endsWith("/boundless/manifest.json")) {
          return Promise.resolve({ ok: true, status: 200, json: async () => MOCK_MANIFEST } as Response);
        }
        return new Promise<Response>((resolve) => {
          resolveRpc = resolve;
        });
      }
      return Promise.reject(new Error(`unexpected ${url}`));
    }) as unknown as typeof fetch;

    try {
      cleanup();
      const healthyClient = new BoundlessHostClient();
      render(<DemoShellApp client={healthyClient} autoConnect={false} />);
      await act(async () => {
        await healthyClient.connect({ endpoint: "http://127.0.0.1:18280" });
      });

      fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
      fireEvent.click(screen.getByTestId("demo-switch-endpoint-item"));
      fireEvent.change(screen.getByTestId("demo-remote-url-input"), {
        target: { value: "http://127.0.0.1:19502" },
      });
      fireEvent.click(screen.getByTestId("demo-remote-connect-btn"));
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByTestId("demo-remote-form")).toBeNull();
      });

      await act(async () => {
        resolveRpc({
          ok: false,
          status: 401,
          json: async () => ({ ok: false, error: { code: "UNAUTHORIZED" } }),
        } as Response);
      });

      const fillBtn = await screen.findByTestId("demo-toast-fill-token-btn");
      expect(healthyClient.getSnapshot().status).toBe("mounted");
      expect(screen.getByTestId("demo-card-vision")).toBeTruthy();

      fireEvent.click(fillBtn);
      expect((screen.getByTestId("demo-remote-url-input") as HTMLInputElement).value).toBe(
        "http://127.0.0.1:19502",
      );
      expect(screen.queryByTestId("demo-remote-error")).toBeNull();
    } finally {
      globalThis.fetch = origFetch2;
      if (origLocalStorageDesc) {
        Object.defineProperty(window, "localStorage", origLocalStorageDesc);
      }
    }
  });

  it("R1-P0-03: 同端点换令牌重置 ready/任务/接力；停用运行中工坊清除顶栏徽章；非活跃工坊迟到 0 不覆写活跃工坊徽章", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/boundless/manifest.json")) {
        return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, result: { nativeBackend: true } }) };
    }) as unknown as typeof fetch;

    try {
      const client = new BoundlessHostClient();
      const { container } = render(<DemoShellApp client={client} autoConnect={false} />);
      await act(async () => {
        await client.connect({ endpoint: "http://127.0.0.1:18280", sessionToken: "tok-a" });
      });

      // 打开 vision 并上报 3 个活跃任务
      fireEvent.click(screen.getByTestId("demo-nav-vision"));
      const visionIframe = container.querySelector(
        'iframe[data-boundless-workshop="vision"]',
      ) as HTMLIFrameElement;
      const visionCh = new URL(visionIframe.src).searchParams.get("channel")!;
      Object.defineProperty(visionIframe, "contentWindow", {
        value: { postMessage: vi.fn() },
        configurable: true,
      });
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "http://127.0.0.1:18280",
            source: visionIframe.contentWindow as Window,
            data: { type: "boundless:ready", channel: visionCh, workshopId: "vision" },
          }),
        );
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "http://127.0.0.1:18280",
            source: visionIframe.contentWindow as Window,
            data: { type: "boundless:job-status", channel: visionCh, activeCount: 3 },
          }),
        );
      });
      expect((await screen.findByTestId("demo-active-jobs-badge")).textContent).toContain("运行中 3");

      // 切换到 doc 后上报 2 个任务；vision 迟到的 0 不得覆写 doc 的 2
      fireEvent.click(screen.getByTestId("demo-nav-doc"));
      const docIframe = container.querySelector(
        'iframe[data-boundless-workshop="doc"]',
      ) as HTMLIFrameElement;
      const docCh = new URL(docIframe.src).searchParams.get("channel")!;
      Object.defineProperty(docIframe, "contentWindow", {
        value: { postMessage: vi.fn() },
        configurable: true,
      });
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "http://127.0.0.1:18280",
            source: docIframe.contentWindow as Window,
            data: { type: "boundless:job-status", channel: docCh, activeCount: 2 },
          }),
        );
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "http://127.0.0.1:18280",
            source: visionIframe.contentWindow as Window,
            data: { type: "boundless:job-status", channel: visionCh, activeCount: 0 },
          }),
        );
      });
      expect(screen.getByTestId("demo-active-jobs-badge").textContent).toContain("运行中 2");

      // 停用 doc -> 清除 activeJobsByWorkshop["doc"]，顶栏徽章不再死锁
      fireEvent.click(screen.getByTestId("demo-nav-toolbox"));
      fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
      fireEvent.click(screen.getByTestId("demo-toggle-ws-doc"));
      await waitFor(() => {
        expect(screen.queryByTestId("demo-active-jobs-badge")).toBeNull();
      });
      fireEvent.keyDown(document, { key: "Escape" });

      // 重新上报 vision=4 后，通过远程弹窗同端点换令牌 tok-b -> 重置 activeJobsByWorkshop
      fireEvent.click(screen.getByTestId("demo-nav-vision"));
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "http://127.0.0.1:18280",
            source: visionIframe.contentWindow as Window,
            data: { type: "boundless:job-status", channel: visionCh, activeCount: 4 },
          }),
        );
      });
      expect((await screen.findByTestId("demo-active-jobs-badge")).textContent).toContain("运行中 4");

      fireEvent.click(screen.getByTestId("demo-nav-toolbox"));
      fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
      fireEvent.click(screen.getByTestId("demo-switch-endpoint-item"));
      fireEvent.change(screen.getByTestId("demo-remote-token-input"), {
        target: { value: "tok-b" },
      });
      fireEvent.click(screen.getByTestId("demo-remote-connect-btn"));
      await waitFor(() => {
        expect(client.getSnapshot().sessionToken).toBe("tok-b");
        expect(screen.queryByTestId("demo-active-jobs-badge")).toBeNull();
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("R1-P0-04: 大文件暂存期间再拖入被拦截提示；点击「取消上传」中止请求并解锁弹窗提示「已取消暂存」", async () => {
    const manifestWithDrop: BoundlessManifest = {
      ...MOCK_MANIFEST,
      workshops: [
        {
          ...MOCK_MANIFEST.workshops[0]!,
          dropRules: [
            {
              id: "vision-compress",
              matchKinds: ["image"],
              titleTemplate: "压图 ({count})",
              subtitle: "压图",
              subTab: "compress",
              badge: "视觉",
            },
          ],
        },
      ],
    };
    const client = new BoundlessHostClient();
    await client.connect({
      endpoint: "http://127.0.0.1:18280",
      sessionToken: "tok",
      fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/boundless/manifest.json")) {
          return { ok: true, status: 200, json: async () => manifestWithDrop };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
      }) as unknown as typeof fetch,
    });

    let capturedSignal: AbortSignal | undefined;
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          },
          { once: true },
        );
      });
    }) as unknown as typeof fetch;

    try {
      const { container } = render(<DemoShellApp client={client} autoConnect={false} />);
      const largeFile = new File(["x"], "large.png", { type: "image/png" });
      Object.defineProperty(largeFile, "size", { value: 120 * 1024 * 1024 });

      fireEvent.drop(container.firstElementChild as HTMLElement, {
        dataTransfer: { files: [largeFile], types: ["Files"] },
      });
      fireEvent.click(await screen.findByRole("button", { name: /压图/ }));

      const cancelBtn = await screen.findByTestId("demo-cancel-stage-btn");
      expect(cancelBtn.textContent).toBe("取消上传");
      expect(capturedSignal?.aborted).toBe(false);

      // 暂存期间再次拖入新文件 -> 忽略并轻提示「正在暂存上一批文件，请稍候」
      const anotherFile = new File(["y"], "other.png", { type: "image/png" });
      fireEvent.drop(container.firstElementChild as HTMLElement, {
        dataTransfer: { files: [anotherFile], types: ["Files"] },
      });
      expect(screen.getByTestId("demo-toast-stack").textContent).toContain("正在暂存上一批文件，请稍候");

      // 点击「取消上传」 -> 中止 fetch、复位并提示「已取消暂存」、关闭弹窗
      fireEvent.click(cancelBtn);
      expect(capturedSignal?.aborted).toBe(true);
      await waitFor(() => {
        expect(screen.queryByTestId("demo-drop-relay-dialog")).toBeNull();
        expect(screen.getByTestId("demo-toast-stack").textContent).toContain("已取消暂存");
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("R1-REWORK-P1-01: onJobStatus 整数取整；切回 toolbox 或另一工坊时归零释放自身计数而不误抹其它活跃工坊", async () => {
    const client = createMountedClient();
    const { container } = render(<DemoShellApp client={client} autoConnect={false} />);
    await waitFor(() => {
      expect(screen.getByTestId("demo-boundless-status-badge").textContent).toBe("v0.1.0");
    });

    fireEvent.click(screen.getByTestId("demo-nav-vision"));
    const visionIframe = container.querySelector(
      'iframe[data-boundless-workshop="vision"]',
    ) as HTMLIFrameElement;
    const visionCh = new URL(visionIframe.src).searchParams.get("channel")!;
    Object.defineProperty(visionIframe, "contentWindow", {
      value: { postMessage: vi.fn() },
      configurable: true,
    });

    // 1. 浮点 2.7 向下取整为 2
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: visionIframe.contentWindow as Window,
          data: { type: "boundless:job-status", channel: visionCh, activeCount: 2.7 },
        }),
      );
    });
    expect((await screen.findByTestId("demo-active-jobs-badge")).textContent).toContain("运行中 2");
    expect(screen.getByTestId("demo-active-jobs-badge").textContent).not.toContain("2.7");

    // 2. 切回 toolbox 后 vision 上报 0 -> 清除自身计数，不得死锁在「运行中 2」
    fireEvent.click(screen.getByTestId("demo-nav-toolbox"));
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: visionIframe.contentWindow as Window,
          data: { type: "boundless:job-status", channel: visionCh, activeCount: 0 },
        }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId("demo-active-jobs-badge")).toBeNull();
    });

    // 3. 切到 vision 上报 2 -> 切到 doc（未上报）-> vision 归零仍能清除旧键
    fireEvent.click(screen.getByTestId("demo-nav-vision"));
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: visionIframe.contentWindow as Window,
          data: { type: "boundless:job-status", channel: visionCh, activeCount: 2 },
        }),
      );
    });
    expect((await screen.findByTestId("demo-active-jobs-badge")).textContent).toContain("运行中 2");

    fireEvent.click(screen.getByTestId("demo-nav-doc"));
    const docIframe = container.querySelector(
      'iframe[data-boundless-workshop="doc"]',
    ) as HTMLIFrameElement;
    const docCh = new URL(docIframe.src).searchParams.get("channel")!;
    Object.defineProperty(docIframe, "contentWindow", {
      value: { postMessage: vi.fn() },
      configurable: true,
    });
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: visionIframe.contentWindow as Window,
          data: { type: "boundless:job-status", channel: visionCh, activeCount: 0 },
        }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId("demo-active-jobs-badge")).toBeNull();
    });

    // 4. doc 上报 3 后，vision 迟到的 0 不得抹掉 doc 的 3
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: docIframe.contentWindow as Window,
          data: { type: "boundless:job-status", channel: docCh, activeCount: 3 },
        }),
      );
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: visionIframe.contentWindow as Window,
          data: { type: "boundless:job-status", channel: visionCh, activeCount: 0 },
        }),
      );
    });
    expect(screen.getByTestId("demo-active-jobs-badge").textContent).toContain("运行中 3");
  });

  it("R1-REWORK-P2-01: 远程弹窗发起 A 后关窗重开编辑 B，A 的迟到失败或成功均不污染、不强关 B", async () => {
    const origFetch = globalThis.fetch;
    let resolveRpcA!: (resp: Response) => void;
    let resolveRpcC!: (resp: Response) => void;
    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("http://127.0.0.1:19505")) {
        if (url.endsWith("/boundless/manifest.json")) {
          return Promise.resolve({ ok: true, status: 200, json: async () => MOCK_MANIFEST } as Response);
        }
        return new Promise<Response>((resolve) => {
          resolveRpcA = resolve;
        });
      }
      if (url.startsWith("http://127.0.0.1:19506")) {
        if (url.endsWith("/boundless/manifest.json")) {
          return Promise.resolve({ ok: true, status: 200, json: async () => MOCK_MANIFEST } as Response);
        }
        return new Promise<Response>((resolve) => {
          resolveRpcC = resolve;
        });
      }
      return Promise.reject(new Error(`unexpected ${url}`));
    }) as unknown as typeof fetch;

    try {
      const client = new BoundlessHostClient();
      render(<DemoShellApp client={client} autoConnect={false} />);

      const openCustomBtn = () => screen.getByRole("button", { name: "连接自定义地址" });

      // 1. 发起 A (19505) -> 关窗 -> 立刻从百宝箱空态重开编辑 B (19900) -> A 返回 401
      fireEvent.click(openCustomBtn());
      fireEvent.change(screen.getByTestId("demo-remote-url-input"), {
        target: { value: "http://127.0.0.1:19505" },
      });
      fireEvent.click(screen.getByTestId("demo-remote-connect-btn"));
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByTestId("demo-remote-form")).toBeNull();
      });

      fireEvent.click(openCustomBtn());
      fireEvent.change(screen.getByTestId("demo-remote-url-input"), {
        target: { value: "http://127.0.0.1:19900" },
      });

      await act(async () => {
        resolveRpcA({
          ok: false,
          status: 401,
          json: async () => ({ ok: false, error: { code: "UNAUTHORIZED" } }),
        } as Response);
      });

      // A 的失败走 Toast，不得把 error 写进正在编辑的 B 弹窗，也不得改动 B 的草稿
      expect(await screen.findByTestId("demo-toast-fill-token-btn")).toBeTruthy();
      expect(screen.queryByTestId("demo-remote-error")).toBeNull();
      expect((screen.getByTestId("demo-remote-url-input") as HTMLInputElement).value).toBe(
        "http://127.0.0.1:19900",
      );

      // 2. 关闭 B，发起 C (19506) -> 关窗 -> 立刻重开编辑 D (19901) -> C 成功挂载，不得强关或覆写 D
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByTestId("demo-remote-form")).toBeNull();
      });
      fireEvent.click(openCustomBtn());
      fireEvent.change(screen.getByTestId("demo-remote-url-input"), {
        target: { value: "http://127.0.0.1:19506" },
      });
      fireEvent.click(screen.getByTestId("demo-remote-connect-btn"));
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByTestId("demo-remote-form")).toBeNull();
      });

      fireEvent.click(openCustomBtn());
      fireEvent.change(screen.getByTestId("demo-remote-url-input"), {
        target: { value: "http://127.0.0.1:19901" },
      });

      await act(async () => {
        resolveRpcC({
          ok: true,
          status: 200,
          json: async () => ({ ok: true, result: { nativeBackend: true } }),
        } as Response);
      });

      await waitFor(() => {
        expect(client.getSnapshot().endpoint).toBe("http://127.0.0.1:19506");
      });
      expect(screen.getByTestId("demo-remote-form")).toBeTruthy();
      expect((screen.getByTestId("demo-remote-url-input") as HTMLInputElement).value).toBe(
        "http://127.0.0.1:19901",
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("R1-REWORK-P2-03: BoundlessWorkshopSurface 换令牌重挂载后，首次动态修改 subTab/highlightEngineId 不被吞掉", () => {
    const theme = {
      themeMode: "light" as const,
      resolvedDark: false,
      accentColor: "#2563EB",
      fontSize: 14 as const,
      uiScale: 100,
    };
    const ws = MOCK_MANIFEST.workshops[0]!;
    const { container, rerender } = render(
      <BoundlessWorkshopSurface
        endpoint="http://127.0.0.1:18280"
        workshop={ws}
        sessionToken="tok-1"
        nativeBackend
        theme={theme}
        subTab="compress"
        highlightEngineId={null}
      />,
    );

    // 1. 仅变更 sessionToken（subTab 仍为 compress）触发重挂载
    rerender(
      <BoundlessWorkshopSurface
        endpoint="http://127.0.0.1:18280"
        workshop={ws}
        sessionToken="tok-2"
        nativeBackend
        theme={theme}
        subTab="compress"
        highlightEngineId={null}
      />,
    );

    const iframe = container.querySelector('iframe[data-boundless-workshop="vision"]') as HTMLIFrameElement;
    const ch = new URL(iframe.src).searchParams.get("channel")!;
    const postSpy = vi.fn();
    Object.defineProperty(iframe, "contentWindow", {
      value: { postMessage: postSpy },
      configurable: true,
    });
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:18280",
          source: iframe.contentWindow as Window,
          data: { type: "boundless:ready", channel: ch, workshopId: "vision" },
        }),
      );
    });
    expect(postSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: "boundless:init", initialSubTab: "compress" }),
      "http://127.0.0.1:18280",
      [],
    );

    // 2. 重挂载后首次动态变更 subTab + highlightEngineId -> 必须立即发送 navigate-subtab
    postSpy.mockClear();
    rerender(
      <BoundlessWorkshopSurface
        endpoint="http://127.0.0.1:18280"
        workshop={ws}
        sessionToken="tok-2"
        nativeBackend
        theme={theme}
        subTab="upscale"
        highlightEngineId="upscayl-ncnn"
      />,
    );
    expect(postSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "boundless:navigate-subtab",
        subTab: "upscale",
        highlightEngineId: "upscayl-ncnn",
      }),
      "http://127.0.0.1:18280",
      undefined,
    );
  });
});
