import React, { createContext, useContext } from 'react';
import type {
  DocEngineAvailability,
  OfficeFileItem,
  ToolId,
  ToolPreferencesMap,
  WorkflowPreferences,
} from '../entities/types';

export type SmartRouteReason = 'wrong-format' | 'canvas-drop' | 'global-paste';

export interface ToolPrefUpdateOptions {
  immediate?: boolean;
}

export interface WorkflowRuntimeContextValue {
  workflowPrefs?: Readonly<WorkflowPreferences>;
  toolPrefs?: Readonly<ToolPreferencesMap>;
  updateToolPrefs?: (
    toolId: ToolId,
    patch: Record<string, unknown>,
    options?: ToolPrefUpdateOptions
  ) => void;
  trayFileIds?: ReadonlySet<string>;
  onOpenTray?: () => void;
  isWorkspaceActive?: boolean;
  onSmartRouteFiles?: (files: OfficeFileItem[], reason: SmartRouteReason) => void;
  docAvailability?: Readonly<DocEngineAvailability>;
  onOpenEngines?: (engineId?: string) => void;
  onShowInFolder?: (path: string) => void;
  onRelayToExternalAge?: (files: OfficeFileItem[]) => void;
}

const WorkflowRuntimeContext = createContext<WorkflowRuntimeContextValue>({});

export interface WorkflowRuntimeProviderProps {
  value: WorkflowRuntimeContextValue;
  children: React.ReactNode;
}

export const WorkflowRuntimeProvider: React.FC<WorkflowRuntimeProviderProps> = ({
  value,
  children,
}) => (
  <WorkflowRuntimeContext.Provider value={value}>{children}</WorkflowRuntimeContext.Provider>
);

export function useWorkflowRuntime(): WorkflowRuntimeContextValue {
  return useContext(WorkflowRuntimeContext);
}
