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
});
