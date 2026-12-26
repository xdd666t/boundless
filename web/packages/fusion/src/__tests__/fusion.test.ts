import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BoundlessHostClient,
  BOUNDLESS_PROTOCOL_VERSION,
  classifyBoundlessFileExt,
  discoverBoundlessManifest,
  matchBoundlessDroppedFiles,
  matchBoundlessFileTrayTargets,
  mountBoundlessWorkshop,
  normalizeBoundlessEndpoint,
  renderBoundlessIconSvg,
  resolveDocAutoSubTab,
  resolveWorkshopEntryUrl,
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
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("normalizes endpoints by stripping duplicate slashes, manifest path, query, and hash", () => {
    expect(
      normalizeBoundlessEndpoint("http://127.0.0.1:18280//boundless/manifest.json/?x=1#y"),
    ).toBe("http://127.0.0.1:18280");
    expect(
      normalizeBoundlessEndpoint("https://example.com/sub//boundless/manifest.json?token=abc#top"),
    ).toBe("https://example.com/sub");
    expect(normalizeBoundlessEndpoint("http://127.0.0.1:18280/?foo=bar#hash")).toBe(
      "http://127.0.0.1:18280",
    );
    expect(() => normalizeBoundlessEndpoint("   ")).toThrow("Boundless 服务地址不能为空");
    expect(() => normalizeBoundlessEndpoint("ftp://127.0.0.1:18280")).toThrow(
      "请输入以 http:// 或 https:// 开头的服务地址",
    );
  });

  it("rejects 401/403 during native auth precheck without entering mounted state", async () => {
    const createAuthFetch = (status: number) =>
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/boundless/manifest.json")) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => "application/json" },
            json: async () => MOCK_MANIFEST,
          };
        }
        expect(url).toBe("http://127.0.0.1:18280/api/rpc");
        const hdrs = (init?.headers ?? {}) as Record<string, string>;
        expect(hdrs["X-Boundless-Token"]).toBe("bad-token");
        expect(JSON.parse(String(init?.body))).toMatchObject({ method: "host.status" });
        return {
          ok: status >= 200 && status < 300,
          status,
          headers: { get: () => "application/json" },
          json: async () => ({ ok: false, error: { code: "UNAUTHORIZED", message: "bad" } }),
        };
      }) as unknown as typeof fetch;

    const client = new BoundlessHostClient();
    const res401 = await client.connect({
      endpoint: "http://127.0.0.1:18280",
      sessionToken: "bad-token",
      fetchImpl: createAuthFetch(401),
    });
    expect(res401.status).toBe("error");
    expect(res401.manifest).toBeNull();
    expect(res401.error).toBe("访问令牌无效或缺失，请核对后重试");

    // 已有健康会话时切换到 403 端点 -> 保留健康会话且写 switchError
    const healthyFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/boundless/manifest.json")) {
        return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, result: { nativeBackend: true } }) };
    }) as unknown as typeof fetch;
    await client.connect({
      endpoint: "http://127.0.0.1:18280",
      sessionToken: "good-token",
      fetchImpl: healthyFetch,
    });
    const after403 = await client.connect({
      endpoint: "http://127.0.0.1:18281",
      sessionToken: "wrong-token",
      fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/boundless/manifest.json")) {
          return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
        }
        return { ok: false, status: 403, json: async () => ({ ok: false }) };
      }) as unknown as typeof fetch,
    });
    expect(after403.status).toBe("mounted");
    expect(after403.endpoint).toBe("http://127.0.0.1:18280");
    expect(after403.sessionToken).toBe("good-token");
    expect(after403.switchError).toBe("访问令牌无效或缺失，请核对后重试");
  });

  it("drops stale concurrent connect responses, honors empty enabledWorkshopIds, and keys dedupe properly", async () => {
    let resolveA!: (value: unknown) => void;
    let resolveB!: (value: unknown) => void;
    const manifestA: BoundlessManifest = { ...MOCK_MANIFEST, version: "0.0.1" };
    const manifestB: BoundlessManifest = { ...MOCK_MANIFEST, version: "0.9.9" };

    const slowFetchA = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveA = resolve;
        }),
    ) as unknown as typeof fetch;
    const fastFetchB = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveB = resolve;
        }),
    ) as unknown as typeof fetch;

    const client = new BoundlessHostClient();
    const pA = client.connect({
      endpoint: "http://127.0.0.1:18280",
      verifyAuth: false,
      fetchImpl: slowFetchA,
    });
    const pB = client.connect({
      endpoint: "http://127.0.0.1:18281",
      verifyAuth: false,
      enabledWorkshopIds: [],
      fetchImpl: fastFetchB,
    });

    resolveB({ ok: true, status: 200, json: async () => manifestB });
    await pB;
    expect(client.getSnapshot().endpoint).toBe("http://127.0.0.1:18281");
    expect(client.getSnapshot().manifest?.version).toBe("0.9.9");
    // 显式传 enabledWorkshopIds: [] 必须保持全部未勾选，不能误重置为全选
    expect(client.getSnapshot().enabledWorkshopIds).toEqual([]);
    expect(client.getSnapshot().activeWorkshops).toEqual([]);

    resolveA({ ok: true, status: 200, json: async () => manifestA });
    await pA;
    // 慢 A 的过期响应不得覆盖快 B
    expect(client.getSnapshot().endpoint).toBe("http://127.0.0.1:18281");
    expect(client.getSnapshot().manifest?.version).toBe("0.9.9");

    // 同一端点但不同 token / enabledWorkshopIds 必须区分去重键
    let calls = 0;
    const sharedFetch = vi.fn(async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { ok: true, status: 200, json: async () => MOCK_MANIFEST };
    }) as unknown as typeof fetch;

    await Promise.all([
      client.connect({
        endpoint: "http://127.0.0.1:18280",
        sessionToken: "t1",
        verifyAuth: false,
        enabledWorkshopIds: ["vision"],
        fetchImpl: sharedFetch,
      }),
      client.connect({
        endpoint: "http://127.0.0.1:18280",
        sessionToken: "t2",
        verifyAuth: false,
        enabledWorkshopIds: ["vision"],
        fetchImpl: sharedFetch,
      }),
      client.connect({
        endpoint: "http://127.0.0.1:18280",
        sessionToken: "t1",
        verifyAuth: false,
        enabledWorkshopIds: [],
        fetchImpl: sharedFetch,
      }),
    ]);
    expect(calls).toBe(3);

    // 飞行途中 uninstall() 后，过期 connect 不得幽灵复活
    let resolveLate!: (value: unknown) => void;
    const lateFetch = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveLate = resolve;
        }),
    ) as unknown as typeof fetch;
    const latePromise = client.connect({
      endpoint: "http://127.0.0.1:18282",
      verifyAuth: false,
      fetchImpl: lateFetch,
    });
    client.uninstall();
    resolveLate({ ok: true, status: 200, json: async () => MOCK_MANIFEST });
    await latePromise;
    expect(client.getSnapshot().status).toBe("unmounted");
  });

  it("discovers manifest, manages workshop toggles, and uninstalls cleanly", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      status: 200,
      json: async () =>
        String(input).endsWith("/api/rpc") ? { ok: true, result: { nativeBackend: true } } : MOCK_MANIFEST,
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
    const fetchA = vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () =>
        String(input).endsWith("/api/rpc") ? { ok: true, result: { nativeBackend: true } } : MOCK_MANIFEST,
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

    const sysWorkshops: BoundlessManifest["workshops"] = [
      {
        id: "sysgeek",
        label: "极客开发",
        shortLabel: "极客",
        description: "开发工具",
        iconKey: "terminal",
        order: 50,
        defaultPinned: false,
        requiresNativeBackend: false,
        keywords: ["color", "base64"],
        entryPath: "/?workshop=sysgeek&embedded=1",
        smartSniffPresets: ["color", "base64"],
      },
    ];
    const colorHits = sniffBoundlessSmartText(sysWorkshops, "#2563EB");
    expect(colorHits[0]).toMatchObject({ kind: "color", copyValue: "#2563EB", targetWorkshopId: "sysgeek" });
    const b64Input = btoa("Hello Boundless SDK!");
    const b64Hits = sniffBoundlessSmartText(sysWorkshops, b64Input);
    expect(b64Hits[0]).toMatchObject({ kind: "base64", copyValue: "Hello Boundless SDK!", targetWorkshopId: "sysgeek" });
    expect(sniffBoundlessSmartText(sysWorkshops, "hello")).toEqual([]);
    expect(sniffBoundlessSmartText(sysWorkshops, "ThisIsNotBase64!!") ).toEqual([]);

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

  it("times out unready iframe with retry recovery, removes skeleton after ready, and delivers queued subTab/highlight", () => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const onError = vi.fn();
    const onReady = vi.fn();

    const handle = mountBoundlessWorkshop(host, {
      endpoint: "http://127.0.0.1:18280",
      workshop: MOCK_MANIFEST.workshops[0]!,
      nativeBackend: true,
      theme: LIGHT_THEME,
      readyTimeoutMs: 500,
      callbacks: { onError, onReady },
    });

    // 在 ready 前排队 subTab 与 highlightEngineId
    handle.navigateSubTab("upscale", "upscayl-ncnn");

    const initialChannel = handle.channel;
    vi.advanceTimersByTime(500);

    expect(onError).toHaveBeenCalledTimes(1);
    const skeleton = host.querySelector("[data-boundless-skeleton='vision']") as HTMLElement;
    expect(skeleton.getAttribute("role")).toBe("alert");
    expect(skeleton.textContent).toContain("超时");
    const retryBtn = host.querySelector("[data-boundless-retry='vision']") as HTMLButtonElement;
    expect(retryBtn.style.display).toBe("inline-flex");

    // 点击重试应重建 iframe 与 channel，并保留排队中的 subTab 与 highlightEngineId
    retryBtn.click();
    expect(handle.channel).not.toBe(initialChannel);
    expect(skeleton.getAttribute("role")).toBeNull();
    expect(retryBtn.style.display).toBe("none");

    const postMessageSpy = vi.fn();
    Object.defineProperty(handle.iframe, "contentWindow", {
      value: { postMessage: postMessageSpy },
      configurable: true,
    });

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
        initialSubTab: "upscale",
        highlightEngineId: "upscayl-ncnn",
      }),
      "http://127.0.0.1:18280",
      [],
    );
    expect(
      postMessageSpy.mock.calls.some((call) => call[0]?.type === "boundless:navigate-subtab"),
    ).toBe(false);

    // ready 后动态切换子页仍正常发送 boundless:navigate-subtab
    handle.navigateSubTab("compress", null);
    expect(postMessageSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "boundless:navigate-subtab",
        subTab: "compress",
        highlightEngineId: null,
      }),
      "http://127.0.0.1:18280",
      undefined,
    );

    // ready 后立即设 aria-hidden，160ms 淡出后物理移除骨架节点
    expect(skeleton.getAttribute("aria-hidden")).toBe("true");
    vi.advanceTimersByTime(160);
    expect(host.querySelector("[data-boundless-skeleton='vision']")).toBeNull();

    handle.destroy();
    host.remove();
  });

  it("preserves queued cold-start relay files when metadata-only relay arrives and delivers queued open-job-drawer", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const handle = mountBoundlessWorkshop(host, {
      endpoint: "http://127.0.0.1:18280",
      workshop: MOCK_MANIFEST.workshops[0]!,
      nativeBackend: true,
      theme: LIGHT_THEME,
      initialRelay: {
        id: "r-files",
        targetWorkshopId: "vision",
        subTab: "compress",
        files: [
          {
            name: "photo.png",
            ext: "png",
            sizeBytes: 128,
            mimeType: "image/png",
            streamUrl: "http://127.0.0.1:18280/api/local-file/tok-1",
          },
        ],
        sourceLabel: "拖拽投递",
      },
    });

    // ready 前到达仅含 subTab 的空文件 relay：必须保留原有文件并合并 subTab
    handle.relayFiles({
      id: "r-tab-only",
      targetWorkshopId: "vision",
      subTab: "upscale",
      files: [],
    });
    // ready 前请求打开任务队列抽屉：必须在 boundless:init 后补发
    handle.openJobDrawer();

    const postMessageSpy = vi.fn();
    Object.defineProperty(handle.iframe, "contentWindow", {
      value: { postMessage: postMessageSpy },
      configurable: true,
    });

    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "http://127.0.0.1:18280",
        source: handle.iframe.contentWindow as Window,
        data: { type: "boundless:ready", channel: handle.channel, workshopId: "vision" },
      }),
    );

    expect(postMessageSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "boundless:init",
        initialRelay: expect.objectContaining({
          subTab: "upscale",
          sourceLabel: "拖拽投递",
          files: [expect.objectContaining({ name: "photo.png" })],
        }),
      }),
      "http://127.0.0.1:18280",
      [],
    );
    expect(postMessageSpy).toHaveBeenCalledWith(
      { type: "boundless:open-job-drawer", channel: handle.channel },
      "http://127.0.0.1:18280",
      undefined,
    );

    // ready 后再次调用 openJobDrawer 与 reconnect 均立即透传且不重建 iframe
    const sameIframe = handle.iframe;
    postMessageSpy.mockClear();
    handle.openJobDrawer();
    handle.reconnect();
    expect(handle.iframe).toBe(sameIframe);
    expect(postMessageSpy).toHaveBeenCalledWith(
      { type: "boundless:open-job-drawer", channel: handle.channel },
      "http://127.0.0.1:18280",
      undefined,
    );
    expect(postMessageSpy).toHaveBeenCalledWith(
      { type: "boundless:reconnect", channel: handle.channel },
      "http://127.0.0.1:18280",
      undefined,
    );

    handle.destroy();
    host.remove();
  });

  it("R4-P2-01: sniffs POSIX absolute file paths while rejecting protocol-relative URLs and pure routes", () => {
    const pathWorkshops: BoundlessManifest["workshops"] = [
      {
        id: "doc",
        label: "文档",
        shortLabel: "文档",
        description: "文档",
        iconKey: "file-text",
        order: 1,
        defaultPinned: false,
        requiresNativeBackend: false,
        keywords: [],
        entryPath: "/?workshop=doc",
        smartSniffPresets: ["path-doc"],
      },
      {
        id: "media",
        label: "音视频",
        shortLabel: "音视频",
        description: "音视频",
        iconKey: "film",
        order: 2,
        defaultPinned: false,
        requiresNativeBackend: true,
        keywords: [],
        entryPath: "/?workshop=media",
        smartSniffPresets: ["path-media"],
      },
      {
        id: "vision",
        label: "视觉",
        shortLabel: "视觉",
        description: "视觉",
        iconKey: "image",
        order: 3,
        defaultPinned: false,
        requiresNativeBackend: false,
        keywords: [],
        entryPath: "/?workshop=vision",
        smartSniffPresets: ["path-image"],
      },
    ];

    expect(sniffBoundlessSmartText(pathWorkshops, "/Users/alice/a.pdf")[0]).toMatchObject({
      kind: "path",
      targetWorkshopId: "doc",
    });
    expect(sniffBoundlessSmartText(pathWorkshops, "/home/bob/video.mp4")[0]).toMatchObject({
      kind: "path",
      targetWorkshopId: "media",
    });
    expect(sniffBoundlessSmartText(pathWorkshops, "/tmp/shot.png")[0]).toMatchObject({
      kind: "path",
      targetWorkshopId: "vision",
    });

    expect(sniffBoundlessSmartText(pathWorkshops, "//cdn.example.com/a.png")).toEqual([]);
    expect(sniffBoundlessSmartText(pathWorkshops, "https://example.com/a.png")).toEqual([]);
    expect(sniffBoundlessSmartText(pathWorkshops, "/api/v1")).toEqual([]);
    expect(sniffBoundlessSmartText(pathWorkshops, "/users/profile")).toEqual([]);
    expect(sniffBoundlessSmartText(pathWorkshops, "/api/v1.0")).toEqual([]);
    expect(sniffBoundlessSmartText(pathWorkshops, "/users/john.doe")).toEqual([]);
  });

  it("R1-P0-01: resolveWorkshopEntryUrl 强制同源与 http/https 协议校验，并保留子路径", () => {
    expect(
      resolveWorkshopEntryUrl("https://example.com/sub", "/workshops/vision?tab=a", "ch-1"),
    ).toBe("https://example.com/sub/workshops/vision?tab=a&embedded=1&channel=ch-1");
    expect(resolveWorkshopEntryUrl("http://127.0.0.1:18280", "/?workshop=doc", "ch-2")).toBe(
      "http://127.0.0.1:18280/?workshop=doc&embedded=1&channel=ch-2",
    );

    for (const badEntry of [
      "",
      "   ",
      "/workshops/vision\n",
      "/\\evil.example.com/workshops/vision",
      "\\/evil.example.com/workshops/vision",
      "http://user:pass@127.0.0.1:18280/workshops/vision",
      "https://evil.example.com/workshops/vision",
      "http://127.0.0.1:19999/workshops/vision",
      "//evil.example.com/workshops/vision",
      "\\\\evil.example.com/workshops/vision",
      "javascript:alert(1)",
      "data:text/html,<h1>x</h1>",
    ]) {
      expect(() =>
        resolveWorkshopEntryUrl("http://127.0.0.1:18280", badEntry, "ch-bad"),
      ).toThrow();
    }

    const host = document.createElement("div");
    expect(() =>
      mountBoundlessWorkshop(host, {
        endpoint: "http://127.0.0.1:18280",
        workshop: { ...MOCK_MANIFEST.workshops[0]!, entryPath: "https://evil.example.com/steal" },
        sessionToken: "secret-never-leak",
        nativeBackend: true,
        theme: LIGHT_THEME,
      }),
    ).toThrow("已拒绝跨源工坊入口地址");
    expect(host.children.length).toBe(0);
  });

  it("R1-P0-01: discoverBoundlessManifest 严格校验非 undefined 的 protocolVersion 类型", async () => {
    for (const badVersion of [1, null, {}, [], "", false, "2.0", "1.", "1.x", "1.0-alpha", "1.2.3.4"]) {
      const fetchMock = vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => ({ ...MOCK_MANIFEST, protocolVersion: badVersion }),
      })) as unknown as typeof fetch;
      await expect(
        discoverBoundlessManifest("http://127.0.0.1:18280", { fetchImpl: fetchMock }),
      ).rejects.toThrow("不兼容的 Boundless 协议版本");
    }

    for (const okVersion of ["1.0", "1.2", "1.2.3"]) {
      const fetchMock = vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => ({ ...MOCK_MANIFEST, protocolVersion: okVersion }),
      })) as unknown as typeof fetch;
      const res = await discoverBoundlessManifest("http://127.0.0.1:18280", {
        fetchImpl: fetchMock,
      });
      expect(res.protocolVersion).toBe(okVersion);
    }

    const omittedVersionFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () => {
        const rest: Partial<BoundlessManifest> = { ...MOCK_MANIFEST };
        delete rest.protocolVersion;
        return rest;
      },
    })) as unknown as typeof fetch;
    const discovered = await discoverBoundlessManifest("http://127.0.0.1:18280", {
      fetchImpl: omittedVersionFetch,
    });
    expect(discovered.protocolVersion).toBe(BOUNDLESS_PROTOCOL_VERSION);
  });

  it("R1-P0-01: verifyBoundlessAuth 严格校验 ok === true，拒绝 {} / null / {result:{}} / HTML", async () => {
    const client = new BoundlessHostClient();
    const cases: Array<{ name: string; contentType: string; json: () => Promise<unknown> }> = [
      { name: "empty object", contentType: "application/json", json: async () => ({}) },
      { name: "null", contentType: "application/json", json: async () => null },
      { name: "result without ok", contentType: "application/json", json: async () => ({ result: {} }) },
      { name: "array", contentType: "application/json", json: async () => [] },
      {
        name: "html",
        contentType: "text/html; charset=utf-8",
        json: async () => "<html>ok</html>",
      },
      {
        name: "bad json",
        contentType: "application/json",
        json: async () => {
          throw new SyntaxError("Unexpected token '<'");
        },
      },
    ];

    for (const c of cases) {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/boundless/manifest.json")) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => "application/json" },
            json: async () => MOCK_MANIFEST,
          };
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => c.contentType },
          json: c.json,
        };
      }) as unknown as typeof fetch;

      const res = await client.connect({
        endpoint: "http://127.0.0.1:18280",
        sessionToken: "tok",
        fetchImpl: fetchMock,
      });
      expect(res.status, c.name).toBe("error");
      expect(res.manifest, c.name).toBeNull();
      expect(res.error, c.name).toBe("本地引擎鉴权响应格式异常");
    }
  });

  it("R2-P1-06: OFFICE_EXTS 覆盖 markdown/htm/tsv/tex 且 resolveDocAutoSubTab 中 pdf 优先于 txt", () => {
    for (const ext of ["markdown", "htm", "tsv", "tex"]) {
      expect(classifyBoundlessFileExt(`sample.${ext}`), ext).toBe("office");
    }
    expect(resolveDocAutoSubTab(["a.pdf", "readme.txt"])).toBe("pdf-pages");
    expect(resolveDocAutoSubTab(["readme.txt"])).toBe("word-studio");
    expect(resolveDocAutoSubTab(["notes.markdown"])).toBe("word-studio");
    expect(resolveDocAutoSubTab(["page.htm"])).toBe("word-studio");
    expect(resolveDocAutoSubTab(["sheet.tsv"])).toBe("excel-studio");
    expect(resolveDocAutoSubTab(["paper.tex"])).toBe("doc-engine-convert");
  });
});
