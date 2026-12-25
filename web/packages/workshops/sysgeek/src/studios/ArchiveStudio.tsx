import React, { useEffect, useRef, useState } from "react";
import { Archive, Cpu, FolderOpen, FolderPlus, Lock, PackageOpen, PackagePlus, X } from "lucide-react";
import { useAppEnvironment, useTraceNumber, useTraceState } from "@boundless/workshop-sdk";
import { SysGeekTraceKeys } from "../generated/traceKeys";
import { formatBytes } from "@boundless/workshop-sdk";
import { MainRouteIds, useMoteNavigation } from "@boundless/workshop-sdk";
import {
  MoteBadge,
  MoteButton,
  MoteInput,
  MoteSelect,
  showMoteToast,
} from "@boundless/workshop-sdk";

interface ArchiveEntry {
  path: string;
  sizeBytes: number;
  packedBytes: number;
  isDir: boolean;
  modified: string;
  encrypted: boolean;
}

const normalizeArchiveFmt = (raw: string): "7z" | "zip" | "tar" =>
  raw === "zip" || raw === "tar" ? raw : "7z";

export const ArchiveStudio: React.FC<{
  readonly sevenZipReady: boolean;
  readonly initialPath?: string;
  readonly relaySeq?: number;
}> = ({ sevenZipReady, initialPath, relaySeq }) => {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();
  const nativeAvailable =
    typeof env.backend.isNativeBackendAvailable === "function"
      ? env.backend.isNativeBackendAvailable()
      : true;
  const fmtTouchedRef = useRef(false);

  const [archivePath, setArchivePath] = useState(initialPath ?? "");
  const [password, setPassword] = useState("");
  const [entries, setEntries] = useState<ArchiveEntry[]>([]);
  const [engineUsed, setEngineUsed] = useState("");
  const [totalSize, setTotalSize] = useState(0);

  const [createInputs, setCreateInputs] = useState<string[]>([]);
  const [createFmt, setCreateFmt] = useTraceState<"7z" | "zip" | "tar">(
    SysGeekTraceKeys.sysgeekArchiveFmt,
    normalizeArchiveFmt,
  );
  const [createPassword, setCreatePassword] = useState("");
  const [createLevel, setCreateLevel] = useTraceNumber(SysGeekTraceKeys.sysgeekArchiveLevel, 0, 9);
  const [lastOutput, setLastOutput] = useState("");
  const [busy, setBusy] = useState(false);

  // 未安装归档引擎时默认选中 .zip，消除默认选 .7z 却提示仅支持 .zip 的矛盾
  useEffect(() => {
    if (!sevenZipReady && !fmtTouchedRef.current && createFmt === "7z") {
      setCreateFmt("zip");
    }
  }, [sevenZipReady, createFmt, setCreateFmt]);

  useEffect(() => {
    if (initialPath) {
      setArchivePath(initialPath);
      setEntries([]);
    }
  }, [initialPath, relaySeq]);

  const handleList = async (p = archivePath) => {
    if (!p.trim()) return;
    setBusy(true);
    try {
      const res = (await env.backend.call("sys.archiveList", {
        archivePath: p.trim(),
        password: password || undefined,
      })) as { entries?: ArchiveEntry[]; engineUsed?: string; totalSize?: number };
      setEntries(res.entries ?? []);
      setEngineUsed(res.engineUsed ?? "");
      setTotalSize(res.totalSize ?? 0);
      showMoteToast(`已读取归档目录：${res.entries?.length ?? 0} 项`);
    } catch (err) {
      setEntries([]);
      setEngineUsed("");
      setTotalSize(0);
      showMoteToast(err instanceof Error ? err.message : "读取归档失败");
    } finally {
      setBusy(false);
    }
  };

  const handleExtract = async () => {
    if (!archivePath.trim()) return;
    setBusy(true);
    try {
      const res = (await env.backend.call("sys.archiveExtract", {
        archivePath: archivePath.trim(),
        password: password || undefined,
      })) as { outputPath?: string; detail?: string };
      setLastOutput(res.outputPath ?? "");
      showMoteToast(res.detail || "安全解压完成");
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "解压失败");
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    if (createInputs.length === 0) {
      showMoteToast("请先选择待压缩的文件或目录");
      return;
    }
    if (createFmt === "tar" && createPassword) {
      showMoteToast(".tar 格式不支持密码加密，请切换为 .7z 或 .zip");
      return;
    }
    setBusy(true);
    try {
      const res = (await env.backend.call("sys.archiveCreate", {
        inputPaths: createInputs,
        format: createFmt,
        password: createFmt === "tar" ? undefined : createPassword || undefined,
        level: createLevel,
      })) as { outputPath?: string; detail?: string };
      setLastOutput(res.outputPath ?? "");
      showMoteToast(res.detail || "压缩归档创建完成");
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "创建归档失败");
    } finally {
      setBusy(false);
    }
  };

  const appendInputs = (paths: string[]) => {
    setCreateInputs((prev) => Array.from(new Set([...prev, ...paths.filter(Boolean)])));
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3.5 overflow-y-auto p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Archive size={14} style={{ color: "var(--mote-accent)" }} />
          <span>安全归档与加密打包</span>
          <MoteBadge tone={!nativeAvailable ? "neutral" : sevenZipReady ? "success" : "warning"} dot>
            {!nativeAvailable
              ? "需连接本地引擎"
              : sevenZipReady
                ? "全格式就绪"
                : "当前仅支持 ZIP"}
          </MoteBadge>
        </div>
        {nativeAvailable && !sevenZipReady && (
          <MoteButton size="sm" variant="soft" icon={<Cpu size={12} />} onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "7zz" })}>
            下载归档引擎
          </MoteButton>
        )}
      </div>

      {/* 区块 1: 浏览与解压 */}
      <div className="flex flex-col gap-2.5 rounded-[12px] p-4" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
        <span className="text-xs font-semibold">浏览与解压</span>
        <div className="flex flex-wrap items-center gap-2">
          <MoteButton
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                const r = await env.backend.call("host.pickFile", { title: "选择压缩包 (.7z / .zip / .rar / .tar / .iso)" });
                if (r.path) {
                  setArchivePath(r.path);
                  await handleList(r.path);
                }
              } catch (err) {
                showMoteToast(err instanceof Error ? err.message : "打开文件选择器失败");
              }
            }}
          >
            选择压缩包
          </MoteButton>
          <MoteInput value={archivePath} onChange={(e) => setArchivePath(e.target.value)} placeholder="压缩包绝对路径..." className="min-w-[200px] flex-1 text-xs" />
          <MoteInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="可选解压密码" className="w-36 text-xs" />
          <MoteButton size="sm" variant="secondary" disabled={!archivePath.trim() || busy} onClick={() => void handleList()}>
            浏览目录
          </MoteButton>
          <MoteButton size="sm" variant="primary" icon={<PackageOpen size={13} />} disabled={!archivePath.trim() || busy} onClick={() => void handleExtract()}>
            安全解压
          </MoteButton>
        </div>

        {entries.length > 0 && (
          <div className="max-h-56 overflow-auto rounded-[10px]" style={{ border: "1px solid var(--mote-border)" }}>
            <div className="flex items-center justify-between px-3 py-1.5 text-[11px]" style={{ backgroundColor: "var(--mote-surface-subtle)", borderBottom: "1px solid var(--mote-border)" }}>
              <span>
                共 {entries.length} 条目{entries.length > 200 ? "（仅展示前 200 条）" : ""} · 未压缩总计 {formatBytes(totalSize)}
              </span>
              <MoteBadge tone="neutral">{engineUsed}</MoteBadge>
            </div>
            <table className="w-full text-left text-xs">
              <tbody>
                {entries.slice(0, 200).map((e, i) => (
                  <tr key={e.path + i} style={{ borderBottom: "1px solid var(--mote-border)" }}>
                    <td className="px-3 py-1.5 font-mono">
                      {e.encrypted && <Lock size={10} className="mr-1 inline text-amber-500" />}
                      {e.path}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono text-[11px]">{e.isDir ? "DIR" : formatBytes(e.sizeBytes)}</td>
                    <td className="px-3 py-1.5 text-right font-mono text-[11px]" style={{ color: "var(--mote-text-tertiary)" }}>{e.modified}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 区块 2: 创建压缩包 */}
      <div className="flex flex-col gap-2.5 rounded-[12px] p-4" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
        <span className="text-xs font-semibold">创建压缩包</span>
        <div className="flex flex-wrap items-center gap-2">
          <MoteButton
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                const r = await env.backend.call("host.pickFiles", { title: "选择待打包文件" });
                if (r.paths.length > 0) appendInputs(r.paths);
              } catch (err) {
                showMoteToast(err instanceof Error ? err.message : "打开文件选择器失败");
              }
            }}
          >
            添加文件 ({createInputs.length})
          </MoteButton>
          <MoteButton
            size="sm"
            variant="secondary"
            icon={<FolderPlus size={12} />}
            onClick={async () => {
              try {
                const r = await env.backend.call("host.pickDirectory", { title: "选择待打包目录" });
                if (r.path) appendInputs([r.path]);
              } catch (err) {
                showMoteToast(err instanceof Error ? err.message : "打开目录选择器失败");
              }
            }}
          >
            添加目录
          </MoteButton>
          {sevenZipReady ? (
            <MoteSelect
              value={createFmt}
              onChange={(e) => {
                fmtTouchedRef.current = true;
                setCreateFmt(e.target.value as "7z" | "zip" | "tar");
              }}
            >
              <option value="zip">.zip（全平台通用）</option>
              <option value="7z">.7z（高压缩率，支持加密文件名）</option>
              <option value="tar">.tar（无损归档）</option>
            </MoteSelect>
          ) : (
            <span
              className="inline-flex h-8 shrink-0 items-center rounded-[8px] px-2.5 text-[11.5px] font-medium"
              style={{
                backgroundColor: "var(--mote-surface-subtle)",
                border: "1px solid var(--mote-border)",
                color: "var(--mote-text-secondary)",
              }}
            >
              格式：ZIP（全平台通用）
            </span>
          )}
          <MoteSelect value={String(createLevel)} onChange={(e) => setCreateLevel(Number(e.target.value))}>
            <option value="0">仅存储 (L0)</option>
            <option value="1">极速压缩 (L1)</option>
            <option value="5">均衡压缩 (L5)</option>
            <option value="9">极限压缩 (L9)</option>
          </MoteSelect>
          <MoteInput
            type="password"
            value={createFmt === "tar" || !sevenZipReady ? "" : createPassword}
            disabled={createFmt === "tar" || !sevenZipReady}
            onChange={(e) => setCreatePassword(e.target.value)}
            placeholder={
              createFmt === "tar"
                ? ".tar 不支持加密"
                : !sevenZipReady
                  ? "需归档引擎才支持加密"
                  : "可选加密密码"
            }
            className="w-44 text-xs"
          />
          <MoteButton size="sm" variant="primary" icon={<PackagePlus size={13} />} disabled={createInputs.length === 0 || busy} onClick={() => void handleCreate()}>
            开始打包
          </MoteButton>
        </div>

        {nativeAvailable && !sevenZipReady && (createFmt !== "zip" || createPassword) && (
          <div className="text-[11px]" style={{ color: "var(--mote-warning)" }}>
            未安装归档引擎时仅支持无密码 .zip；如需 .{createFmt} 或加密打包，请先前往引擎中心下载。
          </div>
        )}

        {createInputs.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-[9px] p-2 text-[11px]" style={{ backgroundColor: "var(--mote-surface-subtle)" }}>
            {createInputs.map((p) => (
              <span
                key={p}
                className="inline-flex max-w-[260px] items-center gap-1 rounded-full px-2.5 py-0.5 font-mono"
                style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}
                title={p}
              >
                <span className="truncate">{p.split(/[\\/]/).pop() || p}</span>
                <button
                  type="button"
                  onClick={() => setCreateInputs((prev) => prev.filter((item) => item !== p))}
                  className="cursor-pointer opacity-70 hover:opacity-100"
                  aria-label="移除待打包路径"
                >
                  <X size={10} />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() => setCreateInputs([])}
              className="ml-auto cursor-pointer text-[11px] font-medium"
              style={{ color: "var(--mote-text-tertiary)" }}
            >
              清空
            </button>
          </div>
        )}

        {lastOutput && (
          <div className="flex items-center justify-between rounded-[9px] px-3 py-2 text-xs" style={{ backgroundColor: "var(--mote-success-soft)", color: "var(--mote-success)" }}>
            <span className="truncate font-mono">{lastOutput}</span>
            <MoteButton
              size="sm"
              variant="secondary"
              icon={<FolderOpen size={12} />}
              onClick={() =>
                void env.backend.call("host.showInFolder", { path: lastOutput }).catch((err) => {
                  showMoteToast(err instanceof Error ? err.message : "定位归档目录失败", {
                    tone: "error",
                  });
                })
              }
            >
              定位目录
            </MoteButton>
          </div>
        )}
      </div>
    </div>
  );
};
