import { createWorkerClient } from '../../workers';
import archiveWorkerUrl from './archive.worker.ts?worker&url';
import type { ArchiveWorkerHandlers } from './archive.handlers';

export const archiveWorkerClient = createWorkerClient<ArchiveWorkerHandlers>({
  name: 'archive-ooxml',
  workerUrl: archiveWorkerUrl,
  idleTimeoutMs: 120_000,
  loadFallbackHandlers:
    import.meta.env.MODE === 'test'
      ? () => import('./archive.handlers').then((m) => m.ARCHIVE_WORKER_HANDLERS)
      : undefined,
});
