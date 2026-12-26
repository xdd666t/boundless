import { BOUNDLESS_PROTOCOL_VERSION, type BoundlessManifest } from "./protocol";

export interface DiscoverManifestOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

const INVALID_ENDPOINT_MSG = "请输入以 http:// 或 https:// 开头的服务地址";
const INVALID_MANIFEST_MSG = "该地址未返回有效的无界扩展清单";

export function normalizeBoundlessEndpoint(rawEndpoint: string): string {
  const clean = rawEndpoint.trim();
  if (!clean) {
    throw new Error("Boundless 服务地址不能为空");
  }
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error(INVALID_ENDPOINT_MSG);
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
    throw new Error(INVALID_ENDPOINT_MSG);
  }
  // 忽略查询串与哈希，折叠重复斜杠并剥除误粘贴的 manifest.json 尾路径
  const collapsedPath = parsed.pathname.replace(/\/+/g, "/").replace(/\/+$/, "");
  const strippedPath = collapsedPath.replace(/\/boundless\/manifest\.json$/i, "").replace(/\/+$/, "");
  return strippedPath ? `${parsed.origin}${strippedPath}` : parsed.origin;
}

const PROTOCOL_VERSION_RE = /^1\.\d+(\.\d+)?$/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

export function resolveWorkshopEntryUrl(endpoint: string, entryPath: string, channel: string): string {
  const base = normalizeBoundlessEndpoint(endpoint);
  const baseOrigin = new URL(base).origin;
  if (CONTROL_CHAR_RE.test(entryPath)) {
    throw new Error("工坊入口地址包含非法字符");
  }
  const trimmedEntry = entryPath.trim();
  if (!trimmedEntry) {
    throw new Error("工坊入口地址不能为空");
  }
  if (
    trimmedEntry.startsWith("//") ||
    trimmedEntry.startsWith("/\\") ||
    trimmedEntry.startsWith("\\/") ||
    trimmedEntry.startsWith("\\\\")
  ) {
    throw new Error("已拒绝跨源或畸形工坊入口地址，防止会话令牌泄漏");
  }
  const urlInput = trimmedEntry.startsWith("/") ? `${base}${trimmedEntry}` : trimmedEntry;
  let url: URL;
  try {
    url = new URL(urlInput, `${base}/`);
  } catch {
    throw new Error("工坊入口地址格式无效");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`已拒绝不安全的工坊入口协议：${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new Error("已拒绝包含认证信息的工坊入口地址");
  }
  if (url.origin !== baseOrigin) {
    throw new Error("已拒绝跨源工坊入口地址，防止会话令牌泄漏");
  }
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
    const contentType = resp.headers?.get?.("content-type") ?? "";
    if (contentType && !/json/i.test(contentType)) {
      throw new Error(INVALID_MANIFEST_MSG);
    }
    let parsed: Partial<BoundlessManifest> | null;
    try {
      parsed = (await resp.json()) as Partial<BoundlessManifest> | null;
    } catch (err) {
      if (
        err instanceof SyntaxError ||
        (err instanceof Error && /unexpected token|syntaxerror|json/i.test(err.message))
      ) {
        throw new Error(INVALID_MANIFEST_MSG);
      }
      throw err;
    }
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.workshops)) {
      throw new Error("Boundless 清单格式无效：缺少 workshops 节点数组");
    }
    if (parsed.protocolVersion !== undefined) {
      if (
        typeof parsed.protocolVersion !== "string" ||
        !PROTOCOL_VERSION_RE.test(parsed.protocolVersion)
      ) {
        throw new Error(
          `不兼容的 Boundless 协议版本 ${String(parsed.protocolVersion)}（当前宿主支持 ${BOUNDLESS_PROTOCOL_VERSION}）`,
        );
      }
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
