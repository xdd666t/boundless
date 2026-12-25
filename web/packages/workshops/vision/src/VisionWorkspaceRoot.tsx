import './vision.css';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { useAppEnvironment } from '@boundless/workshop-sdk';
import { useScopedStore } from '@boundless/workshop-sdk';
import { useMoteNavigation } from '@boundless/workshop-sdk';
import {
  normalizeNavItemOrder,
  pictureEventBus,
  TOOL_IDS,
  type ToolId,
} from './business';
import { ExportCenterModal } from './app/modals/ExportCenterModal';
import { ImportCenterModal } from './app/modals/ImportCenterModal';
import { Sidebar } from './app/shell/sidebar/Sidebar';
import { StatsModal } from './app/modals/StatsModal';
import { StudioWorkspaceShell } from './app/shell/StudioWorkspaceShell';
import {
  createPictureStore,
  PictureStoreProvider,
  usePictureStore,
  usePictureStoreApi,
  type PictureStore,
} from './app/store/usePictureStore';
import {
  createMotePlatformBridge,
  PlatformProvider,
  setActivePlatformBridge,
  type ImportedImageFile,
} from './shared/platform';
import { sharedComputePool } from './shared/wasm';

const LEGACY_VISION_SUBTAB_MAP: Record<string, { tool: ToolId; subTab?: string }> = {
  compress: { tool: 'compress' },
  format: { tool: 'format' },
  crop: { tool: 'crop' },
  color: { tool: 'color' },
  markup: { tool: 'markup' },
  toolbox: { tool: 'toolbox' },
  compose: { tool: 'toolbox' },
  exif: { tool: 'toolbox', subTab: 'exif' },
  pipeline: { tool: 'pipeline' },
  upscale: { tool: 'upscale' },
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function hasModalOpen(pictureStore: PictureStore): boolean {
  const s = pictureStore.getState();
  if (s.importModalOpen || s.exportModalOpen || s.statsModalOpen) return true;
  if (typeof document !== 'undefined' && document.querySelector('[role="dialog"][aria-modal="true"]')) {
    return true;
  }
  return false;
}

const VisionWorkspaceContent: React.FC = () => {
  const env = useAppEnvironment();
  const nav = useMoteNavigation();
  const pictureStore = usePictureStoreApi();

  const { bridge, extras } = useMemo(() => {
    const pair = createMotePlatformBridge(env, nav);
    setActivePlatformBridge(pair.bridge);
    return pair;
  }, [env, nav]);

  const workerConcurrency = usePictureStore((s) => s.preferences.workerConcurrency);
  const [dropActive, setDropActive] = useState(false);
  const dragDepthRef = useRef(0);
  const isVisionRouteActiveRef = useRef(nav.activeRoute === 'vision');
  isVisionRouteActiveRef.current = nav.activeRoute === 'vision';

  useEffect(() => {
    setActivePlatformBridge(bridge);
    const store = pictureStore.getState();
    store.hydratePreferencesSync();
    void store.hydrateFromPlatform();
  }, [bridge, pictureStore]);

  useEffect(() => {
    sharedComputePool.setConcurrency(workerConcurrency);
  }, [workerConcurrency]);

  const handleImportFiles = useCallback(async () => {
    try {
      const files = await bridge.openImagesDialog();
      if (files.length === 0) return;
      const res = await pictureStore.getState().importFiles(files);
      const { pushToast } = pictureStore.getState();
      if (res.added.length > 0 && res.rejected.length === 0) {
        pushToast(`已导入 ${res.added.length} 张图片`, 'success');
      } else if (res.added.length > 0 && res.rejected.length > 0) {
        pushToast(`已导入 ${res.added.length} 张，跳过 ${res.rejected.length} 个不支持文件`, 'warning');
      } else if (res.rejected.length > 0) {
        pushToast(res.rejected[0]?.reason || '未识别到有效图片文件', 'warning');
      }
    } catch (err) {
      pictureStore
        .getState()
        .pushToast(err instanceof Error ? err.message : '导入本地图片失败', 'error');
    }
  }, [bridge, pictureStore]);

  const handlePasteClipboard = useCallback(async () => {
    try {
      const pasted = bridge.readClipboardImage ? await bridge.readClipboardImage() : null;
      if (!pasted) {
        pictureStore.getState().pushToast('剪贴板中未检测到图片', 'info');
        return;
      }
      const ext = pasted.mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
      const imported: ImportedImageFile = {
        fileName: `clipboard-${Date.now()}.${ext}`,
        mimeType: pasted.mimeType,
        bytes: pasted.bytes,
      };
      const res = await pictureStore.getState().importFiles([imported]);
      if (res.added.length > 0) {
        pictureStore.getState().pushToast(`已从剪贴板导入「${res.added[0]!.name}」`, 'success');
      }
    } catch (err) {
      pictureStore
        .getState()
        .pushToast(err instanceof Error ? err.message : '读取剪贴板图片失败', 'error');
    }
  }, [bridge, pictureStore]);

  useEffect(() => {
    const relay = nav.consumeRelay('vision');
    if (!relay) return;
    const store = pictureStore.getState();

    if (relay.subTab === 'search') {
      store.openOnlineSearch(relay.textPayload);
    } else if (relay.subTab) {
      const mapped = LEGACY_VISION_SUBTAB_MAP[relay.subTab];
      if (mapped) {
        store.setActiveTool(mapped.tool);
        if (mapped.subTab) {
          pictureEventBus.emit('tool:navigate-subtab', {
            toolId: mapped.tool,
            subTab: mapped.subTab,
          });
        }
      } else if ((TOOL_IDS as readonly string[]).includes(relay.subTab)) {
        store.setActiveTool(relay.subTab as ToolId);
      }
    }

    if (relay.files.length > 0) {
      void Promise.all(
        relay.files.map(async (ref): Promise<ImportedImageFile | null> => {
          try {
            const loaded = await extras.readLocalFileBytes(ref.path);
            return {
              fileName: ref.name || loaded.fileName,
              mimeType: ref.mimeType || loaded.mimeType,
              bytes: loaded.bytes,
              filePath: ref.path,
            };
          } catch {
            if (!ref.streamUrl) return null;
            try {
              const resp = await fetch(ref.streamUrl);
              if (!resp.ok) return null;
              const buf = await resp.arrayBuffer();
              return {
                fileName: ref.name,
                mimeType: ref.mimeType || resp.headers.get('content-type') || 'application/octet-stream',
                bytes: new Uint8Array(buf),
                filePath: ref.path,
              };
            } catch {
              return null;
            }
          }
        })
      ).then(async (items) => {
        const valid = items.filter((x): x is ImportedImageFile => Boolean(x));
        if (valid.length === 0) {
          pictureStore.getState().pushToast('未能读取投递的图片文件', 'warning');
          return;
        }
        const res = await pictureStore.getState().importFiles(valid);
        if (res.added.length > 0) {
          pictureStore
            .getState()
            .pushToast(
              `已接收${relay.sourceLabel ? `${relay.sourceLabel}的` : '拖入的'} ${res.added.length} 张图片`,
              'success'
            );
        } else if (res.rejected.length > 0) {
          pictureStore
            .getState()
            .pushToast(res.rejected[0]?.reason || '投递的文件格式不受支持', 'warning');
        }
      });
    }
  }, [nav, nav.pendingRelay, extras, pictureStore]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!isVisionRouteActiveRef.current) return;
      if (isEditableTarget(e.target)) return;
      const list = e.clipboardData?.items;
      if (!list) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (item && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        void pictureStore
          .getState()
          .importBrowserFiles(pastedFiles)
          .then((res) => {
            if (res.added.length > 0) {
              pictureStore.getState().pushToast(`已粘贴导入 ${res.added.length} 张图片`, 'success');
            }
          });
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [pictureStore]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isVisionRouteActiveRef.current) return;
      if (e.defaultPrevented) return;
      const mod = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();

      if (mod && !e.shiftKey && !e.altKey && keyLower === 'b') {
        if (hasModalOpen(pictureStore)) return;
        e.preventDefault();
        const s = pictureStore.getState();
        void s.updatePreferences({ sidebarCollapsed: !s.preferences.sidebarCollapsed });
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && keyLower === 'e') {
        if (hasModalOpen(pictureStore)) return;
        e.preventDefault();
        pictureStore.getState().setExportModalOpen(true);
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && (e.key === '\\' || e.code === 'Backslash')) {
        if (hasModalOpen(pictureStore)) return;
        e.preventDefault();
        pictureStore.getState().toggleFocusCanvasMode();
        return;
      }

      if (!mod && !e.altKey && !e.shiftKey && !isEditableTarget(e.target) && !hasModalOpen(pictureStore)) {
        if (e.key >= '1' && e.key <= '8') {
          const idx = Number(e.key) - 1;
          const ordered = normalizeNavItemOrder(pictureStore.getState().preferences.navItemOrder);
          const targetTool = ordered[idx];
          if (targetTool) {
            e.preventDefault();
            pictureStore.getState().setActiveTool(targetTool);
          }
          return;
        }
        if (e.key === '9') {
          e.preventDefault();
          pictureStore.getState().openOnlineSearch();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pictureStore]);

  const isNativeFileDrag = (e: React.DragEvent<HTMLDivElement>) =>
    Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e) || e.defaultPrevented) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDropActive(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e) || e.defaultPrevented) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isNativeFileDrag(e)) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDropActive(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.defaultPrevented) return;
    if (!isNativeFileDrag(e) || !e.dataTransfer?.files?.length) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setDropActive(false);
    const dropped = Array.from(e.dataTransfer.files);
    void pictureStore
      .getState()
      .importBrowserFiles(dropped)
      .then((res) => {
        const { pushToast } = pictureStore.getState();
        if (res.added.length > 0 && res.rejected.length === 0) {
          pushToast(`已拖入导入 ${res.added.length} 张图片`, 'success');
        } else if (res.added.length > 0) {
          pushToast(`已导入 ${res.added.length} 张，跳过 ${res.rejected.length} 个不支持文件`, 'warning');
        } else if (res.rejected.length > 0) {
          pushToast(res.rejected[0]?.reason || '未检测到支持的图片文件', 'warning');
        }
      });
  };

  return (
    <PlatformProvider bridge={bridge} extras={extras}>
      <div
        data-testid="mote-vision-root"
        data-mote-local-drop-zone="true"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="mote-vision-root relative flex h-full w-full overflow-hidden bg-canvas text-ink"
      >
        <Sidebar onImportFiles={() => void handleImportFiles()} />
        <StudioWorkspaceShell
          onImportFiles={() => void handleImportFiles()}
          onPasteClipboard={() => void handlePasteClipboard()}
        />

        <ImportCenterModal
          onImportFiles={() => void handleImportFiles()}
          onPasteClipboard={() => void handlePasteClipboard()}
        />
        <ExportCenterModal />
        <StatsModal />

        {dropActive && (
          <div
            aria-hidden="true"
            className="nm-animate-fade pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-canvas/80 p-6 backdrop-blur-sm"
          >
            <div className="flex flex-col items-center gap-2.5 rounded-2xl border-2 border-dashed border-accent bg-surface/95 px-10 py-8 shadow-modal">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
                <ImagePlus className="h-6 w-6" />
              </div>
              <div className="text-sm font-bold text-ink">松开鼠标，直接导入视觉工坊队列</div>
              <div className="text-xs text-ink-muted">
                支持 PNG / JPG / WebP / AVIF / JXL / HEIC / TIFF / ICO / QOI / SVG / GIF
              </div>
            </div>
          </div>
        )}
      </div>
    </PlatformProvider>
  );
};

export const VisionWorkspaceRoot: React.FC = () => {
  const pictureStore = useScopedStore(() => createPictureStore());

  return (
    <PictureStoreProvider store={pictureStore}>
      <VisionWorkspaceContent />
    </PictureStoreProvider>
  );
};
