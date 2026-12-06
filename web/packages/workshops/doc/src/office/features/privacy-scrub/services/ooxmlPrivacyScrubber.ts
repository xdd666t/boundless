import { loadArchiveWorkerClient } from '../../../shared/office-engines';
import type { PrivacyFinding, ScrubOptions } from '../types';
import { PrivacyDocumentError } from './pdfPrivacyScrubber';

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0];

function hasOleMagic(bytes?: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < 4) return false;
  return OLE_MAGIC.every((b, idx) => bytes[idx] === b);
}

function classifyOoxmlPrivacyError(err: unknown, bytes?: Uint8Array): PrivacyDocumentError {
  if (err instanceof PrivacyDocumentError) return err;
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (hasOleMagic(bytes) || /encrypt|password|cfb|drm/i.test(raw)) {
    return new PrivacyDocumentError(
      'encrypted',
      '该 Office 文档已加密保护或为旧版二进制格式，请先解除打开密码或另存为 .docx/.xlsx/.pptx 后重试'
    );
  }
  return new PrivacyDocumentError(
    'corrupted',
    '无法解析该 Office 文档（文件可能已损坏或非标准压缩包），请确认文件完整后重试'
  );
}

export async function auditOoxmlPrivacy(bytes: Uint8Array): Promise<PrivacyFinding[]> {
  try {
    const { archiveWorkerClient } = await loadArchiveWorkerClient();
    return await archiveWorkerClient.call('auditOoxmlPrivacy', { bytes });
  } catch (err) {
    throw classifyOoxmlPrivacyError(err, bytes);
  }
}

export async function scrubOoxmlPrivacy(
  bytes: Uint8Array,
  options: ScrubOptions
): Promise<Uint8Array> {
  try {
    const { archiveWorkerClient } = await loadArchiveWorkerClient();
    return await archiveWorkerClient.call('scrubOoxmlPrivacy', { bytes, options });
  } catch (err) {
    throw classifyOoxmlPrivacyError(err, bytes);
  }
}
