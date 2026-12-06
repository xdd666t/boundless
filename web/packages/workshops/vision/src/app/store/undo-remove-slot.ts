import type { ImageAsset } from '../../business';
import { revokeAssetUrls } from './image-ingest';

export const UNDO_REMOVE_TTL_MS = 4500;

interface PendingRemovedSlot {
  asset: ImageAsset;
  index: number;
  wasSelected: boolean;
  toastId: string | null;
  timer: ReturnType<typeof setTimeout> | null;
}

let pendingSlot: PendingRemovedSlot | null = null;

export function hasPendingRemovedAsset(): boolean {
  return pendingSlot !== null;
}

export function flushPendingRemovedAsset(dismissToast?: (id: string) => void): void {
  const slot = pendingSlot;
  if (!slot) return;
  pendingSlot = null;
  if (slot.timer !== null) {
    clearTimeout(slot.timer);
  }
  if (slot.toastId && dismissToast) {
    dismissToast(slot.toastId);
  }
  revokeAssetUrls(slot.asset);
}

export function stagePendingRemovedAsset(params: {
  asset: ImageAsset;
  index: number;
  wasSelected: boolean;
  dismissToast?: (id: string) => void;
  onRestore: (asset: ImageAsset, index: number, wasSelected: boolean) => void;
}): {
  restore: () => boolean;
  bindToastId: (toastId: string) => void;
} {
  flushPendingRemovedAsset(params.dismissToast);

  const slot: PendingRemovedSlot = {
    asset: params.asset,
    index: params.index,
    wasSelected: params.wasSelected,
    toastId: null,
    timer: null,
  };

  slot.timer = setTimeout(() => {
    if (pendingSlot === slot) {
      flushPendingRemovedAsset(params.dismissToast);
    }
  }, UNDO_REMOVE_TTL_MS);

  pendingSlot = slot;

  return {
    bindToastId: (toastId: string) => {
      if (pendingSlot === slot) slot.toastId = toastId;
    },
    restore: () => {
      if (pendingSlot !== slot) return false;
      pendingSlot = null;
      if (slot.timer !== null) {
        clearTimeout(slot.timer);
      }
      params.onRestore(slot.asset, slot.index, slot.wasSelected);
      return true;
    },
  };
}
