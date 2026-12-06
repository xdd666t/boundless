import type { OfficeFileItem, TaskHistoryEntry, ToastLevel, ToolId } from '../entities';

export interface OfficeEventMap {
  'tool:open': { toolId: ToolId };
  'files:send-to-tool': { toolId: ToolId; files: OfficeFileItem[]; sourceLabel?: string };
  'tray:add-files': { files: OfficeFileItem[]; silent?: boolean };
  'toast:push': { text: string; level?: ToastLevel };
  'history:record': { entry: Omit<TaskHistoryEntry, 'id' | 'createdAt'> };
  'space:switched': { prevSpaceId: string; nextSpaceId: string };
}

type EventKey = keyof OfficeEventMap;
type EventHandler<K extends EventKey> = (payload: OfficeEventMap[K]) => void;

export function createOfficeEventBus() {
  const listeners = new Map<EventKey, Set<EventHandler<never>>>();

  return {
    on<K extends EventKey>(event: K, handler: EventHandler<K>): () => void {
      const set = listeners.get(event) ?? new Set<EventHandler<never>>();
      set.add(handler as EventHandler<never>);
      listeners.set(event, set);
      return () => {
        set.delete(handler as EventHandler<never>);
      };
    },
    emit<K extends EventKey>(event: K, payload: OfficeEventMap[K]): void {
      const set = listeners.get(event);
      if (!set) return;
      for (const fn of set) {
        (fn as EventHandler<K>)(payload);
      }
    },
    clear(): void {
      listeners.clear();
    },
  };
}

export type OfficeEventBus = ReturnType<typeof createOfficeEventBus>;
export const officeEventBus = createOfficeEventBus();
