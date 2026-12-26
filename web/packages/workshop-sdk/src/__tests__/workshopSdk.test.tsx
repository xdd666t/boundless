import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccentPresets,
  AppEnvironmentProvider,
  BackendClient,
  BackendRpcError,
  computeOnAccentColor,
  createMoteQueryClient,
  MoteDialogFrame,
  MoteDropdownMenu,
  MoteDropdownMenuContent,
  MoteDropdownMenuItem,
  MoteDropdownMenuTrigger,
  MoteSelect,
  MoteThemeProvider,
  OperationTraceManager,
  useAvailabilityQuery,
  useMoteTheme,
  useWorkshopBridge,
  WorkshopBridgeProvider,
} from "../index";

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function luminance([r, g, b]: [number, number, number]): number {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

function contrast(hexA: string, hexB: string): number {
  const la = luminance(parseHex(hexA));
  const lb = luminance(parseHex(hexB));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function mixHex(a: string, b: string, ratioA: number): string {
  const [r1, g1, b1] = parseHex(a);
  const [r2, g2, b2] = parseHex(b);
  const toHex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
  return `#${toHex(r1 * ratioA + r2 * (1 - ratioA))}${toHex(g1 * ratioA + g2 * (1 - ratioA))}${toHex(b1 * ratioA + b2 * (1 - ratioA))}`;
}

class MockEventSource {
  public static readonly CONNECTING = 0;
  public static readonly OPEN = 1;
  public static readonly CLOSED = 2;
  public static instances: MockEventSource[] = [];

  public readonly url: string;
  public readyState = MockEventSource.CONNECTING;
  public closed = false;
  public onopen: ((ev: Event) => void) | null = null;
  public onmessage: ((ev: MessageEvent) => void) | null = null;
  public onerror: ((ev: Event) => void) | null = null;

  public constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  public close(): void {
    this.closed = true;
    this.readyState = MockEventSource.CLOSED;
  }
}

describe("@boundless/workshop-sdk 共享层可靠性与对比度", () => {
  beforeEach(() => {
    MockEventSource.instances = [];
    vi.stubGlobal("EventSource", MockEventSource);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("computeOnAccentColor 与深色 --mote-accent-text 在 6 个强调色预设下均满足 WCAG AA (>= 4.5:1)", () => {
    for (const preset of AccentPresets) {
      const fg = computeOnAccentColor(preset.hex);
      expect(contrast(preset.hex, fg)).toBeGreaterThanOrEqual(4.5);
      // 深色卡片底色 #181e2b 上 color-mix(in srgb, accent 42%, #ffffff)
      const darkAccentText = mixHex(preset.hex, "#FFFFFF", 0.42);
      expect(contrast(darkAccentText, "#181e2b")).toBeGreaterThanOrEqual(4.5);
    }
    expect(computeOnAccentColor("#0D9488")).toBe("#0F172A");
    expect(computeOnAccentColor("#D97706")).toBe("#0F172A");

    const tokensCss = readFileSync(resolve(__dirname, "../styles/tokens.css"), "utf8");
    expect(tokensCss).toMatch(/\.mote-markdown\s+a\s*\{[^}]*color:\s*var\(--mote-accent-text\)/);
  });

  it("BackendClient 支持清空令牌、重建 SSE、最后退订关闭、CLOSED 恢复、状态通知与人话纯 Web 报错", async () => {
    const client = new BackendClient({
      baseUrl: "http://127.0.0.1:18280/",
      sessionToken: "secret-1",
      nativeBackend: false,
    });
    const nativeSpy = vi.fn();
    const unsubNative = client.subscribeNativeState(nativeSpy);

    // 纯 Web 报错不得泄露方法名与 boundlessd，诊断字段仍保留
    try {
      await client.call("media.availability", {});
      expect.fail("expected BackendRpcError");
    } catch (err) {
      expect(err).toBeInstanceOf(BackendRpcError);
      const rpcErr = err as BackendRpcError;
      expect(rpcErr.message).toBe("当前为纯 Web 模式，该操作需连接本地引擎后使用");
      expect(rpcErr.message).not.toContain("media.availability");
      expect(rpcErr.message).not.toContain("boundlessd");
      expect(rpcErr.code).toBe("NATIVE_BACKEND_UNAVAILABLE");
      expect(rpcErr.method).toBe("media.availability");
    }

    // 切为原生 + 订阅 -> 建立带旧 token 的 SSE
    client.setNativeBackendAvailable(true);
    expect(nativeSpy).toHaveBeenCalledTimes(1);
    const unsub1 = client.subscribe("jobs.updated", () => {});
    const unsub2 = client.subscribe("jobs.snapshot", () => {});
    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instances[0]!.url).toBe("http://127.0.0.1:18280/api/events?token=secret-1");

    // 变更令牌 -> 关闭旧连接并重建新连接
    client.setSessionToken("secret-2");
    expect(MockEventSource.instances[0]!.closed).toBe(true);
    expect(MockEventSource.instances).toHaveLength(2);
    expect(MockEventSource.instances[1]!.url).toBe("http://127.0.0.1:18280/api/events?token=secret-2");

    // 清空令牌 -> 必须真正清空并不再带 ?token=
    client.setSessionToken("");
    expect(client.getSessionToken()).toBe("");
    expect(MockEventSource.instances[1]!.closed).toBe(true);
    expect(MockEventSource.instances).toHaveLength(3);
    expect(MockEventSource.instances[2]!.url).toBe("http://127.0.0.1:18280/api/events");

    // CLOSED 状态下释放句柄，下次重新订阅可恢复连接
    MockEventSource.instances[2]!.readyState = MockEventSource.CLOSED;
    MockEventSource.instances[2]!.onerror?.(new Event("error"));
    const unsub3 = client.subscribe("jobs.updated", () => {});
    expect(MockEventSource.instances).toHaveLength(4);

    // 最后一个监听器退订必须立即关闭 EventSource
    unsub1();
    expect(MockEventSource.instances[3]!.closed).toBe(false);
    unsub2();
    expect(MockEventSource.instances[3]!.closed).toBe(false);
    unsub3();
    expect(MockEventSource.instances[3]!.closed).toBe(true);

    unsubNative();
    client.setHttpBaseUrl("");
    expect(client.getHttpBaseUrl()).toBe("");
    client.close();
  });

  it("useAvailabilityQuery 在 nativeBackend 切换为 true 后自动触发查询", async () => {
    const backend = new BackendClient({ baseUrl: "http://127.0.0.1:18280", nativeBackend: false });
    const callSpy = vi.spyOn(backend, "call").mockResolvedValue({ ok: true });
    const queryClient = createMoteQueryClient();
    const traceManager = new OperationTraceManager({ backend });

    const Probe: React.FC = () => {
      const q = useAvailabilityQuery("doc.availability");
      return <div data-testid="avail-state">{q.data ? "loaded" : "idle"}</div>;
    };

    render(
      <AppEnvironmentProvider value={{ backend, traceManager, queryClient }}>
        <Probe />
      </AppEnvironmentProvider>,
    );

    expect(callSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("avail-state").textContent).toBe("idle");

    act(() => {
      backend.setNativeBackendAvailable(true);
    });

    await waitFor(() => {
      expect(callSpy).toHaveBeenCalledWith("doc.availability", {});
    });
    expect(await screen.findByText("loaded")).toBeTruthy();

    queryClient.clear();
    traceManager.dispose();
    backend.close();
  });

  it("MoteDialogFrame 内嵌 MoteSelect 与 MoteDropdownMenu 时 Escape 逐层退栈", async () => {
    const onCloseDialog = vi.fn();
    const Harness: React.FC<{ open: boolean }> = ({ open }) => (
      <MoteDialogFrame open={open} onClose={onCloseDialog} title="测试弹窗">
        <div>
          <MoteSelect
            data-testid="inner-select"
            defaultValue="a"
            options={[
              { value: "a", label: "选项 A" },
              { value: "b", label: "选项 B" },
            ]}
          />
          <MoteDropdownMenu>
            <MoteDropdownMenuTrigger asChild>
              <button type="button" data-testid="inner-menu-trigger">
                打开菜单
              </button>
            </MoteDropdownMenuTrigger>
            <MoteDropdownMenuContent insideModal>
              <MoteDropdownMenuItem>菜单项 1</MoteDropdownMenuItem>
            </MoteDropdownMenuContent>
          </MoteDropdownMenu>
        </div>
      </MoteDialogFrame>
    );

    render(<Harness open />);

    // 1. 打开内层 MoteSelect，第一次 Escape 仅关闭 Select，不关弹窗
    fireEvent.click(screen.getByTestId("inner-select"));
    expect(await screen.findByText("选项 B")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByText("选项 B")).toBeNull();
    });
    expect(onCloseDialog).not.toHaveBeenCalled();

    // 2. 打开内层 MoteDropdownMenu，第一次 Escape 仅关闭菜单，第二次才关弹窗
    fireEvent.keyDown(screen.getByTestId("inner-menu-trigger"), { key: "Enter" });
    expect(await screen.findByText("菜单项 1")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByText("菜单项 1")).toBeNull();
    });
    expect(onCloseDialog).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCloseDialog).toHaveBeenCalledTimes(1);
  });

  it("BackendClient SSE 指数退避、5 次熔断、挂起/恢复、online/RPC/手动重连恢复与零泄漏清理", async () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, result: { ok: true } }),
    })) as unknown as typeof fetch;

    try {
      const client = new BackendClient({
        baseUrl: "http://127.0.0.1:18280",
        nativeBackend: true,
      });
      const openSpy = vi.fn();
      const unsubOpen = client.subscribeEventStreamOpen(openSpy);
      const topicSpy = vi.fn();
      const unsubTopic = client.subscribe("jobs.updated", topicSpy);
      expect(MockEventSource.instances).toHaveLength(1);

      const failLast = () => {
        const cur = MockEventSource.instances[MockEventSource.instances.length - 1]!;
        cur.readyState = MockEventSource.CLOSED;
        cur.onerror?.(new Event("error"));
      };

      // 前 4 次失败按 1s -> 2s -> 4s -> 8s 指数退避重试
      for (const expectedDelay of [1000, 2000, 4000, 8000]) {
        const before = MockEventSource.instances.length;
        failLast();
        vi.advanceTimersByTime(expectedDelay - 1);
        expect(MockEventSource.instances).toHaveLength(before);
        vi.advanceTimersByTime(1);
        expect(MockEventSource.instances).toHaveLength(before + 1);
      }

      // 第 5 次连续失败进入熔断态 sseExhausted，不再无限重试且仅 warn 1 次
      const countAtExhaust = MockEventSource.instances.length;
      failLast();
      expect(client.isEventStreamExhausted()).toBe(true);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(60000);
      expect(MockEventSource.instances).toHaveLength(countAtExhaust);

      // 浏览器 online 事件自动重置熔断并恢复建连
      window.dispatchEvent(new Event("online"));
      expect(client.isEventStreamExhausted()).toBe(false);
      expect(MockEventSource.instances).toHaveLength(countAtExhaust + 1);

      // onopen 触发重连回调并重置退避
      const opened = MockEventSource.instances[MockEventSource.instances.length - 1]!;
      opened.readyState = MockEventSource.OPEN;
      opened.onopen?.(new Event("open"));
      expect(openSpy).toHaveBeenLastCalledWith({ isReconnect: true });

      // 再次连续失败 5 次熔断 -> 任意成功 RPC 自动恢复建连
      for (let i = 0; i < 4; i += 1) {
        failLast();
        vi.advanceTimersByTime(10000);
      }
      failLast();
      expect(client.isEventStreamExhausted()).toBe(true);
      const countBeforeRpc = MockEventSource.instances.length;
      await client.call("host.status", {});
      expect(client.isEventStreamExhausted()).toBe(false);
      expect(MockEventSource.instances).toHaveLength(countBeforeRpc + 1);

      // 非活跃挂起关闭当前连接但保留监听，恢复时重建连接且可正常收到消息
      const beforeSuspend = MockEventSource.instances[MockEventSource.instances.length - 1]!;
      client.setEventStreamSuspended(true);
      expect(beforeSuspend.closed).toBe(true);
      expect(client.isEventStreamSuspended()).toBe(true);
      client.setEventStreamSuspended(false);
      expect(MockEventSource.instances).toHaveLength(countBeforeRpc + 2);
      const resumed = MockEventSource.instances[MockEventSource.instances.length - 1]!;
      resumed.onmessage?.(
        new MessageEvent("message", {
          data: JSON.stringify({ topic: "jobs.updated", payload: { activeCount: 1 } }),
        }),
      );
      expect(topicSpy).toHaveBeenCalledWith({ activeCount: 1 });

      // 显式 reconnectEventStream 立即重连并关闭旧实例
      const prev = MockEventSource.instances[MockEventSource.instances.length - 1]!;
      client.reconnectEventStream();
      expect(prev.closed).toBe(true);
      expect(MockEventSource.instances).toHaveLength(countBeforeRpc + 3);

      // close() 取消挂起定时器并解绑 online 监听不再重连
      failLast();
      const countAtClose = MockEventSource.instances.length;
      client.close();
      window.dispatchEvent(new Event("online"));
      vi.advanceTimersByTime(30000);
      expect(MockEventSource.instances).toHaveLength(countAtClose);

      unsubOpen();
      unsubTopic();
    } finally {
      globalThis.fetch = origFetch;
      warnSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("MoteThemeProvider 在 system 模式下尊重宿主显式传入的 resolvedDark 覆盖", () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: false,
        media: "(prefers-color-scheme: dark)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    try {
      const ThemeProbe: React.FC = () => {
        const theme = useMoteTheme();
        return (
          <div>
            <span data-testid="resolved-dark">{String(theme.resolvedDark)}</span>
            <button
              type="button"
              data-testid="force-dark"
              onClick={() => theme.applyAppearance({ themeMode: "system", resolvedDark: true })}
            />
            <button
              type="button"
              data-testid="clear-to-light"
              onClick={() => theme.applyAppearance({ themeMode: "light" })}
            />
          </div>
        );
      };

      render(
        <MoteThemeProvider>
          <ThemeProbe />
        </MoteThemeProvider>,
      );

      expect(screen.getByTestId("resolved-dark").textContent).toBe("false");
      fireEvent.click(screen.getByTestId("force-dark"));
      expect(screen.getByTestId("resolved-dark").textContent).toBe("true");
      expect(document.documentElement.dataset.theme).toBe("dark");
      fireEvent.click(screen.getByTestId("clear-to-light"));
      expect(screen.getByTestId("resolved-dark").textContent).toBe("false");
      expect(document.documentElement.dataset.theme).toBe("light");
    } finally {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("BackendClient.stageFile 不再二次 decodeURIComponent，包含 % 的文件名原样保留不抛 URIError", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        file: {
          token: "tok-pct",
          path: "C:\\tmp\\a1b2c3d4e5-100%完成%20报告.png",
          name: "100%完成%20报告.png",
          ext: "png",
          sizeBytes: 5,
          mimeType: "image/png",
          streamUrl: "/api/local-file/tok-pct",
          addedAt: 1,
        },
      }),
    })) as unknown as typeof fetch;

    try {
      const client = new BackendClient({
        baseUrl: "http://127.0.0.1:18280",
        sessionToken: "tok",
        nativeBackend: true,
      });
      const file = new File(["hello"], "100%完成%20报告.png", { type: "image/png" });
      const staged = await client.stageFile(file);
      expect(staged.name).toBe("100%完成%20报告.png");
      expect(staged.streamUrl).toBe("http://127.0.0.1:18280/api/local-file/tok-pct");
      client.close();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("BackendClient SSE 探测 401/403 立即止损上报 unauthorized，支持换令牌/RPC/手动重连恢复，CONNECTING 连续失败也会熔断", async () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const origFetch = globalThis.fetch;
    let probeStatus = 401;
    const fetchMock = vi.fn(async () => ({
      ok: probeStatus >= 200 && probeStatus < 300,
      status: probeStatus,
      json: async () =>
        probeStatus === 401 || probeStatus === 403
          ? { ok: false, error: { code: "UNAUTHORIZED", message: "bad token" } }
          : { ok: true, result: { ok: true } },
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      const client = new BackendClient({
        baseUrl: "http://127.0.0.1:18280",
        sessionToken: "bad-tok",
        nativeBackend: true,
      });
      const states: string[] = [];
      const unsubState = client.subscribeEventStreamState((s) => states.push(s));
      const unsubTopic = client.subscribe("jobs.updated", () => {});
      expect(MockEventSource.instances).toHaveLength(1);

      const first = MockEventSource.instances[0]!;
      first.readyState = MockEventSource.OPEN;
      first.onopen?.(new Event("open"));
      expect(client.getEventStreamState()).toBe("connected");

      // 1. 收到 CLOSED + onerror，异步探测 host.status 返回 401 -> 停止退避并上报 unauthorized
      first.readyState = MockEventSource.CLOSED;
      first.onerror?.(new Event("error"));
      await vi.runAllTicks();
      await Promise.resolve();
      await Promise.resolve();
      expect(client.isEventStreamUnauthorized()).toBe(true);
      expect(client.getEventStreamState()).toBe("unauthorized");

      const countAtUnauth = MockEventSource.instances.length;
      window.dispatchEvent(new Event("online"));
      vi.advanceTimersByTime(60000);
      expect(MockEventSource.instances).toHaveLength(countAtUnauth);

      // 2. 换新令牌 + 探测恢复 200 -> 解除 unauthorized 并重建 SSE，onopen 恢复 connected
      probeStatus = 200;
      client.setSessionToken("good-tok");
      expect(client.isEventStreamUnauthorized()).toBe(false);
      expect(MockEventSource.instances).toHaveLength(countAtUnauth + 1);
      const second = MockEventSource.instances[MockEventSource.instances.length - 1]!;
      second.readyState = MockEventSource.OPEN;
      second.onopen?.(new Event("open"));
      expect(client.getEventStreamState()).toBe("connected");

      // 3. CONNECTING 状态连续 5 次 onerror -> 关闭卡死的 EventSource 并进入 exhausted
      for (let i = 0; i < 5; i += 1) {
        second.readyState = MockEventSource.CONNECTING;
        second.onerror?.(new Event("error"));
      }
      expect(second.closed).toBe(true);
      expect(client.isEventStreamExhausted()).toBe(true);
      expect(client.getEventStreamState()).toBe("exhausted");

      // 4. 手动 reconnectEventStream 可恢复重连
      expect(client.reconnectEventStream()).toBe(true);
      expect(client.isEventStreamExhausted()).toBe(false);
      const third = MockEventSource.instances[MockEventSource.instances.length - 1]!;
      third.readyState = MockEventSource.OPEN;
      third.onopen?.(new Event("open"));
      expect(client.getEventStreamState()).toBe("connected");

      // 5. 403 同样触发 unauthorized，之后一次成功 RPC 可自动解除并恢复 connected
      probeStatus = 403;
      third.readyState = MockEventSource.CONNECTING;
      third.onerror?.(new Event("error"));
      await Promise.resolve();
      await Promise.resolve();
      expect(third.closed).toBe(true);
      expect(client.isEventStreamUnauthorized()).toBe(true);
      expect(client.getEventStreamState()).toBe("unauthorized");

      probeStatus = 200;
      await client.call("host.status", {});
      expect(client.isEventStreamUnauthorized()).toBe(false);
      const fourth = MockEventSource.instances[MockEventSource.instances.length - 1]!;
      fourth.readyState = MockEventSource.OPEN;
      fourth.onopen?.(new Event("open"));
      expect(client.getEventStreamState()).toBe("connected");

      expect(states).toContain("unauthorized");
      expect(states).toContain("exhausted");
      expect(states).toContain("reconnecting");
      expect(states).toContain("connected");

      unsubState();
      unsubTopic();
      client.close();
    } finally {
      globalThis.fetch = origFetch;
      warnSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("R1-REWORK-P2-02: 401 探活与第 5 次 CONNECTING 失败不产生多余 reconnecting 抖动；退订清空与停用原生后端重置陈旧锁", async () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const origFetch = globalThis.fetch;
    let probeStatus = 401;
    globalThis.fetch = vi.fn(async () => ({
      ok: probeStatus >= 200 && probeStatus < 300,
      status: probeStatus,
      json: async () =>
        probeStatus === 401
          ? { ok: false, error: { code: "UNAUTHORIZED" } }
          : { ok: true, result: { ok: true } },
    })) as unknown as typeof fetch;

    try {
      const client = new BackendClient({
        baseUrl: "http://127.0.0.1:18280",
        sessionToken: "tok",
        nativeBackend: true,
      });
      const states: string[] = [];
      const unsubState = client.subscribeEventStreamState((s) => states.push(s));

      // 1. connected -> CLOSED (401) -> 直接转 unauthorized，中间不得抖动出 reconnecting
      const unsub1 = client.subscribe("jobs.updated", () => {});
      const es1 = MockEventSource.instances[0]!;
      es1.readyState = MockEventSource.OPEN;
      es1.onopen?.(new Event("open"));
      states.length = 0;

      es1.readyState = MockEventSource.CLOSED;
      es1.onerror?.(new Event("error"));
      await vi.runAllTicks();
      await Promise.resolve();
      await Promise.resolve();
      expect(states).toEqual(["unauthorized"]);

      // 2. 退订清空所有订阅 -> 重置陈旧 unauthorized 锁；重新订阅可立即建新连接
      probeStatus = 200;
      unsub1();
      expect(client.isEventStreamUnauthorized()).toBe(false);
      expect(client.getEventStreamState()).toBe("reconnecting");

      const beforeResub = MockEventSource.instances.length;
      const unsub2 = client.subscribe("jobs.updated", () => {});
      expect(MockEventSource.instances).toHaveLength(beforeResub + 1);
      const es2 = MockEventSource.instances[MockEventSource.instances.length - 1]!;
      es2.readyState = MockEventSource.OPEN;
      es2.onopen?.(new Event("open"));
      expect(client.getEventStreamState()).toBe("connected");

      // 3. 连续 5 次 CONNECTING 失败（先模拟第 5 次直达边界）-> 直接进入 exhausted，无多余 reconnecting
      for (let i = 0; i < 4; i += 1) {
        es2.readyState = MockEventSource.CONNECTING;
        es2.onerror?.(new Event("error"));
      }
      await Promise.resolve();
      await Promise.resolve();
      states.length = 0;
      es2.readyState = MockEventSource.CONNECTING;
      es2.onerror?.(new Event("error"));
      expect(states).toEqual(["exhausted"]);
      expect(client.isEventStreamExhausted()).toBe(true);

      // 4. setNativeBackendAvailable(false -> true) 重置陈旧 exhausted 并重连
      client.setNativeBackendAvailable(false);
      expect(client.isEventStreamExhausted()).toBe(false);
      expect(client.getEventStreamState()).toBe("reconnecting");
      const beforeReenable = MockEventSource.instances.length;
      client.setNativeBackendAvailable(true);
      expect(MockEventSource.instances).toHaveLength(beforeReenable + 1);

      unsub2();
      unsubState();
      client.close();
    } finally {
      globalThis.fetch = origFetch;
      warnSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("R1-FINAL-P2-A: close()/最后退订/setNativeBackendAvailable(false) 静默复位内部状态，不广播虚假 reconnecting", () => {
    const client = new BackendClient({
      baseUrl: "http://127.0.0.1:18280",
      sessionToken: "tok",
      nativeBackend: true,
    });
    const states: string[] = [];
    client.subscribeEventStreamState((s) => states.push(s));

    // 1. connected -> 最后退订清空订阅：静默复位，不广播 reconnecting
    const unsub1 = client.subscribe("jobs.updated", () => {});
    const es1 = MockEventSource.instances[0]!;
    es1.readyState = MockEventSource.OPEN;
    es1.onopen?.(new Event("open"));
    states.length = 0;
    unsub1();
    expect(states).toEqual([]);
    expect(client.getEventStreamState()).toBe("reconnecting");

    // 2. connected -> setNativeBackendAvailable(false)：静默复位，不广播 reconnecting
    const unsub2 = client.subscribe("jobs.updated", () => {});
    const es2 = MockEventSource.instances[1]!;
    es2.readyState = MockEventSource.OPEN;
    es2.onopen?.(new Event("open"));
    states.length = 0;
    client.setNativeBackendAvailable(false);
    expect(states).toEqual([]);
    expect(client.getEventStreamState()).toBe("reconnecting");

    // 3. connected -> close()：静默复位，不广播 reconnecting
    client.setNativeBackendAvailable(true);
    const es3 = MockEventSource.instances[2]!;
    es3.readyState = MockEventSource.OPEN;
    es3.onopen?.(new Event("open"));
    states.length = 0;
    client.close();
    expect(states).toEqual([]);
    expect(client.getEventStreamState()).toBe("reconnecting");

    unsub2();
  });

  it("R1-FINAL-P2-B: probeEventStreamAuth() 4s 超时 abort 后正常转入 reconnecting，不卡死在 connected", async () => {
    vi.useFakeTimers();
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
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
      const client = new BackendClient({
        baseUrl: "http://127.0.0.1:18280",
        sessionToken: "tok",
        nativeBackend: true,
      });
      const states: string[] = [];
      client.subscribeEventStreamState((s) => states.push(s));
      const unsub = client.subscribe("jobs.updated", () => {});
      const es = MockEventSource.instances[0]!;
      es.readyState = MockEventSource.OPEN;
      es.onopen?.(new Event("open"));
      states.length = 0;

      // CONNECTING 触发探活（fetch 挂起直到 4000ms 超时触发 abort）
      es.readyState = MockEventSource.CONNECTING;
      es.onerror?.(new Event("error"));
      expect(client.getEventStreamState()).toBe("connected");

      await vi.advanceTimersByTimeAsync(4000);
      expect(client.getEventStreamState()).toBe("reconnecting");
      expect(states).toEqual(["reconnecting"]);

      unsub();
      client.close();
    } finally {
      globalThis.fetch = origFetch;
      vi.useRealTimers();
    }
  });

  it("R2-P0-03: WorkshopBridgeProvider 同毫秒连续 navigate-subtab 生成严格不同的 relay ID", async () => {
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1700000000000);
    const seenIds: string[] = [];
    const Probe: React.FC = () => {
      const bridge = useWorkshopBridge();
      const id = bridge?.pendingRelay?.id ?? "";
      if (id && seenIds[seenIds.length - 1] !== id) {
        seenIds.push(id);
      }
      return (
        <div>
          <span data-testid="relay-id">{id}</span>
          <span data-testid="relay-tab">{bridge?.pendingRelay?.subTab ?? ""}</span>
        </div>
      );
    };

    try {
      render(
        <WorkshopBridgeProvider workshopId="vision" embedded channel="ch-seq">
          <Probe />
        </WorkshopBridgeProvider>,
      );

      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "http://127.0.0.1:18280",
            source: window.parent,
            data: { type: "boundless:navigate-subtab", channel: "ch-seq", subTab: "compress" },
          }),
        );
      });
      const id1 = screen.getByTestId("relay-id").textContent!;
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            origin: "http://127.0.0.1:18280",
            source: window.parent,
            data: { type: "boundless:navigate-subtab", channel: "ch-seq", subTab: "upscale" },
          }),
        );
      });
      const id2 = screen.getByTestId("relay-id").textContent!;
      expect(id1).not.toBe("");
      expect(id2).not.toBe("");
      expect(id2).not.toBe(id1);
      expect(screen.getByTestId("relay-tab").textContent).toBe("upscale");
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("R6-P1-01: MoteThemeProvider 仅在非首挂载 resolvedDark 变化时置位 data-theme-switching 并在双 rAF/卸载后清除", () => {
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    let rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
    let nextId = 1;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = nextId++;
      rafQueue.push({ id, cb });
      return id;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = ((id: number) => {
      rafQueue = rafQueue.filter((item) => item.id !== id);
    }) as typeof cancelAnimationFrame;
    const flushRaf = () => {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) item.cb(0);
    };

    try {
      delete document.documentElement.dataset.themeSwitching;
      const Probe: React.FC = () => {
        const theme = useMoteTheme();
        return (
          <>
            <button
              type="button"
              data-testid="accent-btn"
              onClick={() => theme.applyAppearance({ accentColor: "#0D9488", fontSize: 16, uiScale: 110 })}
            />
            <button
              type="button"
              data-testid="dark-btn"
              onClick={() => theme.applyAppearance({ themeMode: "dark" })}
            />
            <button
              type="button"
              data-testid="light-btn"
              onClick={() => theme.applyAppearance({ themeMode: "light" })}
            />
          </>
        );
      };
      const view = render(
        <MoteThemeProvider initialThemeMode="light">
          <Probe />
        </MoteThemeProvider>,
      );

      // 首挂载不置位
      expect(document.documentElement.dataset.themeSwitching).toBeUndefined();

      // 仅修改强调色/字号/缩放不触发 data-theme-switching
      fireEvent.click(screen.getByTestId("accent-btn"));
      expect(document.documentElement.dataset.themeSwitching).toBeUndefined();

      // 真正切换 light -> dark 置位，双 rAF 后清除
      fireEvent.click(screen.getByTestId("dark-btn"));
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(document.documentElement.dataset.themeSwitching).toBe("true");
      flushRaf();
      expect(document.documentElement.dataset.themeSwitching).toBe("true");
      flushRaf();
      expect(document.documentElement.dataset.themeSwitching).toBeUndefined();

      // 切换途中卸载立即清理，绝不残留
      fireEvent.click(screen.getByTestId("light-btn"));
      expect(document.documentElement.dataset.themeSwitching).toBe("true");
      view.unmount();
      expect(document.documentElement.dataset.themeSwitching).toBeUndefined();
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
      delete document.documentElement.dataset.themeSwitching;
    }
  });
});
