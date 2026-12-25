import { describe, expect, it, vi } from "vitest";
import {
  BoundlessHostClient,
  BOUNDLESS_PROTOCOL_VERSION,
  discoverBoundlessManifest,
  matchBoundlessDroppedFiles,
  matchBoundlessFileTrayTargets,
  mountBoundlessWorkshop,
  renderBoundlessIconSvg,
  sniffBoundlessSmartText,
  type BoundlessManifest,
  type BoundlessThemeTokens,
} from "../index";

const MOCK_MANIFEST: BoundlessManifest = {
  protocolVersion: "1.0",
  moduleId: "boundless",
  moduleName: "无界工坊 (Boundless)",
  version: "0.1.0",
  capabilities: {
    nativeBackend: true,
    fileStream: true,
    engineHub: true,
  },
  runtimeEntryUrl: "/",
  workshops: [
    {
      id: "vision",
      label: "视觉工坊",
      shortLabel: "视觉工坊",
      description: "图像处理",
      iconKey: "image",
      order: 20,
      defaultPinned: false,
      requiresNativeBackend: false,
      keywords: ["image"],
      entryPath: "/?workshop=vision&embedded=1",
      dropRules: [
        {
          id: "vision-compress",
          matchKinds: ["image"],
          titleTemplate: "压图 ({count} 张)",
          subtitle: "本地压图",
          subTab: "compress",
          badge: "视觉",
        },
        {
          id: "vision-upscale",
          matchKinds: ["image"],
          titleTemplate: "超分 ({count} 张)",
          subtitle: "GPU 超分",
          subTab: "upscale",
          badge: "超分",
          requiresNative: true,
        },
      ],
      fileTrayRules: [{ matchKinds: ["image"], subTab: "compress", label: "送往视觉工坊" }],
      smartSniffPresets: ["path-image"],
    },
    {
      id: "media",
      label: "音视频转写",
      shortLabel: "音视频",
      description: "FFmpeg 与离线转写",
      iconKey: "film",
      order: 40,
      defaultPinned: false,
      requiresNativeBackend: true,
      keywords: ["video"],
      entryPath: "/?workshop=media&embedded=1",
      smartSniffPresets: ["url-media"],
    },
  ],
};

const LIGHT_THEME: BoundlessThemeTokens = {
  themeMode: "light",
  resolvedDark: false,
  accentColor: "#2563EB",
  fontSize: 14,
  uiScale: 100,
};

describe("@boundless/fusion host SDK", () => {
  it("discovers manifest, manages workshop toggles, and uninstalls cleanly", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => MOCK_MANIFEST,
    })) as unknown as typeof fetch;

    const manifest = await discoverBoundlessManifest("http://127.0.0.1:18280/", {
      fetchImpl: fetchMock,
    });
    expect(manifest.workshops).toHaveLength(2);

    const client = new BoundlessHostClient();
    await client.connect({
      endpoint: "http://127.0.0.1:18280",
      sessionToken: "secret-token",
      fetchImpl: fetchMock,
    });
    expect(client.getSnapshot().status).toBe("mounted");
    expect(client.getSnapshot().activeWorkshops.map((w) => w.id)).toEqual(["vision", "media"]);

    client.toggleWorkshop("media");
    expect(client.getSnapshot().activeWorkshops.map((w) => w.id)).toEqual(["vision"]);

    client.uninstall();
    expect(client.getSnapshot().status).toBe("unmounted");
    expect(client.getSnapshot().activeWorkshops).toEqual([]);
    expect(client.getSnapshot().manifest).toBeNull();
  });

  it("preserves existing mounted session when switching to a failing or invalid endpoint", async () => {
    const fetchA = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () => MOCK_MANIFEST,
    })) as unknown as typeof fetch;

    const client = new BoundlessHostClient();
    await client.connect({
      endpoint: "http://127.0.0.1:18280",
      sessionToken: "token-a",
      fetchImpl: fetchA,
    });
    expect(client.getSnapshot().status).toBe("mounted");
    expect(client.getSnapshot().activeWorkshops.map((w) => w.id)).toEqual(["vision", "media"]);

    // 1) 非法 URL 切换失败 -> 原会话 A 完好无损
    const afterInvalid = await client.connect({ endpoint: "not-a-valid-url" });
    expect(afterInvalid.status).toBe("mounted");
    expect(afterInvalid.endpoint).toBe("http://127.0.0.1:18280");
    expect(afterInvalid.sessionToken).toBe("token-a");
    expect(afterInvalid.activeWorkshops.map((w) => w.id)).toEqual(["vision", "media"]);
    expect(afterInvalid.error).toBeNull();
    expect(afterInvalid.switchError).toBe("请输入以 http:// 或 https:// 开头的服务地址");

    // 2) 返回 HTML / 非 JSON 响应 -> 映射人话提示且原会话 A 完好无损
    const fetchHtml = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "text/html; charset=utf-8" },
      json: async () => {
        throw new SyntaxError("Unexpected token '<'");
      },
    })) as unknown as typeof fetch;
    const afterHtml = await client.connect({
      endpoint: "http://127.0.0.1:19999",
      fetchImpl: fetchHtml,
    });
    expect(afterHtml.status).toBe("mounted");
    expect(afterHtml.endpoint).toBe("http://127.0.0.1:18280");
    expect(afterHtml.manifest).toEqual(MOCK_MANIFEST);
    expect(afterHtml.error).toBeNull();
    expect(afterHtml.switchError).toBe("该地址未返回有效的无界扩展清单");

    // 3) Content-Type 缺失但 json() 抛出 SyntaxError -> 同样映射人话提示
    const fetchBadJson = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected token '<'");
      },
    })) as unknown as typeof fetch;
    await expect(
      discoverBoundlessManifest("http://127.0.0.1:19998", { fetchImpl: fetchBadJson }),
    ).rejects.toThrow("该地址未返回有效的无界扩展清单");
  });

  it("hides native-only workshops in pure-web mode by default", async () => {
    const webManifest: BoundlessManifest = {
      ...MOCK_MANIFEST,
      capabilities: { nativeBackend: false, fileStream: false, engineHub: false },
    };
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => webManifest,
    })) as unknown as typeof fetch;

    const client = new BoundlessHostClient();
    await client.connect({ endpoint: "https://boundless.example.com", fetchImpl: fetchMock });
    expect(client.getSnapshot().activeWorkshops.map((w) => w.id)).toEqual(["vision"]);
  });

  it("matches dropped files, file tray targets, smart text sniffing, and SVG icons", () => {
    const webSuggestions = matchBoundlessDroppedFiles(MOCK_MANIFEST.workshops, ["a.png", "b.jpg"], false);
    expect(webSuggestions.map((s) => s.id)).toEqual(["vision-compress"]);

    const nativeSuggestions = matchBoundlessDroppedFiles(MOCK_MANIFEST.workshops, ["a.png"], true);
    expect(nativeSuggestions.map((s) => s.id)).toEqual(["vision-compress", "vision-upscale"]);

    const tray = matchBoundlessFileTrayTargets(
      MOCK_MANIFEST.workshops,
      [{ name: "a.png", ext: "png" }],
      true,
    );
    expect(tray[0]?.workshopId).toBe("vision");

    const hits = sniffBoundlessSmartText(
      MOCK_MANIFEST.workshops,
      "https://www.bilibili.com/video/BV1xx411c7mD",
    );
    expect(hits[0]?.targetWorkshopId).toBe("media");

    const docWorkshops: BoundlessManifest["workshops"] = [
      {
        id: "doc",
        label: "文档工坊",
        shortLabel: "文档工坊",
        description: "文档处理",
        iconKey: "file-text",
        order: 30,
        defaultPinned: false,
        engineCategory: "doc",
        requiresNativeBackend: false,
        keywords: ["md", "doc", "pdf"],
        entryPath: "/?workshop=doc&embedded=1",
        dropRules: [
          {
            id: "doc-pdf-studio",
            matchKinds: ["doc"],
            titleTemplate: "文档工坊 ({count})",
            subtitle: "文档处理",
            subTab: "auto-doc",
            badge: "文档",
          },
        ],
      },
    ];
    expect(matchBoundlessDroppedFiles(docWorkshops, ["sample.md"], false)[0]?.subTab).toBe("word-studio");
    expect(matchBoundlessDroppedFiles(docWorkshops, ["notes.html"], false)[0]?.subTab).toBe("word-studio");
    expect(matchBoundlessDroppedFiles(docWorkshops, ["paper.epub"], false)[0]?.subTab).toBe("doc-engine-convert");
    expect(matchBoundlessDroppedFiles(docWorkshops, ["book.xls"], false)[0]?.subTab).toBe("excel-studio");
    expect(matchBoundlessDroppedFiles(docWorkshops, ["deck.ppt"], false)[0]?.subTab).toBe("ppt-studio");
    expect(matchBoundlessDroppedFiles(docWorkshops, ["doc.pdf"], false)[0]?.subTab).toBe("pdf-pages");

    expect(renderBoundlessIconSvg("image", 16)).toContain("<svg");
  });

  it("completes secure postMessage handshake without exposing token in iframe URL", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const onReady = vi.fn();
    const onNavigate = vi.fn();

    const handle = mountBoundlessWorkshop(host, {
      endpoint: "http://127.0.0.1:18280",
      workshop: MOCK_MANIFEST.workshops[0]!,
      sessionToken: "super-secret-token",
      nativeBackend: true,
      theme: LIGHT_THEME,
      callbacks: {
        onReady,
        onNavigateWorkshop: onNavigate,
      },
    });

    // Token must NEVER appear in iframe URL
    expect(handle.iframe.src).not.toContain("super-secret-token");
    expect(handle.iframe.src).toContain(`channel=${handle.channel}`);

    const postMessageSpy = vi.fn();
    Object.defineProperty(handle.iframe, "contentWindow", {
      value: { postMessage: postMessageSpy },
      configurable: true,
    });

    // Wrong origin must be rejected
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://evil.example.com",
        source: handle.iframe.contentWindow as Window,
        data: { type: "boundless:ready", channel: handle.channel, workshopId: "vision" },
      }),
    );
    expect(postMessageSpy).not.toHaveBeenCalled();

    // Valid origin & channel completes handshake and transfers token in memory
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "http://127.0.0.1:18280",
        source: handle.iframe.contentWindow as Window,
        data: { type: "boundless:ready", channel: handle.channel, workshopId: "vision" },
      }),
    );
    expect(onReady).toHaveBeenCalledWith("vision");
    expect(postMessageSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "boundless:init",
        protocolVersion: BOUNDLESS_PROTOCOL_VERSION,
        sessionToken: "super-secret-token",
        nativeBackend: true,
      }),
      "http://127.0.0.1:18280",
      [],
    );

    // Workshop navigation event propagates to host
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "http://127.0.0.1:18280",
        source: handle.iframe.contentWindow as Window,
        data: {
          type: "boundless:navigate-workshop",
          channel: handle.channel,
          workshopId: "doc",
          subTab: "pdf-pages",
        },
      }),
    );
    expect(onNavigate).toHaveBeenCalledWith("doc", {
      subTab: "pdf-pages",
      highlightEngineId: undefined,
    });

    handle.destroy();
    expect(host.children.length).toBe(0);
    host.remove();
  });
});
