import type { OfficeFileItem, ToolDefinition, ToolId, ToolSpace } from '../entities';

export const OFFICE_TOOLS: readonly ToolDefinition[] = [
  {
    id: 'pdf-to-image',
    name: 'PDF 转图片与提取',
    shortName: 'PDF 转图片',
    description: '将 PDF 逐页高清渲染为 PNG/JPG/WebP、无缝拼接长图或提取内嵌原图',
    defaultSpaceId: 'space-pdf',
    icon: 'image',
    badge: '高清导出',
    acceptedExtensions: ['pdf'],
    outputExtensions: ['png', 'jpg', 'webp', 'zip'],
    keywords: [
      'pdf', 'image', 'png', 'jpg', '长图', '原图', 'pdfztp', 'ztp', '转图片', '图片提取',
      'zhuantupian', 'pdfzhuantupian', 'changtu', 'yuantu', 'tiquyuantu', 'tupian',
    ],
    highlights: ['300 DPI 超清渲染', '多页无缝拼长图', '一键提取内嵌原图'],
    allowMultiple: false,
  },
  {
    id: 'image-to-pdf',
    name: '图片转 PDF',
    shortName: '图片转 PDF',
    description: '批量将 PNG/JPG/WebP 图片按自由排序、页边距与纸张规格合成为高清 PDF',
    defaultSpaceId: 'space-pdf',
    icon: 'layers',
    badge: '批量合成',
    acceptedExtensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'],
    outputExtensions: ['pdf'],
    keywords: [
      'img', 'image', 'pdf', 'png', 'jpg', 'tpzpdf', '图片合并', '照片转pdf', '相册',
      'tupian', 'tupianzhuanpdf', 'zhengjian', 'zjz', 'shenfenzheng', 'zhaopian', 'hebingtupian',
    ],
    highlights: ['拖拽自由调序', 'A4 / 原图自适应', '批量合并零失真'],
    allowMultiple: true,
  },
  {
    id: 'pdf-pages',
    name: 'PDF 页面工坊',
    shortName: 'PDF 合并拆分',
    description: '可视化缩略图合并多个 PDF、按区间/逐页拆分、拖拽重排、旋转与删除页面',
    defaultSpaceId: 'space-pdf',
    icon: 'scissors',
    badge: '拆合重排',
    acceptedExtensions: ['pdf'],
    outputExtensions: ['pdf', 'zip'],
    keywords: [
      'pdf', 'merge', 'split', 'rotate', 'reorder', 'hb', 'cf', '合并', '拆分', '重排', '旋转', '删页',
      'hebing', 'chaifen', 'hbcf', 'yemian', 'chongpai', 'xuanzhuan', 'shanye', 'pdfhebing', 'pdfchaifen', 'pdfhb', 'pdfcf',
    ],
    highlights: ['缩略图拖拽重排', '多文档无损合并', '按页码区间批量拆分'],
    allowMultiple: true,
  },
  {
    id: 'pdf-compress',
    name: 'PDF 压缩与修复',
    shortName: 'PDF 压缩',
    description: '本地无损压缩瘦身与文档结构修复，支持按目标体积强力压缩',
    defaultSpaceId: 'space-pdf',
    icon: 'minimize',
    badge: '无损',
    acceptedExtensions: ['pdf'],
    outputExtensions: ['pdf'],
    keywords: [
      'pdf', 'compress', 'shrink', 'qpdf', 'repair', 'ys', '压缩', '瘦身', '变小', '修复',
      'yasuo', 'pdfys', 'pdfyasuo', 'shoushen', 'xiufu', 'bianxiao',
    ],
    highlights: ['无损结构压缩瘦身', '强力画质压缩降体积', '实时体积对比'],
    allowMultiple: true,
  },
  {
    id: 'pdf-security',
    name: 'PDF 加密与解密',
    shortName: 'PDF 安全锁',
    description: 'AES-256 强加密、精细打印/复制/修改权限控制及已知密码一键批量移除保护',
    defaultSpaceId: 'space-pdf',
    icon: 'lock',
    badge: 'AES-256',
    acceptedExtensions: ['pdf'],
    outputExtensions: ['pdf', 'zip'],
    keywords: [
      'pdf', 'encrypt', 'decrypt', 'password', 'lock', 'jm', '加密', '解密', '密码', '权限',
      'jiami', 'jiemi', 'anquansuo', 'aqs', 'mima', 'quanxian', 'jiesuo', 'pdfjiami', 'pdfjiemi',
    ],
    highlights: ['AES-256 企业级加密', '禁打印/禁复制权限', '已知密码一键批量解密'],
    allowMultiple: true,
  },
  {
    id: 'pdf-watermark-stamp',
    name: 'PDF 水印与骑缝章',
    shortName: '水印与骑缝章',
    description: '支持全汉字/Emoji 斜向平铺水印、页眉页脚页码、手写签名与自动切割骑缝章',
    defaultSpaceId: 'space-pdf',
    icon: 'stamp',
    badge: '骑缝章',
    acceptedExtensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp'],
    outputExtensions: ['pdf'],
    keywords: [
      'pdf', 'watermark', 'stamp', 'seal', 'sign', 'sy', 'qfz', '水印', '页码', '页眉', '签章', '骑缝章', '盖章',
      'shuiyin', 'qifengzhang', 'gaizhang', 'qianzhang', 'yema', 'yemei', 'yejiao', 'shouxie', 'qianming', 'gz',
    ],
    highlights: ['全汉字零乱码水印', '印章自动均分骑缝章', '页码/页眉页脚自由排版'],
    allowMultiple: false,
  },
  {
    id: 'pdf-imposition',
    name: '发票拼版与报销汇总',
    shortName: '发票拼版',
    description: '电子发票 2合1 / 4合1 A4 纯矢量无损拼版打印，自动解析发票信息并导出 Excel 报销汇总表',
    defaultSpaceId: 'space-pdf',
    icon: 'grid',
    badge: '发票拼版',
    acceptedExtensions: ['pdf'],
    outputExtensions: ['pdf', 'xlsx'],
    keywords: [
      'pdf', 'nup', 'imposition', 'booklet', 'invoice', 'pb', 'fp', '拼版', '多合一', '发票', '报销', '汇总', '打印', '省纸',
      'fapiao', 'pinban', 'fppb', 'baoxiao', 'huizong', 'dayin', 'fapiaopinban', 'fpbx', 'erheyi', 'siheyi',
    ],
    highlights: ['2合1 / 4合1 矢量无损拼版', '裁剪线与自动方向适配', '一键导出 Excel 报销汇总表'],
    allowMultiple: true,
  },
  {
    id: 'pdf-convert',
    name: 'PDF 转换与原图提取',
    shortName: 'PDF 转换',
    description: '100% 本地离线将 PDF 转为可编辑 Word (.docx)、PPT (.pptx)、Markdown/TXT 或无损提取内嵌原图',
    defaultSpaceId: 'space-pdf',
    icon: 'repeat',
    badge: '智能转换',
    acceptedExtensions: ['pdf'],
    outputExtensions: ['docx', 'pptx', 'md', 'txt', 'png', 'zip'],
    keywords: [
      'pdf', 'word', 'docx', 'ppt', 'pptx', 'markdown', 'txt', 'image', 'zh', '转word', '转ppt', '转文本', '提取文字', '提取原图',
      'zhuanhuan', 'pdfzh', 'pdfzhuanhuan', 'zhuanword', 'zhuanppt', 'tiquwenzi', 'pdfzword', 'pdfzppt',
    ],
    highlights: ['PDF 转可编辑/高保真 Word', 'PDF 转 PPT 含演讲备注', 'Markdown 导出与无损原图提取'],
    allowMultiple: false,
  },
  {
    id: 'word-studio',
    name: 'Word 文档工坊',
    shortName: 'Word 工坊',
    description: '高保真预览 .docx 并导出 PDF/HTML/Markdown、Markdown 转排版美观 Word、多 Word 合并与无损提取原图',
    defaultSpaceId: 'space-word',
    icon: 'file-text',
    badge: '全能工坊',
    acceptedExtensions: ['docx', 'md', 'markdown', 'html', 'htm', 'txt'],
    outputExtensions: ['docx', 'md', 'html', 'txt', 'png', 'zip'],
    keywords: [
      'word', 'docx', 'markdown', 'html', 'md', 'wd', '文档', '预览', '合并', '提取原图', '转markdown', 'md转word',
      'wendang', 'mdzword', 'mdzhuanword', 'yulan', 'hebingwendang', 'gongwen', 'xueshu', 'paiban',
    ],
    highlights: ['高保真原样预览', 'MD/HTML 转三套排版 Word', '多 Word 合并与无损提取原图'],
    allowMultiple: true,
  },
  {
    id: 'excel-studio',
    name: 'Excel / CSV 数据工坊',
    shortName: 'Excel 拆合洗',
    description: '多表合并、按列一键拆表打包、Excel/CSV/JSON/MD 互转（防中文乱码）、去重脱敏与一键解除工作表保护',
    defaultSpaceId: 'space-excel',
    icon: 'file-spreadsheet',
    badge: '拆合洗锁',
    acceptedExtensions: ['xlsx', 'csv', 'tsv', 'json'],
    outputExtensions: ['xlsx', 'csv', 'json', 'md', 'zip'],
    keywords: [
      'excel', 'xlsx', 'csv', 'tsv', 'json', 'split', 'merge', 'bg', 'cb', '拆表', '按列拆分', '合并表格', '清洗', '去重', '脱敏', '解锁保护',
      'biaoge', 'chaibiao', 'hebingbiaoge', 'qingxi', 'quchong', 'tuomin', 'jiesuo', 'jiechubaohu', 'hbbg', 'qxtm',
    ],
    highlights: ['按列值一键拆多表 ZIP', '多表对齐合并与去重脱敏', '一键解除工作表只读保护'],
    allowMultiple: true,
  },
  {
    id: 'ppt-studio',
    name: 'PPT 演示工坊',
    shortName: 'PPT 工坊',
    description: 'PPT 内嵌图片深度压缩瘦身、全媒体素材与演讲者备注无损提取、图片批量极速生成 PPTX',
    defaultSpaceId: 'space-ppt-sec',
    icon: 'presentation',
    badge: '瘦身提取',
    acceptedExtensions: ['pptx', 'png', 'jpg', 'jpeg', 'webp'],
    outputExtensions: ['pptx', 'md', 'txt', 'zip'],
    keywords: [
      'ppt', 'pptx', 'slides', 'notes', 'media', 'compress', 'ys', '演示', '瘦身', '压缩', '讲稿', '提取图片', '图转ppt',
      'yanshi', 'jianggao', 'shoushen', 'yasuo', 'sucai', 'tuzhuanppt', 'tzppt', 'pptys', 'beizhu',
    ],
    highlights: ['三档 PPT 图片瘦身防膨胀', '无损提取媒体与演讲备注', '图片批量生成 16:9 / 4:3 PPT'],
    allowMultiple: true,
  },
  {
    id: 'doc-diff',
    name: '合同与文档差异比对',
    shortName: '差异比对',
    description: '支持 DOCX / PDF / Markdown / TXT 跨格式左右并排与行内红绿修订比对，一键导航差异并导出审阅报告',
    defaultSpaceId: 'space-ppt-sec',
    icon: 'git-compare',
    badge: '合同审阅',
    acceptedExtensions: ['docx', 'pdf', 'md', 'markdown', 'txt'],
    outputExtensions: ['html', 'md'],
    keywords: [
      'diff', 'compare', 'contract', 'bd', 'cy', '比对', '对比', '差异', '合同查重', '版本对比',
      'chayi', 'bidui', 'duibi', 'cybd', 'hetong', 'hetongchachong', 'banben', 'xiuding', 'chayibidui',
    ],
    highlights: ['DOCX/PDF/文本跨格式对比', '按行/按字精确红绿高亮与跳转', '导出精美 HTML/MD 审阅报告'],
    allowMultiple: true,
  },
  {
    id: 'privacy-scrub',
    name: '文档隐私体检与元数据抹除',
    shortName: '隐私体检',
    description: '批量体检并彻底抹除 PDF/DOCX/XLSX/PPTX 作者、公司、编辑时长、隐藏批注与修订痕迹，清洗后自动二次复检',
    defaultSpaceId: 'space-ppt-sec',
    icon: 'shield-check',
    badge: '隐私体检',
    acceptedExtensions: ['pdf', 'docx', 'xlsx', 'pptx'],
    outputExtensions: ['pdf', 'docx', 'xlsx', 'pptx', 'zip'],
    keywords: [
      'privacy', 'scrub', 'metadata', 'clean', 'tm', 'ys', '脱敏', '元数据', '清除作者', '隐私体检', '安全',
      'ystj', 'yinsi', 'tijian', 'tuomin', 'yuanshuju', 'mochu', 'qingchu', 'pizhu', 'yinsitijian', 'anquan',
    ],
    highlights: ['全格式敏感元数据深度体检', '一键抹除作者/公司/隐藏批注', '清洗后自动二次复检清零'],
    allowMultiple: true,
  },
  {
    id: 'doc-ocr',
    name: 'PaddleOCR 离线识字',
    shortName: '离线 OCR',
    description: '100% 离线高精度中英日韩 OCR，支持 Ctrl+V 贴图、批量多图及扫描件 PDF 逐页渲染直通识字',
    defaultSpaceId: 'space-native',
    icon: 'zap',
    badge: '本地引擎',
    acceptedExtensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'pdf'],
    outputExtensions: ['txt', 'md'],
    keywords: [
      'ocr', 'paddleocr', 'scan', 'text', 'shizi', 'shibie', 'ocrshibie', '识字', '文字识别', '扫描件', '截图提取文字',
    ],
    highlights: ['扫描件 PDF 逐页直通 OCR', '原图检测框交互高亮定位', 'Ctrl+V 贴截图秒提 Markdown'],
    allowMultiple: true,
  },
  {
    id: 'doc-engine-convert',
    name: '万能转换与 Typst 排版',
    shortName: '引擎互转/Typst',
    description: '调用本机 LibreOffice / Pandoc 批量高保真格式互转，内置 Typst 毫秒级双栏实时编译与多页预览',
    defaultSpaceId: 'space-native',
    icon: 'cpu',
    badge: '本地引擎',
    acceptedExtensions: ['docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'md', 'markdown', 'html', 'htm', 'epub', 'tex', 'rtf', 'typ'],
    outputExtensions: ['pdf', 'docx', 'md', 'html', 'epub'],
    keywords: [
      'pandoc', 'libreoffice', 'typst', 'convert', 'soffice', 'paiban', 'huzhuan', '万能互转', '排版', '编译', '学术论文',
    ],
    highlights: ['LibreOffice 100% 排版转 PDF', 'Pandoc 万能文档批量互转', 'Typst 双栏毫秒级多页实时预览'],
    allowMultiple: true,
  },
] as const;

const TOOL_MAP: Record<ToolId, ToolDefinition> = Object.fromEntries(
  OFFICE_TOOLS.map((tool) => [tool.id, tool])
) as Record<ToolId, ToolDefinition>;

const IMAGE_EXT_SET = new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp']);
const TEXT_EXT_SET = new Set(['md', 'markdown', 'html', 'htm', 'txt']);
const TABLE_EXT_SET = new Set(['xlsx', 'csv', 'tsv', 'json']);

type OutputGroup = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'text' | 'image' | 'other';

function classifyExtGroup(ext: string): OutputGroup {
  const clean = ext.toLowerCase().replace(/^\./, '');
  if (clean === 'pdf') return 'pdf';
  if (clean === 'docx') return 'docx';
  if (TABLE_EXT_SET.has(clean)) return 'xlsx';
  if (clean === 'pptx') return 'pptx';
  if (TEXT_EXT_SET.has(clean)) return 'text';
  if (IMAGE_EXT_SET.has(clean)) return 'image';
  return 'other';
}

const FLOW_WEIGHT_RULES: Partial<Record<ToolId, Partial<Record<OutputGroup, readonly ToolId[]>>>> = {
  'pdf-pages': { pdf: ['pdf-compress', 'pdf-watermark-stamp', 'pdf-security', 'privacy-scrub'] },
  'image-to-pdf': {
    pdf: ['pdf-compress', 'pdf-watermark-stamp', 'pdf-security', 'privacy-scrub'],
    image: ['ppt-studio', 'pdf-watermark-stamp'],
  },
  'pdf-imposition': {
    pdf: ['pdf-compress', 'pdf-watermark-stamp', 'pdf-security', 'privacy-scrub'],
    xlsx: ['excel-studio', 'privacy-scrub'],
  },
  'pdf-watermark-stamp': { pdf: ['pdf-security', 'pdf-compress', 'privacy-scrub'] },
  'pdf-compress': { pdf: ['pdf-security', 'privacy-scrub', 'pdf-watermark-stamp'] },
  'pdf-security': { pdf: ['privacy-scrub', 'pdf-compress', 'pdf-pages'] },
  'pdf-to-image': { image: ['image-to-pdf', 'ppt-studio', 'pdf-watermark-stamp'] },
  'pdf-convert': {
    docx: ['word-studio', 'privacy-scrub', 'doc-diff'],
    pptx: ['ppt-studio', 'privacy-scrub'],
    text: ['word-studio', 'doc-diff'],
    image: ['doc-ocr', 'ppt-studio', 'image-to-pdf'],
  },
  'doc-ocr': {
    text: ['word-studio', 'doc-diff', 'doc-engine-convert'],
  },
  'doc-engine-convert': {
    pdf: ['pdf-watermark-stamp', 'pdf-compress', 'pdf-security', 'pdf-pages'],
    docx: ['word-studio', 'privacy-scrub', 'doc-diff'],
    text: ['word-studio', 'doc-diff'],
  },
  'word-studio': {
    docx: ['privacy-scrub', 'doc-diff'],
    text: ['doc-diff', 'word-studio'],
    image: ['image-to-pdf', 'ppt-studio'],
  },
  'excel-studio': {
    xlsx: ['privacy-scrub'],
    text: ['word-studio', 'doc-diff'],
  },
  'ppt-studio': {
    pptx: ['privacy-scrub'],
    text: ['word-studio', 'doc-diff'],
    image: ['image-to-pdf', 'pdf-watermark-stamp'],
  },
  'doc-diff': { text: ['word-studio'] },
  'privacy-scrub': {
    pdf: ['pdf-security', 'pdf-compress'],
    docx: ['doc-diff', 'word-studio'],
    xlsx: ['excel-studio'],
    pptx: ['ppt-studio'],
  },
};

const DEFAULT_GROUP_WEIGHTS: Record<OutputGroup, readonly ToolId[]> = {
  pdf: ['pdf-pages', 'pdf-compress', 'pdf-to-image', 'pdf-security', 'pdf-watermark-stamp', 'pdf-convert', 'privacy-scrub', 'pdf-imposition', 'doc-diff'],
  docx: ['word-studio', 'doc-diff', 'privacy-scrub'],
  xlsx: ['excel-studio', 'privacy-scrub'],
  pptx: ['ppt-studio', 'privacy-scrub'],
  text: ['word-studio', 'doc-diff'],
  image: ['image-to-pdf', 'ppt-studio', 'pdf-watermark-stamp'],
  other: [],
};

export function getToolById(toolId: ToolId): ToolDefinition {
  return TOOL_MAP[toolId];
}

export function findToolById(toolId: string): ToolDefinition | undefined {
  return (TOOL_MAP as Partial<Record<string, ToolDefinition>>)[toolId];
}

export function getToolsForSpace(space: ToolSpace | null): ToolDefinition[] {
  if (!space || space.id === 'space-all') return [...OFFICE_TOOLS];
  if (space.isSystem && space.toolIds.length === 0) {
    return OFFICE_TOOLS.filter((tool) => tool.defaultSpaceId === space.id);
  }
  const idSet = new Set(space.toolIds);
  return OFFICE_TOOLS.filter((tool) => idSet.has(tool.id));
}

export function doesToolAcceptExtension(tool: ToolDefinition, extension: string): boolean {
  const clean = extension.trim().replace(/^\./, '').toLowerCase();
  if (!clean) return false;
  return tool.acceptedExtensions.includes(clean);
}

export function doesToolAcceptFile(tool: ToolDefinition, fileNameOrExt: string): boolean {
  const ext = fileNameOrExt.includes('.')
    ? fileNameOrExt.slice(fileNameOrExt.lastIndexOf('.') + 1)
    : fileNameOrExt;
  return doesToolAcceptExtension(tool, ext);
}

export function getCompatibleToolsForExtension(
  extension: string,
  excludeToolId?: ToolId
): ToolDefinition[] {
  return OFFICE_TOOLS.filter(
    (tool) => tool.id !== excludeToolId && doesToolAcceptExtension(tool, extension)
  );
}

export function getCompatibleToolsForFiles(
  files: readonly Pick<OfficeFileItem, 'extension'>[],
  excludeToolId?: ToolId
): ToolDefinition[] {
  if (files.length === 0) return [];
  const exts = Array.from(new Set(files.map((f) => f.extension.toLowerCase()).filter(Boolean)));
  if (exts.length === 0) return [];
  return OFFICE_TOOLS.filter(
    (tool) =>
      tool.id !== excludeToolId && exts.some((ext) => doesToolAcceptExtension(tool, ext))
  );
}

export function getRecommendedNextTools(
  files: readonly Pick<OfficeFileItem, 'extension'>[],
  currentToolId?: ToolId,
  explicitRecommendedIds?: readonly ToolId[]
): ToolDefinition[] {
  const compatible = getCompatibleToolsForFiles(files, currentToolId);
  if (compatible.length <= 1) return compatible;

  const primaryGroup = classifyExtGroup(files[0]?.extension ?? '');
  const flowPreferred =
    (currentToolId ? FLOW_WEIGHT_RULES[currentToolId]?.[primaryGroup] : undefined) ??
    DEFAULT_GROUP_WEIGHTS[primaryGroup] ??
    [];

  const rankMap = new Map<ToolId, number>();
  const register = (ids: readonly ToolId[] | undefined) => {
    if (!ids) return;
    for (const id of ids) {
      if (!rankMap.has(id)) rankMap.set(id, rankMap.size);
    }
  };
  register(explicitRecommendedIds);
  register(flowPreferred);

  return [...compatible].sort((a, b) => {
    const ra = rankMap.get(a.id) ?? 999;
    const rb = rankMap.get(b.id) ?? 999;
    return ra - rb;
  });
}

export function searchTools(query: string): ToolDefinition[] {
  const normalized = query.trim().toLowerCase().replace(/^\./, '');
  if (!normalized) return [...OFFICE_TOOLS];

  const terms = normalized.split(/\s+/).filter(Boolean);
  const scored: Array<{ tool: ToolDefinition; score: number }> = [];

  for (const tool of OFFICE_TOOLS) {
    const nameLower = tool.name.toLowerCase();
    const shortLower = tool.shortName.toLowerCase();
    const descLower = tool.description.toLowerCase();
    const badgeLower = (tool.badge ?? '').toLowerCase();
    let totalScore = 0;
    let allMatched = true;

    for (const term of terms) {
      let termScore = 0;
      if (shortLower === term || nameLower === term || tool.id === term) termScore = 100;
      else if (shortLower.includes(term) || nameLower.includes(term)) termScore = 70;
      else if (tool.acceptedExtensions.some((ext) => ext === term)) termScore = 65;
      else if (tool.keywords.some((kw) => kw.toLowerCase().includes(term))) termScore = 55;
      else if (badgeLower.includes(term)) termScore = 45;
      else if (descLower.includes(term)) termScore = 30;
      else {
        allMatched = false;
        break;
      }
      totalScore += termScore;
    }

    if (allMatched) scored.push({ tool, score: totalScore });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((item) => item.tool);
}
