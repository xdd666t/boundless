import type { ToolId } from '../entities/imageAsset';

export interface PictureEventMap {
  'queue:imported': { count: number; assetIds: string[] };
  'queue:selected': { assetId: string | null };
  'asset:processed': { assetId: string; toolId: ToolId; savedBytes: number };
  'tool:changed': { toolId: ToolId };
  'tool:navigate-subtab': { toolId: ToolId; subTab: string };
  'recipe:apply': { recipeId: string };
  'preset:apply': { presetId: string };
}

type EventHandler<T> = (payload: T) => void;

class TypedEventBus<Events extends object> {
  private listeners = new Map<keyof Events, Set<EventHandler<unknown>>>();
  private sticky = new Map<keyof Events, unknown>();

  on<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): () => void {
    const set = this.listeners.get(event) ?? new Set<EventHandler<unknown>>();
    set.add(handler as EventHandler<unknown>);
    this.listeners.set(event, set);
    return () => this.off(event, handler);
  }

  off<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): void {
    this.listeners.get(event)?.delete(handler as EventHandler<unknown>);
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) {
      if (event === 'tool:navigate-subtab' || event === 'recipe:apply' || event === 'preset:apply') {
        this.sticky.set(event, payload);
      }
      return;
    }
    this.sticky.delete(event);
    for (const handler of Array.from(set)) {
      (handler as EventHandler<Events[K]>)(payload);
    }
  }

  consumeSticky<K extends keyof Events>(event: K): Events[K] | null {
    if (!this.sticky.has(event)) return null;
    const val = this.sticky.get(event) as Events[K];
    this.sticky.delete(event);
    return val;
  }

  clear(): void {
    this.listeners.clear();
    this.sticky.clear();
  }
}

export const pictureEventBus = new TypedEventBus<PictureEventMap>();
