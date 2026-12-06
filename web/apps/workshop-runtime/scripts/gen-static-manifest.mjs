import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(APP_ROOT, "../../..");

function readVersion() {
  const vp = path.join(REPO_ROOT, "version.properties");
  if (!fs.existsSync(vp)) return "0.1.0";
  const raw = fs.readFileSync(vp, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    if (line.trim().startsWith("version=")) {
      return line.trim().slice("version=".length).trim() || "0.1.0";
    }
  }
  return "0.1.0";
}

// 为纯 Web 静态托管输出标准 Boundless Manifest v1（运行于 boundlessd 时由 Go 后端动态返回 nativeBackend: true 版本）
const manifest = {
  protocolVersion: "1.0",
  moduleId: "boundless",
  moduleName: "无界工坊 (Boundless)",
  version: readVersion(),
  capabilities: {
    nativeBackend: false,
    fileStream: false,
    engineHub: false,
  },
  runtimeEntryUrl: "/",
  workshops: [
    {
      id: "vision",
      label: "视觉工坊",
      shortLabel: "视觉工坊",
      description: "9 大专业视觉工坊：WASM 压缩竞技、全能格式工厂、WebGL2 调色、Konva 标注套壳、GPU 超分与全网搜图",
      iconKey: "image",
      order: 20,
      defaultPinned: false,
      engineCategory: "vision",
      requiresNativeBackend: false,
      nativeEnhancedTools: ["upscale", "search"],
      keywords: ["image", "picture", "upscale", "exif", "search", "图片", "超分", "压缩", "调色", "搜图", "水印", "拼图"],
      entryPath: "/?workshop=vision&embedded=1",
      dropRules: [
        {
          id: "vision-compress",
          matchKinds: ["image"],
          titleTemplate: "视觉工坊 · 压图 / 裁剪 / 调色 / 标注 ({count} 张)",
          subtitle: "直入视觉队列，支持卷帘对比、目标体积二分、WebGL2 调色与套壳",
          subTab: "compress",
          badge: "视觉工坊",
        },
        {
          id: "vision-upscale",
          matchKinds: ["image"],
          titleTemplate: "离线 GPU AI 2×/4× 无损超分 ({count} 张)",
          subtitle: "调用 Upscayl / Real-ESRGAN Vulkan GPU 引擎批量放大并回流对比",
          subTab: "upscale",
          engineId: "upscayl-ncnn",
          badge: "GPU 超分",
          requiresNative: true,
        },
      ],
      fileTrayRules: [
        { matchKinds: ["image"], subTab: "compress", label: "送往视觉工坊" },
      ],
      smartSniffPresets: ["path-image"],
    },
    {
      id: "doc",
      label: "文档与 Office 工坊",
      shortLabel: "Office",
      description: "15 大离线工坊：PDF 页面编排/水印骑缝章/QPDF 压缩加密/发票拼版/转 Word·PPT、Word/Excel/PPT 工坊、合同差异、隐私复检与 OCR/Typst",
      iconKey: "file-text",
      order: 30,
      defaultPinned: false,
      engineCategory: "doc",
      requiresNativeBackend: false,
      nativeEnhancedTools: ["doc-ocr", "doc-engine-convert"],
      keywords: ["pdf", "office", "word", "excel", "ppt", "ocr", "pandoc", "typst", "文档", "水印", "骑缝章", "发票", "拆表", "比对"],
      entryPath: "/?workshop=doc&embedded=1",
      commandEntries: [
        { id: "doc-tool:pdf-pages", targetRoute: "doc", subTab: "pdf-pages", label: "PDF 页面工坊", shortLabel: "PDF 合并拆分", category: "文档 · PDF", description: "多文档色标混排、拖拽重排/旋转/插空白页、5 大智能拆分", keywords: ["pdf", "merge", "split", "合并", "拆分"] },
        { id: "doc-tool:pdf-to-image", targetRoute: "doc", subTab: "pdf-to-image", label: "PDF 转图片与长图", shortLabel: "PDF 转图片", category: "文档 · PDF", description: "缩略图双向选页、最高 300 DPI 高清导出与自动分段超长图", keywords: ["pdf", "image", "png", "转图片"] },
        { id: "doc-tool:image-to-pdf", targetRoute: "doc", subTab: "image-to-pdf", label: "图片转 PDF 与证件 A4", shortLabel: "图片转 PDF", category: "文档 · PDF", description: "拖拽排序与 Ctrl+V 贴图、身份证正反面 A4 防盗水印实时预览", keywords: ["img", "pdf", "证件", "图片转pdf"] },
        { id: "doc-tool:pdf-watermark-stamp", targetRoute: "doc", subTab: "pdf-watermark-stamp", label: "PDF 水印与骑缝章", shortLabel: "水印与骑缝章", category: "文档 · PDF", description: "所见即所得实时预览、全汉字/Logo 水印、页码、白底抠章与骑缝章切片", keywords: ["watermark", "stamp", "水印", "骑缝章"] },
        { id: "doc-tool:pdf-compress", targetRoute: "doc", subTab: "pdf-compress", label: "PDF 压缩与修复", shortLabel: "PDF 压缩", category: "文档 · PDF", description: "QPDF 无损瘦身、均衡/极限压缩、结构修复线性化与画质对比", keywords: ["compress", "qpdf", "压缩", "瘦身"] },
        { id: "doc-tool:pdf-security", targetRoute: "doc", subTab: "pdf-security", label: "PDF 加密与解密", shortLabel: "PDF 安全锁", category: "文档 · PDF", description: "AES-256 强加密、打印/复制/修改权限锁与加密态自动探测解锁", keywords: ["encrypt", "decrypt", "加密", "解密"] },
        { id: "doc-tool:pdf-imposition", targetRoute: "doc", subTab: "pdf-imposition", label: "发票拼版与报销汇总", shortLabel: "发票拼版", category: "文档 · PDF", description: "电子发票 2合1/4合1 矢量无损拼版、自动识别金额导出 Excel 台账", keywords: ["invoice", "nup", "发票", "拼版"] },
        { id: "doc-tool:pdf-convert", targetRoute: "doc", subTab: "pdf-convert", label: "PDF 转换与原图提取", shortLabel: "PDF 转换", category: "文档 · PDF", description: "PDF 转可编辑/高保真 Word、转 PPT 含演讲备注、MD 提取与去重原图", keywords: ["convert", "word", "ppt", "转word"] },
        { id: "doc-tool:word-studio", targetRoute: "doc", subTab: "word-studio", label: "Word 文档工坊", shortLabel: "Word 工坊", category: "文档 · Word", description: "纸张预览打印、导 MD/HTML、MD 转三套排版 Word、保图合并与提图", keywords: ["word", "docx", "markdown"] },
        { id: "doc-tool:excel-studio", targetRoute: "doc", subTab: "excel-studio", label: "Excel / CSV 数据工坊", shortLabel: "Excel 拆合洗", category: "文档 · 表格", description: "多表对齐合并、按列拆表 ZIP、UTF-8 BOM 互转、去重脱敏与解锁保护", keywords: ["excel", "xlsx", "csv", "拆表"] },
        { id: "doc-tool:ppt-studio", targetRoute: "doc", subTab: "ppt-studio", label: "PPT 演示工坊", shortLabel: "PPT 工坊", category: "文档 · PPT/安全", description: "三档图片深度瘦身、全媒体画廊与演讲者备注提取、图片生成 PPTX", keywords: ["ppt", "pptx", "slides"] },
        { id: "doc-tool:doc-diff", targetRoute: "doc", subTab: "doc-diff", label: "合同与文档差异比对", shortLabel: "差异比对", category: "文档 · PPT/安全", description: "DOCX/PDF/MD/TXT 跨格式并排与行内修订、高危数值变更筛选与导出", keywords: ["diff", "compare", "合同", "比对"] },
        { id: "doc-tool:privacy-scrub", targetRoute: "doc", subTab: "privacy-scrub", label: "文档隐私体检与抹除", shortLabel: "隐私体检", category: "文档 · PPT/安全", description: "批量体检 PDF/Office 作者、公司、批注与修订痕迹，抹除后二次复检", keywords: ["privacy", "scrub", "隐私", "元数据"] },
        { id: "doc-tool:doc-ocr", targetRoute: "doc", subTab: "doc-ocr", label: "PaddleOCR 离线识字", shortLabel: "离线 OCR", category: "文档 · 本地引擎", description: "100% 离线高精度中英日韩 OCR、支持粘贴截图与扫描件 PDF 逐页识字", keywords: ["ocr", "paddleocr", "识字"] },
        { id: "doc-tool:doc-engine-convert", targetRoute: "doc", subTab: "doc-engine-convert", label: "万能引擎互转与 Typst", shortLabel: "引擎互转/Typst", category: "文档 · 本地引擎", description: "本机 LibreOffice/Pandoc 批转与 Typst 双栏毫秒级实时排版预览", keywords: ["pandoc", "libreoffice", "typst"] },
      ],
      dropRules: [
        {
          id: "doc-img-to-pdf",
          matchKinds: ["image"],
          titleTemplate: "图片合成 PDF / 证件 A4 ({count} 张)",
          subtitle: "无损排版合成 PDF 或制作证件防盗复印件",
          subTab: "image-to-pdf",
          badge: "文档 Office",
        },
        {
          id: "doc-pdf-studio",
          matchKinds: ["doc"],
          titleTemplate: "文档与 Office 深度工坊 ({count} 份)",
          subtitle: "PDF 页面编排/水印骑缝章/QPDF 压缩加密，Word/Excel/PPT 专业工坊",
          subTab: "auto-doc",
          badge: "文档 Office",
        },
      ],
      fileTrayRules: [
        { matchKinds: ["pdf", "office", "image"], subTab: "auto-doc", label: "送往文档 Office" },
      ],
      smartSniffPresets: ["path-doc"],
    },
    {
      id: "media",
      label: "音视频转写",
      shortLabel: "音视频",
      description: "FFmpeg 无损快剪与调色板 GIF、yt-dlp 本地下载与离线语音转写",
      iconKey: "film",
      order: 40,
      defaultPinned: false,
      engineCategory: "media",
      requiresNativeBackend: true,
      keywords: ["video", "audio", "ffmpeg", "yt-dlp", "whisper", "asr", "视频", "字幕", "转写"],
      entryPath: "/?workshop=media&embedded=1",
    },
    {
      id: "sysgeek",
      label: "极客开发台",
      shortLabel: "极客开发",
      description: "7-Zip 归档、Ripgrep 极速搜索、磁盘清理、age 加密、扫码快传与 CodeMirror 6 开发台",
      iconKey: "terminal",
      order: 50,
      defaultPinned: false,
      engineCategory: "system",
      requiresNativeBackend: false,
      nativeEnhancedTools: ["archive", "ripgrep", "cleanup", "files"],
      keywords: ["archive", "ripgrep", "age", "rename", "dedup", "lan", "json", "jwt", "cron", "极客", "开发", "加密"],
      entryPath: "/?workshop=sysgeek&embedded=1",
      smartSniffPresets: ["jwt", "json", "timestamp", "cron", "color", "base64", "path-other"],
    },
    {
      id: "engines",
      label: "引擎中心",
      shortLabel: "引擎中心",
      description: "SHA-256 校验按需拉取顶级开源原生引擎，自动复用本机已装工具",
      iconKey: "cpu",
      order: 60,
      defaultPinned: false,
      requiresNativeBackend: true,
      keywords: ["engine", "sidecar", "ffmpeg", "ocr", "pandoc", "yt-dlp", "sherpa", "model", "download", "引擎", "模型"],
      entryPath: "/?workshop=engines&embedded=1",
    },
  ],
};

const outDir = path.join(APP_ROOT, "public", "boundless");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(`[boundless-manifest] Generated static web manifest v${manifest.version} (${manifest.workshops.length} workshops).`);
