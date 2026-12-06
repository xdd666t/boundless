import { isValidToolId } from './normalizers';
import type { ToolId, ToolPreferencesMap } from './types';

const SENSITIVE_KEY_RE = /password|passwd|secret|token/i;
const DATA_IMAGE_RE = /data:image\//i;
const MAX_STRING_LEN = 512;
const MAX_DEPTH = 3;
const MAX_COLLECTION_ITEMS = 32;

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  if (val instanceof Uint8Array || val instanceof ArrayBuffer) return false;
  if (typeof Blob !== 'undefined' && val instanceof Blob) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function sanitizePrefValue(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string') {
    if (value.length > MAX_STRING_LEN || DATA_IMAGE_RE.test(value)) return undefined;
    return value;
  }
  if (value === null) return null;
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value.slice(0, MAX_COLLECTION_ITEMS)) {
      const cleaned = sanitizePrefValue(item, depth + 1);
      if (cleaned !== undefined) out.push(cleaned);
    }
    return out;
  }
  if (isPlainRecord(value)) {
    return sanitizePrefRecord(value, depth + 1);
  }
  return undefined;
}

function sanitizePrefRecord(
  record: Record<string, unknown>,
  depth: number
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [key, val] of Object.entries(record)) {
    if (count >= MAX_COLLECTION_ITEMS) break;
    if (!key || key.length > 64 || SENSITIVE_KEY_RE.test(key)) continue;
    const cleaned = sanitizePrefValue(val, depth);
    if (cleaned !== undefined) {
      out[key] = cleaned;
      count += 1;
    }
  }
  return out;
}

/**
 * Strips passwords, data:image/* DataURLs, binary payloads, and >512-char strings
 * before saving lightweight per-tool workflow preferences into `om:tool-prefs:v1`.
 */
export function sanitizeToolPrefsPatch(raw: unknown): Record<string, unknown> {
  if (!isPlainRecord(raw)) return {};
  return sanitizePrefRecord(raw, 0);
}

export function normalizeToolPreferencesMap(raw: unknown): ToolPreferencesMap {
  if (!isPlainRecord(raw)) return {};
  const result: ToolPreferencesMap = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!isValidToolId(key)) continue;
    const cleaned = sanitizeToolPrefsPatch(val);
    if (Object.keys(cleaned).length > 0) {
      result[key as ToolId] = cleaned;
    }
  }
  return result;
}
