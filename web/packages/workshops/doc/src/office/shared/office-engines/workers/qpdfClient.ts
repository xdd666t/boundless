import { createWorkerClient } from '../../workers';
import qpdfWorkerUrl from './qpdf.worker.ts?worker&url';
import type { QpdfWorkerHandlers } from './qpdf.handlers';

export const qpdfWorkerClient = createWorkerClient<QpdfWorkerHandlers>({
  name: 'qpdf-wasm',
  workerUrl: qpdfWorkerUrl,
  hardAbortOnCancel: true,
  idleTimeoutMs: 120_000,
  loadFallbackHandlers:
    import.meta.env.MODE === 'test'
      ? () => import('./qpdf.handlers').then((m) => m.QPDF_WORKER_HANDLERS)
      : undefined,
});
