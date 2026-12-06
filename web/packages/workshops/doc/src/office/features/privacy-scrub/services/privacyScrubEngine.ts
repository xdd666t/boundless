import { createOfficeFileFromBytes, type OfficeFileItem } from '../../../business';
import { stripFileExtension } from '../../../shared/utils';
import type { PrivacyAuditStatus, PrivacyFinding, PrivacyRiskLevel, ScrubOptions } from '../types';
import { auditOoxmlPrivacy, scrubOoxmlPrivacy } from './ooxmlPrivacyScrubber';
import { auditPdfPrivacy, PrivacyDocumentError, scrubPdfPrivacy } from './pdfPrivacyScrubber';

export const PRIVACY_SUPPORTED_EXTS = ['pdf', 'docx', 'xlsx', 'pptx'] as const;

const RISK_ORDER: Record<PrivacyRiskLevel, number> = { high: 0, medium: 1, low: 2 };
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;

export function countAutoScrubFindings(findings: readonly PrivacyFinding[]): number {
  return findings.filter((f) => !f.manualCheckOnly).length;
}

export function sortPrivacyFindings(findings: readonly PrivacyFinding[]): PrivacyFinding[] {
  return [...findings].sort((a, b) => RISK_ORDER[a.level] - RISK_ORDER[b.level]);
}

export function formatPrivacyFindingValue(value: string): string {
  const trimmed = value.trim();
  if (!ISO_DATE_RE.test(trimmed)) return value;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return value;
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function extractPrivacyErrorInfo(err: unknown): { status: Exclude<PrivacyAuditStatus, 'auditing' | 'ready'>; message: string } {
  if (err instanceof PrivacyDocumentError) {
    return { status: err.kind, message: err.message };
  }
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (/encrypt|password|加密/i.test(raw)) {
    return {
      status: 'encrypted',
      message: '该文档已加密保护，请先解除打开密码后再执行隐私抹除',
    };
  }
  return {
    status: 'corrupted',
    message: '无法解析当前文档（文件可能已损坏或格式不受支持），请确认文件完整后重试',
  };
}

export async function auditDocumentPrivacy(file: OfficeFileItem): Promise<PrivacyFinding[]> {
  if (file.extension === 'pdf') return auditPdfPrivacy(file.bytes);
  if (['docx', 'xlsx', 'pptx'].includes(file.extension)) return auditOoxmlPrivacy(file.bytes);
  return [];
}

export async function scrubAndReAuditDocument(
  file: OfficeFileItem,
  options: ScrubOptions
): Promise<{ cleanedFile: OfficeFileItem; postFindings: PrivacyFinding[] }> {
  const cleanedBytes =
    file.extension === 'pdf'
      ? await scrubPdfPrivacy(file.bytes, options)
      : await scrubOoxmlPrivacy(file.bytes, options);

  const cleanedFile = createOfficeFileFromBytes({
    name: `${stripFileExtension(file.name)}_隐私脱敏.${file.extension}`,
    bytes: cleanedBytes,
    sourceLabel: '隐私体检脱敏',
  });
  const postFindings = await auditDocumentPrivacy(cleanedFile);
  return { cleanedFile, postFindings };
}
