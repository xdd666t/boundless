import type { OfficeFileItem } from '../../business';

export type PrivacyRiskLevel = 'high' | 'medium' | 'low';

export type PrivacyAuditStatus = 'auditing' | 'ready' | 'encrypted' | 'corrupted';

export type PrivacyFindingCategory =
  | 'core'
  | 'app'
  | 'comments'
  | 'revisions'
  | 'xmp'
  | 'custom'
  | 'thumbnail'
  | 'notes'
  | 'hidden-sheet';

export interface PrivacyFinding {
  category: PrivacyFindingCategory;
  label: string;
  value: string;
  level: PrivacyRiskLevel;
  manualCheckOnly?: boolean;
}

export interface ScrubOptions {
  clearCoreProps: boolean;
  clearAppAndHistory: boolean;
  clearCommentsAndRevisions: boolean;
}

export interface PrivacyAuditEntry {
  file: OfficeFileItem;
  status: PrivacyAuditStatus;
  findings: PrivacyFinding[];
  auditing: boolean;
  cleanedFile?: OfficeFileItem;
  postFindings?: PrivacyFinding[];
  error?: string;
}

export const DEFAULT_SCRUB_OPTIONS: ScrubOptions = {
  clearCoreProps: true,
  clearAppAndHistory: true,
  clearCommentsAndRevisions: true,
};
