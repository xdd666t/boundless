import type { OfficeFileItem } from '../../business';
import type { PdfEncryptionStatus } from '../../shared/office-engines/qpdf';

export type SecurityMode = 'encrypt' | 'decrypt';

export interface EncryptSettings {
  userPassword: string;
  ownerPassword: string;
  allowPrint: boolean;
  allowExtract: boolean;
  allowModify: boolean;
}

export interface SecurityFileEntry {
  file: OfficeFileItem;
  status: PdfEncryptionStatus | null;
  inspecting: boolean;
}

export interface SecurityProcessResult {
  sourceName: string;
  mode: SecurityMode;
  outputFile?: OfficeFileItem;
  error?: string;
  skipped?: boolean;
  detail: string;
}
