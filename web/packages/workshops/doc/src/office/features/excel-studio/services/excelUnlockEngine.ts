import { createOfficeFileFromBytes, type OfficeFileItem } from '../../../business';
import { loadArchiveWorkerClient } from '../../../shared/office-engines';
import { stripFileExtension } from '../../../shared/utils';
import type { SheetProtectionReport } from '../types';
import { classifyExcelError } from './excelTableParser';

export async function inspectXlsxProtections(
  bytes: Uint8Array,
  sourceName?: string
): Promise<SheetProtectionReport> {
  try {
    const { archiveWorkerClient } = await loadArchiveWorkerClient();
    return await archiveWorkerClient.call('inspectXlsxProtections', { bytes });
  } catch (err) {
    throw new Error(classifyExcelError(err, sourceName, bytes));
  }
}

export async function unlockXlsxProtections(
  bytes: Uint8Array,
  sourceName: string
): Promise<{ outputFile: OfficeFileItem; removedCount: number }> {
  try {
    const { archiveWorkerClient } = await loadArchiveWorkerClient();
    const { bytes: zipped, removedCount } = await archiveWorkerClient.call('unlockXlsxProtections', { bytes });
    const outputFile = createOfficeFileFromBytes({
      name: `${stripFileExtension(sourceName)}_已解除保护.xlsx`,
      bytes: zipped,
      sourceLabel: 'Excel 解锁',
    });
    return { outputFile, removedCount };
  } catch (err) {
    throw new Error(classifyExcelError(err, sourceName, bytes));
  }
}
