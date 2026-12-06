import { describe, expect, it } from "vitest";
import { PDFDocument } from "@cantoo/pdf-lib";
import { strToU8, unzipSync } from "fflate";
import {
  ALL_TOOL_IDS,
  createOfficeFileFromBytes,
  getRecommendedNextTools,
  OFFICE_TOOLS,
  parsePageRanges,
  searchTools,
} from "../office/business";
import { pushLruKeepAliveSlot, resolveRelayToolId } from "../host/docWorkspaceStore";
import { computeDocumentDiff } from "../office/features/doc-diff/services/docDiffEngine";
import { parseInvoiceMetadataFromText, sumInvoiceAmounts } from "../office/features/pdf-imposition/services/invoiceParser";
import { buildDocxFromMarkdown } from "../office/features/word-studio/services/markdownToDocx";
import { auditDocumentPrivacy, scrubAndReAuditDocument } from "../office/features/privacy-scrub/services/privacyScrubEngine";
import { auditOoxmlEntries, scrubOoxmlEntries } from "../office/shared/office-engines/workers/ooxmlPrivacy.helpers";
import {
  inspectPptxEntries,
  inspectXlsxProtectionEntries,
  unlockXlsxProtectionEntries,
} from "../office/shared/office-engines/workers/ooxmlOffice.helpers";
import { EXCEL_WORKER_HANDLERS } from "../office/shared/office-engines/workers/excel.handlers";
import { createMotePlatformBridge } from "../office/shared/platform";

describe("Mote Doc 15-workshop registry, routing, and offline engines", () => {
  it("registers all 15 production workshops including Mote native OCR and engine-convert", () => {
    expect(OFFICE_TOOLS.length).toBe(15);
    expect(ALL_TOOL_IDS.length).toBe(15);
    const ids = new Set(OFFICE_TOOLS.map((t) => t.id));
    expect(ids.has("pdf-pages")).toBe(true);
    expect(ids.has("pdf-watermark-stamp")).toBe(true);
    expect(ids.has("pdf-convert")).toBe(true);
    expect(ids.has("word-studio")).toBe(true);
    expect(ids.has("excel-studio")).toBe(true);
    expect(ids.has("ppt-studio")).toBe(true);
    expect(ids.has("doc-diff")).toBe(true);
    expect(ids.has("privacy-scrub")).toBe(true);
    expect(ids.has("doc-ocr")).toBe(true);
    expect(ids.has("doc-engine-convert")).toBe(true);
  });

  it("supports fuzzy Chinese/pinyin/extension search and smart workflow recommendations", () => {
    expect(searchTools("qfz")[0]?.id).toBe("pdf-watermark-stamp");
    expect(searchTools("fp")[0]?.id).toBe("pdf-imposition");
    expect(searchTools("ocr")[0]?.id).toBe("doc-ocr");
    expect(searchTools("typst")[0]?.id).toBe("doc-engine-convert");

    const pdfNext = getRecommendedNextTools([{ extension: "pdf" }], "pdf-pages");
    expect(pdfNext[0]?.id).toBe("pdf-compress");
    expect(pdfNext.some((t) => t.id === "pdf-watermark-stamp")).toBe(true);

    const ocrNext = getRecommendedNextTools([{ extension: "md" }], "doc-ocr");
    expect(ocrNext[0]?.id).toBe("word-studio");
  });

  it("maps legacy and new relay subTabs accurately and enforces 3-slot LRU keep-alive", () => {
    expect(resolveRelayToolId("pdf-watermark-stamp")).toBe("pdf-watermark-stamp");
    expect(resolveRelayToolId("ocr")).toBe("doc-ocr");
    expect(resolveRelayToolId("convert")).toBe("doc-engine-convert");
    expect(resolveRelayToolId(undefined, "docx")).toBe("word-studio");
    expect(resolveRelayToolId(undefined, "xlsx")).toBe("excel-studio");
    expect(resolveRelayToolId(undefined, "pptx")).toBe("ppt-studio");

    let slots = pushLruKeepAliveSlot(["pdf-pages"], "word-studio");
    slots = pushLruKeepAliveSlot(slots, "excel-studio");
    slots = pushLruKeepAliveSlot(slots, "doc-ocr");
    expect(slots).toEqual(["word-studio", "excel-studio", "doc-ocr"]);
  });

  it("parses page ranges with validation and deduplication", () => {
    const valid = parsePageRanges("1-3, 5, 2, 8-10", 10);
    expect(valid.error).toBeNull();
    expect(valid.pages).toEqual([1, 2, 3, 5, 8, 9, 10]);

    const invalid = parsePageRanges("1-99", 5);
    expect(invalid.error).toBeTruthy();
  });

  it("computes CJK word-level contract diff and flags high-risk numeric/amount changes", async () => {
    const res = await computeDocumentDiff(
      "甲方支付合同金额 50,000 元，交付周期 30 天。",
      "甲方支付合同金额 48,000 元，交付周期 25 天。",
      {
        granularity: "word-cjk",
        ignoreWhitespace: false,
        ignoreCase: false,
        ignorePunctuation: false,
        onlyChanged: false,
      },
    );
    expect(res.rowChangeCount).toBeGreaterThan(0);
    expect(res.numericChangeIndices.length).toBeGreaterThan(0);
    expect(res.similarityPct).toBeLessThan(100);
  });

  it("extracts structured Chinese e-invoice metadata and sums amounts accurately", () => {
    const meta = parseInvoiceMetadataFromText(
      "电子发票（普通发票） 发票号码：24312000000123456789 开票日期：2026年08月15日 购买方名称：星尘科技有限公司 销售方名称：云帆商旅服务有限公司 价税合计（小写）￥1,288.50",
      "inv_01.pdf",
    );
    expect(meta.invoiceNo).toBe("24312000000123456789");
    expect(meta.invoiceDate).toBe("2026-08-15");
    expect(meta.amount).toBeCloseTo(1288.5, 2);
    expect(sumInvoiceAmounts([meta, { amount: 11.5 }])).toBeCloseTo(1300, 2);
  });

  it("builds valid formatted .docx from Markdown with Chinese headings and tables", async () => {
    const bytes = await buildDocxFromMarkdown(
      "# 季度汇报\n\n## 核心指标\n\n| 指标 | 数值 |\n| --- | --- |\n| 离线率 | 100% |\n\n- **重点**：本地零上传",
      "modern",
      "季度汇报",
    );
    expect(bytes.byteLength).toBeGreaterThan(1000);
    const entries = unzipSync(bytes);
    expect(entries["word/document.xml"]).toBeDefined();
    const xml = new TextDecoder("utf-8").decode(entries["word/document.xml"]);
    expect(xml).toContain("季度汇报");
    expect(xml).toContain("离线率");
  });

  it("audits, scrubs, and re-verifies PDF privacy metadata down to zero findings", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    doc.setTitle("机密报价单");
    doc.setAuthor("张三（财务部）");
    doc.setCreator("Internal ERP");
    doc.setProducer("Custom PDF Maker");
    const rawBytes = await doc.save();

    const file = createOfficeFileFromBytes({ name: "secret.pdf", bytes: rawBytes });
    const before = await auditDocumentPrivacy(file);
    expect(before.length).toBeGreaterThanOrEqual(3);

    const { cleanedFile, postFindings } = await scrubAndReAuditDocument(file, {
      clearCoreProps: true,
      clearAppAndHistory: true,
      clearCommentsAndRevisions: true,
    });
    expect(cleanedFile.bytes.byteLength).toBeGreaterThan(100);
    expect(postFindings.length).toBe(0);
  });

  it("audits and scrubs OOXML core/app/comments/revisions/notes down to zero findings", () => {
    const entries: Record<string, Uint8Array> = {
      "docProps/core.xml": strToU8(
        `<?xml version="1.0"?><cp:coreProperties xmlns:cp="urn:cp" xmlns:dc="urn:dc"><dc:creator>保密作者</dc:creator><cp:lastModifiedBy>复核人</cp:lastModifiedBy></cp:coreProperties>`,
      ),
      "docProps/app.xml": strToU8(
        `<?xml version="1.0"?><Properties><Company>内部公司</Company><TotalTime>42</TotalTime></Properties>`,
      ),
      "word/comments.xml": strToU8(`<w:comments><w:comment>敏感批注</w:comment></w:comments>`),
      "word/document.xml": strToU8(
        `<w:document><w:body><w:p><w:ins><w:r><w:t>新增</w:t></w:r></w:ins><w:del><w:r><w:t>删除</w:t></w:r></w:del></w:p></w:body></w:document>`,
      ),
      "ppt/notesSlides/notesSlide1.xml": strToU8(
        `<p:notes><p:sp><p:txBody><a:p><a:r><a:t>内部讲稿</a:t></a:r></a:p></p:txBody></p:sp></p:notes>`,
      ),
    };
    const before = auditOoxmlEntries(entries);
    expect(before.length).toBeGreaterThanOrEqual(5);

    const scrubbed = scrubOoxmlEntries(entries, {
      clearCoreProps: true,
      clearAppAndHistory: true,
      clearCommentsAndRevisions: true,
    });
    const after = auditOoxmlEntries(scrubbed);
    expect(after.length).toBe(0);
    expect(scrubbed["word/comments.xml"]).toBeUndefined();
  });

  it("inspects and unlocks Excel sheet protection and inspects PPTX media/notes", () => {
    const xlsxEntries: Record<string, Uint8Array> = {
      "xl/workbook.xml": strToU8(
        `<workbook xmlns:r="urn:r"><workbookProtection lockStructure="1"/><sheets><sheet name="财务台账" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet><sheetData/><sheetProtection sheet="1" objects="1"/></worksheet>`,
      ),
    };
    const report = inspectXlsxProtectionEntries(xlsxEntries);
    expect(report.workbookProtected).toBe(true);
    expect(report.protectedSheets).toEqual([{ sheetName: "财务台账", xmlPath: "xl/worksheets/sheet1.xml" }]);

    const { nextEntries, removedCount } = unlockXlsxProtectionEntries(xlsxEntries);
    expect(removedCount).toBe(2);
    const after = inspectXlsxProtectionEntries(nextEntries);
    expect(after.workbookProtected).toBe(false);
    expect(after.protectedSheets.length).toBe(0);

    const pptEntries: Record<string, Uint8Array> = {
      "ppt/media/image1.png": new Uint8Array([137, 80, 78, 71]),
      "ppt/slides/slide1.xml": strToU8(`<p:sld><a:t>标题</a:t></p:sld>`),
      "ppt/notesSlides/notesSlide1.xml": strToU8(`<p:notes><a:t>演讲提示</a:t></p:notes>`),
    };
    const pptReport = inspectPptxEntries(pptEntries);
    expect(pptReport.mediaEntries.length).toBe(1);
    expect(pptReport.slides[0]?.slideText).toBe("标题");
    expect(pptReport.slides[0]?.speakerNotes).toBe("演讲提示");
  });

  it("sanitizes unsafe sourceBaseName during Excel multi-file column split", async () => {
    const outputs = await EXCEL_WORKER_HANDLERS.splitSheetByColumn({
      sheet: {
        name: "员工表",
        headers: ["姓名", "部门"],
        rows: [
          ["张三", "研发/A组"],
          ["李四", "市场:B组"],
        ],
      },
      colIndex: 1,
      sourceBaseName: "报表:2026*Q4?",
      outputMode: "multi-file",
    });
    expect(outputs.length).toBe(2);
    for (const out of outputs) {
      expect(out.name).not.toMatch(/[:*?"<>|\\/]/);
      expect(out.bytes.byteLength).toBeGreaterThan(500);
    }
  });

  it("observes document data-theme changes in createMotePlatformBridge.onThemeChange", async () => {
    const bridge = createMotePlatformBridge(null);
    document.documentElement.dataset.theme = "light";
    const observed: boolean[] = [];
    const unsubscribe = bridge.onThemeChange((isDark) => observed.push(isDark));
    try {
      document.documentElement.dataset.theme = "dark";
      await Promise.resolve();
      document.documentElement.dataset.theme = "light";
      await Promise.resolve();
      expect(observed).toEqual([true, false]);
    } finally {
      unsubscribe();
    }
  });
});
