import { createWorkerClient } from '../../workers';
import pdfLibWorkerUrl from './pdfLib.worker.ts?worker&url';
import type { PdfLibWorkerHandlers } from './pdfLib.handlers';

export const pdfLibWorkerClient = createWorkerClient<PdfLibWorkerHandlers>({
  name: 'pdf-lib',
  workerUrl: pdfLibWorkerUrl,
  idleTimeoutMs: 120_000,
  loadFallbackHandlers:
    import.meta.env.MODE === 'test'
      ? () => import('./pdfLib.handlers').then((m) => m.PDF_LIB_WORKER_HANDLERS)
      : undefined,
});
