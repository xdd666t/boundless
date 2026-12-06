import { BOUNDLESS_PROTOCOL_VERSION, type BoundlessManifest } from "./protocol";

export interface DiscoverManifestOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

export function normalizeBoundlessEndpoint(rawEndpoint: string): string {
  const clean = rawEndpoint.trim().replace(/\/+$/, "");
  if (!clean) {
    throw new Error("Boundless 服务地址不能为空");
  }
  return clean;
}

export function resolveWorkshopEntryUrl(endpoint: string, entryPath: string, channel: string): string {
  const base = normalizeBoundlessEndpoint(endpoint);
  const url = new URL(entryPath.startsWith("/") ? `${base}${entryPath}` : entryPath, `${base}/`);
  url.searchParams.set("embedded", "1");
  url.searchParams.set("channel", channel);
  return url.toString();
}

/**
 * 从任意 Boundless 端点（本地 boundlessd 或纯静态 Web 部署）发现无界清单。
 */
export async function discoverBoundlessManifest(
  rawEndpoint: string,
  opts?: DiscoverManifestOptions,
): Promise<BoundlessManifest> {
  const endpoint = normalizeBoundlessEndpoint(rawEndpoint);
  const fetchFn = opts?.fetchImpl ?? fetch;
  const manifestUrl = `${endpoint}/boundless/manifest.json`;

  const controller = new AbortController();
  const timeoutMs = opts?.timeoutMs ?? 6000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  opts?.signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const resp = await fetchFn(manifestUrl, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`发现 Boundless 清单失败 (HTTP ${resp.status})`);
    }
    const parsed = (await resp.json()) as Partial<BoundlessManifest> | null;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.workshops)) {
      throw new Error("Boundless 清单格式无效：缺少 workshops 节点数组");
    }
    if (parsed.protocolVersion && !parsed.protocolVersion.startsWith("1.")) {
      throw new Error(
        `不兼容的 Boundless 协议版本 ${parsed.protocolVersion}（当前宿主支持 ${BOUNDLESS_PROTOCOL_VERSION}）`,
      );
    }
    return {
      protocolVersion: parsed.protocolVersion ?? BOUNDLESS_PROTOCOL_VERSION,
      moduleId: parsed.moduleId ?? "boundless",
      moduleName: parsed.moduleName ?? "无界工坊 (Boundless)",
      version: parsed.version ?? "0.1.0",
      capabilities: {
        nativeBackend: Boolean(parsed.capabilities?.nativeBackend),
        fileStream: Boolean(parsed.capabilities?.fileStream),
        engineHub: Boolean(parsed.capabilities?.engineHub),
      },
      runtimeEntryUrl: parsed.runtimeEntryUrl ?? "/",
      workshops: [...parsed.workshops].sort((a, b) => (a.order ?? 100) - (b.order ?? 100)),
    };
  } finally {
    clearTimeout(timer);
    opts?.signal?.removeEventListener("abort", onExternalAbort);
  }
}
