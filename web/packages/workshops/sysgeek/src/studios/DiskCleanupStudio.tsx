import React, { useMemo, useState } from "react";
import { AlertCircle, Cpu, FolderOpen, HardDrive, Trash2 } from "lucide-react";
import { useAppEnvironment, useTraceState, useTraceString } from "@boundless/workshop-sdk";
import { SysGeekTraceKeys } from "../generated/traceKeys";
import { formatBytes } from "@boundless/workshop-sdk";
import { MainRouteIds, useMoteNavigation } from "@boundless/workshop-sdk";
import {
  MoteBadge,
  MoteButton,
  MoteConfirmDialog,
  MoteInput,
  MoteSegmentedTabs,
  showMoteToast,
} from "@boundless/workshop-sdk";

interface CleanupItem {
  path: string;
  sizeBytes: number;
  groupId?: string;
  detail?: string;
}

type CleanupMode = "duplicates" | "big_files" | "empty_dirs" | "similar_images";

const normalizeCleanupMode = (raw: string): CleanupMode =>
  raw === "big_files" || raw === "empty_dirs" || raw === "similar_images" ? raw : "duplicates";

export const DiskCleanupStudio: React.FC<{
  readonly czkawkaReady: boolean;
  readonly nativeAvailable?: boolean;
}> = ({ czkawkaReady, nativeAvailable }) => {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();
  const isNative =
    nativeAvailable ??
    (typeof env.backend.isNativeBackendAvailable === "function"
      ? env.backend.isNativeBackendAvailable()
      : true);

  const [mode, setMode] = useTraceState<CleanupMode>(
    SysGeekTraceKeys.sysgeekCleanupMode,
    normalizeCleanupMode,
  );
  const [rootDir, setRootDir] = useTraceString(SysGeekTraceKeys.sysgeekCleanupDir);
  const [minBigFileMB, setMinBigFileMB] = useState("10");
  const [items, setItems] = useState<CleanupItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scanMeta, setScanMeta] = useState<{ engine: string; reclaim: number; ms: number } | null>(null);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleModeChange = (nextMode: CleanupMode) => {
    setMode(nextMode);
    setItems([]);
    setSelected(new Set());
    setScanMeta(null);
  };

  const handleScan = async () => {
    if (!rootDir.trim()) {
      showMoteToast("请先选择待扫描目录");
      return;
    }
    setBusy(true);
    try {
      const parsedMB = Number.parseFloat(minBigFileMB);
      const minSizeBytes =
        mode === "big_files" && Number.isFinite(parsedMB) && parsedMB > 0
          ? Math.round(parsedMB * 1024 * 1024)
          : undefined;
      const res = (await env.backend.call("sys.scanDiskCleanup", {
        rootDir: rootDir.trim(),
        mode,
        minSizeBytes,
      })) as { items?: CleanupItem[]; engineUsed?: string; reclaimableBytes?: number; elapsedMs?: number };
      setItems(res.items ?? []);
      setSelected(new Set());
      setScanMeta({
        engine: res.engineUsed ?? "builtin",
        reclaim: res.reclaimableBytes ?? 0,
        ms: res.elapsedMs ?? 0,
      });
      showMoteToast(`扫描完成：发现 ${res.items?.length ?? 0} 项 (${res.elapsedMs ?? 0} ms)`);
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "扫描失败");
    } finally {
      setBusy(false);
    }
  };

  const selectDuplicateExtras = () => {
    const seenGroups = new Set<string>();
    const next = new Set<string>();
    for (const it of items) {
      if (it.groupId) {
        if (seenGroups.has(it.groupId)) next.add(it.path);
        else seenGroups.add(it.groupId);
      }
    }
    setSelected(next);
    showMoteToast(`已智能勾选每组中除首份外的 ${next.size} 份冗余副本`);
  };

  const computeReclaimable = (list: CleanupItem[], currentMode: CleanupMode): number => {
    if (currentMode === "duplicates" || currentMode === "similar_images") {
      const seen = new Set<string>();
      let sum = 0;
      for (const it of list) {
        if (it.groupId) {
          if (!seen.has(it.groupId)) {
            seen.add(it.groupId);
            continue;
          }
        }
        sum += it.sizeBytes;
      }
      return sum;
    }
    return list.reduce((acc, it) => acc + it.sizeBytes, 0);
  };

  const executeMoveToTrash = async () => {
    const paths = Array.from(selected);
    const trashedSet = new Set(paths);
    setConfirmTrash(false);
    if (paths.length === 0) return;
    setBusy(true);
    try {
      const res = await env.backend.call("sys.trashCleanupFiles", { paths });
      setItems((prev) => {
        const remaining = prev.filter((it) => !trashedSet.has(it.path));
        setScanMeta((meta) => (meta ? { ...meta, reclaim: computeReclaimable(remaining, mode) } : meta));
        return remaining;
      });
      setSelected(new Set());
      showMoteToast(`已将 ${res.trashed} 项安全移入系统回收站（随时可还原）`);
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "移入回收站失败");
    } finally {
      setBusy(false);
    }
  };

  const fullySelectedDupGroups = useMemo(() => {
    if (mode !== "duplicates" && mode !== "similar_images") return 0;
    const grouped = new Map<string, string[]>();
    for (const it of items) {
      if (!it.groupId) continue;
      const list = grouped.get(it.groupId);
      if (list) list.push(it.path);
      else grouped.set(it.groupId, [it.path]);
    }
    let count = 0;
    for (const paths of grouped.values()) {
      if (paths.length > 0 && paths.every((p) => selected.has(p))) {
        count++;
      }
    }
    return count;
  }, [items, mode, selected]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      {!isNative && (
        <div
          data-testid="cleanup-native-unavailable"
          className="flex items-center gap-2 rounded-[10px] px-3.5 py-2 text-xs"
          style={{
            backgroundColor: "var(--mote-warning-soft)",
            color: "var(--mote-text-primary)",
            border: "1px solid var(--mote-border)",
          }}
        >
          <AlertCircle size={14} className="shrink-0" />
          <span>未连接本地引擎，磁盘扫描与安全清理需连接本地引擎后使用。</span>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <HardDrive size={14} style={{ color: "var(--mote-accent)" }} />
          <span>磁盘空间清理</span>
          <span className="text-[11px] font-normal" style={{ color: "var(--mote-text-tertiary)" }}>
            移入系统回收站，可随时还原
          </span>
          <MoteBadge tone={czkawkaReady ? "success" : "neutral"} dot>
            {czkawkaReady ? "增强查重就绪" : "基础查重可用"}
          </MoteBadge>
        </div>
        {!czkawkaReady && (
          <MoteButton size="sm" variant="soft" icon={<Cpu size={12} />} onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: "czkawka-cli" })}>
            安装相似图查重引擎
          </MoteButton>
        )}
      </div>

      <MoteSegmentedTabs
        variant="subtle"
        className="w-fit self-start"
        value={mode}
        onChange={handleModeChange}
        items={[
          { id: "duplicates", label: "重复文件" },
          { id: "big_files", label: "超大文件" },
          { id: "empty_dirs", label: "空目录" },
          { id: "similar_images", label: "相似图片" },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2 rounded-[12px] p-3" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
        <MoteButton
          size="sm"
          variant="secondary"
          disabled={!isNative}
          onClick={async () => {
            try {
              const r = await env.backend.call("host.pickDirectory", { title: "选择待扫描清理的文件夹" });
              if (r.path) setRootDir(r.path);
            } catch (err) {
              showMoteToast(err instanceof Error ? err.message : "打开目录选择器失败");
            }
          }}
        >
          选择扫描目录
        </MoteButton>
        <MoteInput value={rootDir} onChange={(e) => setRootDir(e.target.value)} placeholder="本地文件夹绝对路径..." className="min-w-[200px] flex-1 text-xs" />
        {mode === "big_files" && (
          <div className="flex items-center gap-1 text-xs" style={{ color: "var(--mote-text-secondary)" }}>
            <span>最小</span>
            <MoteInput
              type="number"
              min={1}
              value={minBigFileMB}
              onChange={(e) => setMinBigFileMB(e.target.value)}
              className="w-16 text-xs font-mono"
            />
            <span>MB</span>
          </div>
        )}
        <MoteButton size="sm" variant="primary" disabled={!isNative || busy} onClick={() => void handleScan()}>
          {busy ? "扫描中..." : "开始扫描"}
        </MoteButton>
        {(mode === "duplicates" || mode === "similar_images") && items.length > 0 && (
          <MoteButton size="sm" variant="soft" onClick={selectDuplicateExtras}>
            智能勾选冗余副本
          </MoteButton>
        )}
        {items.length > 0 && (
          <MoteButton
            size="sm"
            variant="ghost"
            onClick={() => setSelected(selected.size === items.length ? new Set() : new Set(items.map((it) => it.path)))}
          >
            {selected.size === items.length ? "取消全选" : "全选"}
          </MoteButton>
        )}
        {selected.size > 0 && (
          <MoteButton size="sm" variant="danger" icon={<Trash2 size={12} />} onClick={() => setConfirmTrash(true)}>
            送入回收站 ({selected.size})
          </MoteButton>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-[12px]" style={{ backgroundColor: "var(--mote-surface)", border: "1px solid var(--mote-border)" }}>
        {scanMeta && (
          <div className="sticky top-0 flex items-center justify-between px-3.5 py-2 text-[11px]" style={{ backgroundColor: "var(--mote-surface-subtle)", borderBottom: "1px solid var(--mote-border)" }}>
            <span>
              检出 {items.length} 项 · 可释放参考 {formatBytes(scanMeta.reclaim)} · 耗时 {scanMeta.ms} ms
            </span>
            <MoteBadge tone="accent">{scanMeta.engine}</MoteBadge>
          </div>
        )}
        {items.length > 0 ? (
          <div className="divide-y divide-[var(--mote-border)]">
            {items.map((it) => {
              const checked = selected.has(it.path);
              return (
                <label key={it.path} className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2 text-xs hover:bg-[var(--mote-surface-subtle)]">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (next.has(it.path)) next.delete(it.path);
                          else next.add(it.path);
                          return next;
                        })
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[11px]">{it.path}</div>
                      {it.groupId && <div className="text-[10px]" style={{ color: "var(--mote-text-tertiary)" }}>{it.groupId}</div>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {it.sizeBytes > 0 && <span className="font-mono text-[11px] tabular-nums">{formatBytes(it.sizeBytes)}</span>}
                    <MoteButton
                      size="sm"
                      variant="ghost"
                      icon={<FolderOpen size={12} />}
                      onClick={(e) => {
                        e.preventDefault();
                        void env.backend.call("host.showInFolder", { path: it.path }).catch((err) => {
                          showMoteToast(err instanceof Error ? err.message : "定位文件失败", {
                            tone: "error",
                          });
                        });
                      }}
                    >
                      定位
                    </MoteButton>
                  </div>
                </label>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full min-h-[260px] items-center justify-center text-xs" style={{ color: "var(--mote-text-tertiary)" }}>
            选择目录扫描重复文件、超大文件、空目录或相似图片，勾选后安全送入系统回收站
          </div>
        )}
      </div>

      <MoteConfirmDialog
        open={confirmTrash}
        danger
        title={`将选中的 ${selected.size} 项移入系统回收站？`}
        description={
          fullySelectedDupGroups > 0
            ? `其中 ${fullySelectedDupGroups} 组已勾选全部副本，移入回收站后将不保留任何一份。所选文件将进入系统回收站，仍可从回收站恢复。`
            : "严禁执行不可逆永久删除，所选文件将进入系统回收站，随时可从回收站恢复。"
        }
        confirmLabel="确认移入回收站"
        onCancel={() => setConfirmTrash(false)}
        onConfirm={() => void executeMoveToTrash()}
      />
    </div>
  );
};
