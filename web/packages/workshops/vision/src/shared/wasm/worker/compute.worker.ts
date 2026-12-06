import type { WorkerOpName, WorkerRequestMessage, WorkerResponseMessage, WorkerTaskMap } from './protocol';
import {
  handleDecodeImage,
  handleEncodeImage,
  handleResizeImage,
  handleTargetSizeSearch,
} from './workerEncodeOps';
import {
  handleAutoTrim,
  handleColorCpuAdjust,
  handleColorPresetThumbs,
  handleGifEncode,
  handleOptimizeSvg,
  handlePadCanvas,
  handleQualityMetrics,
  handleShapeMask,
  handleZipPack,
} from './workerExtraOps';
import { registerWorkerWasmModules } from './workerWasmRegistry';

async function executeWorkerOp(
  op: WorkerOpName,
  payload: unknown
): Promise<{ result: unknown; transfer: Transferable[] }> {
  switch (op) {
    case 'encode-image':
      return handleEncodeImage(payload as WorkerTaskMap['encode-image']['req']);
    case 'decode-image':
      return handleDecodeImage(payload as WorkerTaskMap['decode-image']['req']);
    case 'resize-image':
      return handleResizeImage(payload as WorkerTaskMap['resize-image']['req']);
    case 'target-size-search':
      return handleTargetSizeSearch(payload as WorkerTaskMap['target-size-search']['req']);
    case 'quality-metrics':
      return handleQualityMetrics(payload as WorkerTaskMap['quality-metrics']['req']);
    case 'auto-trim':
      return handleAutoTrim(payload as WorkerTaskMap['auto-trim']['req']);
    case 'pad-canvas':
      return handlePadCanvas(payload as WorkerTaskMap['pad-canvas']['req']);
    case 'shape-mask':
      return handleShapeMask(payload as WorkerTaskMap['shape-mask']['req']);
    case 'optimize-svg':
      return handleOptimizeSvg(payload as WorkerTaskMap['optimize-svg']['req']);
    case 'zip-pack':
      return handleZipPack(payload as WorkerTaskMap['zip-pack']['req']);
    case 'color-cpu-adjust':
      return handleColorCpuAdjust(payload as WorkerTaskMap['color-cpu-adjust']['req']);
    case 'color-preset-thumbs':
      return handleColorPresetThumbs(payload as WorkerTaskMap['color-preset-thumbs']['req']);
    case 'gif-encode':
      return handleGifEncode(payload as WorkerTaskMap['gif-encode']['req']);
  }
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequestMessage>) => void) | null;
  postMessage: (message: WorkerResponseMessage, transfer?: Transferable[]) => void;
};

workerScope.onmessage = (event: MessageEvent<WorkerRequestMessage>) => {
  const { id, op, payload, wasmModules } = event.data;
  registerWorkerWasmModules(wasmModules);
  void executeWorkerOp(op, payload)
    .then(({ result, transfer }) => {
      workerScope.postMessage({ id, ok: true, result }, transfer);
    })
    .catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      workerScope.postMessage({ id, ok: false, error: msg });
    });
};
