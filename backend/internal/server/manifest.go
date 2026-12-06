package server

// BoundlessCapabilities 描述当前 Boundless 实例提供的能力面。
type BoundlessCapabilities struct {
	NativeBackend bool `json:"nativeBackend"`
	FileStream    bool `json:"fileStream"`
	EngineHub     bool `json:"engineHub"`
}

// BoundlessCommandEntry 描述单个可被宿主命令面板（Ctrl+K）检索的子工具入口。
type BoundlessCommandEntry struct {
	ID          string   `json:"id"`
	Label       string   `json:"label"`
	ShortLabel  string   `json:"shortLabel,omitempty"`
	Description string   `json:"description"`
	Category    string   `json:"category"`
	Keywords    []string `json:"keywords"`
	TargetRoute string   `json:"targetRoute"`
	SubTab      string   `json:"subTab,omitempty"`
}

// BoundlessDropRule 描述声明式文件拖拽建议规则（供任意宿主零硬编码消费）。
type BoundlessDropRule struct {
	ID            string   `json:"id"`
	MatchKinds    []string `json:"matchKinds"` // "image" | "doc" | "media" | "archive" | "any"
	TitleTemplate string   `json:"titleTemplate"`
	Subtitle      string   `json:"subtitle"`
	SubTab        string   `json:"subTab,omitempty"`
	EngineID      string   `json:"engineId,omitempty"`
	Badge         string   `json:"badge"`
	RequiresNative bool    `json:"requiresNative,omitempty"`
}

// BoundlessFileTrayRule 描述文件暂存箱接力目标声明。
type BoundlessFileTrayRule struct {
	MatchKinds []string `json:"matchKinds"`
	SubTab     string   `json:"subTab,omitempty"`
	Label      string   `json:"label"`
}

// BoundlessWorkshopManifest 描述单个可融合挂载的无界工坊节点。
type BoundlessWorkshopManifest struct {
	ID                    string                  `json:"id"`
	Label                 string                  `json:"label"`
	ShortLabel            string                  `json:"shortLabel"`
	Description           string                  `json:"description"`
	IconKey               string                  `json:"iconKey"`
	Order                 int                     `json:"order"`
	DefaultPinned         bool                    `json:"defaultPinned"`
	EngineCategory        string                  `json:"engineCategory,omitempty"`
	RequiresNativeBackend bool                    `json:"requiresNativeBackend"`
	NativeEnhancedTools   []string                `json:"nativeEnhancedTools,omitempty"`
	Keywords              []string                `json:"keywords"`
	EntryPath             string                  `json:"entryPath"`
	CommandEntries        []BoundlessCommandEntry `json:"commandEntries,omitempty"`
	DropRules             []BoundlessDropRule     `json:"dropRules,omitempty"`
	FileTrayRules         []BoundlessFileTrayRule `json:"fileTrayRules,omitempty"`
	SmartSniffPresets     []string                `json:"smartSniffPresets,omitempty"`
}

// BoundlessManifest 是无界融合框架 Protocol v1 的顶层自描述清单。
type BoundlessManifest struct {
	ProtocolVersion string                      `json:"protocolVersion"`
	ModuleID        string                      `json:"moduleId"`
	ModuleName      string                      `json:"moduleName"`
	Version         string                      `json:"version"`
	Capabilities    BoundlessCapabilities       `json:"capabilities"`
	RuntimeEntryURL string                      `json:"runtimeEntryUrl"`
	Workshops       []BoundlessWorkshopManifest `json:"workshops"`
}

// BuildManifest 构建当前 Boundless 实例的权威 Manifest v1 清单。
func BuildManifest(version string, nativeBackend bool) BoundlessManifest {
	return BoundlessManifest{
		ProtocolVersion: "1.0",
		ModuleID:        "boundless",
		ModuleName:      "无界工坊 (Boundless)",
		Version:         version,
		Capabilities: BoundlessCapabilities{
			NativeBackend: nativeBackend,
			FileStream:    nativeBackend,
			EngineHub:     nativeBackend,
		},
		RuntimeEntryURL: "/",
		Workshops: []BoundlessWorkshopManifest{
			{
				ID:                    "vision",
				Label:                 "视觉工坊",
				ShortLabel:            "视觉工坊",
				Description:           "9 大专业视觉工坊：WASM 压缩竞技、全能格式工厂、WebGL2 调色、Konva 标注套壳、GPU 超分与全网搜图",
				IconKey:               "image",
				Order:                 20,
				DefaultPinned:         false,
				EngineCategory:        "vision",
				RequiresNativeBackend: false,
				NativeEnhancedTools:   []string{"upscale", "search"},
				Keywords:              []string{"image", "picture", "upscale", "exif", "search", "图片", "超分", "压缩", "调色", "搜图", "水印", "拼图"},
				EntryPath:             "/?workshop=vision&embedded=1",
				DropRules: []BoundlessDropRule{
					{
						ID:            "vision-compress",
						MatchKinds:    []string{"image"},
						TitleTemplate: "视觉工坊 · 压图 / 裁剪 / 调色 / 标注 ({count} 张)",
						Subtitle:      "直入视觉队列，支持卷帘对比、目标体积二分、WebGL2 调色与套壳",
						SubTab:        "compress",
						Badge:         "视觉工坊",
					},
					{
						ID:             "vision-upscale",
						MatchKinds:     []string{"image"},
						TitleTemplate:  "离线 GPU AI 2×/4× 无损超分 ({count} 张)",
						Subtitle:       "调用 Upscayl / Real-ESRGAN Vulkan GPU 引擎批量放大并回流对比",
						SubTab:         "upscale",
						EngineID:       "upscayl-ncnn",
						Badge:          "GPU 超分",
						RequiresNative: true,
					},
				},
				FileTrayRules: []BoundlessFileTrayRule{
					{MatchKinds: []string{"image"}, SubTab: "compress", Label: "送往视觉工坊"},
					{MatchKinds: []string{"image"}, SubTab: "upscale", Label: "GPU 超分"},
				},
				SmartSniffPresets: []string{"path-image"},
			},
			{
				ID:                    "doc",
				Label:                 "文档与 Office 工坊",
				ShortLabel:            "Office",
				Description:           "15 大离线工坊：PDF 页面编排/水印骑缝章/QPDF 压缩加密/发票拼版/转 Word·PPT、Word/Excel/PPT 工坊、合同差异、隐私复检与 OCR/Typst",
				IconKey:               "file-text",
				Order:                 30,
				DefaultPinned:         false,
				EngineCategory:        "doc",
				RequiresNativeBackend: false,
				NativeEnhancedTools:   []string{"doc-ocr", "doc-engine-convert"},
				Keywords:              []string{"pdf", "office", "word", "excel", "ppt", "ocr", "pandoc", "typst", "文档", "水印", "骑缝章", "发票", "拆表", "比对"},
				EntryPath:             "/?workshop=doc&embedded=1",
				CommandEntries:        buildDocCommandEntries(),
				DropRules: []BoundlessDropRule{
					{
						ID:            "doc-img-to-pdf",
						MatchKinds:    []string{"image"},
						TitleTemplate: "图片合成 PDF / 证件 A4 / 离线 OCR ({count} 张)",
						Subtitle:      "无损排版合成 PDF、制作证件防盗复印件或调用 PaddleOCR 离线识字",
						SubTab:        "image-to-pdf",
						Badge:         "文档 Office",
					},
					{
						ID:            "doc-pdf-studio",
						MatchKinds:    []string{"doc"},
						TitleTemplate: "文档与 Office 深度工坊 ({count} 份)",
						Subtitle:      "PDF 页面编排/水印骑缝章/QPDF 压缩加密，Word/Excel/PPT 专业工坊",
						SubTab:        "auto-doc",
						Badge:         "文档 Office",
					},
					{
						ID:             "doc-convert",
						MatchKinds:     []string{"doc"},
						TitleTemplate:  "Pandoc / Typst / LibreOffice 本地互转 ({count} 份)",
						Subtitle:       "Office 高保真转 PDF 及 Markdown / DOCX / HTML / EPUB 离线无损转换",
						SubTab:         "doc-engine-convert",
						EngineID:       "pandoc",
						Badge:          "本地引擎",
						RequiresNative: true,
					},
				},
				FileTrayRules: []BoundlessFileTrayRule{
					{MatchKinds: []string{"pdf", "office", "image"}, SubTab: "auto-doc", Label: "送往文档 Office"},
				},
				SmartSniffPresets: []string{"path-doc"},
			},
			{
				ID:                    "media",
				Label:                 "音视频转写",
				ShortLabel:            "音视频",
				Description:           "FFmpeg 无损快剪与调色板 GIF、yt-dlp 本地下载与离线语音转写",
				IconKey:               "film",
				Order:                 40,
				DefaultPinned:         false,
				EngineCategory:        "media",
				RequiresNativeBackend: true,
				Keywords:              []string{"video", "audio", "ffmpeg", "yt-dlp", "whisper", "asr", "视频", "字幕", "转写"},
				EntryPath:             "/?workshop=media&embedded=1",
				DropRules: []BoundlessDropRule{
					{
						ID:             "media-ffmpeg",
						MatchKinds:     []string{"media"},
						TitleTemplate:  "FFmpeg 可视时间轴快剪 / 压制 / GIF ({count} 个)",
						Subtitle:       "本地播放器实时预览、硬件加速压制、无损截断与调色板 GIF",
						SubTab:         "ffmpeg",
						EngineID:       "ffmpeg",
						Badge:          "音视频",
						RequiresNative: true,
					},
					{
						ID:             "media-transcribe",
						MatchKinds:     []string{"media"},
						TitleTemplate:  "Sherpa-ONNX 离线转写与 SRT 字幕 ({count} 个)",
						Subtitle:       "SenseVoice / Whisper 本地识别并生成可编辑时间轴字幕",
						SubTab:         "sherpa",
						EngineID:       "sherpa-onnx",
						Badge:          "离线转写",
						RequiresNative: true,
					},
				},
				FileTrayRules: []BoundlessFileTrayRule{
					{MatchKinds: []string{"video", "audio"}, SubTab: "ffmpeg", Label: "送往 FFmpeg 剪辑"},
					{MatchKinds: []string{"video", "audio"}, SubTab: "sherpa", Label: "送往离线转写"},
				},
				SmartSniffPresets: []string{"url-media", "path-media"},
			},
			{
				ID:                    "sysgeek",
				Label:                 "极客开发台",
				ShortLabel:            "极客开发",
				Description:           "7-Zip 归档、Ripgrep 极速搜索、磁盘清理、age 加密、扫码快传与 CodeMirror 6 开发台",
				IconKey:               "terminal",
				Order:                 50,
				DefaultPinned:         false,
				EngineCategory:        "system",
				RequiresNativeBackend: false,
				NativeEnhancedTools:   []string{"archive", "ripgrep", "cleanup", "files"},
				Keywords:              []string{"archive", "ripgrep", "age", "rename", "dedup", "lan", "json", "jwt", "cron", "极客", "开发", "加密"},
				EntryPath:             "/?workshop=sysgeek&embedded=1",
				DropRules: []BoundlessDropRule{
					{
						ID:             "sys-archive",
						MatchKinds:     []string{"archive"},
						TitleTemplate:  "7-Zip 本地安全浏览与解压 ({count} 个)",
						Subtitle:       "树形结构预览、防路径穿越解压与 AES-256 加密打包",
						SubTab:         "archive",
						EngineID:       "7zz",
						Badge:          "归档安全",
						RequiresNative: true,
					},
					{
						ID:             "sys-age-encrypt",
						MatchKinds:     []string{"any"},
						TitleTemplate:  "age 零信任流式加密 ({count} 项)",
						Subtitle:       "纯 Go 内置现代加密算法，绝不上传任何云端服务器",
						SubTab:         "files:age",
						EngineID:       "age-builtin",
						Badge:          "零信任",
						RequiresNative: true,
					},
				},
				FileTrayRules: []BoundlessFileTrayRule{
					{MatchKinds: []string{"archive"}, SubTab: "archive", Label: "7-Zip 浏览解压"},
					{MatchKinds: []string{"any"}, SubTab: "files:age", Label: "age 加密"},
				},
				SmartSniffPresets: []string{"jwt", "json", "timestamp", "cron", "color", "base64", "path-other"},
			},
			{
				ID:                    "engines",
				Label:                 "引擎中心",
				ShortLabel:            "引擎中心",
				Description:           "SHA-256 校验按需拉取顶级开源原生引擎，自动复用本机已装工具",
				IconKey:               "cpu",
				Order:                 60,
				DefaultPinned:         false,
				RequiresNativeBackend: true,
				Keywords:              []string{"engine", "sidecar", "ffmpeg", "ocr", "pandoc", "yt-dlp", "sherpa", "model", "download", "引擎", "模型", "下载"},
				EntryPath:             "/?workshop=engines&embedded=1",
			},
		},
	}
}

func buildDocCommandEntries() []BoundlessCommandEntry {
	return []BoundlessCommandEntry{
		{ID: "doc-tool:pdf-pages", TargetRoute: "doc", SubTab: "pdf-pages", Label: "PDF 页面工坊", ShortLabel: "PDF 合并拆分", Category: "文档 · PDF", Description: "多文档色标混排、拖拽重排/旋转/插空白页、5 大智能拆分", Keywords: []string{"pdf", "merge", "split", "hb", "cf", "合并", "拆分", "重排"}},
		{ID: "doc-tool:pdf-to-image", TargetRoute: "doc", SubTab: "pdf-to-image", Label: "PDF 转图片与长图", ShortLabel: "PDF 转图片", Category: "文档 · PDF", Description: "缩略图双向选页、最高 300 DPI 高清导出与自动分段超长图", Keywords: []string{"pdf", "image", "png", "jpg", "ztp", "转图片", "长图"}},
		{ID: "doc-tool:image-to-pdf", TargetRoute: "doc", SubTab: "image-to-pdf", Label: "图片转 PDF 与证件 A4", ShortLabel: "图片转 PDF", Category: "文档 · PDF", Description: "拖拽排序与 Ctrl+V 贴图、身份证正反面 A4 防盗水印实时预览", Keywords: []string{"img", "pdf", "tpzpdf", "证件", "身份证", "图片转pdf"}},
		{ID: "doc-tool:pdf-watermark-stamp", TargetRoute: "doc", SubTab: "pdf-watermark-stamp", Label: "PDF 水印与骑缝章", ShortLabel: "水印与骑缝章", Category: "文档 · PDF", Description: "所见即所得实时预览、全汉字/Logo 水印、页码、白底抠章与骑缝章切片", Keywords: []string{"watermark", "stamp", "seal", "sy", "qfz", "水印", "骑缝章", "盖章", "页码"}},
		{ID: "doc-tool:pdf-compress", TargetRoute: "doc", SubTab: "pdf-compress", Label: "PDF 压缩与修复", ShortLabel: "PDF 压缩", Category: "文档 · PDF", Description: "QPDF 无损瘦身、均衡/极限压缩、结构修复线性化与画质对比", Keywords: []string{"compress", "qpdf", "repair", "ys", "压缩", "瘦身", "修复"}},
		{ID: "doc-tool:pdf-security", TargetRoute: "doc", SubTab: "pdf-security", Label: "PDF 加密与解密", ShortLabel: "PDF 安全锁", Category: "文档 · PDF", Description: "AES-256 强加密、打印/复制/修改权限锁与加密态自动探测解锁", Keywords: []string{"encrypt", "decrypt", "password", "jm", "加密", "解密", "密码"}},
		{ID: "doc-tool:pdf-imposition", TargetRoute: "doc", SubTab: "pdf-imposition", Label: "发票拼版与报销汇总", ShortLabel: "发票拼版", Category: "文档 · PDF", Description: "电子发票 2合1/4合1 矢量无损拼版、自动识别金额导出 Excel 台账", Keywords: []string{"invoice", "nup", "fp", "pb", "发票", "拼版", "报销"}},
		{ID: "doc-tool:pdf-convert", TargetRoute: "doc", SubTab: "pdf-convert", Label: "PDF 转换与原图提取", ShortLabel: "PDF 转换", Category: "文档 · PDF", Description: "PDF 转可编辑/高保真 Word、转 PPT 含演讲备注、MD 提取与去重原图", Keywords: []string{"convert", "word", "ppt", "md", "zh", "转word", "转ppt", "提取原图"}},
		{ID: "doc-tool:word-studio", TargetRoute: "doc", SubTab: "word-studio", Label: "Word 文档工坊", ShortLabel: "Word 工坊", Category: "文档 · Word", Description: "纸张预览打印、导 MD/HTML、MD 转三套排版 Word、保图合并与提图", Keywords: []string{"word", "docx", "markdown", "wd", "预览", "公文", "合并"}},
		{ID: "doc-tool:excel-studio", TargetRoute: "doc", SubTab: "excel-studio", Label: "Excel / CSV 数据工坊", ShortLabel: "Excel 拆合洗", Category: "文档 · 表格", Description: "多表对齐合并、按列拆表 ZIP、UTF-8 BOM 互转、去重脱敏与解锁保护", Keywords: []string{"excel", "xlsx", "csv", "cb", "拆表", "合并表格", "脱敏", "解锁"}},
		{ID: "doc-tool:ppt-studio", TargetRoute: "doc", SubTab: "ppt-studio", Label: "PPT 演示工坊", ShortLabel: "PPT 工坊", Category: "文档 · PPT/安全", Description: "三档图片深度瘦身、全媒体画廊与演讲者备注提取、图片生成 PPTX", Keywords: []string{"ppt", "pptx", "slides", "瘦身", "演讲备注", "图转ppt"}},
		{ID: "doc-tool:doc-diff", TargetRoute: "doc", SubTab: "doc-diff", Label: "合同与文档差异比对", ShortLabel: "差异比对", Category: "文档 · PPT/安全", Description: "DOCX/PDF/MD/TXT 跨格式并排与行内修订、高危数值变更筛选与导出", Keywords: []string{"diff", "compare", "contract", "bd", "cy", "合同", "差异", "比对"}},
		{ID: "doc-tool:privacy-scrub", TargetRoute: "doc", SubTab: "privacy-scrub", Label: "文档隐私体检与抹除", ShortLabel: "隐私体检", Category: "文档 · PPT/安全", Description: "批量体检 PDF/Office 作者、公司、批注与修订痕迹，抹除后二次复检", Keywords: []string{"privacy", "scrub", "metadata", "ys", "tm", "隐私", "脱敏", "元数据"}},
		{ID: "doc-tool:doc-ocr", TargetRoute: "doc", SubTab: "doc-ocr", Label: "PaddleOCR 离线识字", ShortLabel: "离线 OCR", Category: "文档 · 本地引擎", Description: "100% 离线高精度中英日韩 OCR、支持粘贴截图与扫描件 PDF 逐页识字", Keywords: []string{"ocr", "paddleocr", "text", "识字", "识别", "扫描件"}},
		{ID: "doc-tool:doc-engine-convert", TargetRoute: "doc", SubTab: "doc-engine-convert", Label: "万能引擎互转与 Typst", ShortLabel: "引擎互转/Typst", Category: "文档 · 本地引擎", Description: "本机 LibreOffice/Pandoc 批转与 Typst 双栏毫秒级实时排版预览", Keywords: []string{"pandoc", "libreoffice", "typst", "convert", "排版", "互转"}},
	}
}
