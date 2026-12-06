export interface WorkerProgressEvent<TProgress = unknown> {
  type: 'progress';
  id: number;
  payload: TProgress;
}

export interface WorkerSuccessResponse<TResult = unknown> {
  type: 'result';
  id: number;
  result: TResult;
}

export interface SerializedWorkerError {
  name: string;
  message: string;
  code?: string;
}

export interface WorkerErrorResponse {
  type: 'error';
  id: number;
  error: SerializedWorkerError;
}

export type WorkerOutboundMessage =
  | WorkerProgressEvent
  | WorkerSuccessResponse
  | WorkerErrorResponse;

export interface WorkerCallRequest {
  type: 'call';
  id: number;
  method: string;
  payload: unknown;
}

export interface WorkerCancelRequest {
  type: 'cancel';
  id: number;
}

export type WorkerInboundMessage = WorkerCallRequest | WorkerCancelRequest;

export interface WorkerHandlerContext {
  signal: AbortSignal;
  reportProgress: (progress: unknown) => void;
}

export type WorkerHandlerFn<TReq = unknown, TRes = unknown> = (
  payload: TReq,
  ctx: WorkerHandlerContext
) => Promise<TRes> | TRes;

export type WorkerHandlerMap = Record<string, WorkerHandlerFn<never, unknown>>;

export interface WorkerCallOptions<TProgress = unknown> {
  signal?: AbortSignal;
  onProgress?: (progress: TProgress) => void;
  transfer?: Transferable[];
  /**
   * When true, aborting this specific call immediately terminates the worker
   * and respawns a clean worker on the next request.
   */
  hardAbort?: boolean;
}

export interface WorkerClientOptions<THandlers extends Record<string, WorkerHandlerFn<any, any>>> {
  name: string;
  /** URL emitted by Vite `?worker&url` (or `new URL(..., import.meta.url)`). */
  workerUrl: string;
  /**
   * Optional lazy in-process fallback loader used ONLY in Vitest (`import.meta.env.VITEST`)
   * or environments where `Worker` is unavailable.
   */
  loadFallbackHandlers?: () => Promise<THandlers>;
  /** Automatically terminate idle worker after this many ms (default: 120_000). 0 disables. */
  idleTimeoutMs?: number;
  /** Default hard-abort behavior for calls when signal aborts (default: false). */
  hardAbortOnCancel?: boolean;
}
