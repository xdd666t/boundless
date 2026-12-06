import type {
  OfficeFileItem,
  TaskHistoryEntry,
  ToastLevel,
  ToolId,
  WorkflowPreferences,
} from './types';

export interface ToolWorkspaceProps {
  toolId: ToolId;
  pendingFiles: readonly OfficeFileItem[];
  onConsumePendingFiles: () => void;
  trayFiles: readonly OfficeFileItem[];
  onAddToTray: (files: OfficeFileItem[], silent?: boolean) => void;
  onRelayToTool: (toolId: ToolId, files: OfficeFileItem[]) => void;
  onRecordHistory: (entry: Omit<TaskHistoryEntry, 'id' | 'createdAt'>) => void;
  onToast: (text: string, level?: ToastLevel) => void;
  workflowPrefs?: Readonly<WorkflowPreferences>;
}
