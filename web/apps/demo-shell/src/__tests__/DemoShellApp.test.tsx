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
});
