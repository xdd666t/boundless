import { FileText } from "lucide-react";
import { classifyFileExt, type SmartSniffRule } from "@boundless/workshop-sdk";
import type {
  DropActionSuggestion,
  FeatureCommandEntry,
  FeatureManifest,
} from "@boundless/workshop-sdk";
import { DocPage } from "./DocPage";

export const DOC_ROUTE_ID = "doc";

const docCommandEntries: readonly FeatureCommandEntry[] = [
  { id: "doc-tool:pdf-pages", targetRoute: DOC_ROUTE_ID, subTab: "pdf-pages", label: "PDF 页面工坊", shortLabel: "PDF 合并拆分", category: "文档 · PDF", description: "多文档色标混排、拖拽重排/旋转/插空白页、5 大智能拆分", keywords: ["pdf", "merge", "split", "hb", "cf", "合并", "拆分", "重排"] },
  { id: "doc-tool:pdf-to-image", targetRoute: DOC_ROUTE_ID, subTab: "pdf-to-image", label: "PDF 转图片与长图", shortLabel: "PDF 转图片", category: "文档 · PDF", description: "缩略图双向选页、最高 300 DPI 高清导出与自动分段超长图", keywords: ["pdf", "image", "png", "jpg", "ztp", "转图片", "长图"] },
  { id: "doc-tool:image-to-pdf", targetRoute: DOC_ROUTE_ID, subTab: "image-to-pdf", label: "图片转 PDF 与证件 A4", shortLabel: "图片转 PDF", category: "文档 · PDF", description: "拖拽排序与 Ctrl+V 贴图、身份证正反面 A4 防盗水印实时预览", keywords: ["img", "pdf", "tpzpdf", "证件", "身份证", "图片转pdf"] },
  { id: "doc-tool:pdf-watermark-stamp", targetRoute: DOC_ROUTE_ID, subTab: "pdf-watermark-stamp", label: "PDF 水印与骑缝章", shortLabel: "水印与骑缝章", category: "文档 · PDF", description: "所见即所得实时预览、全汉字/Logo 水印、页码、白底抠章与骑缝章切片", keywords: ["watermark", "stamp", "seal", "sy", "qfz", "水印", "骑缝章", "盖章", "页码"] },
  { id: "doc-tool:pdf-compress", targetRoute: DOC_ROUTE_ID, subTab: "pdf-compress", label: "PDF 压缩与修复", shortLabel: "PDF 压缩", category: "文档 · PDF", description: "QPDF 无损瘦身、均衡/极限压缩、结构修复线性化与画质对比", keywords: ["compress", "qpdf", "repair", "ys", "压缩", "瘦身", "修复"] },
  { id: "doc-tool:pdf-security", targetRoute: DOC_ROUTE_ID, subTab: "pdf-security", label: "PDF 加密与解密", shortLabel: "PDF 安全锁", category: "文档 · PDF", description: "AES-256 强加密、打印/复制/修改权限锁与加密态自动探测解锁", keywords: ["encrypt", "decrypt", "password", "jm", "加密", "解密", "密码"] },
  { id: "doc-tool:pdf-imposition", targetRoute: DOC_ROUTE_ID, subTab: "pdf-imposition", label: "发票拼版与报销汇总", shortLabel: "发票拼版", category: "文档 · PDF", description: "电子发票 2合1/4合1 矢量无损拼版、自动识别金额导出 Excel 台账", keywords: ["invoice", "nup", "fp", "pb", "发票", "拼版", "报销"] },
  { id: "doc-tool:pdf-convert", targetRoute: DOC_ROUTE_ID, subTab: "pdf-convert", label: "PDF 转换与原图提取", shortLabel: "PDF 转换", category: "文档 · PDF", description: "PDF 转可编辑/高保真 Word、转 PPT 含演讲备注、MD 提取与去重原图", keywords: ["convert", "word", "ppt", "md", "zh", "转word", "转ppt", "提取原图"] },
  { id: "doc-tool:word-studio", targetRoute: DOC_ROUTE_ID, subTab: "word-studio", label: "Word 文档工坊", shortLabel: "Word 工坊", category: "文档 · Word", description: "纸张预览打印、导 MD/HTML、MD 转三套排版 Word、保图合并与提图", keywords: ["word", "docx", "markdown", "wd", "预览", "公文", "合并"] },
  { id: "doc-tool:excel-studio", targetRoute: DOC_ROUTE_ID, subTab: "excel-studio", label: "Excel / CSV 数据工坊", shortLabel: "Excel 拆合洗", category: "文档 · 表格", description: "多表对齐合并、按列拆表 ZIP、UTF-8 BOM 互转、去重脱敏与解锁保护", keywords: ["excel", "xlsx", "csv", "cb", "拆表", "合并表格", "脱敏", "解锁"] },
  { id: "doc-tool:ppt-studio", targetRoute: DOC_ROUTE_ID, subTab: "ppt-studio", label: "PPT 演示工坊", shortLabel: "PPT 工坊", category: "文档 · PPT/安全", description: "三档图片深度瘦身、全媒体画廊与演讲者备注提取、图片生成 PPTX", keywords: ["ppt", "pptx", "slides", "瘦身", "演讲备注", "图转ppt"] },
  { id: "doc-tool:doc-diff", targetRoute: DOC_ROUTE_ID, subTab: "doc-diff", label: "合同与文档差异比对", shortLabel: "差异比对", category: "文档 · PPT/安全", description: "DOCX/PDF/MD/TXT 跨格式并排与行内修订、高危数值变更筛选与导出", keywords: ["diff", "compare", "contract", "bd", "cy", "合同", "差异", "比对"] },
  { id: "doc-tool:privacy-scrub", targetRoute: DOC_ROUTE_ID, subTab: "privacy-scrub", label: "文档隐私体检与抹除", shortLabel: "隐私体检", category: "文档 · PPT/安全", description: "批量体检 PDF/Office 作者、公司、批注与修订痕迹，抹除后二次复检", keywords: ["privacy", "scrub", "metadata", "ys", "tm", "隐私", "脱敏", "元数据"] },
  { id: "doc-tool:doc-ocr", targetRoute: DOC_ROUTE_ID, subTab: "doc-ocr", label: "PaddleOCR 离线识字", shortLabel: "离线 OCR", category: "文档 · 本地引擎", description: "100% 离线高精度中英日韩 OCR、支持粘贴截图与扫描件 PDF 逐页识字", keywords: ["ocr", "paddleocr", "text", "识字", "识别", "扫描件"] },
  { id: "doc-tool:doc-engine-convert", targetRoute: DOC_ROUTE_ID, subTab: "doc-engine-convert", label: "万能引擎互转与 Typst", shortLabel: "引擎互转/Typst", category: "文档 · 本地引擎", description: "本机 LibreOffice/Pandoc 批转与 Typst 双栏毫秒级实时排版预览", keywords: ["pandoc", "libreoffice", "typst", "convert", "排版", "互转"] },
];

const docSniffRules: readonly SmartSniffRule[] = [
  {
    id: "sniff-path-doc",
    match: (text) => {
      if (!/^[a-zA-Z]:\\[^\n<>|"?*]+$/.test(text)) return null;
      const kind = classifyFileExt(text);
      if (kind !== "pdf" && kind !== "office") return null;
      return {
        id: "sniff-path",
        kind: "path",
        label: "本机文件路径",
        confidence: 92,
        preview: `已识别为本机${kind === "pdf" ? "PDF" : "文件"}路径`,
        targetRoute: DOC_ROUTE_ID,
      };
    },
  },
];

export const docFeatureManifest: FeatureManifest = {
  id: DOC_ROUTE_ID,
  order: 30,
  defaultPinned: false,
  route: {
    id: DOC_ROUTE_ID,
    label: "文档与 Office 深度工坊",
    shortLabel: "Office",
    description: "15 大离线工坊：PDF 页面编排/水印骑缝章/QPDF 压缩加密/发票拼版/转 Word·PPT、Word/Excel/PPT 工坊、合同差异、隐私复检与 OCR/Typst",
    phaseStatus: "live",
    engineCategory: "doc",
    keywords: ["pdf", "office", "word", "excel", "ppt", "ocr", "pandoc", "typst", "文档", "水印", "骑缝章", "发票", "拆表", "比对"],
    pinEligible: true,
    fixedSelectable: false,
    visibleInToolbox: true,
  },
  icon: FileText,
  renderPage: () => <DocPage />,
  commandEntries: docCommandEntries,
  matchDroppedFiles: (fileNames, counts) => {
    const out: DropActionSuggestion[] = [];
    if (counts.image > 0) {
      out.push({
        id: "doc-img-to-pdf",
        title: `图片合成 PDF / 证件 A4 / 离线 OCR (${counts.image} 张)`,
        subtitle: "无损排版合成 PDF、制作证件防盗复印件或调用 PaddleOCR 离线识字",
        targetRoute: DOC_ROUTE_ID,
        subTab: "image-to-pdf",
        badge: "文档 Office",
      });
    }
    if (counts.doc > 0) {
      const exts = fileNames.map((n) => (n.includes(".") ? n.slice(n.lastIndexOf(".") + 1).toLowerCase() : ""));
      const primarySubTab = exts.some((e) => e === "docx")
        ? "word-studio"
        : exts.some((e) => e === "xlsx" || e === "csv")
          ? "excel-studio"
          : exts.some((e) => e === "pptx")
            ? "ppt-studio"
            : "pdf-pages";
      out.push(
        {
          id: "doc-pdf-studio",
          title: `文档与 Office 深度工坊 (${counts.doc} 份)`,
          subtitle: "PDF 页面编排/水印骑缝章/QPDF 压缩加密，Word/Excel/PPT 专业工坊",
          targetRoute: DOC_ROUTE_ID,
          subTab: primarySubTab,
          badge: "文档 Office",
        },
        {
          id: "doc-convert",
          title: `Pandoc / Typst / LibreOffice 本地互转 (${counts.doc} 份)`,
          subtitle: "Office 高保真转 PDF 及 Markdown / DOCX / HTML / EPUB 离线无损转换",
          targetRoute: DOC_ROUTE_ID,
          subTab: "doc-engine-convert",
          engineId: "pandoc",
          badge: "本地引擎",
        },
      );
    }
    return out;
  },
  matchFileTrayTargets: (files, kinds) => {
    if (!kinds.has("pdf") && !kinds.has("office") && !kinds.has("image")) return [];
    const exts = new Set(files.map((f) => (f.ext || "").toLowerCase()));
    const subTab = exts.has("docx")
      ? "word-studio"
      : exts.has("xlsx") || exts.has("csv")
        ? "excel-studio"
        : exts.has("pptx")
          ? "ppt-studio"
          : kinds.has("pdf")
            ? "pdf-pages"
            : "image-to-pdf";
    return [{ route: DOC_ROUTE_ID, subTab, label: "送往文档 Office" }];
  },
  smartSniffRules: docSniffRules,
};
