import { createScopedStoreContext, createStore, type StoreApi } from '@boundless/workshop-sdk';
import { createPreferencesSlice } from './preferences-slice';
import { createQueueSlice } from './queue-slice';
import type { PictureStoreState } from './store-types';
import { createWorkspaceSlice } from './workspace-slice';

export type PictureStore = StoreApi<PictureStoreState>;

export function createPictureStore(): PictureStore {
  return createStore<PictureStoreState>()((...args) => ({
    ...createQueueSlice(...args),
    ...createWorkspaceSlice(...args),
    ...createPreferencesSlice(...args),
  }));
}

export const PictureStoreContext = createScopedStoreContext<PictureStoreState, PictureStore>(
  'PictureStore',
);

export const PictureStoreProvider = PictureStoreContext.Provider;
export const usePictureStoreApi = PictureStoreContext.useStoreApi;
export const usePictureStore = PictureStoreContext.useSelector;
export const usePictureStoreShallow = PictureStoreContext.useShallowSelector;

export {
  flushPendingRemovedAsset,
  hasPendingRemovedAsset,
  UNDO_REMOVE_TTL_MS,
} from './undo-remove-slot';
export type {
  ImportBatchResult,
  PictureStoreState,
  PushToastOptions,
  QueueSortBy,
  RejectedImportItem,
  ReplaceAssetSourceInput,
  SidebarSubPage,
} from './store-types';
