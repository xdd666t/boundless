export async function spawnOfflineWorker(workerUrl: string, name: string): Promise<Worker> {
  if (typeof Worker !== "function") {
    throw new Error(`Web Worker is unavailable in current runtime (${name})`);
  }
  if (import.meta.env.DEV) {
    return new Worker(workerUrl, { type: "module", name });
  }
  return new Worker(workerUrl, { name });
}

export function resetWorkerBlobUrlCacheForTest(): void {
  // No-op in standard HTTP/WebView2 runtime
}
