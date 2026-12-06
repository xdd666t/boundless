import { Terminal } from "lucide-react";
import { classifyFileExt, type SmartSniffRule } from "@boundless/workshop-sdk";
import type {
  DropActionSuggestion,
  FeatureManifest,
  FileTrayTargetSuggestion,
} from "@boundless/workshop-sdk";
import { SysGeekPage } from "./SysGeekPage";

export const SYSGEEK_ROUTE_ID = "sysgeek";

const sysgeekSniffRules: readonly SmartSniffRule[] = [
  {
    id: "sniff-jwt",
    match: (text) => {
      if (!/^[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*$/.test(text)) return null;
      try {
        const seg = text.split(".")[1]!;
        const padded = seg.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((seg.length + 3) % 4);
        const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
        const payload = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
        const expStr = typeof payload.exp === "number" ? ` · 过期 ${new Date(payload.exp * 1000).toLocaleString()}` : "";
        const summary = JSON.stringify(payload);
        return {
          id: "sniff-jwt",
          kind: "jwt",
          label: "JWT 令牌",
          confidence: 99,
          preview: `${summary.slice(0, 88)}${summary.length > 88 ? "…" : ""}${expStr}`,
          copyValue: JSON.stringify(payload, null, 2),
          targetRoute: SYSGEEK_ROUTE_ID,
          targetSubTab: "devtools:jwt",
        };
      } catch {
        return null;
      }
    },
  },
  {
    id: "sniff-json",
    match: (text) => {
      if (!((text.startsWith("{") && text.endsWith("}")) || (text.startsWith("[") && text.endsWith("]")))) {
        return null;
      }
      try {
        const parsed = JSON.parse(text);
        const keys = Array.isArray(parsed)
          ? `数组 (${parsed.length} 项)`
          : `对象 (${Object.keys(parsed as object).length} 字段)`;
        return {
          id: "sniff-json",
          kind: "json",
          label: "JSON 数据",
          confidence: 96,
          preview: `合法 ${keys}，可直达 JSON 工作台美化/查 JSONPath/生成类型`,
          copyValue: JSON.stringify(parsed, null, 2),
          targetRoute: SYSGEEK_ROUTE_ID,
          targetSubTab: "devtools:json",
        };
      } catch {
        if (text.includes(":") && text.length < 200_000) {
          return {
            id: "sniff-json-broken",
            kind: "json",
            label: "疑似残缺 JSON",
            confidence: 78,
            preview: "检测到类 JSON 结构但含语法瑕疵，可直送 jsonrepair 自动修复",
            targetRoute: SYSGEEK_ROUTE_ID,
            targetSubTab: "devtools:json",
          };
        }
        return null;
      }
    },
  },
  {
    id: "sniff-timestamp",
    match: (text) => {
      if (!(/^\d{10}$/.test(text) || /^\d{13}$/.test(text))) return null;
      const ms = text.length === 10 ? Number(text) * 1000 : Number(text);
      const dt = new Date(ms);
      if (dt.getFullYear() < 1990 || dt.getFullYear() > 2100) return null;
      const iso = dt.toLocaleString("zh-CN", { hour12: false });
      return {
        id: "sniff-timestamp",
        kind: "timestamp",
        label: text.length === 10 ? "Unix 秒级时间戳" : "Unix 毫秒时间戳",
        confidence: 94,
        preview: `${iso} (${dt.toISOString()})`,
        copyValue: iso,
        targetRoute: SYSGEEK_ROUTE_ID,
        targetSubTab: "devtools:cron",
      };
    },
  },
  {
    id: "sniff-cron",
    match: (text) => {
      if (!(/^([*\d/,LW?-]+\s+){4,5}[*\d/,LW?-]+$/.test(text) && !text.includes("://"))) return null;
      return {
        id: "sniff-cron",
        kind: "cron",
        label: "Cron 定时表达式",
        confidence: 88,
        preview: `表达式「${text}」，可解析中文语义与未来 10 次触发时间`,
        targetRoute: SYSGEEK_ROUTE_ID,
        targetSubTab: "devtools:cron",
      };
    },
  },
  {
    id: "sniff-color",
    match: (text) => {
      if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(text)) return null;
      return {
        id: "sniff-color",
        kind: "color",
        label: "HEX 色彩代码",
        confidence: 95,
        preview: `色值 ${text.toUpperCase()}`,
        copyValue: text.toUpperCase(),
        targetRoute: SYSGEEK_ROUTE_ID,
        targetSubTab: "devtools:crypto",
      };
    },
  },
  {
    id: "sniff-path-sysgeek",
    match: (text) => {
      if (!/^[a-zA-Z]:\\[^\n<>|"?*]+$/.test(text)) return null;
      const kind = classifyFileExt(text);
      if (kind === "image" || kind === "pdf" || kind === "office" || kind === "video" || kind === "audio") {
        return null;
      }
      return {
        id: "sniff-path",
        kind: "path",
        label: "本机文件路径",
        confidence: 92,
        preview: "已识别为本机文件路径",
        targetRoute: SYSGEEK_ROUTE_ID,
      };
    },
  },
  {
    id: "sniff-base64",
    fallbackOnly: true,
    match: (text) => {
      if (!(text.length >= 16 && text.length <= 4096 && text.length % 4 === 0 && /^[A-Za-z0-9+/]+=*$/.test(text))) {
        return null;
      }
      try {
        const bin = atob(text);
        const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        if (!/^[\x20-\x7E\r\n\t\u4e00-\u9fff]+$/.test(decoded)) return null;
        return {
          id: "sniff-base64",
          kind: "base64",
          label: "Base64 编码文本",
          confidence: 86,
          preview: decoded.slice(0, 96),
          copyValue: decoded,
          targetRoute: SYSGEEK_ROUTE_ID,
          targetSubTab: "devtools:pipeline",
        };
      } catch {
        return null;
      }
    },
  },
];

export const sysgeekFeatureManifest: FeatureManifest = {
  id: SYSGEEK_ROUTE_ID,
  order: 50,
  defaultPinned: true,
  route: {
    id: SYSGEEK_ROUTE_ID,
    label: "极客开发台",
    shortLabel: "极客开发",
    description: "7-Zip 归档、Ripgrep 极速搜索、磁盘清理、age 加密、扫码快传与 CodeMirror 6 开发台",
    phaseStatus: "live",
    engineCategory: "system",
    keywords: ["archive", "ripgrep", "age", "rename", "dedup", "lan", "json", "jwt", "cron", "极客", "开发", "加密"],
    pinEligible: true,
    fixedSelectable: false,
    visibleInToolbox: true,
  },
  icon: Terminal,
  renderPage: () => <SysGeekPage />,
  matchDroppedFiles: (fileNames, counts) => {
    const out: DropActionSuggestion[] = [];
    if (counts.archive > 0) {
      out.push({
        id: "sys-archive",
        title: `7-Zip 本地安全浏览与解压 (${counts.archive} 个)`,
        subtitle: "树形结构预览、防路径穿越解压与 AES-256 加密打包",
        targetRoute: SYSGEEK_ROUTE_ID,
        subTab: "archive",
        engineId: "7zz",
        badge: "归档安全",
      });
    }
    if (fileNames.length > 0) {
      out.push({
        id: "sys-age-encrypt",
        title: `age 零信任流式加密 (${fileNames.length} 项)`,
        subtitle: "纯 Go 内置现代加密算法，绝不上传任何云端服务器",
        targetRoute: SYSGEEK_ROUTE_ID,
        subTab: "files:age",
        engineId: "age-builtin",
        badge: "零信任",
      });
    }
    return out;
  },
  matchFileTrayTargets: (_files, kinds) => {
    const out: FileTrayTargetSuggestion[] = [];
    if (kinds.has("archive")) {
      out.push({ route: SYSGEEK_ROUTE_ID, subTab: "archive", label: "7-Zip 浏览解压" });
    }
    out.push({ route: SYSGEEK_ROUTE_ID, subTab: "files:age", label: "age 加密" });
    return out;
  },
  smartSniffRules: sysgeekSniffRules,
};
