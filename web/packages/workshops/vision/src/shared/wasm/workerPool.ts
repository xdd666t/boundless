import { sharedComputePool } from './worker/computeWorkerPool';

export interface TaskPoolOptions {
  concurrency?: number;
}

export interface BatchProgress {
  completed: number;
  total: number;
  failed: number;
}

function clampConcurrency(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 4;
  return Math.max(1, Math.min(8, Math.round(value)));
}

export class ConcurrentTaskPool {
  private maxConcurrency: number;
  private activeCount = 0;
  private queue: Array<() => void> = [];
  private controller = new AbortController();

  constructor(options?: TaskPoolOptions) {
    this.maxConcurrency = clampConcurrency(options?.concurrency);
  }

  setConcurrency(value: number): void {
    this.maxConcurrency = clampConcurrency(value);
    if (this === sharedTaskPool) sharedComputePool.setConcurrency(this.maxConcurrency);
    this.drain();
  }

  getConcurrency(): number {
    return this.maxConcurrency;
  }

  cancelAll(): void {
    this.controller.abort();
    this.queue.length = 0;
    this.controller = new AbortController();
  }

  private drain(): void {
    while (this.activeCount < this.maxConcurrency && this.queue.length > 0) {
      const next = this.queue.shift();
      if (next) next();
    }
  }

  run<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const signal = this.controller.signal;
    return new Promise<T>((resolve, reject) => {
      const execute = () => {
        if (signal.aborted) {
          reject(new Error('Task cancelled'));
          return;
        }
        this.activeCount += 1;
        task(signal)
          .then(resolve, reject)
          .finally(() => {
            this.activeCount = Math.max(0, this.activeCount - 1);
            this.drain();
          });
      };
      this.queue.push(execute);
      this.drain();
    });
  }

  async runBatch<T, R>(
    items: readonly T[],
    worker: (item: T, index: number, signal: AbortSignal) => Promise<R>,
    onProgress?: (progress: BatchProgress) => void
  ): Promise<Array<{ item: T; result?: R; error?: Error }>> {
    const total = items.length;
    let completed = 0;
    let failed = 0;
    const settled = await Promise.all(
      items.map((item, index) =>
        this.run(async (signal) => {
          try {
            const result = await worker(item, index, signal);
            completed += 1;
            onProgress?.({ completed, total, failed });
            return { item, result };
          } catch (err) {
            completed += 1;
            failed += 1;
            onProgress?.({ completed, total, failed });
            return { item, error: err instanceof Error ? err : new Error(String(err)) };
          }
        })
      )
    );
    return settled;
  }
}

export const sharedTaskPool = new ConcurrentTaskPool({ concurrency: 4 });
