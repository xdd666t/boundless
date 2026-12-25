export const BOUNDLESS_PROTOCOL_VERSION = "1.0" as const;

export type BoundlessThemeMode = "system" | "light" | "dark";

export interface BoundlessThemeTokens {
  readonly themeMode: BoundlessThemeMode;
  readonly resolvedDark: boolean;
  readonly accentColor: string;
  readonly fontSize: 14 | 16 | 18;
  readonly uiScale: number;
}

export interface BoundlessCapabilities {
  readonly nativeBackend: boolean;
  readonly fileStream: boolean;
  readonly engineHub: boolean;
}

export interface BoundlessCommandEntry {
  readonly id: string;
  readonly label: string;
  readonly shortLabel?: string;
  readonly description: string;
  readonly category: string;
  readonly keywords: readonly string[];
  readonly targetRoute: string;
  readonly subTab?: string;
}

export interface BoundlessDropRule {
  readonly id: string;
  readonly matchKinds: readonly string[];
  readonly titleTemplate: string;
  readonly subtitle: string;
  readonly subTab?: string;
  readonly engineId?: string;
  readonly badge: string;
  readonly requiresNative?: boolean;
}

export interface BoundlessFileTrayRule {
  readonly matchKinds: readonly string[];
  readonly subTab?: string;
  readonly label: string;
}

export interface BoundlessWorkshopManifest {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly iconKey: string;
  readonly iconSvg?: string;
  readonly order: number;
  readonly defaultPinned: boolean;
  readonly engineCategory?: string;
  readonly requiresNativeBackend: boolean;
  readonly nativeEnhancedTools?: readonly string[];
  readonly keywords: readonly string[];
  readonly entryPath: string;
  readonly commandEntries?: readonly BoundlessCommandEntry[];
  readonly dropRules?: readonly BoundlessDropRule[];
  readonly fileTrayRules?: readonly BoundlessFileTrayRule[];
  readonly smartSniffPresets?: readonly string[];
}

export interface BoundlessManifest {
  readonly protocolVersion: string;
  readonly moduleId: string;
  readonly moduleName: string;
  readonly version: string;
  readonly capabilities: BoundlessCapabilities;
  readonly runtimeEntryUrl: string;
  readonly workshops: readonly BoundlessWorkshopManifest[];
}

export interface BoundlessRelayedFile {
  readonly token?: string;
  readonly path?: string;
  readonly name: string;
  readonly ext: string;
  readonly sizeBytes: number;
  readonly mimeType: string;
  readonly streamUrl?: string;
  readonly addedAt?: number;
  readonly sourceLabel?: string;
  readonly bytes?: ArrayBuffer;
}

export interface BoundlessRelayPayload {
  readonly id: string;
  readonly targetWorkshopId: string;
  readonly subTab?: string;
  readonly files: readonly BoundlessRelayedFile[];
  readonly textPayload?: string;
  readonly sourceLabel?: string;
}

export interface BoundlessHostCapabilities {
  readonly nativeDialogs?: boolean;
  readonly commandPalette?: boolean;
  readonly fileTray?: boolean;
  readonly settingsRoute?: boolean;
  readonly hostToast?: boolean;
}

export type BoundlessHostAction =
  | "pickFile"
  | "pickFiles"
  | "pickDirectory"
  | "saveFileAs"
  | "openPath"
  | "showInFolder"
  | "openExternal"
  | "writeClipboard"
  | "readClipboard";

export type HostToWorkshopMessage =
  | {
      readonly type: "boundless:init";
      readonly protocolVersion: typeof BOUNDLESS_PROTOCOL_VERSION;
      readonly channel: string;
      readonly apiBaseUrl?: string;
      readonly sessionToken?: string;
      readonly nativeBackend: boolean;
      readonly theme: BoundlessThemeTokens;
      readonly active: boolean;
      readonly hostCapabilities: BoundlessHostCapabilities;
      readonly initialRelay?: BoundlessRelayPayload | null;
      readonly initialSubTab?: string | null;
      readonly highlightEngineId?: string | null;
    }
  | {
      readonly type: "boundless:theme";
      readonly channel: string;
      readonly theme: BoundlessThemeTokens;
    }
  | {
      readonly type: "boundless:visibility";
      readonly channel: string;
      readonly active: boolean;
    }
  | {
      readonly type: "boundless:relay";
      readonly channel: string;
      readonly payload: BoundlessRelayPayload;
    }
  | {
      readonly type: "boundless:navigate-subtab";
      readonly channel: string;
      readonly subTab?: string;
      readonly highlightEngineId?: string | null;
    }
  | {
      readonly type: "boundless:open-job-drawer";
      readonly channel: string;
    }
  | {
      readonly type: "boundless:close-job-drawer";
      readonly channel: string;
    }
  | {
      readonly type: "boundless:reconnect";
      readonly channel: string;
    }
  | {
      readonly type: "boundless:host-response";
      readonly channel: string;
      readonly requestId: string;
      readonly ok: boolean;
      readonly result?: unknown;
      readonly error?: string;
    };

export type WorkshopToHostMessage =
  | {
      readonly type: "boundless:ready";
      readonly channel: string;
      readonly workshopId: string;
    }
  | {
      readonly type: "boundless:navigate-workshop";
      readonly channel: string;
      readonly workshopId: string;
      readonly subTab?: string;
      readonly highlightEngineId?: string;
    }
  | {
      readonly type: "boundless:relay-files";
      readonly channel: string;
      readonly payload: Omit<BoundlessRelayPayload, "id">;
    }
  | {
      readonly type: "boundless:add-to-file-tray";
      readonly channel: string;
      readonly files: readonly BoundlessRelayedFile[];
      readonly sourceLabel?: string;
    }
  | {
      readonly type: "boundless:toast";
      readonly channel: string;
      readonly message: string;
      readonly tone?: "info" | "success" | "warning" | "error";
    }
  | {
      readonly type: "boundless:open-command-palette";
      readonly channel: string;
    }
  | {
      readonly type: "boundless:open-settings";
      readonly channel: string;
    }
  | {
      readonly type: "boundless:job-status";
      readonly channel: string;
      readonly activeCount: number;
    }
  | {
      readonly type: "boundless:host-request";
      readonly channel: string;
      readonly requestId: string;
      readonly action: BoundlessHostAction;
      readonly params?: Record<string, unknown>;
    };

export function isWorkshopToHostMessage(data: unknown): data is WorkshopToHostMessage {
  if (!data || typeof data !== "object") return false;
  const candidate = data as { type?: unknown; channel?: unknown };
  return (
    typeof candidate.type === "string" &&
    candidate.type.startsWith("boundless:") &&
    typeof candidate.channel === "string"
  );
}

export function isHostToWorkshopMessage(data: unknown): data is HostToWorkshopMessage {
  if (!data || typeof data !== "object") return false;
  const candidate = data as { type?: unknown; channel?: unknown };
  return (
    typeof candidate.type === "string" &&
    candidate.type.startsWith("boundless:") &&
    typeof candidate.channel === "string"
  );
}
