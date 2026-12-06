import { type BoundlessManifest } from "./protocol";
export interface DiscoverManifestOptions {
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
    readonly fetchImpl?: typeof fetch;
}
export declare function normalizeBoundlessEndpoint(rawEndpoint: string): string;
export declare function resolveWorkshopEntryUrl(endpoint: string, entryPath: string, channel: string): string;
/**
 * 从任意 Boundless 端点（本地 boundlessd 或纯静态 Web 部署）发现无界清单。
 */
export declare function discoverBoundlessManifest(rawEndpoint: string, opts?: DiscoverManifestOptions): Promise<BoundlessManifest>;
//# sourceMappingURL=discovery.d.ts.map