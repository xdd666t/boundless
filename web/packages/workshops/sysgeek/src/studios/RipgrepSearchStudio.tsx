import React, { useState } from "react";
import { AlertCircle, Cpu, FolderOpen, Search } from "lucide-react";
import { useAppEnvironment, useTraceBool, useTraceString } from "@boundless/workshop-sdk";
import { SysGeekTraceKeys } from "../generated/traceKeys";
import { MainRouteIds, useMoteNavigation } from "@boundless/workshop-sdk";
import {
  MoteBadge,
  MoteButton,
  MoteInput,
  MoteSwitch,
  showMoteToast,
} from "@boundless/workshop-sdk";

interface RgMatch {
  filePath: string;
  lineNumber: number;
  column: number;
  lineText: string;
  matchText: string;
}

function renderHighlightedLine(lineText: string, matchText: string): React.ReactNode {
  if (!matchText) return lineText;
  const idx = lineText.indexOf(matchText);
  if (idx < 0) return lineText;
  return (
    <>
      {lineText.slice(0, idx)}
      <mark
        className="rounded px-0.5"
        style={{ backgroundColor: "var(--mote-accent-soft-strong)", color: "var(--mote-accent-text)" }}
      >
        {matchText}
      </mark>
      {lineText.slice(idx + matchText.length)}
    </>
  );
}

export const RipgrepSearchStudio: React.FC<{
  readonly ripgrepReady: boolean;
  readonly nativeAvailable?: boolean;
}> = ({ ripgrepReady, nativeAvailable }) => {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();
  const isNative =
    nativeAvailable ??
    (typeof env.backend.isNativeBackendAvailable === "function"
      ? env.backend.isNativeBackendAvailable()
      : true);

  const [rootDir, setRootDir] = useTraceString(SysGeekTraceKeys.sysgeekRipgrepDir);
  const [pattern, setPattern] = useTraceString(SysGeekTraceKeys.sysgeekRipgrepPattern);
  const [globFilter, setGlobFilter] = useTraceString(SysGeekTraceKeys.sysgeekRipgrepGlob);
  const [isRegex, setIsRegex] = useTraceBool(SysGeekTraceKeys.sysgeekRipgrepRegex);
  const [caseSensitive, setCaseSensitive] = useTraceBool(SysGeekTraceKeys.sysgeekRipgrepCase);
  const [matches, setMatches] = useState<RgMatch[]>([]);
  const [meta, setMeta] = useState<{ engine: string; ms: number; truncated: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSearch = async () => {
    if (!rootDir.trim() || !pattern.trim()) {
      showMoteToast("请先选择目录并输入搜索关键词");
      return;
    }
    setBusy(true);
    try {
      const res = (await env.backend.call("sys.ripgrepSearch", {
        rootDir: rootDir.trim(),
        pattern: pattern.trim(),
        isRegex,
        caseSensitive,
        globFilter: globFilter.trim() || undefined,
      })) as { matches?: RgMatch[]; engineUsed?: string; elapsedMs?: number; truncated?: boolean };
      setMatches(res.matches ?? []);
      setMeta({
        engine: res.engineUsed ?? "builtin-go",
        ms: res.elapsedMs ?? 0,
        truncated: Boolean(res.truncated),
      });
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "检索失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      {!isNative && (
        <div
          data-testid="ripgrep-native-unavailable"
          className="flex items-center gap-2 rounded-[10px] px-3.5 py-2 text-xs"
          style={{
            backgroundColor: "var(--mote-warning-soft)",
            color: "var(--mote-text-primary)",
            border: "1px solid var(--mote-border)",
          }}
        >
          <AlertCircle size={14} className="shrink-0" />
          <span>未连接本地引擎，本地全文搜索需连接本地引擎后使用。</span>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Search size={14} style={{ color: "var(--mote-accent-text)" }} />
          <span>本地全文搜索</span>
          <MoteBadge tone={ripgrepReady ? "success" : "neutral"} dot>
            {ripgrepReady ? "增强引擎就绪" : "当前：基础检索"}
          </MoteBadge>
        </div>
        {!ripgrepReady && (
          <MoteButton size="sm" variant="soft" icon={<Cpu size={12} />} onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "ripgrep" })}>
            安装增强检索 (rg)
          </MoteButton>
        )}
      </div>

      <div className="flex flex-col gap-2.5 rounded-[12px] p-3.5" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
        <div className="flex flex-wrap items-center gap-2">
          <MoteButton
            size="sm"
            variant="secondary"
            disabled={!isNative}
            onClick={async () => {
              try {
                const r = await env.backend.call("host.pickDirectory", { title: "选择待检索目录" });
                if (r.path) setRootDir(r.path);
              } catch (err) {
                showMoteToast(err instanceof Error ? err.message : "打开目录选择器失败");
              }
            }}
          >
            选择目录
          </MoteButton>
          <MoteInput value={rootDir} onChange={(e) => setRootDir(e.target.value)} placeholder="本地代码仓 / 文档目录绝对路径..." className="min-w-[200px] flex-1 text-xs" />
          <MoteInput value={globFilter} onChange={(e) => setGlobFilter(e.target.value)} placeholder="*.{ts,go}, !*.min.js" className="w-48 text-xs font-mono" />
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <MoteInput
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void handleSearch()}
            placeholder="输入要检索的文本或正则表达式，回车即搜..."
            className="min-w-[220px] flex-1 font-mono text-xs"
          />
          <label className="flex items-center gap-1.5">
            <span>正则</span>
            <MoteSwitch checked={isRegex} onChange={setIsRegex} ariaLabel="启用正则" />
          </label>
          <label className="flex items-center gap-1.5">
            <span>区分大小写</span>
            <MoteSwitch checked={caseSensitive} onChange={setCaseSensitive} ariaLabel="区分大小写" />
          </label>
          <MoteButton variant="primary" size="sm" icon={<Search size={13} />} disabled={!isNative || busy} onClick={() => void handleSearch()}>
            {busy ? "检索中..." : "立即检索"}
          </MoteButton>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-[12px]" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
        {meta && (
          <div className="sticky top-0 flex items-center justify-between px-3.5 py-2 text-[11px]" style={{ backgroundColor: "var(--mote-surface-subtle)", borderBottom: "1px solid var(--mote-border)" }}>
            <span>
              命中 {matches.length} 处{meta.truncated ? "（已截断前 300 条）" : ""} · 耗时 {meta.ms} ms
            </span>
            <MoteBadge tone="accent">{meta.engine}</MoteBadge>
          </div>
        )}
        {matches.length > 0 ? (
          <div className="divide-y divide-[var(--mote-border)]">
            {matches.map((m, i) => (
              <div key={`${m.filePath}-${m.lineNumber}-${i}`} className="flex items-start justify-between gap-3 px-3.5 py-2 text-xs hover:bg-[var(--mote-surface-subtle)]">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="truncate font-semibold" style={{ color: "var(--mote-accent-text)" }}>
                      {m.filePath}
                    </span>
                    <span style={{ color: "var(--mote-text-tertiary)" }}>
                      :{m.lineNumber}:{m.column}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px]" style={{ color: "var(--mote-text-secondary)" }}>
                    {renderHighlightedLine(m.lineText, m.matchText)}
                  </div>
                </div>
                <MoteButton
                  size="sm"
                  variant="ghost"
                  icon={<FolderOpen size={12} />}
                  onClick={() =>
                    void env.backend.call("host.showInFolder", { path: m.filePath }).catch((err) => {
                      showMoteToast(err instanceof Error ? err.message : "定位文件失败", {
                        tone: "error",
                      });
                    })
                  }
                >
                  定位
                </MoteButton>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex h-full min-h-[260px] items-center justify-center text-xs" style={{ color: "var(--mote-text-tertiary)" }}>
            {meta ? "未找到匹配内容，可尝试关闭「区分大小写」或放宽文件过滤条件" : "选择代码库或本地文档目录，输入关键字或正则快速定位内容"}
          </div>
        )}
      </div>
    </div>
  );
};
