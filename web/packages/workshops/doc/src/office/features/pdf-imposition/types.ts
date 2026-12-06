export type ImpositionLayout = '2up-portrait' | '4up-landscape' | '2up-landscape';

export type InvoiceParseStatus = 'ok' | 'corrupted' | 'encrypted';

export interface ImpositionOptions {
  layout: ImpositionLayout;
  drawCutLines: boolean;
  marginPt: number;
  gapPt: number;
  autoRotate: boolean;
  printFileNameLabel: boolean;
}

export interface InvoiceRecord {
  fileId: string;
  fileName: string;
  pageCount: number;
  parseStatus: InvoiceParseStatus;
  parseError?: string;
  invoiceNo: string;
  invoiceDate: string;
  amount: number;
  buyer: string;
  seller: string;
}

export interface SkippedImpositionFile {
  fileName: string;
  reason: string;
}

export const DEFAULT_IMPOSITION_OPTIONS: ImpositionOptions = {
  layout: '2up-portrait',
  drawCutLines: true,
  marginPt: 18,
  gapPt: 14,
  autoRotate: true,
  printFileNameLabel: false,
};
