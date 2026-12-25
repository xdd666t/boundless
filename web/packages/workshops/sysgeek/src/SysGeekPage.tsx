import React, { Suspense, lazy, useEffect, useState, useSyncExternalStore } from "react";
import {
  Archive,
  ArrowLeftRight,
  Braces,
  FolderLock,
  GitCompare,
  HardDrive,
  KeyRound,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useAppEnvironment, useAvailabilityQuery, useTraceState } from "@boundless/workshop-sdk";
import { SysGeekTraceKeys } from "./generated/traceKeys";
import { MainRouteIds, useMoteNavigation } from "@boundless/workshop-sdk";
import { MoteBadge, SplitWorkbenchLayout } from "@boundless/workshop-sdk";
import { FilesAndLanTab } from "./FilesAndLanTab";

const ArchiveStudio = lazy(() => import("./studios/ArchiveStudio").then((m) => ({ default: m.ArchiveStudio })));
const RipgrepSearchStudio = lazy(() =>
  import("./studios/RipgrepSearchStudio").then((m) => ({ default: m.RipgrepSearchStudio })),
);
const DiskCleanupStudio = lazy(() =>
  import("./studios/DiskCleanupStudio").then((m) => ({ default: m.DiskCleanupStudio })),
);
const JsonStudioPro = lazy(() => import("./dev/JsonStudioPro").then((m) => ({ default: m.JsonStudioPro })));
const FormatConvertStudio = lazy(() =>
  import("./dev/FormatConvertStudio").then((m) => ({ default: m.FormatConvertStudio })),
);
const JwtRegexCronStudio = lazy(() =>
  import("./dev/JwtRegexCronStudio").then((m) => ({ default: m.JwtRegexCronStudio })),
);
const CryptoIdentityStudio = lazy(() =>
  import("./dev/CryptoIdentityStudio").then((m) => ({ default: m.CryptoIdentityStudio })),
);
const DiffPipelineStudio = lazy(() =>
  import("./dev/DiffPipelineStudio").then((m) => ({ default: m.DiffPipelineStudio })),
);

type SysToolId =
  | "archive"
  | "search"
  | "cleanup"
  | "files"
  | "dev-json"
  | "dev-convert"
  | "dev-jwt"
  | "dev-crypto"
  | "dev-diff";

const VALID_SYS_TOOLS = new Set<SysToolId>([
  "archive",
  "search",
  "cleanup",
  "files",
  "dev-json",
  "dev-convert",
  "dev-jwt",
  "dev-crypto",
  "dev-diff",
]);

const normalizeSysTool = (raw: string): SysToolId =>
  VALID_SYS_TOOLS.has(raw as SysToolId) ? (raw as SysToolId) : "dev-json";

const TOOL_GROUPS: readonly {
  readonly title: string;
  readonly items: readonly { id: SysToolId; label: string; icon: React.ReactNode }[];
}[] = [
  {
    title: "磁盘与安全引擎",
    items: [
      { id: "archive", label: "压缩归档", icon: <Archive size={13} /> },
      { id: "search", label: "全文搜索", icon: <Search size={13} /> },
      { id: "cleanup", label: "磁盘清理", icon: <HardDrive size={13} /> },
      { id: "files", label: "快传与加密", icon: <FolderLock size={13} /> },
    ],
  },
  {
    title: "开发工具台",
    items: [
      { id: "dev-json", label: "JSON 工作台", icon: <Braces size={13} /> },
      { id: "dev-convert", label: "格式转换", icon: <ArrowLeftRight size={13} /> },
      { id: "dev-jwt", label: "JWT 与正则", icon: <KeyRound size={13} /> },
      { id: "dev-crypto", label: "加密与校验", icon: <ShieldCheck size={13} /> },
      { id: "dev-diff", label: "差异与管道", icon: <GitCompare size={13} /> },
    ],
  },
];

const DEFAULT_SYS_AVAIL = {
  sevenZipReady: false,
  ripgrepReady: false,
  czkawkaReady: false,
};

const NARROW_VIEWPORT_PX = 880;
const checkNarrow = () =>
  typeof window !== "undefined" && window.innerWidth > 0 && window.innerWidth < NARROW_VIEWPORT_PX;

export const SysGeekPage: React.FC = () => {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();

  const nativeAvailable = useSyncExternalStore(
    (onStoreChange) =>
      typeof env.backend.subscribeNativeState === "function"
        ? env.backend.subscribeNativeState(onStoreChange)
        : () => {},
    () =>
      typeof env.backend.isNativeBackendAvailable === "function"
        ? env.backend.isNativeBackendAvailable()
        : true,
    () => true,
  );

  const [tool, setTool] = useTraceState<SysToolId>(SysGeekTraceKeys.sysgeekActiveTool, normalizeSysTool);
  const availQuery = useAvailabilityQuery("sys.availability");
  const avail = availQuery.data ?? DEFAULT_SYS_AVAIL;
  const [isNarrow, setIsNarrow] = useState(checkNarrow);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [relayedText, setRelayedText] = useState<string | undefined>(undefined);
  const [relayedArchivePath, setRelayedArchivePath] = useState<string | undefined>(undefined);
  const [relayedAgePath, setRelayedAgePath] = useState<string | undefined>(undefined);
  const [filesInitialSub, setFilesInitialSub] = useState<"lan" | "age" | "rename" | "dedup" | undefined>(undefined);
  const [jwtInitialSub, setJwtInitialSub] = useState<"jwt" | "regex" | "cron" | undefined>(undefined);
  const [diffInitialSub, setDiffInitialSub] = useState<"diff" | "pipeline" | undefined>(undefined);
  const [relaySeq, setRelaySeq] = useState(0);

  useEffect(() => {
    const onResize = () => {
      const narrow = checkNarrow();
      setIsNarrow(narrow);
      if (!narrow) setDrawerOpen(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!isNarrow || !drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isNarrow, drawerOpen]);

  useEffect(() => {
    const relay = nav.consumeRelay("sysgeek");
    if (!relay) return;
    setRelaySeq((n) => n + 1);
    if (relay.textPayload) setRelayedText(relay.textPayload);
    const firstFile = relay.files[0]?.path;

    const sub = relay.subTab ?? "";
    if (sub === "archive") {
      if (firstFile) setRelayedArchivePath(firstFile);
      setTool("archive");
    } else if (sub === "files:age") {
      if (firstFile) setRelayedAgePath(firstFile);
      setFilesInitialSub("age");
      setTool("files");
    } else if (sub.startsWith("files")) {
      setTool("files");
    } else if (sub === "devtools:json") {
      setTool("dev-json");
    } else if (sub === "devtools:jwt") {
      setJwtInitialSub("jwt");
      setTool("dev-jwt");
    } else if (sub === "devtools:cron" || sub === "devtools:time") {
      setJwtInitialSub("cron");
      setTool("dev-jwt");
    } else if (sub === "devtools:crypto" || sub === "devtools:qr_hash") {
      setTool("dev-crypto");
    } else if (sub === "devtools:pipeline" || sub === "devtools:diff") {
      setDiffInitialSub(sub === "devtools:pipeline" ? "pipeline" : "diff");
      setTool("dev-diff");
    } else if (sub.startsWith("devtools")) {
      setTool("dev-json");
    }
  }, [nav, nav.pendingRelay, setTool]);

  const navContent = (
    <div className="flex flex-col gap-3.5 p-2.5">
      {TOOL_GROUPS.map((g) => (
        <div key={g.title} className="flex flex-col gap-0.5">
          <span className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--mote-text-tertiary)" }}>
            {g.title}
          </span>
          {g.items.map((item) => {
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`sys-tool-${item.id}`}
                onClick={() => {
                  setTool(item.id);
                  if (isNarrow) setDrawerOpen(false);
                }}
                className="mote-focus-ring flex h-8 items-center gap-2 rounded-[9px] px-2.5 text-xs font-medium cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? "var(--mote-accent-soft)" : "transparent",
                  color: active ? "var(--mote-accent-text)" : "var(--mote-text-secondary)",
                }}
              >
                <span className="shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );

  return (
    <div className="relative h-full w-full overflow-hidden">
      <SplitWorkbenchLayout
        sidebarWidthClass="w-[205px]"
        header={
          <>
            <div className="flex min-w-0 items-center gap-2 text-xs font-semibold">
              {isNarrow && (
                <button
                  type="button"
                  data-testid="sysgeek-sidebar-toggle"
                  onClick={() => setDrawerOpen((v) => !v)}
                  aria-label={drawerOpen ? "收起工具菜单" : "展开工具菜单"}
                  title={drawerOpen ? "收起工具菜单" : "展开工具菜单"}
                  className="mote-focus-ring inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] transition-colors hover:bg-[var(--mote-surface-hover)]"
                  style={{ color: "var(--mote-text-secondary)" }}
                >
                  {drawerOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
                </button>
              )}
              <span className="truncate">系统极客与开发工具台</span>
              <MoteBadge tone="accent">本地运行</MoteBadge>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {[
                { id: "7zz", label: "7-Zip", ready: avail.sevenZipReady },
                { id: "ripgrep", label: "Ripgrep", ready: avail.ripgrepReady },
                { id: "czkawka-cli", label: "Czkawka", ready: avail.czkawkaReady },
              ].map((eng) => (
                <button
                  key={eng.id}
                  type="button"
                  onClick={() => nav.navigate(MainRouteIds.engines, { highlightEngineId: eng.id })}
                  className="mote-focus-ring inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium cursor-pointer transition-colors hover:bg-[var(--mote-surface-hover)]"
                  style={{ backgroundColor: "var(--mote-surface-subtle)", color: "var(--mote-text-secondary)" }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: eng.ready ? "var(--mote-success)" : "var(--mote-border-strong)" }}
                  />
                  <span>{eng.label}</span>
                </button>
              ))}
            </div>
          </>
        }
        sidebar={isNarrow ? undefined : navContent}
      >
        <Suspense
          fallback={
            <div
              data-testid="sysgeek-suspense-fallback"
              className="flex h-full min-h-[240px] w-full items-center justify-center gap-2 text-xs"
              style={{ color: "var(--mote-text-tertiary)" }}
            >
              <Loader2 className="h-4 w-4 animate-spin" style={{ color: "var(--mote-accent)" }} />
              <span>正在按需加载极客工作台模块...</span>
            </div>
          }
        >
          {tool === "archive" && (
            <ArchiveStudio sevenZipReady={avail.sevenZipReady} initialPath={relayedArchivePath} relaySeq={relaySeq} />
          )}
          {tool === "search" && (
            <RipgrepSearchStudio ripgrepReady={avail.ripgrepReady} nativeAvailable={nativeAvailable} />
          )}
          {tool === "cleanup" && (
            <DiskCleanupStudio czkawkaReady={avail.czkawkaReady} nativeAvailable={nativeAvailable} />
          )}
          {tool === "files" && (
            <div className="h-full min-h-0 overflow-y-auto p-4">
              <FilesAndLanTab
                initialSub={filesInitialSub}
                initialAgePath={relayedAgePath}
                relaySeq={relaySeq}
                nativeAvailable={nativeAvailable}
              />
            </div>
          )}
          {tool === "dev-json" && <JsonStudioPro initialText={relayedText} relaySeq={relaySeq} />}
          {tool === "dev-convert" && <FormatConvertStudio />}
          {tool === "dev-jwt" && <JwtRegexCronStudio initialSub={jwtInitialSub} initialText={relayedText} relaySeq={relaySeq} />}
          {tool === "dev-crypto" && <CryptoIdentityStudio />}
          {tool === "dev-diff" && <DiffPipelineStudio initialSub={diffInitialSub} initialText={relayedText} relaySeq={relaySeq} />}
        </Suspense>
      </SplitWorkbenchLayout>

      {isNarrow && drawerOpen && (
        <>
          <div
            aria-hidden="true"
            data-testid="sysgeek-sidebar-backdrop"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 z-[1300] backdrop-blur-[2px]"
            style={{ backgroundColor: "var(--mote-backdrop)" }}
          />
          <aside
            data-testid="sysgeek-sidebar-drawer"
            className="fixed inset-y-0 left-0 z-[1350] flex h-full w-[220px] flex-col overflow-y-auto border-r"
            style={{
              backgroundColor: "var(--mote-rail-bg)",
              borderColor: "var(--mote-border)",
              boxShadow: "var(--mote-shadow-float)",
            }}
          >
            {navContent}
          </aside>
        </>
      )}
    </div>
  );
};
