import ComputeWorker from './compute.worker?worker&inline';

export function spawnComputeWorker(): Worker {
  return new ComputeWorker();
}
