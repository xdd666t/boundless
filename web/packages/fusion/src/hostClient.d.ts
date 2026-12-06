import type { BoundlessManifest, BoundlessWorkshopManifest } from "./protocol";
export type BoundlessConnectionStatus = "unmounted" | "connecting" | "mounted" | "error";
export interface BoundlessHostSnapshot {
    readonly status: BoundlessConnectionStatus;
    readonly endpoint: string | null;
    readonly sessionToken?: string;
    readonly manifest: BoundlessManifest | null;
    readonly enabledWorkshopIds: readonly string[];
    readonly activeWorkshops: readonly BoundlessWorkshopManifest[];
    readonly error: string | null;
}
export interface ConnectBoundlessOptions {
    readonly endpoint: string;
    readonly sessionToken?: string;
    readonly enabledWorkshopIds?: readonly string[];
    readonly includeNativeOnlyInWebMode?: boolean;
    readonly fetchImpl?: typeof fetch;
}
/**
 * BoundlessHostClient 是无界融合框架的宿主级状态机：
 * 负责连接/发现清单、筛选启用工坊节点，以及运行期一键热卸载。
 */
export declare class BoundlessHostClient {
    private snapshot;
    private includeNativeOnly;
    private readonly listeners;
    getSnapshot: () => BoundlessHostSnapshot;
    subscribe: (listener: () => void) => (() => void);
    private emit;
    private recomputeActive;
    connect(opts: ConnectBoundlessOptions): Promise<BoundlessHostSnapshot>;
    setEnabledWorkshops(ids: readonly string[]): void;
    toggleWorkshop(id: string): void;
    uninstall(): void;
}
//# sourceMappingURL=hostClient.d.ts.map