import React, { useEffect, useRef, useSyncExternalStore } from "react";
import type { BoundlessHostClient, BoundlessHostSnapshot } from "../hostClient";
import { getBoundlessIconDef } from "../icons";
import {
  mountBoundlessWorkshop,
  type BoundlessMountCallbacks,
  type BoundlessMountedHandle,
} from "../mount";
import type {
  BoundlessHostCapabilities,
  BoundlessRelayPayload,
  BoundlessThemeTokens,
  BoundlessWorkshopManifest,
} from "../protocol";

export function useBoundlessHost(client: BoundlessHostClient): BoundlessHostSnapshot {
  return useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
}

export const BoundlessIcon: React.FC<{
  readonly iconKey: string;
  readonly size?: number;
  readonly strokeWidth?: number;
  readonly className?: string;
}> = ({ iconKey, size = 18, strokeWidth = 1.75, className }) => {
  const def = getBoundlessIconDef(iconKey);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={def.viewBox}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {def.paths.map((d, idx) => (
        <path key={idx} d={d} />
      ))}
    </svg>
  );
};

export interface BoundlessWorkshopSurfaceProps {
  readonly endpoint: string;
  readonly workshop: BoundlessWorkshopManifest;
  readonly sessionToken?: string;
  readonly nativeBackend: boolean;
  readonly theme: BoundlessThemeTokens;
  readonly active?: boolean;
  readonly hostCapabilities?: BoundlessHostCapabilities;
  readonly pendingRelay?: BoundlessRelayPayload | null;
  readonly subTab?: string | null;
  readonly highlightEngineId?: string | null;
  readonly readyTimeoutMs?: number;
  readonly openJobDrawerSeq?: number;
  readonly closeJobDrawerSeq?: number;
  readonly reconnectSeq?: number;
  readonly onError?: (error: Error, workshopId: string) => void;
  readonly callbacks?: BoundlessMountCallbacks;
  readonly className?: string;
}

export const BoundlessWorkshopSurface: React.FC<BoundlessWorkshopSurfaceProps> = ({
  endpoint,
  workshop,
  sessionToken,
  nativeBackend,
  theme,
  active = true,
  hostCapabilities,
  pendingRelay,
  subTab,
  highlightEngineId,
  readyTimeoutMs,
  openJobDrawerSeq = 0,
  closeJobDrawerSeq = 0,
  reconnectSeq = 0,
  onError,
  callbacks,
  className,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<BoundlessMountedHandle | null>(null);
  const callbacksRef = useRef(callbacks);
  const onErrorRef = useRef(onError);
  const lastSyncedNavRef = useRef<{ subTab: string | null; highlightEngineId: string | null }>({
    subTab: null,
    highlightEngineId: null,
  });
  const lastJobDrawerSeqRef = useRef(0);
  const lastCloseJobDrawerSeqRef = useRef(closeJobDrawerSeq);
  const lastReconnectSeqRef = useRef(reconnectSeq);
  const [mountError, setMountError] = React.useState<string | null>(null);
  callbacksRef.current = callbacks;
  onErrorRef.current = onError;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setMountError(null);
    let handle: BoundlessMountedHandle;
    try {
      handle = mountBoundlessWorkshop(el, {
        endpoint,
        workshop,
        sessionToken,
        nativeBackend,
        theme,
        active,
        hostCapabilities,
        initialRelay: pendingRelay ?? null,
        initialSubTab: subTab ?? null,
        highlightEngineId: highlightEngineId ?? null,
        readyTimeoutMs,
        callbacks: {
          onReady: (id) => callbacksRef.current?.onReady?.(id),
          onError: (err, id) => {
            onErrorRef.current?.(err, id);
            callbacksRef.current?.onError?.(err, id);
          },
          onNavigateWorkshop: (id, opts) => callbacksRef.current?.onNavigateWorkshop?.(id, opts),
          onRelayFiles: (payload) => callbacksRef.current?.onRelayFiles?.(payload),
          onAddToFileTray: (files, src) => callbacksRef.current?.onAddToFileTray?.(files, src),
          onToast: (msg, tone) => callbacksRef.current?.onToast?.(msg, tone),
          onOpenCommandPalette: () => callbacksRef.current?.onOpenCommandPalette?.(),
          onOpenSettings: () => callbacksRef.current?.onOpenSettings?.(),
          onJobStatus: (count) => callbacksRef.current?.onJobStatus?.(count),
          onHostRequest: (action, params) => {
            const fn = callbacksRef.current?.onHostRequest;
            if (!fn) return Promise.reject(new Error("HOST_UNSUPPORTED"));
            return fn(action, params);
          },
        },
      });
    } catch (err) {
      const normalized = err instanceof Error ? err : new Error(String(err));
      setMountError(normalized.message);
      onErrorRef.current?.(normalized, workshop.id);
      callbacksRef.current?.onError?.(normalized, workshop.id);
      return;
    }
    handleRef.current = handle;
    lastSyncedNavRef.current = {
      subTab: subTab ?? null,
      highlightEngineId: highlightEngineId ?? null,
    };
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
    // 仅在端点 / 工坊 ID / 令牌 / 超时变化时重建 iframe，主题、可见性与无损轻重连均通过 Bridge 实时同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, workshop.id, workshop.entryPath, sessionToken, nativeBackend, readyTimeoutMs]);

  useEffect(() => {
    handleRef.current?.updateTheme(theme);
  }, [theme]);

  useEffect(() => {
    handleRef.current?.setActive(active);
  }, [active]);

  useEffect(() => {
    if (pendingRelay && pendingRelay.targetWorkshopId === workshop.id) {
      handleRef.current?.relayFiles(pendingRelay);
    }
  }, [pendingRelay, workshop.id]);

  useEffect(() => {
    const nextSubTab = subTab ?? null;
    const nextHighlight = highlightEngineId ?? null;
    if (
      lastSyncedNavRef.current.subTab === nextSubTab &&
      lastSyncedNavRef.current.highlightEngineId === nextHighlight
    ) {
      return;
    }
    lastSyncedNavRef.current = {
      subTab: nextSubTab,
      highlightEngineId: nextHighlight,
    };
    if (nextSubTab || nextHighlight) {
      handleRef.current?.navigateSubTab(nextSubTab ?? undefined, nextHighlight);
    }
  }, [subTab, highlightEngineId]);

  useEffect(() => {
    if (openJobDrawerSeq > lastJobDrawerSeqRef.current) {
      lastJobDrawerSeqRef.current = openJobDrawerSeq;
      handleRef.current?.openJobDrawer();
    }
  }, [openJobDrawerSeq]);

  useEffect(() => {
    if (closeJobDrawerSeq > lastCloseJobDrawerSeqRef.current) {
      lastCloseJobDrawerSeqRef.current = closeJobDrawerSeq;
      handleRef.current?.closeJobDrawer();
    }
  }, [closeJobDrawerSeq]);

  useEffect(() => {
    if (reconnectSeq > lastReconnectSeqRef.current) {
      lastReconnectSeqRef.current = reconnectSeq;
      handleRef.current?.reconnect();
    }
  }, [reconnectSeq]);

  return (
    <div
      ref={containerRef}
      data-boundless-surface={workshop.id}
      className={className}
      style={{ width: "100%", height: "100%", overflow: "hidden", position: "relative" }}
    >
      {mountError ? (
        <div
          role="alert"
          data-boundless-mount-error={workshop.id}
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
            textAlign: "center",
            fontSize: "12px",
            color: theme.resolvedDark ? "#9fb0c8" : "#4b5563",
            backgroundColor: theme.resolvedDark ? "#0f131b" : "#f6f7f9",
          }}
        >
          {mountError}
        </div>
      ) : null}
    </div>
  );
};
