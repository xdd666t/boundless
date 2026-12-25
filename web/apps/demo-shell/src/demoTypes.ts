export type DemoToastTone = "info" | "success" | "warning" | "error";

export interface DemoToastItem {
  readonly id: string;
  readonly message: string;
  readonly tone: DemoToastTone;
}

export type DemoUpdatePhase =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "verifying"
  | "applying"
  | "error";

export interface DemoUpdateStatus {
  readonly phase: DemoUpdatePhase;
  readonly hasUpdate: boolean;
  readonly currentVersion: string;
  readonly latestVersion?: string;
  readonly releaseNotes?: string;
  readonly releaseUrl?: string;
  readonly publishedAt?: string;
  readonly assetSizeBytes?: number;
  readonly downloadedBytes?: number;
  readonly totalBytes?: number;
  readonly progressPercent?: number;
  readonly message?: string;
  readonly updateSource?: "github" | "local-rebuild";
}

export type DemoConnectionMode = "local-daemon" | "web-dev" | "remote-url";

export const DEFAULT_LOCAL_ENDPOINT = "http://127.0.0.1:18280";
export const DEFAULT_WEB_DEV_ENDPOINT = "http://127.0.0.1:5190";
export const BOUNDLESS_GITHUB_RELEASES_API =
  "https://api.github.com/repos/xdd666t/boundless/releases/latest";

export function formatConnectionError(raw: string, target: string): string {
  if (/请输入以 http|invalid url/i.test(raw)) {
    return "请输入以 http:// 或 https:// 开头的服务地址";
  }
  if (/未返回有效的无界扩展清单|unexpected token|syntaxerror|not valid json|invalid json/i.test(raw)) {
    return "该地址未返回有效的无界扩展清单";
  }
  if (/failed to fetch|networkerror|load failed/i.test(raw)) {
    return `无法连接 ${target}，请确认本地引擎已启动`;
  }
  if (/aborted|timeout/i.test(raw)) {
    return `连接 ${target} 超时，请稍后重试`;
  }
  return raw;
}

export function inferConnectionMode(endpoint: string | null, nativeBackend: boolean): DemoConnectionMode {
  if (!endpoint) return "remote-url";
  const lower = endpoint.toLowerCase();
  if (lower.includes(":18280") || nativeBackend) return "local-daemon";
  if (lower.includes(":5190")) return "web-dev";
  return "remote-url";
}

export function modeShortLabel(mode: DemoConnectionMode, nativeBackend: boolean): string {
  if (mode === "local-daemon") return nativeBackend ? "本地引擎" : "本地";
  if (mode === "web-dev") return "纯 Web 开发态";
  return nativeBackend ? "远程引擎" : "纯 Web";
}

export function formatProgressMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDateLabel(raw?: string): string {
  if (!raw) return "";
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
}

export function buildCompactActionProgress(
  update?: DemoUpdateStatus | null,
  fallback = "处理中...",
): string {
  if (!update) return fallback;
  switch (update.phase) {
    case "downloading":
      return update.progressPercent && update.progressPercent > 0
        ? `${update.progressPercent}%`
        : "下载中...";
    case "verifying":
      return "校验中...";
    case "applying":
      return "切换中...";
    default:
      return fallback;
  }
}

export function buildLiveUpgradeLabel(update?: DemoUpdateStatus | null): string {
  if (!update) return "";
  switch (update.phase) {
    case "downloading":
      if (update.totalBytes && update.totalBytes > 0) {
        return `下载中 ${update.progressPercent ?? 0}% (${formatProgressMB(update.downloadedBytes ?? 0)} / ${formatProgressMB(update.totalBytes)})`;
      }
      if (update.downloadedBytes && update.downloadedBytes > 0) {
        return `下载中 ${formatProgressMB(update.downloadedBytes)}...`;
      }
      return "正在下载无界扩展包...";
    case "verifying":
      return "正在校验新版本运行态...";
    case "applying":
      return "正在热切换无界版本...";
    default:
      return "";
  }
}

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, "")
      .split("-")[0]
      .split(".")
      .map((n) => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

interface GitHubReleaseAsset {
  readonly name?: string;
  readonly size?: number;
}

interface GitHubReleasePayload {
  readonly tag_name?: string;
  readonly body?: string;
  readonly html_url?: string;
  readonly published_at?: string;
  readonly assets?: readonly GitHubReleaseAsset[];
}

export async function fetchLatestBoundlessRelease(
  currentVersion: string,
  skippedVersion: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DemoUpdateStatus> {
  const resp = await fetchImpl(BOUNDLESS_GITHUB_RELEASES_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!resp.ok) {
    throw new Error(`GitHub Release 检查失败 (HTTP ${resp.status})`);
  }
  const data = (await resp.json()) as GitHubReleasePayload;
  const latestVersion = (data.tag_name ?? "").trim().replace(/^v/i, "");
  if (!latestVersion) {
    return {
      phase: "idle",
      hasUpdate: false,
      currentVersion,
      message: `无界扩展已是最新版本 (v${currentVersion})`,
    };
  }
  const isNewer = compareSemver(latestVersion, currentVersion) > 0;
  const isSkipped = Boolean(skippedVersion) && compareSemver(latestVersion, skippedVersion) === 0;
  const zipAsset = data.assets?.find((a) => a.name?.toLowerCase().endsWith(".zip"));

  return {
    phase: isNewer && !isSkipped ? "available" : "idle",
    hasUpdate: isNewer && !isSkipped,
    currentVersion,
    latestVersion,
    releaseNotes: data.body?.trim() || undefined,
    releaseUrl: data.html_url || undefined,
    publishedAt: data.published_at || undefined,
    assetSizeBytes: zipAsset?.size,
    updateSource: "github",
    message: isNewer
      ? isSkipped
        ? `已跳过无界 v${latestVersion}`
        : `发现新版本 v${latestVersion}`
      : `无界扩展已是最新版本 (v${currentVersion})`,
  };
}

export function readStoredJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeStoredJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 隐私模式或存储受限时静默忽略
  }
}
