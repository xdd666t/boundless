import { useCallback, useEffect, useMemo, useRef } from "react";
import { useAppEnvironment, useAvailabilityQuery } from "@boundless/workshop-sdk";
import { moteToast, showMoteToast } from "@boundless/workshop-sdk";
import { useScopedStore, useShallow, useStore } from "@boundless/workshop-sdk";
import { MainRouteIds, useMoteNavigation } from "@boundless/workshop-sdk";
import "../generated/rpcContract";
import { DOC_ROUTE_ID } from "../manifest";
import {
  createOfficeFileFromBytes,
  createOfficeFileFromNativeFile,
  doesToolAcceptFile,
  formatRejectedFilesNotice,
  getCompatibleToolsForExtension,
  getToolById,
  type DocEngineAvailability,
  type OfficeFileItem,
  type ToastLevel,
  type ToolId,
  type WorkflowPreferences,
  type WorkflowRuntimeContextValue,
} from "../office/business";
import { readLocalFileRefToBytes, usePlatform } from "../office/shared/platform";
import { getFileExtension } from "../office/shared/utils";
import {
  createDocWorkspaceStore,
  DEFAULT_DOC_AVAILABILITY,
  resolveRelayToolId,
} from "./docWorkspaceStore";
import { ALL_DOC_IMPORT_EXTENSIONS } from "./sidebar/docSidebarConstants";
import { useDocSidebarState } from "./sidebar/useDocSidebarState";

export function useDocWorkspaceController() {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();
  const platform = usePlatform();
  const sidebar = useDocSidebarState();
  const docStore = useScopedStore(() => createDocWorkspaceStore(env));

  const {
    activeToolId,
    lruSlots,
    pinnedToolIds,
    toolPrefs,
    toolInputs,
    localTrayItems,
    smartRoute,
  } = useStore(
    docStore,
    useShallow((s) => ({
      activeToolId: s.activeToolId,
      lruSlots: s.lruSlots,
      pinnedToolIds: s.pinnedToolIds,
      toolPrefs: s.toolPrefs,
      toolInputs: s.toolInputs,
      localTrayItems: s.localTrayItems,
      smartRoute: s.smartRoute,
    })),
  );

  const loadedGlobalTokensRef = useRef<Set<string>>(new Set());
  const loadingGlobalTokensRef = useRef<Set<string>>(new Set());

  const availQuery = useAvailabilityQuery("doc.availability", {
    enabled: nav.activeRoute === DOC_ROUTE_ID,
    select: (res): DocEngineAvailability => {
      const r = res as Partial<DocEngineAvailability>;
      return {
        pdfcpuBuiltin: true,
        paddleOcrReady: Boolean(r.paddleOcrReady),
        pandocReady: Boolean(r.pandocReady),
        typstReady: Boolean(r.typstReady),
        libreOfficeReady: Boolean(r.libreOfficeReady),
      };
    },
  });
  const avail = availQuery.data ?? DEFAULT_DOC_AVAILABILITY;

  useEffect(() => {
    const pendingRefs = nav.fileTray.filter(
      (f) =>
        !loadedGlobalTokensRef.current.has(f.token) &&
        !loadingGlobalTokensRef.current.has(f.token),
    );
    if (pendingRefs.length === 0) return;
    for (const ref of pendingRefs) loadingGlobalTokensRef.current.add(ref.token);
    void Promise.all(
      pendingRefs.map(async (ref) => {
        try {
          const bytes = await readLocalFileRefToBytes(env, ref);
          return {
            token: ref.token,
            item: createOfficeFileFromBytes({
              name: ref.name,
              bytes,
              localPath: ref.path,
              sourceLabel: ref.sourceLabel ?? "全局暂存箱",
            }),
          };
        } catch {
          return null;
        } finally {
          loadingGlobalTokensRef.current.delete(ref.token);
        }
      }),
    ).then((results) => {
      const valid: OfficeFileItem[] = [];
      for (const r of results) {
        if (!r) continue;
        loadedGlobalTokensRef.current.add(r.token);
        valid.push(r.item);
      }
      if (valid.length > 0) docStore.getState().prependLocalTrayItems(valid);
    });
  }, [nav.fileTray, env, docStore]);

  const selectTool = useCallback(
    (nextId: ToolId) => {
      docStore.getState().selectTool(nextId);
      sidebar.ensureToolVisibleInSpace(nextId);
    },
    [docStore, sidebar.ensureToolVisibleInSpace],
  );

  const sendFilesToTool = useCallback(
    (targetId: ToolId, files: OfficeFileItem[], sourceLabel?: string) => {
      docStore.getState().enqueueToolInputs(targetId, files, sourceLabel);
      selectTool(targetId);
    },
    [docStore, selectTool],
  );

  useEffect(() => {
    const relay = nav.consumeRelay(DOC_ROUTE_ID);
    if (!relay) return;
    const targetTool = resolveRelayToolId(relay.subTab, relay.files[0]?.ext);
    if (relay.files.length === 0) {
      selectTool(targetTool);
      return;
    }
    void Promise.allSettled(
      relay.files.map(async (ref) => {
        const bytes = await readLocalFileRefToBytes(env, ref);
        return createOfficeFileFromBytes({
          name: ref.name,
          bytes,
          localPath: ref.path,
          sourceLabel: relay.sourceLabel ?? "全局投递",
        });
      }),
    ).then((settled) => {
      const items: OfficeFileItem[] = [];
      let failedCount = 0;
      for (const res of settled) {
        if (res.status === "fulfilled") items.push(res.value);
        else failedCount += 1;
      }
      if (failedCount > 0) {
        showMoteToast(`已跳过 ${failedCount} 个无法读取的文件`, { tone: "warning" });
      }
      if (items.length === 0) {
        selectTool(targetTool);
        return;
      }
      const toolDef = getToolById(targetTool);
      const accepted = items.filter((item) => doesToolAcceptFile(toolDef, item.name));
      const rejected = items.filter((item) => !doesToolAcceptFile(toolDef, item.name));
      if (accepted.length > 0) {
        sendFilesToTool(targetTool, accepted, relay.sourceLabel);
        if (rejected.length > 0) {
          showMoteToast(
            formatRejectedFilesNotice(toolDef.shortName, rejected.map((r) => r.name)),
            { tone: "warning" },
          );
        }
        return;
      }
      const firstExt = items[0]?.extension;
      const fallback = firstExt ? getCompatibleToolsForExtension(firstExt, targetTool)[0] : undefined;
      if (fallback) {
        const fallbackAccepted = items.filter((item) => doesToolAcceptFile(fallback, item.name));
        const fallbackRejected = items.filter((item) => !doesToolAcceptFile(fallback, item.name));
        sendFilesToTool(fallback.id, fallbackAccepted, relay.sourceLabel);
        if (fallbackRejected.length > 0) {
          showMoteToast(
            formatRejectedFilesNotice(fallback.shortName, fallbackRejected.map((r) => r.name)),
            { tone: "warning" },
          );
        } else {
          showMoteToast(`已自动转入「${fallback.shortName}」处理 ${fallbackAccepted.length} 个文件`, {
            tone: "info",
          });
        }
        return;
      }
      showMoteToast(
        formatRejectedFilesNotice(toolDef.shortName, items.map((r) => r.name)),
        { tone: "warning" },
      );
    });
  }, [nav, nav.pendingRelay, env, selectTool, sendFilesToTool]);

  const stageItemsToRefs = useCallback(
    async (files: readonly OfficeFileItem[]) => {
      const refs = await Promise.all(
        files.map(async (item) => {
          if (item.localPath) {
            const regs = await env.backend.registerLocalFiles([item.localPath]);
            return regs[0] ?? null;
          }
          const copy = new ArrayBuffer(item.bytes.byteLength);
          new Uint8Array(copy).set(item.bytes);
          return env.backend.stageFile(new File([copy], item.name, { type: item.mimeType }));
        }),
      );
      return refs.filter((r): r is NonNullable<typeof r> => r !== null);
    },
    [env],
  );

  const addToTray = useCallback(
    (files: OfficeFileItem[], silent = false) => {
      if (files.length === 0) return;
      docStore.getState().prependLocalTrayItems(files);
      const hasGlobalTray = nav.canOpenFileTray !== false;
      if (hasGlobalTray) {
        void stageItemsToRefs(files)
          .then((valid) => {
            for (const r of valid) loadedGlobalTokensRef.current.add(r.token);
            if (valid.length === files.length) {
              nav.addToFileTray(valid, "文档与 Office 工坊");
              if (!silent) showMoteToast(`已将 ${files.length} 个文件存入暂存箱`);
            } else if (valid.length > 0) {
              nav.addToFileTray(valid, "文档与 Office 工坊");
              if (!silent) {
                showMoteToast(
                  `已保留在本工坊暂存，部分文件同步至宿主暂存箱失败（${valid.length}/${files.length}）`,
                  { tone: "warning" },
                );
              }
            } else if (!silent) {
              showMoteToast("已保留在本工坊暂存，同步至宿主暂存箱失败", {
                tone: "warning",
              });
            }
          })
          .catch((err) => {
            if (!silent) {
              const reason =
                err instanceof Error && err.message.trim() ? `：${err.message.trim()}` : "";
              showMoteToast(`已保留在本工坊暂存，同步至宿主暂存箱失败${reason}`, {
                tone: "warning",
              });
            }
          });
      } else if (!silent) {
        showMoteToast(`已将 ${files.length} 个文件保留在本工坊暂存`);
      }
    },
    [docStore, stageItemsToRefs, nav],
  );

  const relayToExternalAge = useCallback(
    (files: OfficeFileItem[]) => {
      if (files.length === 0) return;
      void stageItemsToRefs(files)
        .then((valid) => {
          if (valid.length > 0) {
            nav.relayToWorkshop({
              targetRoute: "sysgeek",
              subTab: "files:age",
              files: valid,
              sourceLabel: "文档与 Office 工坊",
            });
          } else {
            showMoteToast("跨工坊投递失败：未生成有效文件引用", { tone: "error" });
          }
        })
        .catch((err) => {
          showMoteToast(err instanceof Error ? err.message : "跨工坊投递失败，请重试", {
            tone: "error",
          });
        });
    },
    [stageItemsToRefs, nav],
  );

  useEffect(() => {
    if (nav.activeRoute !== DOC_ROUTE_ID) return;
    const onPaste = (e: ClipboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.isContentEditable) return;
      const nativeFiles = Array.from(e.clipboardData?.items ?? [])
        .filter((it) => it.kind === "file")
        .map((it) => it.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (nativeFiles.length === 0) return;
      e.preventDefault();
      void Promise.all(nativeFiles.map((f) => createOfficeFileFromNativeFile(f, "local"))).then(
        (officeFiles) => {
          const curToolId = docStore.getState().activeToolId;
          const currentTool = getToolById(curToolId);
          if (officeFiles.every((f) => doesToolAcceptFile(currentTool, f.name))) {
            sendFilesToTool(curToolId, officeFiles, "剪贴板粘贴");
            showMoteToast(`已从剪贴板载入 ${officeFiles.length} 个文件`);
          } else {
            docStore.getState().triggerSmartRoute(officeFiles, "global-paste");
          }
        },
      );
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [nav.activeRoute, docStore, sendFilesToTool]);

  const activeTool = getToolById(activeToolId);

  const handleDroppedFiles = useCallback(
    async (dropped: readonly File[]) => {
      if (dropped.length === 0) return;
      const curToolId = docStore.getState().activeToolId;
      const curTool = getToolById(curToolId);
      const accepted: OfficeFileItem[] = [];
      const routable: OfficeFileItem[] = [];
      const unsupported: string[] = [];
      for (const file of dropped) {
        if (doesToolAcceptFile(curTool, file.name)) {
          accepted.push(await createOfficeFileFromNativeFile(file, "local"));
        } else if (getCompatibleToolsForExtension(getFileExtension(file.name), curTool.id).length > 0) {
          routable.push(await createOfficeFileFromNativeFile(file, "local"));
        } else {
          unsupported.push(file.name);
        }
      }
      if (accepted.length > 0) sendFilesToTool(curToolId, accepted, "工作区拖入");
      if (routable.length > 0) docStore.getState().triggerSmartRoute(routable, "canvas-drop");
      if (unsupported.length > 0) {
        const label = curTool.acceptedExtensions.map((ext) => ext.toUpperCase()).join("/");
        showMoteToast(formatRejectedFilesNotice(label, unsupported));
      }
    },
    [docStore, sendFilesToTool],
  );

  const handleDropFilesToTool = useCallback(
    async (dropped: readonly File[], targetToolId: ToolId) => {
      if (dropped.length === 0) return;
      const targetTool = getToolById(targetToolId);
      const accepted: OfficeFileItem[] = [];
      const routable: OfficeFileItem[] = [];
      const unsupported: string[] = [];
      for (const file of dropped) {
        if (doesToolAcceptFile(targetTool, file.name)) {
          accepted.push(await createOfficeFileFromNativeFile(file, "local"));
        } else if (getCompatibleToolsForExtension(getFileExtension(file.name), targetTool.id).length > 0) {
          routable.push(await createOfficeFileFromNativeFile(file, "local"));
        } else {
          unsupported.push(file.name);
        }
      }
      if (accepted.length > 0) {
        sendFilesToTool(targetToolId, accepted, "侧栏拖入");
        showMoteToast(`已送入「${targetTool.shortName}」（${accepted.length} 个文件）`);
      }
      if (routable.length > 0) docStore.getState().triggerSmartRoute(routable, "wrong-format");
      if (unsupported.length > 0) {
        const label = targetTool.acceptedExtensions.map((ext) => ext.toUpperCase()).join("/");
        showMoteToast(formatRejectedFilesNotice(label, unsupported));
      }
    },
    [docStore, sendFilesToTool],
  );

  const handleImportFromDialog = useCallback(async () => {
    try {
      const picked = await platform.openFileDialog({
        title: "导入本地文档或图片",
        multiple: true,
        binary: true,
        filters: [{ name: "支持的文档与图片", extensions: [...ALL_DOC_IMPORT_EXTENSIONS] }],
      });
      if (!picked || picked.length === 0) return;
      const items: OfficeFileItem[] = [];
      for (const res of picked) {
        const bytes =
          res.bytes ?? (res.content !== undefined ? new TextEncoder().encode(res.content) : null);
        if (!bytes) continue;
        items.push(
          createOfficeFileFromBytes({
            name: res.fileName,
            bytes,
            localPath: res.filePath,
            sourceLabel: "侧栏导入",
          }),
        );
      }
      if (items.length === 0) return;
      const curToolId = docStore.getState().activeToolId;
      const curTool = getToolById(curToolId);
      const accepted: OfficeFileItem[] = [];
      const routable: OfficeFileItem[] = [];
      const unsupported: string[] = [];
      for (const item of items) {
        if (doesToolAcceptFile(curTool, item.name)) {
          accepted.push(item);
        } else if (getCompatibleToolsForExtension(item.extension, curTool.id).length > 0) {
          routable.push(item);
        } else {
          unsupported.push(item.name);
        }
      }
      if (accepted.length > 0) {
        sendFilesToTool(curToolId, accepted, "侧栏导入");
        showMoteToast(`已导入 ${accepted.length} 个文件到「${curTool.shortName}」`);
      }
      if (routable.length > 0) docStore.getState().triggerSmartRoute(routable, "wrong-format");
      if (unsupported.length > 0) {
        const label = curTool.acceptedExtensions.map((ext) => ext.toUpperCase()).join("/");
        showMoteToast(formatRejectedFilesNotice(label, unsupported));
      }
    } catch (err) {
      showMoteToast(err instanceof Error ? err.message : "导入本地文档失败");
    }
  }, [platform, docStore, sendFilesToTool]);

  const clearToolInputs = useCallback(
    (id: ToolId) => docStore.getState().clearToolInputs(id),
    [docStore],
  );
  const togglePinTool = useCallback(
    (id: ToolId) => docStore.getState().togglePinTool(id),
    [docStore],
  );
  const dismissSmartRoute = useCallback(
    () => docStore.getState().dismissSmartRoute(),
    [docStore],
  );
  const updateToolPrefs = useCallback(
    (toolId: ToolId, patch: Record<string, unknown>) => docStore.getState().updateToolPrefs(toolId, patch),
    [docStore],
  );
  const triggerSmartRoute = useCallback(
    (files: OfficeFileItem[], reason: "wrong-format" | "canvas-drop" | "global-paste") =>
      docStore.getState().triggerSmartRoute(files, reason),
    [docStore],
  );

  const toolQueueCounts = useMemo(() => {
    const counts: Partial<Record<ToolId, number>> = {};
    for (const [id, list] of Object.entries(toolInputs)) {
      if (list && list.length > 0) counts[id as ToolId] = list.length;
    }
    return counts;
  }, [toolInputs]);

  const workflowPrefs = useMemo<WorkflowPreferences>(
    () => ({
      defaultImageDpi: 144,
      defaultExportNaming: "suffix",
      autoAddOutputToTray: false,
      zipMultipleOutputs: true,
    }),
    [],
  );

  const trayFileIds = useMemo(() => new Set(localTrayItems.map((f) => f.id)), [localTrayItems]);

  const baseRuntime = useMemo<WorkflowRuntimeContextValue>(
    () => ({
      workflowPrefs,
      toolPrefs,
      updateToolPrefs,
      trayFileIds,
      onOpenTray: nav.openFileTray,
      onSmartRouteFiles: triggerSmartRoute,
      docAvailability: avail,
      onOpenEngines: (engineId) => nav.navigate(MainRouteIds.engines, { highlightEngineId: engineId }),
      onShowInFolder: (p) =>
        void env.backend.call("host.showInFolder", { path: p }).catch((err) => {
          showMoteToast(err instanceof Error ? err.message : "定位输出目录失败", { tone: "error" });
        }),
      onRelayToExternalAge: relayToExternalAge,
    }),
    [
      workflowPrefs,
      toolPrefs,
      updateToolPrefs,
      trayFileIds,
      nav,
      triggerSmartRoute,
      avail,
      env,
      relayToExternalAge,
    ],
  );

  return {
    docStore,
    nav,
    avail,
    sidebar,
    activeToolId,
    activeTool,
    lruSlots,
    pinnedToolIds,
    toolInputs,
    toolQueueCounts,
    localTrayItems,
    smartRoute,
    workflowPrefs,
    baseRuntime,
    selectTool,
    sendFilesToTool,
    clearToolInputs,
    addToTray,
    togglePinTool,
    handleDroppedFiles,
    handleDropFilesToTool,
    handleImportFromDialog,
    dismissSmartRoute,
    pushToast: (text: string, level: ToastLevel = "info") => {
      moteToast[level](text);
    },
  };
}
