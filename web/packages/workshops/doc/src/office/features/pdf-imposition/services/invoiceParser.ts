import type { InvoiceRecord } from '../types';

const EN_STOP_LOOKAHEAD =
  '(?=\\s+(?:Buyer|Seller|Vendor|Supplier|Customer|Date|Invoice\\s*(?:Date|No|Number|#)|Total(?:\\s+Amount)?|Amount(?:\\s+Due)?|Grand\\s+Total|Subtotal|Tax|购买方|销售方|开票日期|发票号码|价税合计)\\s*[:：]|\\r|\\n|$)';

function parseAmountValue(raw: string): number {
  const num = Number(raw.replace(/,/g, '').trim());
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : 0;
}

function formatYmd(year: string, month: string, day: string): string {
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

function extractInvoiceNumber(text: string): string {
  const cnLabeled = text.match(/发票号码\s*[:：]?\s*(\d{8,20})/);
  if (cnLabeled?.[1]) return cnLabeled[1];
  const enLabeled = text.match(
    /(?:Invoice\s*(?:No\.?|Number|#)|Inv\.?\s*No\.?)\s*[:：#]?\s*([A-Za-z0-9][A-Za-z0-9-]{5,24})/i
  );
  if (enLabeled?.[1]) return enLabeled[1];
  const fullDigital = text.match(/\b(\d{20})\b/);
  if (fullDigital?.[1]) return fullDigital[1];
  const fallback = text.match(/No\.?\s*[:：]?\s*(\d{8,12})/i);
  return fallback?.[1] ?? '';
}

function extractInvoiceDate(text: string): string {
  const cn = text.match(/开票日期\s*[:：]?\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (cn) return formatYmd(cn[1], cn[2], cn[3]);

  const cnIso = text.match(/开票日期\s*[:：]?\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (cnIso) return formatYmd(cnIso[1], cnIso[2], cnIso[3]);

  const enIso = text.match(/(?:Invoice\s+)?Date\s*[:：]\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/i);
  if (enIso) return formatYmd(enIso[1], enIso[2], enIso[3]);

  const genericCn = text.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (genericCn) return formatYmd(genericCn[1], genericCn[2], genericCn[3]);

  const genericIso = text.match(/\b(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/);
  if (genericIso) return formatYmd(genericIso[1], genericIso[2], genericIso[3]);
  return '';
}

function extractInvoiceAmount(text: string): number {
  const cnExplicit = text.match(/(?:价税合计|（小写）|\(小写\)|小写)\s*[:：]?\s*[¥￥]?\s*([\d,]+\.\d{2})/);
  if (cnExplicit?.[1]) return parseAmountValue(cnExplicit[1]);

  const enExplicit = text.match(
    /(?:Grand\s+Total|Total(?:\s+Amount)?|Amount\s+Due)\s*[:：]?\s*(?:RMB|CNY|USD|\$|[¥￥])?\s*([\d,]+\.\d{2})/i
  );
  if (enExplicit?.[1]) return parseAmountValue(enExplicit[1]);

  const currencyMatches = Array.from(
    text.matchAll(/(?:[¥￥$]|(?:RMB|CNY)\s*)\s*([\d,]+\.\d{2})/gi)
  );
  if (currencyMatches.length > 0) {
    const values = currencyMatches.map((m) => parseAmountValue(m[1]));
    return Math.max(...values);
  }
  return 0;
}

function cleanPartyName(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/[\s,;；，]+$/, '').trim().slice(0, 60);
}

function extractEnglishParty(text: string, labelPattern: string): string {
  const re = new RegExp(`(?:${labelPattern})(?:\\s*Name)?\\s*[:：]\\s*([^\\n\\r]+?)${EN_STOP_LOOKAHEAD}`, 'i');
  return cleanPartyName(text.match(re)?.[1]);
}

function extractPartyNames(text: string): { buyer: string; seller: string } {
  const compact = text.replace(/\r/g, '\n');
  const nameMatches = Array.from(
    compact.matchAll(/(?:名\s*称|名称)\s*[:：]\s*([^\n\r\s，,；;]{2,40})/g)
  ).map((m) => m[1].trim());
  const cnBuyer =
    compact.match(/购(?:买方|方)[\s\S]{0,20}?(?:名\s*称|名称)\s*[:：]\s*([^\n\r\s]{2,40})/)?.[1] ??
    compact.match(/购(?:买方|方)\s*[:：]\s*([^\n\r\s，,；;]{2,40})/)?.[1];
  const cnSeller =
    compact.match(/销(?:售方|方)[\s\S]{0,20}?(?:名\s*称|名称)\s*[:：]\s*([^\n\r\s]{2,40})/)?.[1] ??
    compact.match(/销(?:售方|方)\s*[:：]\s*([^\n\r\s，,；;]{2,40})/)?.[1];

  const enBuyer = extractEnglishParty(compact, 'Buyer|Customer');
  const enSeller = extractEnglishParty(compact, 'Seller|Vendor|Supplier');

  return {
    buyer: cleanPartyName(cnBuyer) || enBuyer || nameMatches[0] || '',
    seller: cleanPartyName(cnSeller) || enSeller || nameMatches[1] || '',
  };
}

export function parseInvoiceMetadataFromText(
  text: string,
  fileName: string
): Omit<InvoiceRecord, 'fileId' | 'pageCount' | 'parseStatus' | 'parseError'> {
  const normalized = text.replace(/\u3000/g, ' ');
  const { buyer, seller } = extractPartyNames(normalized);
  return {
    fileName,
    invoiceNo: extractInvoiceNumber(normalized),
    invoiceDate: extractInvoiceDate(normalized),
    amount: extractInvoiceAmount(normalized),
    buyer,
    seller,
  };
}

export function sumInvoiceAmounts(records: readonly Pick<InvoiceRecord, 'amount'>[]): number {
  const totalCents = records.reduce((sum, rec) => {
    const val = Number.isFinite(rec.amount) ? rec.amount : 0;
    return sum + Math.round(val * 100);
  }, 0);
  return totalCents / 100;
}
