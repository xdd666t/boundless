import type { Workbook } from 'exceljs';

async function getWorkbookConstructor(): Promise<typeof Workbook> {
  const mod = await import('exceljs');
  const modAny = mod as unknown as {
    Workbook?: typeof Workbook;
    default?: { Workbook?: typeof Workbook };
  };
  const ctor = modAny.Workbook ?? modAny.default?.Workbook;
  if (!ctor) throw new Error('ExcelJS 工作簿引擎加载失败');
  return ctor;
}

export async function createExcelWorkbook(): Promise<Workbook> {
  const WorkbookCtor = await getWorkbookConstructor();
  return new WorkbookCtor();
}

export async function loadExcelWorkbook(bytes: Uint8Array): Promise<Workbook> {
  const wb = await createExcelWorkbook();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  await wb.xlsx.load(copy as unknown as Parameters<typeof wb.xlsx.load>[0]);
  return wb;
}

export async function writeExcelWorkbookBytes(workbook: Workbook): Promise<Uint8Array> {
  const rawBuf: unknown = await workbook.xlsx.writeBuffer();
  if (rawBuf instanceof Uint8Array) {
    const copy = new Uint8Array(rawBuf.byteLength);
    copy.set(rawBuf);
    return copy;
  }
  return new Uint8Array(rawBuf as ArrayBuffer);
}
