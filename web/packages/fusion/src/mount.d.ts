import { type BoundlessHostAction, type BoundlessHostCapabilities, type BoundlessRelayedFile, type BoundlessRelayPayload, type BoundlessThemeTokens, type BoundlessWorkshopManifest } from "./protocol";
export interface BoundlessMountCallbacks {
    readonly onReady?: (workshopId: string) => void;
    readonly onNavigateWorkshop?: (workshopId: string, opts?: {
        subTab?: string;
        highlightEngineId?: string;
    }) => void;
    readonly onRelayFiles?: (payload: Omit<BoundlessRelayPayload, "id">) => void;
    readonly onAddToFileTray?: (files: readonly BoundlessRelayedFile[], sourceLabel?: string) => void;
    readonly onToast?: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
    readonly onOpenCommandPalette?: () => void;
    readonly onOpenSettings?: () => void;
    readonly onJobStatus?: (activeCount: number) => void;
    readonly onHostRequest?: (action: BoundlessHostAction, params?: Record<string, unknown>) => Promise<unknown>;
}
export interface MountBoundlessWorkshopOptions {
    readonly endpoint: string;
    readonly workshop: BoundlessWorkshopManifest;
    readonly sessionToken?: string;
    readonly nativeBackend: boolean;
    readonly theme: BoundlessThemeTokens;
    readonly active?: boolean;
    readonly hostCapabilities?: BoundlessHostCapabilities;
    readonly initialRelay?: BoundlessRelayPayload | null;
    readonly highlightEngineId?: string | null;
    readonly callbacks?: BoundlessMountCallbacks;
}
export interface BoundlessMountedHandle {
    readonly channel: string;
    readonly iframe: HTMLIFrameElement;
    readonly updateTheme: (theme: BoundlessThemeTokens) => void;
    readonly setActive: (active: boolean) => void;
    readonly relayFiles: (payload: BoundlessRelayPayload) => void;
    readonly navigateSubTab: (subTab?: string, highlightEngineId?: string | null) => void;
    readonly destroy: () => void;
}
/**
 * 框架无关的命令式无界工坊挂载器：React / Vue / Svelte / 原生 HTML 均可一行挂载与销毁。
 */
export declare function mountBoundlessWorkshop(container: HTMLElement, opts: MountBoundlessWorkshopOptions): BoundlessMountedHandle;
//# sourceMappingURL=mount.d.ts.map