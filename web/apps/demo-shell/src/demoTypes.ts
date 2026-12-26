export type DemoToastTone = "info" | "success" | "warning" | "error";

export interface DemoToastAction {
  readonly label: string;
  readonly onClick: () => void;
  readonly testId?: string;
}

export interface DemoToastItem {
  readonly id: string;
  readonly message: string;
  readonly tone: DemoToastTone;
  readonly action?: DemoToastAction;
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

export function isAuthConnectionError(raw: string): boolean {
  return /(?:访问令牌无效或缺失|令牌|unauthorized|forbidden|http\s*40[13]|\b40[13]\b)/i.test(raw);
}

export function formatConnectionError(raw: string, target: string): string {
  if (/访问令牌无效或缺失|unauthorized|http\s*401|http\s*403/i.test(raw)) {
    return "访问令牌无效或缺失，请核对后重试";
  }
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

interface RGBTuple {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function parseHexColor(hex: string): RGBTuple | null {
  const clean = hex.trim().replace(/^#/, "");
  const expanded =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean;
  if (!/^[0-9a-f]{6}$/i.test(expanded)) return null;
  return {
    r: Number.parseInt(expanded.slice(0, 2), 16),
    g: Number.parseInt(expanded.slice(2, 4), 16),
    b: Number.parseInt(expanded.slice(4, 6), 16),
  };
}

function toHexColor({ r, g, b }: RGBTuple): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${clampByte(r).toString(16).padStart(2, "0")}${clampByte(g).toString(16).padStart(2, "0")}${clampByte(b).toString(16).padStart(2, "0")}`;
}

function relativeLuminance({ r, g, b }: RGBTuple): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/**
 * 计算两个 #RRGGBB / #RGB 颜色之间的 WCAG 2.1 对比度。
 */
export function getContrastRatio(hexA: string, hexB: string): number {
  const a = parseHexColor(hexA);
  const b = parseHexColor(hexB);
  if (!a || !b) return 1;
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

const WHITE_HEX = "#ffffff";
const SLATE_INK_HEX = "#0f172a";
const MIN_AA_CONTRAST = 4.5;

/**
 * 为实心强调色按钮生成满足 WCAG AA (>= 4.5:1) 的背景与前景组合：
 * 优先保持色相并小幅压暗以搭配清晰白字；若原色本身较浅且深字对比度更优则仍可回退或压暗。
 */
export function computeAccentSolidTokens(accentHex: string): {
  readonly bg: string;
  readonly fg: string;
  readonly contrast: number;
} {
  const parsed = parseHexColor(accentHex);
  if (!parsed) {
    return { bg: "#2563eb", fg: WHITE_HEX, contrast: getContrastRatio("#2563eb", WHITE_HEX) };
  }
  const whiteContrast = getContrastRatio(accentHex, WHITE_HEX);
  if (whiteContrast >= MIN_AA_CONTRAST) {
    return { bg: toHexColor(parsed), fg: WHITE_HEX, contrast: whiteContrast };
  }

  // 逐级混入极少深冷灰压暗背景，保持预设色相辨识度并确保白字 >= 4.5:1
  for (let step = 1; step <= 20; step += 1) {
    const t = step * 0.03;
    const darkened: RGBTuple = {
      r: parsed.r * (1 - t) + 15 * t,
      g: parsed.g * (1 - t) + 23 * t,
      b: parsed.b * (1 - t) + 42 * t,
    };
    const hex = toHexColor(darkened);
    const ratio = getContrastRatio(hex, WHITE_HEX);
    if (ratio >= MIN_AA_CONTRAST) {
      return { bg: hex, fg: WHITE_HEX, contrast: ratio };
    }
  }

  const inkContrast = getContrastRatio(accentHex, SLATE_INK_HEX);
  return { bg: toHexColor(parsed), fg: SLATE_INK_HEX, contrast: inkContrast };
}
