package engines

// EngineSpec 定义 Mote 引擎中心托管的单个权威开源引擎元数据与跨平台拉取规则。
type EngineSpec struct {
	ID            string            `json:"id"`
	Name          string            `json:"name"`
	Category      string            `json:"category"` // "ai" | "vision" | "doc" | "media" | "system"
	Tier          string            `json:"tier"`     // "builtin" | "sidecar" | "system_probe"
	License       string            `json:"license"`
	Summary       string            `json:"summary"`
	RepoURL       string            `json:"repoUrl"`
	ApproxSizeMB  int               `json:"approxSizeMB"`
	BinaryNames   []string          `json:"binaryNames"`
	HealthArgs    []string          `json:"healthArgs"`
	GitHubRepo    string            `json:"githubRepo,omitempty"`
	AssetPatterns map[string]string `json:"assetPatterns,omitempty"` // key: "windows/amd64", value: substring match in release asset name
	DirectURLs    map[string]string `json:"directUrls,omitempty"`
}

// EngineStatusSnapshot 返回给前端的单个引擎实时状态。
type EngineStatusSnapshot struct {
	Spec           EngineSpec `json:"spec"`
	Status         string     `json:"status"` // "builtin" | "ready" | "not_installed" | "installing" | "error"
	Source         string     `json:"source"` // "builtin" | "managed" | "system_path" | "custom_path" | ""
	BinaryPath     string     `json:"binaryPath"`
	VersionText    string     `json:"versionText"`
	DiskBytes      int64      `json:"diskBytes"`
	InstallJobID      string     `json:"installJobId,omitempty"`
	LastError         string     `json:"lastError,omitempty"`
	CustomPath        string     `json:"customPath,omitempty"`
	CustomPathMissing bool       `json:"customPathMissing,omitempty"`
	CanUninstall      bool       `json:"canUninstall"`
	CanInstallAuto    bool       `json:"canInstallAuto"`
}

// BuiltinCatalog 列出全部官方认证开源引擎清单（严禁私造内核，全部直连上游权威发布源）。
var BuiltinCatalog = []EngineSpec{
	// 1. 视觉 & 本地 AI 引擎
	{
		ID:           "upscayl-ncnn",
		Name:         "Upscayl / Real-ESRGAN",
		Category:     "vision",
		Tier:         "sidecar",
		License:      "MIT",
		Summary:      "离线 AI 图像 2×/4× 放大引擎，支持常见显卡硬件加速。",
		RepoURL:      "https://github.com/upscayl/upscayl-ncnn",
		ApproxSizeMB: 55,
		BinaryNames:  []string{"upscayl-bin.exe", "realesrgan-ncnn-vulkan.exe", "upscayl-bin"},
		HealthArgs:   []string{"-h"},
		GitHubRepo:   "upscayl/upscayl-ncnn",
		AssetPatterns: map[string]string{
			"windows/amd64": "windows.zip",
			"darwin/arm64":  "macos.zip",
			"linux/amd64":   "linux.zip",
		},
	},
	{
		ID:           "exiftool",
		Name:         "ExifTool",
		Category:     "vision",
		Tier:         "sidecar",
		License:      "Artistic / GPL",
		Summary:      "全格式图像元数据读写工具，可批量清理 GPS 定位、相机序列号与编辑记录。",
		RepoURL:      "https://exiftool.org",
		ApproxSizeMB: 10,
		BinaryNames:  []string{"exiftool.exe", "exiftool(-k).exe", "exiftool"},
		HealthArgs:   []string{"-ver"},
		DirectURLs: map[string]string{
			"windows/amd64": "https://sourceforge.net/projects/exiftool/files/exiftool-13.65_64.zip/download",
		},
	},
	// 3. PDF & Office 文档引擎
	{
		ID:           "pdfcpu-builtin",
		Name:         "pdfcpu (内置)",
		Category:     "doc",
		Tier:         "builtin",
		License:      "Apache-2.0",
		Summary:      "内置 PDF 核心，无需额外下载，支持合并拆分、加解密、水印盖章、拼版与图片提取。",
		RepoURL:      "https://github.com/pdfcpu/pdfcpu",
		ApproxSizeMB: 0,
	},
	{
		ID:           "paddleocr-json",
		Name:         "PaddleOCR-json",
		Category:     "doc",
		Tier:         "sidecar",
		License:      "Apache-2.0",
		Summary:      "离线中英日韩文字识别引擎，支持图片与扫描版 PDF 转纯文本、Markdown 或可搜索 PDF。",
		RepoURL:      "https://github.com/hiroi-sora/PaddleOCR-json",
		ApproxSizeMB: 38,
		BinaryNames:  []string{"PaddleOCR-json.exe"},
		HealthArgs:   []string{"--version"},
		GitHubRepo:   "hiroi-sora/PaddleOCR-json",
		AssetPatterns: map[string]string{
			"windows/amd64": "windows_x64.7z",
		},
	},
	{
		ID:           "pandoc",
		Name:         "Pandoc",
		Category:     "doc",
		Tier:         "sidecar",
		License:      "GPL-2.0",
		Summary:      "常见文档格式互转工具，支持 Markdown / DOCX / EPUB / HTML / LaTeX / RTF 双向转换。",
		RepoURL:      "https://github.com/jgm/pandoc",
		ApproxSizeMB: 42,
		BinaryNames:  []string{"pandoc.exe", "pandoc"},
		HealthArgs:   []string{"--version"},
		GitHubRepo:   "jgm/pandoc",
		AssetPatterns: map[string]string{
			"windows/amd64": "windows-x86_64.zip",
			"darwin/arm64":  "arm64-macOS.zip",
			"linux/amd64":   "linux-amd64.tar.gz",
		},
	},
	{
		ID:           "typst",
		Name:         "Typst",
		Category:     "doc",
		Tier:         "sidecar",
		License:      "Apache-2.0",
		Summary:      "轻量现代排版引擎，无需安装庞大的 LaTeX 即可编译输出 PDF 文档。",
		RepoURL:      "https://github.com/typst/typst",
		ApproxSizeMB: 18,
		BinaryNames:  []string{"typst.exe", "typst"},
		HealthArgs:   []string{"--version"},
		GitHubRepo:   "typst/typst",
		AssetPatterns: map[string]string{
			"windows/amd64": "x86_64-pc-windows-msvc.zip",
			"darwin/arm64":  "aarch64-apple-darwin.tar.xz",
			"linux/amd64":   "x86_64-unknown-linux-musl.tar.xz",
		},
	},
	{
		ID:           "libreoffice",
		Name:         "LibreOffice (本机探测)",
		Category:     "doc",
		Tier:         "system_probe",
		License:      "MPL-2.0",
		Summary:      "探测并复用本机已安装的 LibreOffice，将 Word / Excel / PPT 转为 PDF。",
		RepoURL:      "https://www.libreoffice.org",
		ApproxSizeMB: 0,
		BinaryNames:  []string{"soffice.exe", "soffice", "libreoffice"},
		HealthArgs:   []string{"--version"},
	},
	// 4. 音视频与离线转写引擎
	{
		ID:           "ffmpeg",
		Name:         "FFmpeg",
		Category:     "media",
		Tier:         "sidecar",
		License:      "LGPL / GPL",
		Summary:      "音视频剪辑、硬件加速转码、GIF 制作、响度均衡与字幕烧录工具。",
		RepoURL:      "https://github.com/BtbN/FFmpeg-Builds",
		ApproxSizeMB: 85,
		BinaryNames:  []string{"ffmpeg.exe", "ffmpeg"},
		HealthArgs:   []string{"-version"},
		GitHubRepo:   "BtbN/FFmpeg-Builds",
		AssetPatterns: map[string]string{
			"windows/amd64": "ffmpeg-master-latest-win64-gpl.zip",
			"linux/amd64":   "ffmpeg-master-latest-linux64-gpl.tar.xz",
		},
	},
	{
		ID:           "yt-dlp",
		Name:         "yt-dlp",
		Category:     "media",
		Tier:         "sidecar",
		License:      "Unlicense",
		Summary:      "支持常见视频与播客站点的本地下载工具，配合 FFmpeg 合流并内嵌字幕封面。",
		RepoURL:      "https://github.com/yt-dlp/yt-dlp",
		ApproxSizeMB: 16,
		BinaryNames:  []string{"yt-dlp.exe", "yt-dlp"},
		HealthArgs:   []string{"--version"},
		GitHubRepo:   "yt-dlp/yt-dlp",
		AssetPatterns: map[string]string{
			"windows/amd64": "yt-dlp.exe",
			"darwin/arm64":  "yt-dlp_macos",
			"linux/amd64":   "yt-dlp_linux",
		},
	},
	{
		ID:           "sherpa-onnx",
		Name:         "Sherpa-ONNX 语音转写",
		Category:     "media",
		Tier:         "sidecar",
		License:      "Apache-2.0",
		Summary:      "离线本地语音转文字与 SRT 字幕生成引擎，音频在本地处理不上传云端。",
		RepoURL:      "https://github.com/k2-fsa/sherpa-onnx",
		ApproxSizeMB: 160,
		BinaryNames:  []string{"sherpa-onnx-offline.exe", "sherpa-onnx-offline"},
		HealthArgs:   []string{"--help"},
		GitHubRepo:   "k2-fsa/sherpa-onnx",
		AssetPatterns: map[string]string{
			"windows/amd64": "win-x64-static-mt-release-no-tts.tar.bz2",
			"darwin/arm64":  "osx-arm64-static-no-tts.tar.bz2",
			"linux/amd64":   "linux-x64-static-no-tts.tar.bz2",
		},
	},
	// 5. 高权限系统、隐私安全与磁盘极客引擎
	{
		ID:           "age-builtin",
		Name:         "age (内置加密)",
		Category:     "system",
		Tier:         "builtin",
		License:      "BSD-3-Clause",
		Summary:      "内置现代文件加密工具，支持口令加密并生成离线解密页面。",
		RepoURL:      "https://github.com/FiloSottile/age",
		ApproxSizeMB: 0,
	},
	{
		ID:           "7zz",
		Name:         "7-Zip (7zz)",
		Category:     "system",
		Tier:         "sidecar",
		License:      "LGPL-2.1",
		Summary:      "支持 7z / zip / rar / tar.zst / iso 的压缩与解压工具，可预览包内目录与加密打包。",
		RepoURL:      "https://7-zip.org",
		ApproxSizeMB: 3,
		BinaryNames:  []string{"7zz.exe", "7z.exe", "7za.exe", "7zr.exe", "7zz", "7z"},
		HealthArgs:   []string{"i"},
		DirectURLs: map[string]string{
			"windows/amd64": "https://www.7-zip.org/a/7zr.exe",
		},
	},
	{
		ID:           "czkawka-cli",
		Name:         "Czkawka CLI",
		Category:     "system",
		Tier:         "sidecar",
		License:      "MIT",
		Summary:      "本地磁盘清理引擎，用于查找重复文件、相似图片、空目录与大文件。",
		RepoURL:      "https://github.com/qarmin/czkawka",
		ApproxSizeMB: 10,
		BinaryNames:  []string{"windows_czkawka_cli.exe", "czkawka_cli.exe", "czkawka_cli"},
		HealthArgs:   []string{"--version"},
		GitHubRepo:   "qarmin/czkawka",
		AssetPatterns: map[string]string{
			"windows/amd64": "windows_czkawka_cli.exe",
			"linux/amd64":   "linux_czkawka_cli_x86_64",
		},
	},
	{
		ID:           "ripgrep",
		Name:         "ripgrep (rg)",
		Category:     "system",
		Tier:         "sidecar",
		License:      "MIT",
		Summary:      "本地代码与文本文档全文正则搜索引擎。",
		RepoURL:      "https://github.com/BurntSushi/ripgrep",
		ApproxSizeMB: 5,
		BinaryNames:  []string{"rg.exe", "rg"},
		HealthArgs:   []string{"--version"},
		GitHubRepo:   "BurntSushi/ripgrep",
		AssetPatterns: map[string]string{
			"windows/amd64": "x86_64-pc-windows-msvc.zip",
			"darwin/arm64":  "aarch64-apple-darwin.tar.gz",
			"linux/amd64":   "x86_64-unknown-linux-musl.tar.gz",
		},
	},
}
