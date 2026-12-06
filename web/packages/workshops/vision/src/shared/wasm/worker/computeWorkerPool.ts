import type {
  WasmCodecKey,
  WorkerOpName,
  WorkerRequestMessage,
  WorkerResponseMessage,
  WorkerTaskMap,
} from './protocol';
import { loadWasmModulesForKeys } from './wasmModuleLoader';

const IDLE_RECLAIM_MS = 45_000;
const MAX_POOL_WORKERS = 6;

export interface WorkerSubmitOptions {
  wasmKeys?: readonly WasmCodecKey[];
  transfer?: Transferable[];
  signal?: AbortSignal;
}

interface PendingTask {
  id: number;
  op: WorkerOpName;
  payload: unknown;
  wasmKeys: readonly WasmCodecKey[];
  transfer: Transferable[];
  signal?: AbortSignal;
  abortListener?: () => void;
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
  currentTask: PendingTask | null;
  loadedKeys: Set<WasmCodecKey>;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

export function createAbortError(): Error {
  const err = new Error('Task aborted');
  err.name = 'AbortError';
  return err;
}

export function isWebWorkerSupported(): boolean {
  if (typeof window === 'undefined' || typeof Worker !== 'function') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) return false;
  return true;
}

function clampPoolSize(value?: number): number {
  const hw =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? Math.max(2, navigator.hardwareConcurrency - 1)
      : 4;
  const fallback = Math.min(4, hw);
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(MAX_POOL_WORKERS, Math.round(value)));
}

let lazySpawnPromise: Promise<() => Worker> | null = null;

async function defaultSpawnWorker(): Promise<Worker> {
  if (!lazySpawnPromise) {
    lazySpawnPromise = import('./createComputeWorker').then((m) => m.spawnComputeWorker);
  }
  const spawn = await lazySpawnPromise;
  return spawn();
}

export class ComputeWorkerPool {
  private maxWorkers: number;
  private nextTaskId = 1;
  private slots: WorkerSlot[] = [];
  private queue: PendingTask[] = [];
  private spawningCount = 0;
  private spawnFn: () => Promise<Worker> | Worker;

  constructor(options?: { concurrency?: number; workerFactory?: () => Promise<Worker> | Worker }) {
    this.maxWorkers = clampPoolSize(options?.concurrency);
    this.spawnFn = options?.workerFactory ?? defaultSpawnWorker;
  }

  setConcurrency(value: number): void {
    this.maxWorkers = clampPoolSize(value);
    this.trimExcessIdleSlots();
    this.drain();
  }

  getConcurrency(): number {
    return this.maxWorkers;
  }

  getActiveWorkerCount(): number {
    return this.slots.length;
  }

  terminateAll(): void {
    const queued = this.queue.splice(0);
    for (const task of queued) {
      this.cleanupAbort(task);
      task.reject(createAbortError());
    }
    const existing = this.slots.splice(0);
    for (const slot of existing) {
      this.clearSlotIdleTimer(slot);
      if (slot.currentTask) {
        this.cleanupAbort(slot.currentTask);
        slot.currentTask.reject(createAbortError());
      }
      slot.worker.terminate();
    }
  }

  run<K extends WorkerOpName>(
    op: K,
    payload: WorkerTaskMap[K]['req'],
    options?: WorkerSubmitOptions
  ): Promise<WorkerTaskMap[K]['res']> {
    if (options?.signal?.aborted) {
      return Promise.reject(createAbortError());
    }
    return new Promise<WorkerTaskMap[K]['res']>((resolve, reject) => {
      const task: PendingTask = {
        id: this.nextTaskId++,
        op,
        payload,
        wasmKeys: options?.wasmKeys ?? [],
        transfer: options?.transfer ?? [],
        signal: options?.signal,
        resolve: resolve as (v: unknown) => void,
        reject,
      };
      if (task.signal) {
        task.abortListener = () => this.handleTaskAborted(task);
        task.signal.addEventListener('abort', task.abortListener, { once: true });
      }
      this.queue.push(task);
      this.drain();
    });
  }

  private cleanupAbort(task: PendingTask): void {
    if (task.signal && task.abortListener) {
      task.signal.removeEventListener('abort', task.abortListener);
      task.abortListener = undefined;
    }
  }

  private clearSlotIdleTimer(slot: WorkerSlot): void {
    if (slot.idleTimer !== null) {
      clearTimeout(slot.idleTimer);
      slot.idleTimer = null;
    }
  }

  private scheduleSlotIdleReclaim(slot: WorkerSlot): void {
    this.clearSlotIdleTimer(slot);
    if (this.slots.length <= 1) return;
    slot.idleTimer = setTimeout(() => {
      slot.idleTimer = null;
      if (!slot.busy && this.slots.length > 1) {
        this.destroySlot(slot);
      }
    }, IDLE_RECLAIM_MS);
  }

  private trimExcessIdleSlots(): void {
    for (let i = this.slots.length - 1; i >= 0 && this.slots.length > this.maxWorkers; i -= 1) {
      const slot = this.slots[i];
      if (!slot.busy) this.destroySlot(slot);
    }
  }

  private destroySlot(slot: WorkerSlot): void {
    this.clearSlotIdleTimer(slot);
    const idx = this.slots.indexOf(slot);
    if (idx !== -1) this.slots.splice(idx, 1);
    slot.worker.onmessage = null;
    slot.worker.onerror = null;
    slot.worker.terminate();
  }

  private handleTaskAborted(task: PendingTask): void {
    const qIdx = this.queue.indexOf(task);
    if (qIdx !== -1) {
      this.queue.splice(qIdx, 1);
      this.cleanupAbort(task);
      task.reject(createAbortError());
      return;
    }
    const runningSlot = this.slots.find((s) => s.currentTask === task);
    if (runningSlot) {
      runningSlot.currentTask = null;
      runningSlot.busy = false;
      this.destroySlot(runningSlot);
      this.cleanupAbort(task);
      task.reject(createAbortError());
      this.drain();
    }
  }

  private drain(): void {
    while (this.queue.length > 0) {
      const idleSlot = this.slots.find((s) => !s.busy);
      if (idleSlot) {
        const task = this.queue.shift()!;
        void this.dispatchToSlot(idleSlot, task);
        continue;
      }
      if (this.slots.length + this.spawningCount < this.maxWorkers) {
        const task = this.queue.shift()!;
        void this.spawnAndDispatch(task);
        continue;
      }
      break;
    }
  }

  private async spawnAndDispatch(task: PendingTask): Promise<void> {
    if (task.signal?.aborted) {
      this.cleanupAbort(task);
      task.reject(createAbortError());
      return;
    }
    this.spawningCount += 1;
    let worker: Worker;
    try {
      worker = await this.spawnFn();
    } catch (err) {
      this.spawningCount = Math.max(0, this.spawningCount - 1);
      this.cleanupAbort(task);
      task.reject(err);
      this.drain();
      return;
    }
    this.spawningCount = Math.max(0, this.spawningCount - 1);
    if (task.signal?.aborted) {
      worker.terminate();
      this.cleanupAbort(task);
      task.reject(createAbortError());
      this.drain();
      return;
    }
    const slot: WorkerSlot = {
      worker,
      busy: true,
      currentTask: null,
      loadedKeys: new Set(),
      idleTimer: null,
    };
    this.bindSlotEvents(slot);
    this.slots.push(slot);
    void this.dispatchToSlot(slot, task);
  }

  private bindSlotEvents(slot: WorkerSlot): void {
    slot.worker.onmessage = (event: MessageEvent<WorkerResponseMessage>) => {
      const task = slot.currentTask;
      if (!task || event.data.id !== task.id) return;
      slot.currentTask = null;
      slot.busy = false;
      this.cleanupAbort(task);
      if (event.data.ok) task.resolve(event.data.result);
      else task.reject(new Error(event.data.error || 'Worker task failed'));
      this.trimExcessIdleSlots();
      this.scheduleSlotIdleReclaim(slot);
      this.drain();
    };
    slot.worker.onerror = (ev: ErrorEvent) => {
      const task = slot.currentTask;
      slot.currentTask = null;
      slot.busy = false;
      this.destroySlot(slot);
      if (task) {
        this.cleanupAbort(task);
        task.reject(new Error(ev.message || 'Worker execution crashed'));
      }
      this.drain();
    };
  }

  private async dispatchToSlot(slot: WorkerSlot, task: PendingTask): Promise<void> {
    this.clearSlotIdleTimer(slot);
    slot.busy = true;
    slot.currentTask = task;

    try {
      const missingKeys = task.wasmKeys.filter((k) => !slot.loadedKeys.has(k));
      const wasmModules =
        missingKeys.length > 0 ? await loadWasmModulesForKeys(missingKeys) : undefined;
      if (slot.currentTask !== task || task.signal?.aborted) return;
      for (const k of missingKeys) slot.loadedKeys.add(k);

      const message: WorkerRequestMessage = {
        id: task.id,
        op: task.op,
        payload: task.payload as WorkerTaskMap[typeof task.op]['req'],
        wasmModules,
      };
      slot.worker.postMessage(message, task.transfer);
    } catch (err) {
      if (slot.currentTask === task) {
        slot.currentTask = null;
        slot.busy = false;
        this.cleanupAbort(task);
        task.reject(err);
        this.scheduleSlotIdleReclaim(slot);
        this.drain();
      }
    }
  }
}

export const sharedComputePool = new ComputeWorkerPool();
