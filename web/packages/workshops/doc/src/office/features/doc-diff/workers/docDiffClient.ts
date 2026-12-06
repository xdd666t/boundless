import { createWorkerClient } from '../../../shared/workers';
import docDiffWorkerUrl from './docDiff.worker.ts?worker&url';
import type { DocDiffWorkerHandlers } from './docDiff.handlers';

export const docDiffWorkerClient = createWorkerClient<DocDiffWorkerHandlers>({
  name: 'doc-diff',
  workerUrl: docDiffWorkerUrl,
  hardAbortOnCancel: true,
  idleTimeoutMs: 120_000,
  loadFallbackHandlers:
    import.meta.env.MODE === 'test'
      ? () => import('./docDiff.handlers').then((m) => m.DOC_DIFF_WORKER_HANDLERS)
      : undefined,
});
