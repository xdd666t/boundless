import React, { useState } from "react";
import { ArrowLeftRight, Copy, Database, Repeat } from "lucide-react";
import YAML from "yaml";
import * as TOML from "smol-toml";
import { XMLBuilder, XMLParser, XMLValidator } from "fast-xml-parser";
import Papa from "papaparse";
import { format as formatSql } from "sql-formatter";
import { useAppEnvironment, useTraceState } from "@boundless/workshop-sdk";
import { SysGeekTraceKeys } from "../generated/traceKeys";
import {
  MoteButton,
  MoteSegmentedTabs,
  MoteSelect,
  showMoteToast,
} from "@boundless/workshop-sdk";
import { CodeMirrorEditor, type CodeLang } from "./CodeMirrorEditor";

export type DataFmt = "json" | "yaml" | "toml" | "xml" | "csv";

const SAMPLE_BY_FMT: Record<DataFmt, string> = {
  json: `{\n  "app": "boundless",\n  "port": 19090,\n  "features": ["vision", "pdf", "media", "sysgeek"]\n}`,
  yaml: `app: boundless\nport: 19090\nfeatures:\n  - vision\n  - pdf\n  - media\n  - sysgeek\n`,
  toml: `app = "boundless"\nport = 19090\nfeatures = ["vision", "pdf", "media", "sysgeek"]\n`,
  xml: `<config>\n  <app>boundless</app>\n  <port>19090</port>\n</config>\n`,
  csv: `id,name,ready\n1,ffmpeg,true\n2,ripgrep,true\n`,
};

function stripNullsForToml(val: unknown): unknown {
  if (Array.isArray(val)) {
    return val.filter((v) => v !== null && v !== undefined).map(stripNullsForToml);
  }
  if (val && typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== null && v !== undefined) {
        out[k] = stripNullsForToml(v);
      }
    }
    return out;
  }
  return val;
}

function flattenCsvRow(item: unknown): Record<string, unknown> {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return { value: item === null || item === undefined ? "" : String(item) };
  }
  const row: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
    if (v === null || v === undefined) row[k] = "";
    else if (typeof v === "object") row[k] = JSON.stringify(v);
    else row[k] = v;
  }
  return row;
}

export function parseData(raw: string, fmt: DataFmt): unknown {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("输入内容为空，请输入待转换的数据");
  }
  switch (fmt) {
    case "json":
      return JSON.parse(raw);
    case "yaml":
      return YAML.parse(raw);
    case "toml":
      return TOML.parse(raw);
    case "xml": {
      const check = XMLValidator.validate(raw);
      if (check !== true) {
        throw new Error(`XML 语法错误 (第 ${check.err.line} 行): ${check.err.msg}`);
      }
      const parser = new XMLParser({ ignoreAttributes: false });
      return parser.parse(raw);
    }
    case "csv": {
      const parsed = Papa.parse(raw, { header: true, skipEmptyLines: true });
      if (parsed.errors.length > 0 && parsed.data.length === 0) {
        throw new Error(`CSV 解析错误: ${parsed.errors[0]?.message ?? "语法无效"}`);
      }
      return parsed.data;
    }
  }
}

export function stringifyData(val: unknown, fmt: DataFmt): string {
  switch (fmt) {
    case "json":
      return JSON.stringify(val, null, 2);
    case "yaml":
      return YAML.stringify(val);
    case "toml": {
      const cleaned = stripNullsForToml(val);
      const root =
        typeof cleaned === "object" && cleaned !== null && !Array.isArray(cleaned)
          ? (cleaned as Record<string, unknown>)
          : { items: cleaned };
      return TOML.stringify(root);
    }
    case "xml": {
      const builder = new XMLBuilder({ format: true, ignoreAttributes: false });
      if (Array.isArray(val)) return builder.build({ root: { item: val } });
      return builder.build(typeof val === "object" && val !== null ? val : { root: val });
    }
    case "csv": {
      const arr = Array.isArray(val) ? val : [val];
      return Papa.unparse(arr.map(flattenCsvRow));
    }
  }
}

const langForFmt = (f: DataFmt): CodeLang =>
  f === "json" ? "json" : f === "yaml" ? "yaml" : f === "xml" ? "xml" : "plain";

const normalizeConvertMode = (raw: string): "convert" | "sql" => (raw === "sql" ? "sql" : "convert");

const normalizeDataFmt = (raw: string): DataFmt =>
  raw === "yaml" || raw === "toml" || raw === "xml" || raw === "csv" ? raw : "json";

const normalizeSqlDialect = (raw: string): "sql" | "mysql" | "postgresql" | "sqlite" =>
  raw === "sql" || raw === "mysql" || raw === "sqlite" ? raw : "postgresql";

export const FormatConvertStudio: React.FC = () => {
  const env = useAppEnvironment();
  const [mode, setMode] = useTraceState<"convert" | "sql">(
    SysGeekTraceKeys.sysgeekDevConvertMode,
    normalizeConvertMode,
  );
  const [srcFmt, setSrcFmt] = useTraceState<DataFmt>(SysGeekTraceKeys.sysgeekDevConvertSrc, normalizeDataFmt);
  const [dstFmt, setDstFmt] = useTraceState<DataFmt>(SysGeekTraceKeys.sysgeekDevConvertDst, normalizeDataFmt);
  const [srcText, setSrcText] = useState(() => SAMPLE_BY_FMT[srcFmt]);
  const [dstText, setDstText] = useState(() => {
    try {
      return stringifyData(parseData(SAMPLE_BY_FMT[srcFmt], srcFmt), dstFmt);
    } catch {
      return "";
    }
  });

  const [sqlDialect, setSqlDialect] = useTraceState<"sql" | "mysql" | "postgresql" | "sqlite">(
    SysGeekTraceKeys.sysgeekDevSqlDialect,
    normalizeSqlDialect,
  );
  const [sqlInput, setSqlInput] = useState(
    "select u.id, u.name, count(o.id) as order_cnt from users u left join orders o on u.id = o.user_id where u.active = 1 group by u.id, u.name order by order_cnt desc limit 20;",
  );
  const [sqlOutput, setSqlOutput] = useState("");

  const handleConvert = () => {
    try {
      const parsed = parseData(srcText, srcFmt);
      const out = stringifyData(parsed, dstFmt);
      setDstText(out);
      showMoteToast(`${srcFmt.toUpperCase()} → ${dstFmt.toUpperCase()} 转换完成`);
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "格式转换失败，请检查输入语法");
    }
  };

  const handleSwapFormats = () => {
    const prevSrc = srcFmt;
    const prevDst = dstFmt;
    setSrcFmt(prevDst);
    setDstFmt(prevSrc);
    if (dstText.trim()) {
      setSrcText(dstText);
      setDstText("");
    } else if (Object.values(SAMPLE_BY_FMT).includes(srcText)) {
      setSrcText(SAMPLE_BY_FMT[prevDst]);
    }
  };

  const handleFormatSql = () => {
    try {
      setSqlOutput(formatSql(sqlInput, { language: sqlDialect, tabWidth: 2, keywordCase: "upper" }));
      showMoteToast("SQL 格式化完成");
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "SQL 语法解析失败");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <MoteSegmentedTabs
          variant="subtle"
          className="w-fit self-start"
          value={mode}
          onChange={setMode}
          items={[
            { id: "convert", label: "JSON / YAML / TOML / XML / CSV 互转", icon: <ArrowLeftRight size={12} /> },
            { id: "sql", label: "SQL 多方言专业美化", icon: <Database size={12} /> },
          ]}
        />
      </div>

      {mode === "convert" ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <MoteSelect
              compact
              className="w-[144px] shrink-0"
              value={srcFmt}
              onChange={(e) => {
                const next = e.target.value as DataFmt;
                setSrcFmt(next);
                if (Object.values(SAMPLE_BY_FMT).includes(srcText)) {
                  setSrcText(SAMPLE_BY_FMT[next]);
                }
              }}
            >
              <option value="json">源格式：JSON</option>
              <option value="yaml">源格式：YAML</option>
              <option value="toml">源格式：TOML</option>
              <option value="xml">源格式：XML</option>
              <option value="csv">源格式：CSV</option>
            </MoteSelect>
            <MoteButton size="sm" variant="ghost" icon={<Repeat size={12} />} onClick={handleSwapFormats}>
              互换
            </MoteButton>
            <MoteSelect
              compact
              className="w-[132px] shrink-0"
              value={dstFmt}
              onChange={(e) => setDstFmt(e.target.value as DataFmt)}
            >
              <option value="yaml">目标：YAML</option>
              <option value="toml">目标：TOML</option>
              <option value="json">目标：JSON</option>
              <option value="xml">目标：XML</option>
              <option value="csv">目标：CSV</option>
            </MoteSelect>
            <MoteButton size="sm" variant="primary" icon={<ArrowLeftRight size={12} />} onClick={handleConvert}>
              立即转换
            </MoteButton>
            {dstText && (
              <MoteButton
                size="sm"
                variant="secondary"
                icon={<Copy size={12} />}
                onClick={() => {
                  void env.backend
                    .call("host.writeClipboard", { text: dstText })
                    .then(() => showMoteToast("已复制转换结果"))
                    .catch(() => showMoteToast("复制失败"));
                }}
              >
                复制输出
              </MoteButton>
            )}
          </div>
          <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-2">
            <CodeMirrorEditor value={srcText} onChange={setSrcText} language={langForFmt(srcFmt)} className="min-h-0 flex-1" />
            <CodeMirrorEditor value={dstText} readOnly language={langForFmt(dstFmt)} className="min-h-0 flex-1" placeholder="点击「立即转换」查看输出..." />
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <MoteSelect
              compact
              className="w-[144px] shrink-0"
              value={sqlDialect}
              onChange={(e) => setSqlDialect(e.target.value as typeof sqlDialect)}
            >
              <option value="postgresql">PostgreSQL</option>
              <option value="mysql">MySQL</option>
              <option value="sqlite">SQLite</option>
              <option value="sql">Standard SQL</option>
            </MoteSelect>
            <MoteButton size="sm" variant="primary" onClick={handleFormatSql}>
              美化 SQL（大写关键字）
            </MoteButton>
            {sqlOutput && (
              <MoteButton
                size="sm"
                variant="secondary"
                icon={<Copy size={12} />}
                onClick={() => {
                  void env.backend
                    .call("host.writeClipboard", { text: sqlOutput })
                    .then(() => showMoteToast("已复制美化后的 SQL"))
                    .catch(() => showMoteToast("复制失败"));
                }}
              >
                复制 SQL
              </MoteButton>
            )}
          </div>
          <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-2">
            <CodeMirrorEditor value={sqlInput} onChange={setSqlInput} language="sql" className="min-h-0 flex-1" />
            <CodeMirrorEditor value={sqlOutput} readOnly language="sql" className="min-h-0 flex-1" placeholder="点击「美化 SQL」查看格式化结果..." />
          </div>
        </>
      )}
    </div>
  );
};
