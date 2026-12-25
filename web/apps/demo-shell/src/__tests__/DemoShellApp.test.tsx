import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BoundlessHostClient, type BoundlessManifest } from "@boundless/fusion";
import { DemoShellApp } from "../DemoShellApp";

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
  const mockFetch = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => MOCK_MANIFEST,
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

  it("未挂载态展示精简无界扩展条，支持更多方式菜单与远程表单展开/收起", () => {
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
    expect(screen.queryByTestId("demo-remote-form")).toBeNull();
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
    expect(screen.getByTestId("demo-upgrade-btn").textContent).toContain("升级 v0.2.0");

    fireEvent.click(screen.getByTestId("demo-skip-update-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("demo-upgrade-dialog")).toBeNull();
    });
    expect(screen.queryByTestId("demo-upgrade-btn")).toBeNull();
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
      expect(screen.queryByTestId("demo-remote-form")).toBeNull();

      // 再次打开弹窗后卸载，也应自动收起
      fireEvent.click(screen.getByTestId("demo-manage-menu-btn"));
      fireEvent.click(screen.getByTestId("demo-switch-endpoint-item"));
      expect(screen.getByTestId("demo-remote-form")).toBeTruthy();
      fireEvent.click(screen.getByTestId("demo-uninstall-btn"));
      fireEvent.click(screen.getByTestId("demo-uninstall-dialog-confirm"));
      expect(screen.queryByTestId("demo-remote-form")).toBeNull();
    } finally {
      Object.defineProperty(window, "innerWidth", { value: origWidth, configurable: true, writable: true });
    }
  });

  it("BoundlessHostClient 并发 connect 同一端点时去重只发一次 manifest 请求", async () => {
    const client = new BoundlessHostClient();
    const mockFetch = vi.fn(
      async () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                ok: true,
                status: 200,
                json: async () => MOCK_MANIFEST,
              }),
            20,
          ),
        ),
    ) as unknown as typeof fetch;

    const [r1, r2] = await Promise.all([
      client.connect({ endpoint: "http://127.0.0.1:18280", fetchImpl: mockFetch }),
      client.connect({ endpoint: "http://127.0.0.1:18280", fetchImpl: mockFetch }),
    ]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(r1.status).toBe("mounted");
    expect(r2.status).toBe("mounted");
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
    expect(screen.queryByTestId("demo-drop-relay-dialog")).toBeNull();
  });
});
