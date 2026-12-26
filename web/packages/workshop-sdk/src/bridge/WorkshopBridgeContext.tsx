import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  isHostToWorkshopMessage,
  type BoundlessHostAction,
  type BoundlessHostCapabilities,
  type BoundlessRelayedFile,
  type BoundlessRelayPayload,
  type BoundlessThemeTokens,
  type WorkshopToHostMessage,
} from "@boundless/fusion";

export interface WorkshopBridgeState {
  readonly embedded: boolean;
  readonly channel: string;
  readonly initialized: boolean;
  readonly nativeBackend: boolean;
  readonly active: boolean;
  readonly theme: BoundlessThemeTokens;
  readonly hostCapabilities: BoundlessHostCapabilities;
  readonly pendingRelay: BoundlessRelayPayload | null;
  readonly highlightEngineId: string | null;
  readonly jobDrawerRequestSeq: number;
  readonly closeJobDrawerRequestSeq: number;
  readonly reconnectRequestSeq: number;
  readonly consumePendingRelay: () => BoundlessRelayPayload | null;
  readonly clearHighlightEngine: () => void;
  readonly emitNavigateWorkshop: (workshopId: string, opts?: { subTab?: string; highlightEngineId?: string }) => void;
  readonly emitRelayFiles: (payload: Omit<BoundlessRelayPayload, "id">) => void;
  readonly emitAddToFileTray: (files: readonly BoundlessRelayedFile[], sourceLabel?: string) => void;
  readonly emitToast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
  readonly emitOpenCommandPalette: () => void;
  readonly emitOpenSettings: () => void;
  readonly emitJobStatus: (activeCount: number) => void;
  readonly requestHostAction: (action: BoundlessHostAction, params?: Record<string, unknown>) => Promise<unknown>;
}

const DEFAULT_THEME: BoundlessThemeTokens = {
  themeMode: "system",
  resolvedDark: false,
  accentColor: "#2563EB",
  fontSize: 14,
  uiScale: 100,
};

const WorkshopBridgeContext = createContext<WorkshopBridgeState | null>(null);

export interface WorkshopBridgeProviderProps {
  readonly workshopId: string;
  readonly embedded: boolean;
  readonly channel: string;
  readonly defaultNativeBackend?: boolean;
  readonly onBackendConfigured?: (cfg: { apiBaseUrl?: string; sessionToken?: string; nativeBackend: boolean }) => void;
  readonly children: React.ReactNode;
}

export const WorkshopBridgeProvider: React.FC<WorkshopBridgeProviderProps> = ({
  workshopId,
  embedded,
  channel,
  defaultNativeBackend = false,
  onBackendConfigured,
  children,
}) => {
  const [initialized, setInitialized] = useState(!embedded);
  const [nativeBackend, setNativeBackend] = useState(defaultNativeBackend);
  const [active, setActive] = useState(true);
  const [theme, setTheme] = useState<BoundlessThemeTokens>(DEFAULT_THEME);
  const [hostCapabilities, setHostCapabilities] = useState<BoundlessHostCapabilities>({});
  const [pendingRelay, setPendingRelay] = useState<BoundlessRelayPayload | null>(null);
  const [highlightEngineId, setHighlightEngineId] = useState<string | null>(null);
  const [jobDrawerRequestSeq, setJobDrawerRequestSeq] = useState(0);
  const [closeJobDrawerRequestSeq, setCloseJobDrawerRequestSeq] = useState(0);
  const [reconnectRequestSeq, setReconnectRequestSeq] = useState(0);

  const pendingRelayRef = useRef<BoundlessRelayPayload | null>(null);
  const parentOriginRef = useRef<string>("*");
  const reqSeqRef = useRef(0);
  const navSeqRef = useRef(0);
  const pendingRequestsRef = useRef(
    new Map<string, { resolve: (val: unknown) => void; reject: (err: Error) => void }>(),
  );
  const onBackendConfiguredRef = useRef(onBackendConfigured);
  onBackendConfiguredRef.current = onBackendConfigured;

  const postToHost = useCallback(
    (msg: WorkshopToHostMessage) => {
      if (!embedded || typeof window === "undefined" || !window.parent || window.parent === window) {
        return;
      }
      window.parent.postMessage(msg, parentOriginRef.current || "*");
    },
    [embedded],
  );

  useEffect(() => {
    if (!embedded || typeof window === "undefined") return;

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      if (!isHostToWorkshopMessage(event.data)) return;
      const msg = event.data;
      if (msg.channel !== channel) return;
      if (event.origin && event.origin !== "null") {
        parentOriginRef.current = event.origin;
      }

      switch (msg.type) {
        case "boundless:init":
          setInitialized(true);
          setNativeBackend(Boolean(msg.nativeBackend));
          setActive(Boolean(msg.active));
          setTheme(msg.theme);
          setHostCapabilities(msg.hostCapabilities ?? {});
          if (msg.initialRelay) {
            pendingRelayRef.current = msg.initialRelay;
            setPendingRelay(msg.initialRelay);
          } else if (msg.initialSubTab) {
            const initRelay: BoundlessRelayPayload = {
              id: `init-subtab-${++navSeqRef.current}-${Date.now()}`,
              targetWorkshopId: workshopId,
              subTab: msg.initialSubTab,
              files: [],
            };
            pendingRelayRef.current = initRelay;
            setPendingRelay(initRelay);
          }
          if (msg.highlightEngineId) setHighlightEngineId(msg.highlightEngineId);
          onBackendConfiguredRef.current?.({
            apiBaseUrl: msg.apiBaseUrl,
            sessionToken: msg.sessionToken,
            nativeBackend: Boolean(msg.nativeBackend),
          });
          break;
        case "boundless:theme":
          setTheme(msg.theme);
          break;
        case "boundless:visibility":
          setActive(Boolean(msg.active));
          break;
        case "boundless:relay":
          pendingRelayRef.current = msg.payload;
          setPendingRelay(msg.payload);
          break;
        case "boundless:navigate-subtab":
          if (msg.highlightEngineId !== undefined) {
            setHighlightEngineId(msg.highlightEngineId ?? null);
          }
          if (msg.subTab) {
            const nextRelay: BoundlessRelayPayload = {
              id: `subtab-${++navSeqRef.current}-${Date.now()}`,
              targetWorkshopId: workshopId,
              subTab: msg.subTab,
              files: [],
            };
            pendingRelayRef.current = nextRelay;
            setPendingRelay(nextRelay);
          }
          break;
        case "boundless:open-job-drawer":
          setJobDrawerRequestSeq((n) => n + 1);
          break;
        case "boundless:close-job-drawer":
          setCloseJobDrawerRequestSeq((n) => n + 1);
          break;
        case "boundless:reconnect":
          setReconnectRequestSeq((n) => n + 1);
          break;
        case "boundless:host-response": {
          const entry = pendingRequestsRef.current.get(msg.requestId);
          if (!entry) return;
          pendingRequestsRef.current.delete(msg.requestId);
          if (msg.ok) {
            entry.resolve(msg.result);
          } else {
            entry.reject(new Error(msg.error || "HOST_REQUEST_FAILED"));
          }
          break;
        }
      }
    };

    window.addEventListener("message", onMessage);
    postToHost({ type: "boundless:ready", channel, workshopId });

    return () => {
      window.removeEventListener("message", onMessage);
      for (const [, p] of pendingRequestsRef.current) {
        p.reject(new Error("BRIDGE_CLOSED"));
      }
      pendingRequestsRef.current.clear();
    };
  }, [embedded, channel, workshopId, postToHost]);

  // 嵌入态把 Ctrl+K 透明转发给宿主命令面板
  useEffect(() => {
    if (!embedded || !active || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        postToHost({ type: "boundless:open-command-palette", channel });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [embedded, active, channel, postToHost]);

  const consumePendingRelay = useCallback((): BoundlessRelayPayload | null => {
    const captured = pendingRelayRef.current;
    if (!captured) return null;
    pendingRelayRef.current = null;
    setPendingRelay(null);
    return captured;
  }, []);

  const clearHighlightEngine = useCallback(() => {
    setHighlightEngineId(null);
  }, []);

  const emitNavigateWorkshop = useCallback(
    (targetId: string, opts?: { subTab?: string; highlightEngineId?: string }) => {
      postToHost({
        type: "boundless:navigate-workshop",
        channel,
        workshopId: targetId,
        subTab: opts?.subTab,
        highlightEngineId: opts?.highlightEngineId,
      });
    },
    [channel, postToHost],
  );

  const emitRelayFiles = useCallback(
    (payload: Omit<BoundlessRelayPayload, "id">) => {
      postToHost({ type: "boundless:relay-files", channel, payload });
    },
    [channel, postToHost],
  );

  const emitAddToFileTray = useCallback(
    (files: readonly BoundlessRelayedFile[], sourceLabel?: string) => {
      postToHost({ type: "boundless:add-to-file-tray", channel, files, sourceLabel });
    },
    [channel, postToHost],
  );

  const emitToast = useCallback(
    (message: string, tone?: "info" | "success" | "warning" | "error") => {
      postToHost({ type: "boundless:toast", channel, message, tone });
    },
    [channel, postToHost],
  );

  const emitOpenCommandPalette = useCallback(() => {
    postToHost({ type: "boundless:open-command-palette", channel });
  }, [channel, postToHost]);

  const emitOpenSettings = useCallback(() => {
    postToHost({ type: "boundless:open-settings", channel });
  }, [channel, postToHost]);

  const emitJobStatus = useCallback(
    (activeCount: number) => {
      postToHost({ type: "boundless:job-status", channel, activeCount });
    },
    [channel, postToHost],
  );

  const requestHostAction = useCallback(
    (action: BoundlessHostAction, params?: Record<string, unknown>): Promise<unknown> => {
      if (!embedded || !hostCapabilities.nativeDialogs) {
        return Promise.reject(new Error("HOST_UNSUPPORTED"));
      }
      const requestId = `hr-${++reqSeqRef.current}-${Date.now()}`;
      return new Promise((resolve, reject) => {
        pendingRequestsRef.current.set(requestId, { resolve, reject });
        postToHost({
          type: "boundless:host-request",
          channel,
          requestId,
          action,
          params,
        });
        setTimeout(() => {
          const entry = pendingRequestsRef.current.get(requestId);
          if (entry) {
            pendingRequestsRef.current.delete(requestId);
            entry.reject(new Error("HOST_REQUEST_TIMEOUT"));
          }
        }, 60_000);
      });
    },
    [embedded, hostCapabilities.nativeDialogs, channel, postToHost],
  );

  const value = useMemo<WorkshopBridgeState>(
    () => ({
      embedded,
      channel,
      initialized,
      nativeBackend,
      active,
      theme,
      hostCapabilities,
      pendingRelay,
      highlightEngineId,
      jobDrawerRequestSeq,
      closeJobDrawerRequestSeq,
      reconnectRequestSeq,
      consumePendingRelay,
      clearHighlightEngine,
      emitNavigateWorkshop,
      emitRelayFiles,
      emitAddToFileTray,
      emitToast,
      emitOpenCommandPalette,
      emitOpenSettings,
      emitJobStatus,
      requestHostAction,
    }),
    [
      embedded,
      channel,
      initialized,
      nativeBackend,
      active,
      theme,
      hostCapabilities,
      pendingRelay,
      highlightEngineId,
      jobDrawerRequestSeq,
      closeJobDrawerRequestSeq,
      reconnectRequestSeq,
      consumePendingRelay,
      clearHighlightEngine,
      emitNavigateWorkshop,
      emitRelayFiles,
      emitAddToFileTray,
      emitToast,
      emitOpenCommandPalette,
      emitOpenSettings,
      emitJobStatus,
      requestHostAction,
    ],
  );

  return <WorkshopBridgeContext.Provider value={value}>{children}</WorkshopBridgeContext.Provider>;
};

export function useWorkshopBridge(): WorkshopBridgeState | null {
  return useContext(WorkshopBridgeContext);
}
