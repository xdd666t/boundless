import type {
  WorkerCallOptions,
  WorkerClientOptions,
  WorkerHandlerFn,
  WorkerInboundMessage,
  WorkerOutboundMessage,
} from './types';
import { deserializeWorkerError } from './workerHost';
import { spawnOfflineWorker } from './workerLoader';

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (err: unknown) => void;
  onProgress?: (progress: unknown) => void;
  cleanupAbort?: () => void;
}

interface WorkerRuntimeState {
  worker: Worker | null;
  workerPromise: Promise<Worker> | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  nextId: number;
  pending: Map<number, PendingCall>;
}

export interface TypedWorkerClient<THandlers extends Record<string, WorkerHandlerFn<any, any>>> {
  call: <K extends keyof THandlers & string>(
    method: K,
    payload: Parameters<THandlers[K]>[0],
    options?: WorkerCallOptions<any>
  ) => Promise<Awaited<ReturnType<THandlers[K]>>>;
  terminate: () => void;
}

function createAbortError(message = '任务已取消'): Error {
  return new DOMException(message, 'AbortError');
}

function clearIdleTimer(state: WorkerRuntimeState): void {
  if (state.idleTimer !== null) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
}

function rejectAllPending(state: WorkerRuntimeState, err: Error): void {
  for (const [id, item] of Array.from(state.pending.entries())) {
    state.pending.delete(id);
    item.cleanupAbort?.();
    item.reject(err);
  }
}

function destroyWorkerState(state: WorkerRuntimeState, reason?: Error): void {
  clearIdleTimer(state);
  const current = state.worker;
  state.worker = null;
  state.workerPromise = null;
  if (current) {
    try {
      current.terminate();
    } catch {
      // Ignore terminate error
    }
  }
  if (reason) rejectAllPending(state, reason);
}

function scheduleIdleShutdown(state: WorkerRuntimeState, idleTimeoutMs: number): void {
  clearIdleTimer(state);
  if (idleTimeoutMs <= 0 || state.pending.size > 0 || !state.worker) return;
  state.idleTimer = setTimeout(() => {
    if (state.pending.size === 0) destroyWorkerState(state);
  }, idleTimeoutMs);
}

function attachWorkerListeners(
  state: WorkerRuntimeState,
  instance: Worker,
  name: string,
  idleTimeoutMs: number
): void {
  instance.addEventListener('message', (evt: MessageEvent<WorkerOutboundMessage>) => {
    const msg = evt.data;
    if (!msg || typeof msg !== 'object') return;
    const entry = state.pending.get(msg.id);
    if (!entry) return;
    if (msg.type === 'progress') {
      entry.onProgress?.(msg.payload);
      return;
    }
    state.pending.delete(msg.id);
    entry.cleanupAbort?.();
    scheduleIdleShutdown(state, idleTimeoutMs);
    if (msg.type === 'result') entry.resolve(msg.result);
    else entry.reject(deserializeWorkerError(msg.error));
  });

  const handleFatal = (errMsg: string) => {
    if (state.worker === instance) destroyWorkerState(state, new Error(errMsg));
  };
  instance.addEventListener('error', (evt: ErrorEvent) => {
    handleFatal(evt.message || `后台线程 ${name} 执行异常`);
  });
  instance.addEventListener('messageerror', () => {
    handleFatal(`后台线程 ${name} 消息反序列化失败`);
  });
}

function invokeFallback<THandlers extends Record<string, WorkerHandlerFn<any, any>>>(
  loadFallback: () => Promise<THandlers>,
  method: string,
  payload: unknown,
  options?: WorkerCallOptions
): Promise<unknown> {
  if (options?.signal?.aborted) return Promise.reject(createAbortError());
  return loadFallback().then((handlers) => {
    const fn = handlers[method];
    if (typeof fn !== 'function') throw new Error(`Unknown fallback worker method: ${method}`);
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    options?.signal?.addEventListener('abort', onAbort, { once: true });
    return Promise.resolve()
      .then(() =>
        fn(payload, {
          signal: controller.signal,
          reportProgress: (p: unknown) => {
            if (!controller.signal.aborted) options?.onProgress?.(p);
          },
        })
      )
      .finally(() => options?.signal?.removeEventListener('abort', onAbort));
  });
}

function dispatchWorkerRequest(params: {
  state: WorkerRuntimeState;
  instance: Worker;
  method: string;
  payload: unknown;
  options?: WorkerCallOptions;
  useHardAbort: boolean;
  idleTimeoutMs: number;
}): Promise<unknown> {
  const { state, instance, method, payload, options, useHardAbort, idleTimeoutMs } = params;
  const id = state.nextId++;
  return new Promise((resolve, reject) => {
    const signal = options?.signal;
    const onAbort = () => {
      const active = state.pending.get(id);
      if (!active) return;
      state.pending.delete(id);
      active.cleanupAbort?.();
      if (useHardAbort) {
        destroyWorkerState(state);
      } else if (state.worker === instance) {
        instance.postMessage({ type: 'cancel', id } satisfies WorkerInboundMessage);
        scheduleIdleShutdown(state, idleTimeoutMs);
      }
      reject(createAbortError());
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    state.pending.set(id, {
      resolve,
      reject,
      onProgress: options?.onProgress,
      cleanupAbort: () => signal?.removeEventListener('abort', onAbort),
    });

    const request: WorkerInboundMessage = { type: 'call', id, method, payload };
    try {
      if (options?.transfer && options.transfer.length > 0) instance.postMessage(request, options.transfer);
      else instance.postMessage(request);
    } catch (err) {
      state.pending.delete(id);
      signal?.removeEventListener('abort', onAbort);
      scheduleIdleShutdown(state, idleTimeoutMs);
      reject(err);
    }
  });
}

export function createWorkerClient<THandlers extends Record<string, WorkerHandlerFn<any, any>>>(
  config: WorkerClientOptions<THandlers>
): TypedWorkerClient<THandlers> {
  const idleTimeoutMs = config.idleTimeoutMs ?? 120_000;
  const state: WorkerRuntimeState = {
    worker: null,
    workerPromise: null,
    idleTimer: null,
    nextId: 1,
    pending: new Map(),
  };

  const ensureWorker = async (): Promise<Worker> => {
    clearIdleTimer(state);
    if (state.worker) return state.worker;
    if (state.workerPromise) return state.workerPromise;
    state.workerPromise = spawnOfflineWorker(config.workerUrl, config.name).then(
      (instance) => {
        state.worker = instance;
        attachWorkerListeners(state, instance, config.name, idleTimeoutMs);
        return instance;
      },
      (err) => {
        state.workerPromise = null;
        throw err;
      }
    );
    return state.workerPromise;
  };

  const call = async <K extends keyof THandlers & string>(
    method: K,
    payload: Parameters<THandlers[K]>[0],
    options?: WorkerCallOptions<any>
  ): Promise<Awaited<ReturnType<THandlers[K]>>> => {
    if (options?.signal?.aborted) throw createAbortError();
    if (typeof Worker !== 'function' && config.loadFallbackHandlers) {
      return (await invokeFallback(config.loadFallbackHandlers, method, payload, options)) as Awaited<
        ReturnType<THandlers[K]>
      >;
    }
    const instance = await ensureWorker();
    if (options?.signal?.aborted) throw createAbortError();
    return (await dispatchWorkerRequest({
      state,
      instance,
      method,
      payload,
      options,
      useHardAbort: options?.hardAbort ?? config.hardAbortOnCancel ?? false,
      idleTimeoutMs,
    })) as Awaited<ReturnType<THandlers[K]>>;
  };

  return {
    call,
    terminate: () => destroyWorkerState(state, createAbortError('后台线程已停止')),
  };
}
