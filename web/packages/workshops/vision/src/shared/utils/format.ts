export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const k = 1024;
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  if (idx === 0) return `${Math.round(bytes)} B`;
  const val = bytes / Math.pow(k, idx);
  return `${val.toFixed(decimals)} ${units[idx]}`;
}

export function formatPercentDelta(originalBytes: number, processedBytes: number): string {
  if (!Number.isFinite(originalBytes) || originalBytes <= 0) return '0%';
  if (!Number.isFinite(processedBytes) || processedBytes < 0) return '0%';
  const delta = ((processedBytes - originalBytes) / originalBytes) * 100;
  const rounded = Math.round(delta);
  if (rounded === 0) return '0%';
  return rounded > 0 ? `+${rounded}%` : `${rounded}%`;
}

export function formatDimensions(width: number, height: number): string {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '未知尺寸';
  }
  return `${Math.round(width)} × ${Math.round(height)}`;
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} s`;
  const mins = Math.floor(ms / 60_000);
  const secs = Math.round((ms % 60_000) / 1000);
  return `${mins}m ${secs}s`;
}

export function extractErrorMessage(err: unknown, fallback = '操作失败'): string {
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message ?? '').trim();
    if (msg) return msg;
  }
  return fallback;
}

export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '刚刚';
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 45) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86_400 * 7) return `${Math.floor(diffSec / 86_400)} 天前`;
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
