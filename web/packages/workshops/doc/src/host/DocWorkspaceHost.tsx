import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, Cpu, Inbox, LayoutGrid, Loader2, MoreHorizontal, Pin, ShieldCheck } from "lucide-react";
import { MainRouteIds, useAppEnvironment } from "@boundless/workshop-sdk";
import { DOC_ROUTE_ID } from "../manifest";
import {
  createOfficeFileFromNativeFile,
  getToolById,
  SidebarToggleButton,
  WorkflowRuntimeProvider,
  WorkspaceFooterBar,
  type OfficeFileItem,
  type ToastLevel,
  type ToolId,
  type ToolWorkspaceProps,
  type WorkflowPreferences,
  type WorkflowRuntimeContextValue,
} from "../office/business";
import { MoteAnchoredSurface } from "@boundless/workshop-sdk";
import { cn } from "../office/shared/utils";
import { DocSidebar } from "./sidebar/DocSidebar";
import { hasVisibleDocFloatingOverlay, useDocNarrowViewport } from "./sidebar/useDocSidebarOverlay";
import { DocWorkspaceStoreContext } from "./docWorkspaceStore";
import { SmartRouteBar } from "./SmartRouteBar";
import { ToolCatalogDrawer } from "./ToolCatalogDrawer";
import { useDocWorkspaceController } from "./useDocWorkspaceController";
import { WorkspaceToolSwitcher } from "./WorkspaceToolSwitcher";

const WORKSPACE_REGISTRY: Record<ToolId, React.LazyExoticComponent<React.FC<ToolWorkspaceProps>>> = {
  "pdf-to-image": lazy(() => import("../office/features/pdf-to-image").then((m) => ({ default: m.PdfToImageWorkspace }))),
  "image-to-pdf": lazy(() => import("../office/features/image-to-pdf").then((m) => ({ default: m.ImageToPdfWorkspace }))),
  "pdf-pages": lazy(() => import("../office/features/pdf-pages").then((m) => ({ default: m.PdfPagesWorkspace }))),
  "pdf-compress": lazy(() => import("../office/features/pdf-compress").then((m) => ({ default: m.PdfCompressWorkspace }))),
  "pdf-security": lazy(() => import("../office/features/pdf-security").then((m) => ({ default: m.PdfSecurityWorkspace }))),
  "pdf-watermark-stamp": lazy(() => import("../office/features/pdf-watermark-stamp").then((m) => ({ default: m.PdfWatermarkStampWorkspace }))),
  "pdf-imposition": lazy(() => import("../office/features/pdf-imposition").then((m) => ({ default: m.PdfImpositionWorkspace }))),
  "pdf-convert": lazy(() => import("../office/features/pdf-convert").then((m) => ({ default: m.PdfConvertWorkspace }))),
  "word-studio": lazy(() => import("../office/features/word-studio").then((m) => ({ default: m.WordStudioWorkspace }))),
  "excel-studio": lazy(() => import("../office/features/excel-studio").then((m) => ({ default: m.ExcelStudioWorkspace }))),
  "ppt-studio": lazy(() => import("../office/features/ppt-studio").then((m) => ({ default: m.PptStudioWorkspace }))),
  "doc-diff": lazy(() => import("../office/features/doc-diff").then((m) => ({ default: m.DocDiffWorkspace }))),
  "privacy-scrub": lazy(() => import("../office/features/privacy-scrub").then((m) => ({ default: m.PrivacyScrubWorkspace }))),
  "doc-ocr": lazy(() => import("../office/features/doc-ocr").then((m) => ({ default: m.DocOcrWorkspace }))),
  "doc-engine-convert": lazy(() => import("../office/features/doc-engine-convert").then((m) => ({ default: m.DocEngineConvertWorkspace }))),
};

function isNativeFileDrag(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes("Files");
}

const KeepAliveWorkspaceSlot: React.FC<{
  slotId: ToolId;
  isActive: boolean;
  pendingFiles: readonly OfficeFileItem[];
  trayFiles: readonly OfficeFileItem[];
  workflowPrefs: WorkflowPreferences;
  baseRuntime: WorkflowRuntimeContextValue;
  onConsumePending: (toolId: ToolId) => void;
  onAddToTray: (files: OfficeFileItem[], silent?: boolean) => void;
  onRelayToTool: (targetId: ToolId, files: OfficeFileItem[], sourceLabel: string) => void;
  onToast: (text: string, level?: ToastLevel) => void;
}> = ({
  slotId,
  isActive,
  pendingFiles,
  trayFiles,
  workflowPrefs,
  baseRuntime,
  onConsumePending,
  onAddToTray,
  onRelayToTool,
  onToast,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollTopRef = useRef(0);
  const LazyWorkspace = WORKSPACE_REGISTRY[slotId];
  const slotTool = getToolById(slotId);

  useLayoutEffect(() => {
    const el = containerRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (!el) return;
    if (!isActive) {
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement && el.contains(activeEl)) activeEl.blur();
    }
    el.inert = !isActive;
    if (isActive && scrollTopRef.current > 0) el.scrollTop = scrollTopRef.current;
  }, [isActive]);

  const slotRuntime = useMemo<WorkflowRuntimeContextValue>(
    () => ({ ...baseRuntime, isWorkspaceActive: isActive }),
    [baseRuntime, isActive],
  );

  const handleConsume = useCallback(() => onConsumePending(slotId), [onConsumePending, slotId]);

  return (
    <div
      ref={containerRef}
      data-workspace-slot={slotId}
      data-workspace-active={isActive ? "true" : "false"}
      onScroll={(e) => {
        if (isActive) scrollTopRef.current = e.currentTarget.scrollTop;
      }}
      className={cn("om-scroll-stable min-h-0 flex-1 overflow-y-auto px-5 py-4", !isActive && "hidden")}
    >
      <div className="om-animate-fade mx-auto max-w-5xl">
        <WorkflowRuntimeProvider value={slotRuntime}>
          <Suspense
            fallback={
              <div className="flex min-h-[280px] flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-sidebar/40 text-xs text-ink-muted">
                <Loader2 className="h-5 w-5 animate-spin text-accent-ink" />
                <span>正在按需加载本地离线工坊模块...</span>
              </div>
            }
          >
            <LazyWorkspace
              toolId={slotId}
              pendingFiles={pendingFiles}
              onConsumePendingFiles={handleConsume}
              trayFiles={trayFiles}
              onAddToTray={onAddToTray}
              onRelayToTool={(targetId, files) => onRelayToTool(targetId, files, slotTool.shortName)}
              onRecordHistory={() => {}}
              onToast={onToast}
              workflowPrefs={workflowPrefs}
            />
          </Suspense>
        </WorkflowRuntimeProvider>
      </div>
    </div>
  );
};

export const DocWorkspaceHost: React.FC = () => {
  const env = useAppEnvironment();
  const ctrl = useDocWorkspaceController();
  const isNarrow = useDocNarrowViewport();
  const subscribeNative = useCallback(
    (listener: () => void) =>
      typeof env.backend.subscribeNativeState === "function"
        ? env.backend.subscribeNativeState(listener)
        : () => {},
    [env.backend],
  );
  const getNativeSnapshot = useCallback(
    () =>
      typeof env.backend.isNativeBackendAvailable === "function"
        ? env.backend.isNativeBackendAvailable()
        : true,
    [env.backend],
  );
  const nativeBackend = useSyncExternalStore(subscribeNative, getNativeSnapshot, getNativeSnapshot);
  const [narrowDrawerOpen, setNarrowDrawerOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [trayDropActive, setTrayDropActive] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isNarrow && narrowDrawerOpen) setNarrowDrawerOpen(false);
  }, [isNarrow, narrowDrawerOpen]);

  const handleToggleSidebar = useCallback(() => {
    if (isNarrow) setNarrowDrawerOpen((v) => !v);
    else ctrl.sidebar.toggleSidebarCollapsed();
  }, [isNarrow, ctrl.sidebar]);

  useEffect(() => {
    if (ctrl.nav.activeRoute !== DOC_ROUTE_ID) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        if (catalogOpen || hasVisibleDocFloatingOverlay(true)) return;
        e.preventDefault();
        handleToggleSidebar();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ctrl.nav.activeRoute, catalogOpen, handleToggleSidebar]);

  const isPinned = ctrl.pinnedToolIds.includes(ctrl.activeToolId);
  const showHeaderToolSwitcher = isNarrow || ctrl.sidebar.sidebarCollapsed;
  const acceptedExtsUpper = ctrl.activeTool.acceptedExtensions.map((e) => e.toUpperCase());
  const acceptedFormatsLabel = `支持格式：${acceptedExtsUpper.join(" · ")}`;
  const acceptedFormatsCompact =
    acceptedExtsUpper.length > 4
      ? `支持 ${acceptedExtsUpper.slice(0, 3).join(" / ")} 等 ${acceptedExtsUpper.length} 种格式`
      : acceptedFormatsLabel;

  const footerDepStatus = (() => {
    if (!nativeBackend && (ctrl.activeToolId === "doc-ocr" || ctrl.activeToolId === "doc-engine-convert")) {
      return {
        ready: false,
        text: "未连接本地引擎",
        title: "当前为纯 Web 模式，请先连接本地引擎后使用",
        engineId: ctrl.activeToolId === "doc-ocr" ? "paddleocr-json" : "pandoc",
      };
    }
    if (ctrl.activeToolId === "doc-ocr" && !ctrl.avail.paddleOcrReady) {
      return {
        ready: false,
        text: "需先安装 PaddleOCR",
        title: "点击前往引擎中心安装 PaddleOCR-json",
        engineId: "paddleocr-json",
      };
    }
    if (ctrl.activeToolId === "doc-engine-convert") {
      const missing: string[] = [];
      if (!ctrl.avail.pandocReady) missing.push("Pandoc");
      if (!ctrl.avail.typstReady) missing.push("Typst");
      if (!ctrl.avail.libreOfficeReady) missing.push("LibreOffice");
      if (missing.length === 3) {
        return {
          ready: false,
          text: "需先安装转换或排版引擎",
          title: "点击前往引擎中心安装 Pandoc、Typst 或探测 LibreOffice",
          engineId: "pandoc",
        };
      }
      if (missing.length > 0) {
        return {
          ready: false,
          text: `部分引擎未安装（缺 ${missing.join("、")}）`,
          title: `未检测到：${missing.join("、")}，点击前往引擎中心管理`,
          engineId: !ctrl.avail.pandocReady ? "pandoc" : !ctrl.avail.typstReady ? "typst" : "libreoffice",
        };
      }
    }
    return {
      ready: true,
      text: "本地离线就绪",
      title: "当前工具依赖已就绪，文件在本地处理",
      engineId: undefined,
    };
  })();

  const handleFooterTrayDrop = async (e: React.DragEvent<HTMLButtonElement>) => {
    if (!isNativeFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setTrayDropActive(false);
    const dropped = Array.from(e.dataTransfer?.files ?? []);
    if (dropped.length === 0) return;
    const items = await Promise.all(
      dropped.map(async (f) => ({ ...(await createOfficeFileFromNativeFile(f, "local")), sourceLabel: "底栏直拖入箱" })),
    );
    ctrl.addToTray(items, false);
  };

  return (
    <DocWorkspaceStoreContext.Provider store={ctrl.docStore}>
      <div
        data-mote-local-drop-zone="true"
        data-testid="doc-workspace-host"
      onDragOver={(e) => {
        if (e.defaultPrevented || !isNativeFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      }}
      onDrop={(e) => {
        if (e.defaultPrevented || !isNativeFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        void ctrl.handleDroppedFiles(Array.from(e.dataTransfer?.files ?? []));
      }}
      className="relative flex h-full w-full overflow-hidden bg-canvas text-ink"
    >
      <DocSidebar
        isNarrow={isNarrow}
        narrowDrawerOpen={narrowDrawerOpen}
        sidebarCollapsed={ctrl.sidebar.sidebarCollapsed}
        sidebarWidth={ctrl.sidebar.sidebarWidth}
        activeSpace={ctrl.sidebar.sidebarSpace}
        navCollapsed={ctrl.sidebar.navCollapsed}
        activeToolId={ctrl.activeToolId}
        orderedToolIds={ctrl.sidebar.orderedToolIds}
        isCustomNavOrder={ctrl.sidebar.isCustomNavOrder}
        keptToolIds={ctrl.lruSlots}
        toolQueueCounts={ctrl.toolQueueCounts}
        availability={ctrl.avail}
        onCloseNarrowDrawer={() => setNarrowDrawerOpen(false)}
        onCommitWidth={ctrl.sidebar.setSidebarWidth}
        onChangeSpace={ctrl.sidebar.setSidebarSpace}
        onToggleNavOpen={ctrl.sidebar.toggleNavCollapsed}
        onSelectTool={ctrl.selectTool}
        onUpdateNavOrder={ctrl.sidebar.updateNavOrder}
        onResetNavOrder={() => {
          ctrl.sidebar.resetNavOrder();
          ctrl.pushToast("已恢复默认文档工坊排序");
        }}
        onImportFiles={() => void ctrl.handleImportFromDialog()}
        onDropFilesToTool={(files, targetId) => void ctrl.handleDropFilesToTool(files, targetId)}
        onOpenCatalog={() => setCatalogOpen(true)}
        onOpenCommandPalette={ctrl.nav.openCommandPalette}
        onOpenEngines={() => ctrl.nav.navigate(MainRouteIds.engines)}
        canOpenSettings={ctrl.nav.canOpenSettings !== false}
        onOpenSettings={() => ctrl.nav.navigate(MainRouteIds.settings)}
      />

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
        <header className="flex h-[50px] shrink-0 items-center justify-between gap-2 border-b border-line/80 bg-canvas/95 px-3">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <SidebarToggleButton
              inline
              collapsed={isNarrow ? !narrowDrawerOpen : ctrl.sidebar.sidebarCollapsed}
              onToggle={handleToggleSidebar}
            />
            {showHeaderToolSwitcher ? (
              <WorkspaceToolSwitcher
                activeTool={ctrl.activeTool}
                pinnedToolIds={ctrl.pinnedToolIds}
                keptToolIds={ctrl.lruSlots}
                toolQueueCounts={ctrl.toolQueueCounts}
                onSelectTool={ctrl.selectTool}
                onOpenCommandPalette={ctrl.nav.openCommandPalette}
              />
            ) : (
              <h1
                data-testid="doc-active-tool-title"
                className="truncate text-[14px] font-bold text-ink"
                title={ctrl.activeTool.name}
              >
                {ctrl.activeTool.name}
              </h1>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!isNarrow && ctrl.sidebar.sidebarCollapsed && (
              <button
                type="button"
                data-testid="doc-catalog-trigger"
                onClick={() => setCatalogOpen(true)}
                className="om-btn-secondary h-7 shrink-0 whitespace-nowrap px-2.5 py-0 text-2xs"
              >
                <LayoutGrid className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
                <span>全部工坊</span>
                <span className="hidden sm:inline">(15)</span>
              </button>
            )}

            <button
              ref={moreBtnRef}
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              className={cn("om-icon-btn h-7 w-7 shrink-0", moreOpen && "bg-surface-hover text-ink")}
              title="当前工坊更多操作"
              aria-label="当前工坊更多操作"
              aria-expanded={moreOpen}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            <MoteAnchoredSurface
              open={moreOpen}
              anchor={moreBtnRef.current}
              ignoreOutsideRefs={[moreBtnRef]}
              onClose={() => setMoreOpen(false)}
              side="bottom"
              align="end"
              sideOffset={6}
              role="menu"
              ariaLabel="当前工坊操作"
              className="om-animate-menu w-[184px] rounded-xl border border-line bg-surface p-1.5 shadow-popover"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  ctrl.togglePinTool(ctrl.activeToolId);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition-colors hover:bg-surface-hover"
              >
                <Pin className={cn("h-3.5 w-3.5 shrink-0", isPinned ? "text-accent-ink" : "text-ink-muted")} />
                <span>{isPinned ? "取消置顶速切" : "置顶到常用速切"}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  setCatalogOpen(true);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition-colors hover:bg-surface-hover"
              >
                <LayoutGrid className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                <span>全部工坊全景 (15)</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  ctrl.nav.navigate(MainRouteIds.engines);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-ink transition-colors hover:bg-surface-hover"
              >
                <Cpu className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                <span>管理外置引擎</span>
              </button>
            </MoteAnchoredSurface>
          </div>
        </header>

        {ctrl.lruSlots.map((slotId) => (
          <KeepAliveWorkspaceSlot
            key={slotId}
            slotId={slotId}
            isActive={slotId === ctrl.activeToolId}
            pendingFiles={ctrl.toolInputs[slotId] ?? []}
            trayFiles={ctrl.localTrayItems}
            workflowPrefs={ctrl.workflowPrefs}
            baseRuntime={ctrl.baseRuntime}
            onConsumePending={ctrl.clearToolInputs}
            onAddToTray={ctrl.addToTray}
            onRelayToTool={ctrl.sendFilesToTool}
            onToast={ctrl.pushToast}
          />
        ))}

        {ctrl.smartRoute && (
          <SmartRouteBar
            routeId={ctrl.smartRoute.id}
            files={ctrl.smartRoute.files}
            reason={ctrl.smartRoute.reason}
            activeToolId={ctrl.activeToolId}
            onRouteToTool={(targetId, files) => ctrl.sendFilesToTool(targetId, files, "智能路由")}
            onAddToTray={(files) => ctrl.addToTray(files, false)}
            onDismiss={ctrl.dismissSmartRoute}
          />
        )}

        <WorkspaceFooterBar>
          <div className="flex min-w-0 items-center gap-2">
            {footerDepStatus.ready ? (
              <span
                title={footerDepStatus.title}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-emerald-700 dark:text-emerald-300"
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                {footerDepStatus.text}
              </span>
            ) : (
              <button
                type="button"
                title={footerDepStatus.title}
                onClick={() =>
                  ctrl.nav.navigate(MainRouteIds.engines, {
                    highlightEngineId: footerDepStatus.engineId,
                  })
                }
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap font-medium text-amber-700 transition-opacity hover:opacity-80 dark:text-amber-300"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {footerDepStatus.text}
              </button>
            )}
            <span aria-hidden="true" className="h-3 w-px shrink-0 bg-ink-muted/60" />
            <span className="truncate text-ink-subtle" title={acceptedFormatsLabel}>
              {acceptedFormatsCompact}
            </span>
          </div>

          <button
            type="button"
            data-testid="doc-footer-tray-btn"
            onClick={ctrl.nav.openFileTray}
            onDragEnter={(e) => {
              if (!isNativeFileDrag(e)) return;
              e.preventDefault();
              e.stopPropagation();
              setTrayDropActive(true);
            }}
            onDragOver={(e) => {
              if (!isNativeFileDrag(e)) return;
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
              if (!trayDropActive) setTrayDropActive(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setTrayDropActive(false);
            }}
            onDrop={(e) => void handleFooterTrayDrop(e)}
            title={
              ctrl.nav.canOpenFileTray !== false
                ? "打开全局文件暂存箱（支持直接拖入本地文件）"
                : "本工坊暂存文件（支持直接拖入本地文件）"
            }
            className={cn(
              "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-0.5 text-2xs font-medium transition-colors",
              trayDropActive ? "bg-accent-soft text-accent-ink ring-2 ring-accent" : "text-ink-muted hover:bg-surface-hover hover:text-ink",
            )}
          >
            <Inbox className="h-3.5 w-3.5 text-accent-ink" />
            <span>
              {trayDropActive
                ? "释放入暂存"
                : ctrl.nav.canOpenFileTray !== false
                  ? `全局暂存箱 ${Math.max(ctrl.nav.fileTray.length, ctrl.localTrayItems.length)}`
                  : `本工坊暂存 ${ctrl.localTrayItems.length}`}
            </span>
          </button>
        </WorkspaceFooterBar>
      </main>

      <ToolCatalogDrawer
        open={catalogOpen}
        activeToolId={ctrl.activeToolId}
        pinnedToolIds={ctrl.pinnedToolIds}
        keptToolIds={ctrl.lruSlots}
        availability={ctrl.avail}
        onClose={() => setCatalogOpen(false)}
        onSelectTool={ctrl.selectTool}
        onTogglePin={ctrl.togglePinTool}
        onOpenEngines={(engineId) => ctrl.nav.navigate(MainRouteIds.engines, { highlightEngineId: engineId })}
      />
      </div>
    </DocWorkspaceStoreContext.Provider>
  );
};
