import type { BoundlessRelayedFile, BoundlessWorkshopManifest } from "./protocol";

export type BoundlessFileKind =
  | "image"
  | "pdf"
  | "office"
  | "video"
  | "audio"
  | "archive"
  | "text"
  | "other";

const IMG_EXTS = new Set(["png", "jpg", "jpeg", "webp", "avif", "heic", "jxl", "bmp", "tif", "tiff", "svg", "gif", "ico", "qoi"]);
const OFFICE_EXTS = new Set(["docx", "doc", "xlsx", "xls", "csv", "tsv", "pptx", "ppt", "md", "markdown", "epub", "html", "htm", "typ", "tex", "rtf"]);
const VIDEO_EXTS = new Set(["mp4", "mkv", "mov", "webm", "avi", "flv", "ts", "m4v", "wmv"]);
const AUDIO_EXTS = new Set(["mp3", "m4a", "wav", "flac", "ogg", "aac", "opus", "wma"]);
const ARCHIVE_EXTS = new Set(["zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "xz", "zst", "iso"]);
const TEXT_EXTS = new Set(["txt", "json", "yaml", "yml", "toml", "xml", "sql", "log", "ini", "env", "js", "ts", "tsx", "go", "py", "css"]);

export function classifyBoundlessFileExt(extOrName: string): BoundlessFileKind {
  const clean = extOrName.includes(".")
    ? extOrName.slice(extOrName.lastIndexOf(".") + 1).toLowerCase()
    : extOrName.toLowerCase().replace(/^\./, "");
  if (IMG_EXTS.has(clean)) return "image";
  if (clean === "pdf") return "pdf";
  if (OFFICE_EXTS.has(clean)) return "office";
  if (VIDEO_EXTS.has(clean)) return "video";
  if (AUDIO_EXTS.has(clean)) return "audio";
  if (ARCHIVE_EXTS.has(clean)) return "archive";
  if (TEXT_EXTS.has(clean)) return "text";
  return "other";
}

export interface BoundlessDropSuggestion {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly targetWorkshopId: string;
  readonly subTab?: string;
  readonly engineId?: string;
  readonly badge: string;
}

export interface BoundlessFileTrayTarget {
  readonly workshopId: string;
  readonly subTab?: string;
  readonly label: string;
}

export interface BoundlessSniffHit {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly confidence: number;
  readonly preview: string;
  readonly copyValue?: string;
  readonly targetWorkshopId: string;
  readonly targetSubTab?: string;
}

export function resolveDocAutoSubTab(fileNames: readonly string[]): string {
  const exts = fileNames.map((n) => (n.includes(".") ? n.slice(n.lastIndexOf(".") + 1).toLowerCase() : ""));
  if (exts.some((e) => ["docx", "doc", "md", "markdown", "html", "htm"].includes(e))) {
    return "word-studio";
  }
  if (exts.some((e) => ["xlsx", "xls", "csv", "tsv"].includes(e))) return "excel-studio";
  if (exts.some((e) => ["pptx", "ppt"].includes(e))) return "ppt-studio";
  if (exts.some((e) => e === "pdf")) return "pdf-pages";
  if (exts.some((e) => e === "txt")) return "word-studio";
  if (exts.some((e) => ["epub", "tex", "rtf", "typ"].includes(e))) return "doc-engine-convert";
  if (exts.some((e) => IMG_EXTS.has(e))) return "image-to-pdf";
  return "pdf-pages";
}

export function matchBoundlessDroppedFiles(
  workshops: readonly BoundlessWorkshopManifest[],
  fileNames: readonly string[],
  nativeBackend: boolean,
): BoundlessDropSuggestion[] {
  let image = 0;
  let doc = 0;
  let media = 0;
  let archive = 0;
  for (const name of fileNames) {
    const kind = classifyBoundlessFileExt(name);
    if (kind === "image") image += 1;
    else if (kind === "pdf" || kind === "office") doc += 1;
    else if (kind === "video" || kind === "audio") media += 1;
    else if (kind === "archive") archive += 1;
  }
  const counts: Record<string, number> = {
    image,
    doc,
    media,
    archive,
    any: fileNames.length,
  };

  const out: BoundlessDropSuggestion[] = [];
  for (const ws of workshops) {
    if (!ws.dropRules) continue;
    for (const rule of ws.dropRules) {
      if (rule.requiresNative && !nativeBackend) continue;
      let matchedCount = 0;
      for (const mk of rule.matchKinds) {
        matchedCount += counts[mk] ?? 0;
      }
      if (matchedCount <= 0) continue;
      const subTab = rule.subTab === "auto-doc" ? resolveDocAutoSubTab(fileNames) : rule.subTab;
      out.push({
        id: rule.id,
        title: rule.titleTemplate.replace("{count}", String(matchedCount)),
        subtitle: rule.subtitle,
        targetWorkshopId: ws.id,
        subTab,
        engineId: rule.engineId,
        badge: rule.badge,
      });
    }
  }
  return out;
}

export function matchBoundlessFileTrayTargets(
  workshops: readonly BoundlessWorkshopManifest[],
  files: readonly Pick<BoundlessRelayedFile, "name" | "ext">[],
  nativeBackend: boolean,
): BoundlessFileTrayTarget[] {
  const kinds = new Set<BoundlessFileKind>(files.map((f) => classifyBoundlessFileExt(f.ext || f.name)));
  const fileNames = files.map((f) => f.name);
  const out: BoundlessFileTrayTarget[] = [];

  for (const ws of workshops) {
    if (ws.requiresNativeBackend && !nativeBackend) continue;
    if (!ws.fileTrayRules) continue;
    for (const rule of ws.fileTrayRules) {
      const matched = rule.matchKinds.some((mk) => mk === "any" || kinds.has(mk as BoundlessFileKind));
      if (!matched) continue;
      out.push({
        workshopId: ws.id,
        subTab: rule.subTab === "auto-doc" ? resolveDocAutoSubTab(fileNames) : rule.subTab,
        label: rule.label,
      });
    }
  }
  return out;
}

export function sniffBoundlessSmartText(
  workshops: readonly BoundlessWorkshopManifest[],
  rawInput: string,
): BoundlessSniffHit[] {
  const text = rawInput.trim();
  if (!text) return [];

  const presets = new Map<string, string>();
  for (const ws of workshops) {
    for (const p of ws.smartSniffPresets ?? []) {
      presets.set(p, ws.id);
    }
  }

  const hits: BoundlessSniffHit[] = [];

  const mediaWs = presets.get("url-media");
  if (
    mediaWs &&
    /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be|bilibili\.com|b23\.tv|vimeo\.com|twitter\.com|x\.com|tiktok\.com|douyin\.com|twitch\.tv|soundcloud\.com)\//i.test(
      text,
    )
  ) {
    hits.push({
      id: "sniff-media-url",
      kind: "url_media",
      label: "流媒体视频链接",
      confidence: 98,
      preview: `可直送 yt-dlp 解析真实格式并离线下载：${text.slice(0, 72)}`,
      targetWorkshopId: mediaWs,
      targetSubTab: "ytdlp",
    });
  }

  const jwtWs = presets.get("jwt");
  if (jwtWs && /^[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*$/.test(text)) {
    try {
      const seg = text.split(".")[1]!;
      const padded = seg.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((seg.length + 3) % 4);
      const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
      const payload = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
      const summary = JSON.stringify(payload);
      hits.push({
        id: "sniff-jwt",
        kind: "jwt",
        label: "JWT 令牌",
        confidence: 99,
        preview: `${summary.slice(0, 88)}${summary.length > 88 ? "…" : ""}`,
        copyValue: JSON.stringify(payload, null, 2),
        targetWorkshopId: jwtWs,
        targetSubTab: "devtools:jwt",
      });
    } catch {
      // ignore invalid base64
    }
  }

  const jsonWs = presets.get("json");
  if (
    jsonWs &&
    ((text.startsWith("{") && text.endsWith("}")) || (text.startsWith("[") && text.endsWith("]")))
  ) {
    try {
      const parsed = JSON.parse(text);
      const keys = Array.isArray(parsed)
        ? `数组 (${parsed.length} 项)`
        : `对象 (${Object.keys(parsed as object).length} 字段)`;
      hits.push({
        id: "sniff-json",
        kind: "json",
        label: "JSON 数据",
        confidence: 96,
        preview: `合法 ${keys}，可直达 JSON 工作台美化/查 JSONPath`,
        copyValue: JSON.stringify(parsed, null, 2),
        targetWorkshopId: jsonWs,
        targetSubTab: "devtools:json",
      });
    } catch {
      // ignore
    }
  }

  const tsWs = presets.get("timestamp");
  if (tsWs && (/^\d{10}$/.test(text) || /^\d{13}$/.test(text))) {
    const ms = text.length === 10 ? Number(text) * 1000 : Number(text);
    const dt = new Date(ms);
    if (dt.getFullYear() >= 1990 && dt.getFullYear() <= 2100) {
      const iso = dt.toLocaleString("zh-CN", { hour12: false });
      hits.push({
        id: "sniff-timestamp",
        kind: "timestamp",
        label: text.length === 10 ? "Unix 秒级时间戳" : "Unix 毫秒时间戳",
        confidence: 94,
        preview: `${iso} (${dt.toISOString()})`,
        copyValue: iso,
        targetWorkshopId: tsWs,
        targetSubTab: "devtools:cron",
      });
    }
  }

  const cronWs = presets.get("cron");
  if (cronWs && /^([*\d/,LW?-]+\s+){4,5}[*\d/,LW?-]+$/.test(text) && !text.includes("://")) {
    hits.push({
      id: "sniff-cron",
      kind: "cron",
      label: "Cron 定时表达式",
      confidence: 88,
      preview: `表达式「${text}」，可解析中文语义与触发时间`,
      targetWorkshopId: cronWs,
      targetSubTab: "devtools:cron",
    });
  }

  const colorWs = presets.get("color");
  if (colorWs && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(text)) {
    const upper = text.toUpperCase();
    hits.push({
      id: "sniff-color",
      kind: "color",
      label: "HEX 色彩代码",
      confidence: 95,
      preview: `色值 ${upper}`,
      copyValue: upper,
      targetWorkshopId: colorWs,
      targetSubTab: "devtools:crypto",
    });
  }

  const isWinAbsPath = /^[a-zA-Z]:\\[^\n<>|"?*]+$/.test(text);
  const isPosixAbsPath =
    /^\/(?!\/)[^\n\r\0]+$/.test(text) &&
    !text.includes("://") &&
    /\/[^/\n\r\0]+\.[A-Za-z0-9]{1,10}$/.test(text);
  if (isWinAbsPath || isPosixAbsPath) {
    const kind = classifyBoundlessFileExt(text);
    const targetWs =
      isPosixAbsPath && kind === "other"
        ? undefined
        : kind === "image"
          ? presets.get("path-image")
          : kind === "pdf" || kind === "office"
            ? presets.get("path-doc")
            : kind === "video" || kind === "audio"
              ? presets.get("path-media")
              : presets.get("path-other");
    if (targetWs) {
      hits.push({
        id: `sniff-path-${targetWs}`,
        kind: "path",
        label: "本机文件路径",
        confidence: 92,
        preview: `已识别为本机文件路径`,
        targetWorkshopId: targetWs,
      });
    }
  }

  const base64Ws = presets.get("base64");
  if (
    hits.length === 0 &&
    base64Ws &&
    text.length >= 16 &&
    text.length <= 4096 &&
    text.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+=*$/.test(text)
  ) {
    try {
      const bin = atob(text);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (/^[\x20-\x7E\r\n\t\u4e00-\u9fff]+$/.test(decoded)) {
        hits.push({
          id: "sniff-base64",
          kind: "base64",
          label: "Base64 编码文本",
          confidence: 86,
          preview: decoded.slice(0, 96),
          copyValue: decoded,
          targetWorkshopId: base64Ws,
          targetSubTab: "devtools:pipeline",
        });
      }
    } catch {
      // ignore non-UTF8 or invalid base64
    }
  }

  return hits.sort((a, b) => b.confidence - a.confidence);
}
