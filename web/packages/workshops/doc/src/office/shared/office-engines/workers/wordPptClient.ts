import { createWorkerClient } from '../../workers';
import wordPptWorkerUrl from './wordPpt.worker.ts?worker&url';
import type { WordPptWorkerHandlers } from './wordPpt.handlers';

export const wordPptWorkerClient = createWorkerClient<WordPptWorkerHandlers>({
  name: 'word-ppt',
  workerUrl: wordPptWorkerUrl,
  idleTimeoutMs: 120_000,
  loadFallbackHandlers:
    import.meta.env.MODE === 'test'
      ? () => import('./wordPpt.handlers').then((m) => m.WORD_PPT_WORKER_HANDLERS)
      : undefined,
});
