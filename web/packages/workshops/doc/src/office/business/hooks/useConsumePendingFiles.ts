import { useEffect, useRef } from 'react';
import type { OfficeFileItem } from '../entities';

/**
 * React 19 <StrictMode>-safe pendingFiles consumer.
 * Tracks consumed file IDs across StrictMode's mount -> unmount -> remount cycle
 * so incoming relay/launch files are never ingested twice, then resets once the
 * host store clears pendingFiles to empty.
 */
export function useConsumePendingFiles(
  pendingFiles: readonly OfficeFileItem[],
  onConsumePendingFiles: () => void,
  onFiles: (files: OfficeFileItem[]) => void
): void {
  const consumedIdsRef = useRef<Set<string>>(new Set());
  const onFilesRef = useRef(onFiles);
  const onConsumeRef = useRef(onConsumePendingFiles);
  onFilesRef.current = onFiles;
  onConsumeRef.current = onConsumePendingFiles;

  useEffect(() => {
    if (pendingFiles.length === 0) {
      consumedIdsRef.current.clear();
      return;
    }
    const fresh = pendingFiles.filter((file) => !consumedIdsRef.current.has(file.id));
    onConsumeRef.current();
    if (fresh.length === 0) return;
    for (const file of fresh) consumedIdsRef.current.add(file.id);
    onFilesRef.current(fresh);
  }, [pendingFiles]);
}
