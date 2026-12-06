import type { BoundlessRelayedFile, BoundlessWorkshopManifest } from "./protocol";
export type BoundlessFileKind = "image" | "pdf" | "office" | "video" | "audio" | "archive" | "text" | "other";
export declare function classifyBoundlessFileExt(extOrName: string): BoundlessFileKind;
export interface BoundlessDropSuggestion {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly targetWorkshopId: string;
    readonly subTab?: string;
    readonly engineId?: string;
    readonly badge: string;
}
export interface BoundlessFileTrayTarget {
    readonly workshopId: string;
    readonly subTab?: string;
    readonly label: string;
}
export interface BoundlessSniffHit {
    readonly id: string;
    readonly kind: string;
    readonly label: string;
    readonly confidence: number;
    readonly preview: string;
    readonly copyValue?: string;
    readonly targetWorkshopId: string;
    readonly targetSubTab?: string;
}
export declare function matchBoundlessDroppedFiles(workshops: readonly BoundlessWorkshopManifest[], fileNames: readonly string[], nativeBackend: boolean): BoundlessDropSuggestion[];
export declare function matchBoundlessFileTrayTargets(workshops: readonly BoundlessWorkshopManifest[], files: readonly Pick<BoundlessRelayedFile, "name" | "ext">[], nativeBackend: boolean): BoundlessFileTrayTarget[];
export declare function sniffBoundlessSmartText(workshops: readonly BoundlessWorkshopManifest[], rawInput: string): BoundlessSniffHit[];
//# sourceMappingURL=matchers.d.ts.map