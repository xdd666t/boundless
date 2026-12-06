import { createWorkerClient } from '../../workers';
import excelWorkerUrl from './excel.worker.ts?worker&url';
import type { ExcelWorkerHandlers } from './excel.handlers';

export const excelWorkerClient = createWorkerClient<ExcelWorkerHandlers>({
  name: 'excel-csv',
  workerUrl: excelWorkerUrl,
  idleTimeoutMs: 120_000,
  loadFallbackHandlers:
    import.meta.env.MODE === 'test'
      ? () => import('./excel.handlers').then((m) => m.EXCEL_WORKER_HANDLERS)
      : undefined,
});
