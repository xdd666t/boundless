import { archiveWorkerClient } from './workers/archiveClient';

export interface ZipEntryInput {
  name: string;
  data: Uint8Array | string;
}

export interface ZipEntryOutput {
  name: string;
  data: Uint8Array;
}

export async function createZipArchive(
  entries: readonly ZipEntryInput[],
  level: 0 | 1 | 6 | 9 = 6,
  signal?: AbortSignal
): Promise<Uint8Array> {
  return archiveWorkerClient.call('createZip', { entries, level }, { signal });
}

export async function extractZipArchive(
  zipBytes: Uint8Array,
  prefixFilter?: string,
  signal?: AbortSignal
): Promise<ZipEntryOutput[]> {
  return archiveWorkerClient.call('extractZip', { bytes: zipBytes, prefixFilter }, { signal });
}
