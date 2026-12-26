package doc

import (
	"context"
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"unicode"

	"github.com/pdfcpu/pdfcpu/pkg/api"
	pdfcpufont "github.com/pdfcpu/pdfcpu/pkg/font"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"

	"github.com/xdd666t/boundless/backend/internal/core/logging"
)

type EngineAvailability struct {
	PDFCPUBuiltin    bool `json:"pdfcpuBuiltin"`
	PaddleOCRReady   bool `json:"paddleOcrReady"`
	PandocReady      bool `json:"pandocReady"`
	TypstReady       bool `json:"typstReady"`
	LibreOfficeReady bool `json:"libreOfficeReady"`
}

type PDFInspectResult struct {
	Path      string `json:"path"`
	FileName  string `json:"fileName"`
	SizeBytes int64  `json:"sizeBytes"`
	PageCount int    `json:"pageCount"`
	Encrypted bool   `json:"encrypted"`
}

type PDFActionResult struct {
	OutputPath  string `json:"outputPath"`
	BeforeBytes int64  `json:"beforeBytes"`
	AfterBytes  int64  `json:"afterBytes"`
	SavedPct    int    `json:"savedPct"`
	PageCount   int    `json:"pageCount"`
	Detail      string `json:"detail"`
}

type Runtime struct {
	resolveBinary func(engineID string) (string, bool)
	logger        *logging.Logger
}

func NewRuntime(
	resolveBinary func(engineID string) (string, bool),
	logger *logging.Logger,
) *Runtime {
	return &Runtime{
		resolveBinary: resolveBinary,
		logger:        logger,
	}
}

func (r *Runtime) lookup(id string) (string, bool) {
	if r.resolveBinary == nil {
		return "", false
	}
	return r.resolveBinary(id)
}

func (r *Runtime) Availability() EngineAvailability {
	_, ocrOK := r.lookup("paddleocr-json")
	_, pandocOK := r.lookup("pandoc")
	_, typstOK := r.lookup("typst")
	_, loOK := r.lookup("libreoffice")
	return EngineAvailability{
		PDFCPUBuiltin:    true,
		PaddleOCRReady:   ocrOK,
		PandocReady:      pandocOK,
		TypstReady:       typstOK,
		LibreOfficeReady: loOK,
	}
}

func (r *Runtime) InspectPDF(ctx context.Context, pdfPath string) (PDFInspectResult, error) {
	clean := filepath.Clean(strings.TrimSpace(pdfPath))
	info, err := os.Stat(clean)
	if err != nil || info.IsDir() {
		return PDFInspectResult{}, fmt.Errorf("PDF 文件不存在: %s", clean)
	}
	pages, countErr := api.PageCountFile(ctx, clean)
	encrypted := false
	if countErr != nil {
		low := strings.ToLower(countErr.Error())
		if strings.Contains(low, "encrypt") || strings.Contains(low, "password") {
			encrypted = true
		} else {
			return PDFInspectResult{}, fmt.Errorf("读取 PDF 失败: %w", countErr)
		}
	}
	return PDFInspectResult{
		Path:      clean,
		FileName:  filepath.Base(clean),
		SizeBytes: info.Size(),
		PageCount: pages,
		Encrypted: encrypted,
	}, nil
}

func (r *Runtime) MergePDFs(ctx context.Context, inputPaths []string, outputPath string) (PDFActionResult, error) {
	if len(inputPaths) < 2 {
		return PDFActionResult{}, fmt.Errorf("合并 PDF 至少需要 2 个文件")
	}
	cleaned := make([]string, 0, len(inputPaths))
	var beforeTotal int64
	for _, p := range inputPaths {
		cp := filepath.Clean(strings.TrimSpace(p))
		info, err := os.Stat(cp)
		if err != nil {
			return PDFActionResult{}, fmt.Errorf("找不到待合并文件: %s", cp)
		}
		beforeTotal += info.Size()
		cleaned = append(cleaned, cp)
	}
	out := strings.TrimSpace(outputPath)
	if out == "" {
		out = filepath.Join(filepath.Dir(cleaned[0]), "merged_boundless.pdf")
	}
	for _, p := range cleaned {
		if isSameFilePath(p, out) {
			return PDFActionResult{}, fmt.Errorf("输出路径不能与输入 PDF 相同: %s", out)
		}
	}
	out = deduplicateDocPath(out)
	if err := os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
		return PDFActionResult{}, err
	}
	if err := api.MergeCreateFile(ctx, cleaned, out, false, model.NewDefaultConfiguration()); err != nil {
		return PDFActionResult{}, fmt.Errorf("合并 PDF 失败: %w", err)
	}
	return buildPDFResult(ctx, out, beforeTotal, fmt.Sprintf("已合并 %d 份 PDF", len(cleaned))), nil
}

func (r *Runtime) SplitPDF(ctx context.Context, inputPath, outDir string, span int) (PDFActionResult, error) {
	clean := filepath.Clean(strings.TrimSpace(inputPath))
	info, err := os.Stat(clean)
	if err != nil {
		return PDFActionResult{}, fmt.Errorf("源 PDF 不存在: %s", clean)
	}
	if span <= 0 {
		span = 1
	}
	dest := strings.TrimSpace(outDir)
	if dest == "" {
		dest = filepath.Join(filepath.Dir(clean), strings.TrimSuffix(filepath.Base(clean), filepath.Ext(clean))+"_split")
	}
	if err = os.MkdirAll(dest, 0o755); err != nil {
		return PDFActionResult{}, err
	}
	if err = api.SplitFile(ctx, clean, dest, span, model.NewDefaultConfiguration()); err != nil {
		return PDFActionResult{}, fmt.Errorf("拆分 PDF 失败: %w", err)
	}
	return PDFActionResult{
		OutputPath:  dest,
		BeforeBytes: info.Size(),
		Detail:      fmt.Sprintf("已按每 %d 页拆分至目录", span),
	}, nil
}

func (r *Runtime) ExtractPages(ctx context.Context, inputPath, outputPath, pageRanges string) (PDFActionResult, error) {
	clean := filepath.Clean(strings.TrimSpace(inputPath))
	info, err := os.Stat(clean)
	if err != nil {
		return PDFActionResult{}, fmt.Errorf("源 PDF 不存在: %s", clean)
	}
	pages := parsePageSelection(pageRanges)
	if len(pages) == 0 {
		return PDFActionResult{}, fmt.Errorf("请输入页码范围，例如 1-3,5")
	}
	out := strings.TrimSpace(outputPath)
	if out == "" {
		out = strings.TrimSuffix(clean, filepath.Ext(clean)) + "_extract.pdf"
	}
	if isSameFilePath(clean, out) {
		return PDFActionResult{}, fmt.Errorf("输出路径不能与源 PDF 相同: %s", out)
	}
	out = deduplicateDocPath(out)
	if err = os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
		return PDFActionResult{}, err
	}
	if err = api.CollectFile(ctx, clean, out, pages, model.NewDefaultConfiguration()); err != nil {
		return PDFActionResult{}, fmt.Errorf("抽取指定页失败: %w", err)
	}
	return buildPDFResult(ctx, out, info.Size(), "已抽取页码: "+pageRanges), nil
}

func (r *Runtime) RotatePDF(ctx context.Context, inputPath, outputPath string, rotation int, pageRanges string) (PDFActionResult, error) {
	clean := filepath.Clean(strings.TrimSpace(inputPath))
	info, err := os.Stat(clean)
	if err != nil {
		return PDFActionResult{}, fmt.Errorf("源 PDF 不存在: %s", clean)
	}
	if rotation != 90 && rotation != 180 && rotation != 270 {
		rotation = 90
	}
	out := strings.TrimSpace(outputPath)
	if out == "" {
		out = strings.TrimSuffix(clean, filepath.Ext(clean)) + fmt.Sprintf("_rot%d.pdf", rotation)
	}
	if isSameFilePath(clean, out) {
		return PDFActionResult{}, fmt.Errorf("输出路径不能与源 PDF 相同: %s", out)
	}
	out = deduplicateDocPath(out)
	if err = os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
		return PDFActionResult{}, err
	}
	if err = api.RotateFile(ctx, clean, out, rotation, parsePageSelection(pageRanges), model.NewDefaultConfiguration()); err != nil {
		return PDFActionResult{}, fmt.Errorf("旋转 PDF 失败: %w", err)
	}
	return buildPDFResult(ctx, out, info.Size(), fmt.Sprintf("顺时针旋转 %d°", rotation)), nil
}

var (
	cjkFontMu   sync.Mutex
	cjkFontName string
)

func ensureCJKFontInstalled(ctx context.Context) string {
	cjkFontMu.Lock()
	defer cjkFontMu.Unlock()
	if cjkFontName != "" {
		return cjkFontName
	}
	_ = pdfcpufont.LoadUserFonts(ctx)
	if existing := pickCJKFontName(ctx); existing != "" {
		cjkFontName = existing
		return cjkFontName
	}
	var candidates []string
	if runtime.GOOS == "windows" {
		winDir := os.Getenv("SystemRoot")
		if winDir == "" {
			winDir = `C:\Windows`
		}
		fontsDir := filepath.Join(winDir, "Fonts")
		candidates = []string{
			filepath.Join(fontsDir, "simhei.ttf"),
			filepath.Join(fontsDir, "simkai.ttf"),
			filepath.Join(fontsDir, "simfang.ttf"),
			filepath.Join(fontsDir, "msyh.ttc"),
			filepath.Join(fontsDir, "simsun.ttc"),
		}
	} else {
		candidates = []string{
			"/System/Library/Fonts/STHeiti Light.ttc",
			"/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
			"/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
		}
	}
	for _, p := range candidates {
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			if err := api.InstallFonts(ctx, []string{p}); err == nil {
				_ = pdfcpufont.LoadUserFonts(ctx)
				if name := pickCJKFontName(ctx); name != "" {
					cjkFontName = name
					return cjkFontName
				}
			}
		}
	}
	return ""
}

func pickCJKFontName(ctx context.Context) string {
	names, err := pdfcpufont.UserFontNames(ctx)
	if err != nil || len(names) == 0 {
		return ""
	}
	for _, n := range names {
		low := strings.ToLower(n)
		if strings.Contains(low, "simhei") || strings.Contains(low, "yahei") || strings.Contains(low, "msyh") ||
			strings.Contains(low, "simsun") || strings.Contains(low, "simkai") || strings.Contains(low, "noto") ||
			strings.Contains(low, "heiti") || strings.Contains(low, "cjk") {
			return n
		}
	}
	return names[0]
}

func containsNonASCII(s string) bool {
	for _, r := range s {
		if r > unicode.MaxASCII {
			return true
		}
	}
	return false
}

func (r *Runtime) WatermarkPDF(ctx context.Context, inputPath, outputPath, text string, opacity float64) (PDFActionResult, error) {
	clean := filepath.Clean(strings.TrimSpace(inputPath))
	info, err := os.Stat(clean)
	if err != nil {
		return PDFActionResult{}, fmt.Errorf("源 PDF 不存在: %s", clean)
	}
	trimmedText := strings.TrimSpace(text)
	if trimmedText == "" {
		return PDFActionResult{}, fmt.Errorf("水印文字不能为空")
	}
	if opacity <= 0 || opacity > 1 {
		opacity = 0.25
	}
	out := strings.TrimSpace(outputPath)
	if out == "" {
		out = strings.TrimSuffix(clean, filepath.Ext(clean)) + "_watermark.pdf"
	}
	if isSameFilePath(clean, out) {
		return PDFActionResult{}, fmt.Errorf("输出路径不能与源 PDF 相同: %s", out)
	}
	out = deduplicateDocPath(out)
	if err = os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
		return PDFActionResult{}, err
	}
	fontName := "Helvetica"
	if containsNonASCII(trimmedText) {
		if installed := ensureCJKFontInstalled(ctx); installed != "" {
			fontName = installed
		} else {
			return PDFActionResult{}, fmt.Errorf("本机未找到中文字体，请使用可视化画布水印模式（自动矢量合成任意中文与印章）")
		}
	}
	desc := fmt.Sprintf("font:%s, points:42, scale:1.0 rel, rot:45, op:%.2f, fillc:#64748B", fontName, opacity)
	if err = api.AddTextWatermarksFile(ctx, clean, out, nil, true, trimmedText, desc, model.NewDefaultConfiguration()); err != nil {
		return PDFActionResult{}, fmt.Errorf("添加文字水印失败: %w", err)
	}
	return buildPDFResult(ctx, out, info.Size(), "已写入文字水印"), nil
}

// WatermarkPDFWithImage 使用前端渲染的透明高清 PNG（完美支持中文/Emoji/手写签名/印章/骑缝章）叠印至 PDF。
func (r *Runtime) WatermarkPDFWithImage(ctx context.Context, inputPath, outputPath, pngBase64 string, opacity, scale float64, rotation int, pageRanges string) (PDFActionResult, error) {
	clean := filepath.Clean(strings.TrimSpace(inputPath))
	info, err := os.Stat(clean)
	if err != nil {
		return PDFActionResult{}, fmt.Errorf("源 PDF 不存在: %s", clean)
	}
	trimmed := strings.TrimSpace(pngBase64)
	if idx := strings.Index(trimmed, ","); idx >= 0 {
		trimmed = trimmed[idx+1:]
	}
	pngBytes, err := base64.StdEncoding.DecodeString(trimmed)
	if err != nil || len(pngBytes) == 0 {
		return PDFActionResult{}, fmt.Errorf("水印图像数据无效")
	}
	if opacity <= 0 || opacity > 1 {
		opacity = 1.0
	}
	if scale <= 0 || scale > 2 {
		scale = 1.0
	}
	tmpImg, err := os.CreateTemp("", "mote-wm-*.png")
	if err != nil {
		return PDFActionResult{}, err
	}
	tmpImgPath := tmpImg.Name()
	_, wErr := tmpImg.Write(pngBytes)
	cErr := tmpImg.Close()
	defer func() { _ = os.Remove(tmpImgPath) }()
	if wErr != nil || cErr != nil {
		return PDFActionResult{}, fmt.Errorf("写入临时水印图片失败")
	}

	out := strings.TrimSpace(outputPath)
	if out == "" {
		out = strings.TrimSuffix(clean, filepath.Ext(clean)) + "_stamped.pdf"
	}
	if isSameFilePath(clean, out) {
		return PDFActionResult{}, fmt.Errorf("输出路径不能与源 PDF 相同: %s", out)
	}
	out = deduplicateDocPath(out)
	if err = os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
		return PDFActionResult{}, err
	}
	desc := fmt.Sprintf("scale:%.2f rel, rot:%d, op:%.2f", scale, rotation, opacity)
	if err = api.AddImageWatermarksFile(ctx, clean, out, parsePageSelection(pageRanges), true, tmpImgPath, desc, model.NewDefaultConfiguration()); err != nil {
		return PDFActionResult{}, fmt.Errorf("叠印图像水印/签章失败: %w", err)
	}
	return buildPDFResult(ctx, out, info.Size(), "已完成矢量水印/签章叠印"), nil
}

func (r *Runtime) EncryptPDF(ctx context.Context, inputPath, outputPath, userPW, ownerPW string) (PDFActionResult, error) {
	clean := filepath.Clean(strings.TrimSpace(inputPath))
	info, err := os.Stat(clean)
	if err != nil {
		return PDFActionResult{}, fmt.Errorf("源 PDF 不存在: %s", clean)
	}
	if strings.TrimSpace(userPW) == "" {
		return PDFActionResult{}, fmt.Errorf("打开密码不能为空")
	}
	if strings.TrimSpace(ownerPW) == "" {
		ownerPW = userPW
	}
	out := strings.TrimSpace(outputPath)
	if out == "" {
		out = strings.TrimSuffix(clean, filepath.Ext(clean)) + "_encrypted.pdf"
	}
	if isSameFilePath(clean, out) {
		return PDFActionResult{}, fmt.Errorf("输出路径不能与源 PDF 相同: %s", out)
	}
	out = deduplicateDocPath(out)
	if err = os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
		return PDFActionResult{}, err
	}
	conf := model.NewAESConfiguration(userPW, ownerPW, 256)
	if err = api.EncryptFile(ctx, clean, out, conf); err != nil {
		return PDFActionResult{}, fmt.Errorf("AES-256 加密 PDF 失败: %w", err)
	}
	return buildPDFResult(ctx, out, info.Size(), "已完成 AES-256 加密保护"), nil
}

func (r *Runtime) DecryptPDF(ctx context.Context, inputPath, outputPath, password string) (PDFActionResult, error) {
	clean := filepath.Clean(strings.TrimSpace(inputPath))
	info, err := os.Stat(clean)
	if err != nil {
		return PDFActionResult{}, fmt.Errorf("源 PDF 不存在: %s", clean)
	}
	out := strings.TrimSpace(outputPath)
	if out == "" {
		out = strings.TrimSuffix(clean, filepath.Ext(clean)) + "_decrypted.pdf"
	}
	if isSameFilePath(clean, out) {
		return PDFActionResult{}, fmt.Errorf("输出路径不能与源 PDF 相同: %s", out)
	}
	out = deduplicateDocPath(out)
	if err = os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
		return PDFActionResult{}, err
	}
	conf := model.NewAESConfiguration(password, password, 256)
	if err = api.DecryptFile(ctx, clean, out, conf); err != nil {
		return PDFActionResult{}, fmt.Errorf("解密 PDF 失败（请核对密码）: %w", err)
	}
	return buildPDFResult(ctx, out, info.Size(), "已无损解除 PDF 加密"), nil
}

func (r *Runtime) OptimizePDF(ctx context.Context, inputPath, outputPath string) (PDFActionResult, error) {
	clean := filepath.Clean(strings.TrimSpace(inputPath))
	info, err := os.Stat(clean)
	if err != nil {
		return PDFActionResult{}, fmt.Errorf("源 PDF 不存在: %s", clean)
	}
	out := strings.TrimSpace(outputPath)
	if out == "" {
		out = strings.TrimSuffix(clean, filepath.Ext(clean)) + "_optimized.pdf"
	}
	if isSameFilePath(clean, out) {
		return PDFActionResult{}, fmt.Errorf("输出路径不能与源 PDF 相同: %s", out)
	}
	out = deduplicateDocPath(out)
	if err = os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
		return PDFActionResult{}, err
	}
	if err = api.OptimizeFile(ctx, clean, out, model.NewDefaultConfiguration(), nil); err != nil {
		return PDFActionResult{}, fmt.Errorf("优化压缩 PDF 失败: %w", err)
	}
	return buildPDFResult(ctx, out, info.Size(), "pdfcpu 结构瘦身优化完成"), nil
}

func (r *Runtime) ImagesToPDF(ctx context.Context, imagePaths []string, outputPath string) (PDFActionResult, error) {
	if len(imagePaths) == 0 {
		return PDFActionResult{}, fmt.Errorf("请至少选择一张图片")
	}
	cleaned := make([]string, 0, len(imagePaths))
	var totalBytes int64
	for _, p := range imagePaths {
		cp := filepath.Clean(strings.TrimSpace(p))
		info, err := os.Stat(cp)
		if err != nil {
			return PDFActionResult{}, fmt.Errorf("找不到图片: %s", cp)
		}
		totalBytes += info.Size()
		cleaned = append(cleaned, cp)
	}
	out := strings.TrimSpace(outputPath)
	if out == "" {
		out = filepath.Join(filepath.Dir(cleaned[0]), "images_boundless.pdf")
	}
	for _, p := range cleaned {
		if isSameFilePath(p, out) {
			return PDFActionResult{}, fmt.Errorf("输出路径不能与输入图片相同: %s", out)
		}
	}
	out = deduplicateDocPath(out)
	if err := os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
		return PDFActionResult{}, err
	}
	if err := api.ImportImagesFile(ctx, cleaned, out, nil, model.NewDefaultConfiguration()); err != nil {
		return PDFActionResult{}, fmt.Errorf("图片合成 PDF 失败: %w", err)
	}
	return buildPDFResult(ctx, out, totalBytes, fmt.Sprintf("已将 %d 张图片合成 PDF", len(cleaned))), nil
}

func (r *Runtime) ExtractPDFImages(ctx context.Context, inputPath, outDir string) (PDFActionResult, error) {
	clean := filepath.Clean(strings.TrimSpace(inputPath))
	info, err := os.Stat(clean)
	if err != nil {
		return PDFActionResult{}, fmt.Errorf("源 PDF 不存在: %s", clean)
	}
	dest := strings.TrimSpace(outDir)
	if dest == "" {
		dest = filepath.Join(filepath.Dir(clean), strings.TrimSuffix(filepath.Base(clean), filepath.Ext(clean))+"_images")
	}
	if err = os.MkdirAll(dest, 0o755); err != nil {
		return PDFActionResult{}, err
	}
	if err = api.ExtractImagesFile(ctx, clean, dest, nil, model.NewDefaultConfiguration()); err != nil {
		return PDFActionResult{}, fmt.Errorf("提取 PDF 内嵌图片失败: %w", err)
	}
	return PDFActionResult{
		OutputPath:  dest,
		BeforeBytes: info.Size(),
		Detail:      "已批量无损导出 PDF 内嵌图片",
	}, nil
}

func parsePageSelection(raw string) []string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	parts := strings.Split(trimmed, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if t := strings.TrimSpace(p); t != "" {
			out = append(out, t)
		}
	}
	return out
}

func buildPDFResult(ctx context.Context, outPath string, beforeBytes int64, detail string) PDFActionResult {
	var after int64
	if info, err := os.Stat(outPath); err == nil {
		after = info.Size()
	}
	pages, _ := api.PageCountFile(ctx, outPath)
	savedPct := 0
	if beforeBytes > 0 && after > 0 {
		savedPct = int(float64(beforeBytes-after) / float64(beforeBytes) * 100.0)
	}
	return PDFActionResult{
		OutputPath:  outPath,
		BeforeBytes: beforeBytes,
		AfterBytes:  after,
		SavedPct:    savedPct,
		PageCount:   pages,
		Detail:      detail,
	}
}
