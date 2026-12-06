import type {
  SerializedWorkerError,
  WorkerHandlerContext,
  WorkerHandlerFn,
  WorkerInboundMessage,
  WorkerOutboundMessage,
} from './types';

interface WorkerScopeLike {
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
  addEventListener: (type: 'message', listener: (evt: MessageEvent<WorkerInboundMessage>) => void) => void;
}

export function collectTransferables(value: unknown, seen = new Set<object>(), out: Transferable[] = []): Transferable[] {
  if (!value || typeof value !== 'object') return out;
  if (seen.has(value)) return out;
  seen.add(value);

  if (value instanceof ArrayBuffer) {
    out.push(value);
    return out;
  }
  if (ArrayBuffer.isView(value)) {
    const buf = value.buffer;
    if (buf instanceof ArrayBuffer && !seen.has(buf)) {
      seen.add(buf);
      out.push(buf);
    }
    return out;
  }
  if (typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap) {
    out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectTransferables(item, seen, out);
    return out;
  }
  if (value instanceof Map) {
    value.forEach((v) => collectTransferables(v, seen, out));
    return out;
  }
  if (value instanceof Set) {
    value.forEach((v) => collectTransferables(v, seen, out));
    return out;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectTransferables(v, seen, out);
    }
  }
  return out;
}

export function serializeWorkerError(err: unknown): SerializedWorkerError {
  if (err && typeof err === 'object') {
    const e = err as { name?: unknown; message?: unknown; code?: unknown };
    return {
      name: typeof e.name === 'string' && e.name ? e.name : 'Error',
      message: typeof e.message === 'string' ? e.message : String(err),
      ...(typeof e.code === 'string' ? { code: e.code } : {}),
    };
  }
  return { name: 'Error', message: String(err ?? 'Unknown worker error') };
}

export function deserializeWorkerError(serialized: SerializedWorkerError): Error {
  if (serialized.name === 'AbortError') {
    return new DOMException(serialized.message || '任务已取消', 'AbortError');
  }
  const error = new Error(serialized.message || '后台线程处理失败');
  error.name = serialized.name || 'Error';
  if (serialized.code) {
    (error as Error & { code?: string }).code = serialized.code;
  }
  return error;
}

export function bindWorkerHandlers(
  handlers: Record<string, WorkerHandlerFn<any, any>>,
  scope: WorkerScopeLike = globalThis as unknown as WorkerScopeLike
): void {
  const activeControllers = new Map<number, AbortController>();

  const post = (msg: WorkerOutboundMessage, transfer?: Transferable[]) => {
    if (transfer && transfer.length > 0) scope.postMessage(msg, transfer);
    else scope.postMessage(msg);
  };

  scope.addEventListener('message', (event: MessageEvent<WorkerInboundMessage>) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'cancel') {
      const controller = activeControllers.get(msg.id);
      if (controller) controller.abort();
      return;
    }

    if (msg.type !== 'call') return;
    const handler = handlers[msg.method];
    if (typeof handler !== 'function') {
      post({
        type: 'error',
        id: msg.id,
        error: { name: 'Error', message: `Unknown worker method: ${msg.method}` },
      });
      return;
    }

    const controller = new AbortController();
    activeControllers.set(msg.id, controller);
    const ctx: WorkerHandlerContext = {
      signal: controller.signal,
      reportProgress: (payload: unknown) => {
        if (!controller.signal.aborted) {
          post({ type: 'progress', id: msg.id, payload });
        }
      },
    };

    void Promise.resolve()
      .then(() => handler(msg.payload, ctx))
      .then(
        (result) => {
          activeControllers.delete(msg.id);
          const transfer = collectTransferables(result);
          post({ type: 'result', id: msg.id, result }, transfer);
        },
        (err) => {
          activeControllers.delete(msg.id);
          post({ type: 'error', id: msg.id, error: serializeWorkerError(err) });
        }
      );
  });
}
