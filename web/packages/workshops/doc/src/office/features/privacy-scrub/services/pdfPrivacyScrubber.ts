import { loadPdfLibWorkerClient } from '../../../shared/office-engines';
import type { PrivacyFinding, ScrubOptions } from '../types';

export type PrivacyErrorKind = 'encrypted' | 'corrupted';

export class PrivacyDocumentError extends Error {
  readonly kind: PrivacyErrorKind;

  constructor(kind: PrivacyErrorKind, message: string) {
    super(message);
    this.name = 'PrivacyDocumentError';
    this.kind = kind;
  }
}

const PDF_ENCRYPTED_MSG = '该 PDF 已加密保护，请先前往「PDF 安全锁」解密后再执行隐私抹除';
const PDF_CORRUPTED_MSG = '无法解析该 PDF 文档（文件可能已损坏或结构不完整），请确认文件正常后重试';

function classifyPdfPrivacyError(err: unknown): PrivacyDocumentError {
  if (err instanceof PrivacyDocumentError) return err;
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (/encrypt|password/i.test(raw)) {
    return new PrivacyDocumentError('encrypted', PDF_ENCRYPTED_MSG);
  }
  return new PrivacyDocumentError('corrupted', PDF_CORRUPTED_MSG);
}

export async function auditPdfPrivacy(bytes: Uint8Array): Promise<PrivacyFinding[]> {
  try {
    const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
    return await pdfLibWorkerClient.call('auditPdfPrivacy', { bytes });
  } catch (err) {
    throw classifyPdfPrivacyError(err);
  }
}

export async function scrubPdfPrivacy(
  bytes: Uint8Array,
  options: ScrubOptions
): Promise<Uint8Array> {
  try {
    const { pdfLibWorkerClient } = await loadPdfLibWorkerClient();
    return await pdfLibWorkerClient.call('scrubPdfPrivacy', {
      bytes,
      clearCoreProps: options.clearCoreProps,
      clearAppAndHistory: options.clearAppAndHistory,
    });
  } catch (err) {
    throw classifyPdfPrivacyError(err);
  }
}
