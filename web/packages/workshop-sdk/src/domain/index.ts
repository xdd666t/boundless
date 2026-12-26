export type EngineCategory = "all" | "vision" | "doc" | "media" | "system";
export type EngineStatus = "builtin" | "ready" | "not_installed" | "installing" | "error";

export interface EngineSpec {
  readonly id: string;
  readonly name: string;
  readonly category: Exclude<EngineCategory, "all">;
  readonly tier: "builtin" | "sidecar" | "system_probe";
  readonly license: string;
  readonly summary: string;
  readonly repoUrl: string;
  readonly approxSizeMB: number;
}

export interface EngineStatusSnapshot {
  readonly spec: EngineSpec;
  readonly status: EngineStatus;
  readonly source: "builtin" | "managed" | "system_path" | "custom_path" | "";
  readonly binaryPath: string;
  readonly versionText: string;
  readonly diskBytes: number;
  readonly installJobId?: string;
  readonly lastError?: string;
  readonly customPath?: string;
  readonly customPathMissing?: boolean;
  readonly canUninstall: boolean;
  readonly canInstallAuto: boolean;
}

export interface ModelSpec {
  readonly id: string;
  readonly name: string;
  readonly engineId: string;
  readonly category: "media" | "vision" | "doc";
  readonly summary: string;
  readonly license: string;
  readonly approxSizeMB: number;
  readonly downloadUrl: string;
  readonly archiveName: string;
  readonly requiredFiles: readonly string[];
}

export interface ModelStatusSnapshot {
  readonly spec: ModelSpec;
  readonly status: "ready" | "not_installed" | "installing" | "error";
  readonly modelDir: string;
  readonly diskBytes: number;
  readonly installJobId?: string;
  readonly lastError?: string;
  readonly canUninstall: boolean;
}

export interface EngineHubSnapshot {
  readonly platformKey: string;
  readonly enginesDir: string;
  readonly totalDiskBytes: number;
  readonly readyCount: number;
  readonly totalCount: number;
  readonly engines: readonly EngineStatusSnapshot[];
  readonly models?: readonly ModelStatusSnapshot[];
}

export interface JobRecord {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  readonly progress: number;
  readonly stage: string;
  readonly detail: string;
  readonly outputPath: string;
  readonly errorMessage: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}
