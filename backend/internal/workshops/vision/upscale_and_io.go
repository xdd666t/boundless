package vision

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/jobs"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

type UpscaleModelInfo struct {
	ID          string `json:"id"`
	DisplayName string `json:"displayName"`
	Category    string `json:"category"` // "photo" | "anime" | "sharp" | "fast" | "custom"
	NativeScale int    `json:"nativeScale"`
	Summary     string `json:"summary"`
	Source      string `json:"source"` // "builtin" | "custom"
}

type BatchUpscaleRequest struct {
	InputPaths      []string `json:"inputPaths"`
	OutputDir       string   `json:"outputDir,omitempty"`
	Scale           int      `json:"scale"`                     // 2 | 3 | 4
	DoubleUpscale   bool     `json:"doubleUpscale,omitempty"`   // 两遍超分 (如 4x -> 16x)
	ModelName       string   `json:"modelName"`                 // e.g. realesrgan-x4plus / upscayl-standard-4x
	CustomModelsDir string   `json:"customModelsDir,omitempty"` // 自定义 .param/.bin 目录
	TileSize        int      `json:"tileSize"`                  // 0 = auto, 128 / 256 / 512
	GPUID           string   `json:"gpuId,omitempty"`           // "" / "auto" / "0" / "0,1"
	TTAMode         bool     `json:"ttaMode,omitempty"`         // -x Test-Time Augmentation
	Compression     int      `json:"compression,omitempty"`     // -c 0..100 (JPG/WebP)
	OutputFormat    string   `json:"outputFormat"`              // "png" | "jpg" | "webp"
}

type SaveBlobRequest struct {
	DataBase64 string `json:"dataBase64"`
	FileName   string `json:"fileName"`
	OutputDir  string `json:"outputDir,omitempty"`
	SourcePath string `json:"sourcePath,omitempty"`
}

type SaveBlobResult struct {
	Path      string `json:"path"`
	FileName  string `json:"fileName"`
	SizeBytes int64  `json:"sizeBytes"`
}

var (
	upscalePctRe     = regexp.MustCompile(`(\d{1,3}(?:\.\d+)?)\s*%`)
	safeGPUIDRe      = regexp.MustCompile(`^(?:auto|\d+(?:,\d+)*)$`)
	knownModelLabels = map[string]UpscaleModelInfo{
		"upscayl-standard-4x":     {ID: "upscayl-standard-4x", DisplayName: "通用写真标准", Category: "photo", NativeScale: 4, Summary: "均衡细节与自然纹理，日常写真与风景首选", Source: "builtin"},
		"upscayl-lite-4x":         {ID: "upscayl-lite-4x", DisplayName: "轻量快速超分", Category: "fast", NativeScale: 4, Summary: "显存占用低、推理较快，适合批量图片", Source: "builtin"},
		"high-fidelity-4x":        {ID: "high-fidelity-4x", DisplayName: "高保真还原", Category: "photo", NativeScale: 4, Summary: "克制锐化不假面，忠实还原真实摄影质感", Source: "builtin"},
		"remacri-4x":              {ID: "remacri-4x", DisplayName: "Remacri 细腻质感", Category: "photo", NativeScale: 4, Summary: "人像发丝与织物纹理柔和自然，无涂抹感", Source: "builtin"},
		"remacri":                 {ID: "remacri", DisplayName: "Remacri 细腻质感", Category: "photo", NativeScale: 4, Summary: "人像发丝与织物纹理柔和自然，无涂抹感", Source: "builtin"},
		"ultramix-balanced-4x":    {ID: "ultramix-balanced-4x", DisplayName: "UltraMix 平衡增强", Category: "photo", NativeScale: 4, Summary: "兼顾锐度与降噪，压缩糊图修复利器", Source: "builtin"},
		"ultrasharp-4x":           {ID: "ultrasharp-4x", DisplayName: "UltraSharp 高清锐化", Category: "sharp", NativeScale: 4, Summary: "适合建筑、文字与界面细节增强", Source: "builtin"},
		"ultrasharp":              {ID: "ultrasharp", DisplayName: "UltraSharp 高清锐化", Category: "sharp", NativeScale: 4, Summary: "适合建筑、文字与界面细节增强", Source: "builtin"},
		"digital-art-4x":          {ID: "digital-art-4x", DisplayName: "数字插画动漫", Category: "anime", NativeScale: 4, Summary: "二次元线条利落干净，色块过渡无噪点", Source: "builtin"},
		"realesrgan-x4plus":       {ID: "realesrgan-x4plus", DisplayName: "Real-ESRGAN 通用", Category: "photo", NativeScale: 4, Summary: "经典全能超分模型，适配各类真实照片", Source: "builtin"},
		"realesrgan-x4plus-anime": {ID: "realesrgan-x4plus-anime", DisplayName: "Real-ESRGAN 动漫", Category: "anime", NativeScale: 4, Summary: "专为插画、漫画与赛璐璐动画优化", Source: "builtin"},
		"realesr-animevideov3":    {ID: "realesr-animevideov3", DisplayName: "动漫轻量快速 v3", Category: "fast", NativeScale: 4, Summary: "轻量快速推理，适合批量动漫截图", Source: "builtin"},
	}
)

func DefaultUpscaleModelInfos() []UpscaleModelInfo {
	order := []string{"realesrgan-x4plus", "realesrgan-x4plus-anime", "ultrasharp", "remacri", "realesr-animevideov3"}
	out := make([]UpscaleModelInfo, 0, len(order))
	for _, id := range order {
		out = append(out, knownModelLabels[id])
	}
	return out
}

func describeModelID(id, source string) UpscaleModelInfo {
	if meta, ok := knownModelLabels[strings.ToLower(id)]; ok {
		meta.ID = id
		meta.Source = source
		return meta
	}
	lower := strings.ToLower(id)
	cat := "custom"
	summary := "本地自定义 NCNN 超分模型"
	switch {
	case strings.Contains(lower, "anime") || strings.Contains(lower, "art"):
		cat = "anime"
		summary = "二次元插画与线条增强模型"
	case strings.Contains(lower, "sharp") || strings.Contains(lower, "detail"):
		cat = "sharp"
		summary = "高锐度纹理重建模型"
	case strings.Contains(lower, "lite") || strings.Contains(lower, "fast"):
		cat = "fast"
		summary = "轻量快速推理模型"
	case source == "builtin":
		cat = "photo"
		summary = "内置 Vulkan GPU 超分模型"
	}
	scale := 4
	if strings.Contains(lower, "2x") || strings.Contains(lower, "x2") {
		scale = 2
	} else if strings.Contains(lower, "3x") || strings.Contains(lower, "x3") {
		scale = 3
	}
	return UpscaleModelInfo{
		ID:          id,
		DisplayName: id,
		Category:    cat,
		NativeScale: scale,
		Summary:     summary,
		Source:      source,
	}
}

const (
	maxVisionImageBytes  int64 = 100 * 1024 * 1024
	maxVisionImageDim          = 16384
	maxVisionImagePixels int64 = 64_000_000
)

func readAndDecodeImageBounded(cleanPath string) (image.Image, string, os.FileInfo, error) {
	info, err := os.Stat(cleanPath)
	if err != nil || info.IsDir() {
		return nil, "", nil, fmt.Errorf("图片文件不存在: %s", cleanPath)
	}
	if info.Size() > maxVisionImageBytes {
		return nil, "", nil, fmt.Errorf("图片文件体积超出 100 MB 安全上限: %s", filepath.Base(cleanPath))
	}
	f, err := os.Open(cleanPath)
	if err != nil {
		return nil, "", nil, err
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, maxVisionImageBytes+1))
	if err != nil {
		return nil, "", nil, err
	}
	if int64(len(raw)) > maxVisionImageBytes {
		return nil, "", nil, fmt.Errorf("图片文件体积超出 100 MB 安全上限: %s", filepath.Base(cleanPath))
	}
	cfg, _, cfgErr := image.DecodeConfig(bytes.NewReader(raw))
	if cfgErr != nil {
		return nil, "", nil, fmt.Errorf("不支持或损坏的图片 (%s): %w", filepath.Base(cleanPath), cfgErr)
	}
	if cfg.Width <= 0 || cfg.Height <= 0 ||
		cfg.Width > maxVisionImageDim || cfg.Height > maxVisionImageDim ||
		int64(cfg.Width)*int64(cfg.Height) > maxVisionImagePixels {
		return nil, "", nil, fmt.Errorf("图片尺寸超出安全上限 (%d×%d，单边最大 16384px 且总像素不超过 6400 万)", cfg.Width, cfg.Height)
	}
	img, format, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, "", nil, fmt.Errorf("解码图片失败 (%s): %w", filepath.Base(cleanPath), err)
	}
	return img, format, info, nil
}

// DiscoverUpscaleModelInfos 扫描托管目录与可选自定义目录中成对存在的 .param/.bin 模型。
func DiscoverUpscaleModelInfos(binPath, customDir string) []UpscaleModelInfo {
	seen := make(map[string]UpscaleModelInfo)
	scanDir := func(dir, source string) {
		if strings.TrimSpace(dir) == "" {
			return
		}
		entries, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		for _, entry := range entries {
			if entry.IsDir() {
				continue
			}
			name := entry.Name()
			if !strings.HasSuffix(strings.ToLower(name), ".param") {
				continue
			}
			stem := strings.TrimSuffix(name, filepath.Ext(name))
			if _, ok := seen[stem]; ok {
				continue
			}
			if _, statErr := os.Stat(filepath.Join(dir, stem+".bin")); statErr == nil {
				seen[stem] = describeModelID(stem, source)
			}
		}
	}
	if strings.TrimSpace(customDir) != "" {
		scanDir(filepath.Clean(customDir), "custom")
	}
	if strings.TrimSpace(binPath) != "" {
		scanDir(filepath.Join(filepath.Dir(binPath), "models"), "builtin")
	}
	if len(seen) == 0 {
		return DefaultUpscaleModelInfos()
	}
	out := make([]UpscaleModelInfo, 0, len(seen))
	for _, info := range seen {
		out = append(out, info)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Source != out[j].Source {
			return out[i].Source == "custom"
		}
		return out[i].ID < out[j].ID
	})
	return out
}

func (r *Runtime) DiscoverModels(customDir string) []UpscaleModelInfo {
	binPath, _ := r.lookup("upscayl-ncnn")
	return DiscoverUpscaleModelInfos(binPath, customDir)
}

func buildUpscaleCLIArgs(inPath, outPath, modelsDir string, scale int, model, outFmt string, tileSize int, gpuID string, tta bool, compression int) []string {
	args := []string{"-i", inPath, "-o", outPath, "-s", strconv.Itoa(scale), "-n", model, "-f", outFmt}
	if tileSize >= 32 {
		args = append(args, "-t", strconv.Itoa(tileSize))
	}
	if cleanGPU := strings.TrimSpace(gpuID); cleanGPU != "" && cleanGPU != "auto" && safeGPUIDRe.MatchString(cleanGPU) {
		args = append(args, "-g", cleanGPU)
	}
	if tta {
		args = append(args, "-x")
	}
	if outFmt != "png" && compression > 0 && compression <= 100 {
		args = append(args, "-c", strconv.Itoa(compression))
	}
	if modelsDir != "" {
		args = append(args, "-m", modelsDir)
	}
	return args
}

// SubmitAIUpscaleBatch 批量调用 Vulkan GPU upscayl-ncnn 执行单遍或双重超分。
func (r *Runtime) SubmitAIUpscaleBatch(req BatchUpscaleRequest) (jobs.JobRecord, error) {
	binPath, ok := r.lookup("upscayl-ncnn")
	if !ok {
		return jobs.JobRecord{}, fmt.Errorf("尚未安装 Real-ESRGAN / Upscayl NCNN 引擎，请先就地拉取或绑定本地内核")
	}
	cleanInputs := make([]string, 0, len(req.InputPaths))
	for _, raw := range req.InputPaths {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		p := filepath.Clean(trimmed)
		if info, err := os.Stat(p); err != nil || info.IsDir() {
			return jobs.JobRecord{}, fmt.Errorf("输入图片不存在: %s", p)
		}
		cleanInputs = append(cleanInputs, p)
	}
	if len(cleanInputs) == 0 {
		return jobs.JobRecord{}, fmt.Errorf("请至少选择一张待超分图片")
	}

	scale := req.Scale
	if scale != 2 && scale != 3 && scale != 4 {
		scale = 4
	}
	effectiveScale := scale
	if req.DoubleUpscale {
		effectiveScale = scale * scale
	}
	model := strings.TrimSpace(req.ModelName)
	if model == "" {
		model = "realesrgan-x4plus"
	}
	outFmt := strings.ToLower(strings.TrimSpace(req.OutputFormat))
	if outFmt != "png" && outFmt != "jpg" && outFmt != "webp" {
		outFmt = "png"
	}
	outDir := strings.TrimSpace(req.OutputDir)
	if outDir != "" {
		if err := os.MkdirAll(outDir, 0o755); err != nil {
			return jobs.JobRecord{}, fmt.Errorf("创建输出目录失败: %w", err)
		}
	}

	modelsDir := ""
	if custom := strings.TrimSpace(req.CustomModelsDir); custom != "" {
		if info, err := os.Stat(filepath.Clean(custom)); err == nil && info.IsDir() {
			modelsDir = filepath.Clean(custom)
		}
	}
	if modelsDir == "" {
		defaultModels := filepath.Join(filepath.Dir(binPath), "models")
		if info, err := os.Stat(defaultModels); err == nil && info.IsDir() {
			modelsDir = defaultModels
		}
	}

	title := fmt.Sprintf("AI %d× 超分 · %s", effectiveScale, filepath.Base(cleanInputs[0]))
	if len(cleanInputs) > 1 {
		title = fmt.Sprintf("批量 AI %d× 超分 · %d 张", effectiveScale, len(cleanInputs))
	}

	jobRec := r.jobManager.Submit("vision.upscaleBatch", title, func(ctx context.Context, report jobs.Reporter) (string, error) {
		type upscaleManifestItem struct {
			InputPath  string `json:"inputPath"`
			OutputPath string `json:"outputPath"`
		}
		total := len(cleanInputs)
		outputs := make([]string, 0, total)
		manifestItems := make([]upscaleManifestItem, 0, total)
		wrapProgressErr := func(completed int, baseErr error) error {
			if total > 1 && completed > 0 {
				return fmt.Errorf("已完成前 %d/%d 张：%w", completed, total, baseErr)
			}
			return baseErr
		}
		processOne := func(idx int, inPath string) (string, error) {
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			targetDir := outDir
			if targetDir == "" {
				targetDir = filepath.Dir(inPath)
			}
			if mkErr := os.MkdirAll(targetDir, 0o755); mkErr != nil {
				return "", fmt.Errorf("创建输出目录失败: %w", mkErr)
			}
			base := strings.TrimSuffix(filepath.Base(inPath), filepath.Ext(inPath))
			outPath := persistence.DeduplicatePath(filepath.Join(targetDir, fmt.Sprintf("%s_upscale_%dx.%s", base, effectiveScale, outFmt)))

			// 同目录唯一临时文件保留原扩展名以便 upscayl-ncnn 识别输出格式，失败/取消时统一清除防残片。
			tmpOutFile, tmpOutErr := os.CreateTemp(targetDir, fmt.Sprintf(".mote-upscale-%d-*.%s", idx, outFmt))
			if tmpOutErr != nil {
				return "", fmt.Errorf("创建超分临时输出文件失败: %w", tmpOutErr)
			}
			tmpOutPath := tmpOutFile.Name()
			_ = tmpOutFile.Close()
			cleanupTmpOut := true
			defer func() {
				if cleanupTmpOut {
					_ = os.Remove(tmpOutPath)
				}
			}()

			itemSpan := 100.0 / float64(total)
			basePct := float64(idx) * itemSpan
			runPass := func(src, dst, fmtStr string, passStart, passSpan float64, label string) error {
				report(min(99, int(passStart)+2), fmt.Sprintf("%s (%d/%d) · %s", label, idx+1, total, filepath.Base(inPath)), model)
				args := buildUpscaleCLIArgs(src, dst, modelsDir, scale, model, fmtStr, req.TileSize, req.GPUID, req.TTAMode, req.Compression)
				out, err := process.RunOneShot(ctx, process.StartOptions{
					Name:       "upscayl-ncnn",
					Executable: binPath,
					Args:       args,
					WorkDir:    filepath.Dir(binPath),
					OnLine: func(line string) {
						if m := upscalePctRe.FindStringSubmatch(line); len(m) >= 2 {
							if p, parseErr := strconv.ParseFloat(m[1], 64); parseErr == nil {
								overall := min(99, int(passStart+(p/100.0)*passSpan))
								report(overall, fmt.Sprintf("%s (%d/%d)", label, idx+1, total), strings.TrimSpace(line))
							}
						}
					},
				})
				if err != nil {
					return fmt.Errorf("AI 超分失败 (%s): %w (%s)", filepath.Base(inPath), err, strings.TrimSpace(out))
				}
				return nil
			}

			if req.DoubleUpscale {
				tmpFile, tmpErr := os.CreateTemp("", fmt.Sprintf("mote_upscale_p1_%d_*.png", idx))
				if tmpErr != nil {
					return "", fmt.Errorf("创建双重超分临时文件失败: %w", tmpErr)
				}
				tmpPass1 := tmpFile.Name()
				_ = tmpFile.Close()
				defer func() { _ = os.Remove(tmpPass1) }()
				if pass1Err := runPass(inPath, tmpPass1, "png", basePct, itemSpan*0.5, "双重超分 1/2 遍"); pass1Err != nil {
					return "", pass1Err
				}
				if pass2Err := runPass(tmpPass1, tmpOutPath, outFmt, basePct+itemSpan*0.5, itemSpan*0.5, "双重超分 2/2 遍"); pass2Err != nil {
					return "", pass2Err
				}
			} else {
				if err := runPass(inPath, tmpOutPath, outFmt, basePct, itemSpan, "GPU 逐块渲染"); err != nil {
					return "", err
				}
			}
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			info, statErr := os.Stat(tmpOutPath)
			if statErr != nil || info.Size() == 0 {
				return "", fmt.Errorf("AI 超分未产出有效图像 (%s)", filepath.Base(inPath))
			}
			finalPath := persistence.DeduplicatePath(outPath)
			if persistence.IsSameFilePath(inPath, finalPath) {
				return "", fmt.Errorf("输出路径不能与原图相同，避免覆盖原文件")
			}
			if mvErr := persistence.RenameFileAtomic(tmpOutPath, finalPath); mvErr != nil {
				return "", fmt.Errorf("原子落盘超分结果失败: %w", mvErr)
			}
			cleanupTmpOut = false
			return finalPath, nil
		}

		for idx, inPath := range cleanInputs {
			finalPath, err := processOne(idx, inPath)
			if err != nil {
				return "", wrapProgressErr(idx, err)
			}
			itemSpan := 100.0 / float64(total)
			basePct := float64(idx) * itemSpan
			outputs = append(outputs, finalPath)
			manifestItems = append(manifestItems, upscaleManifestItem{InputPath: inPath, OutputPath: finalPath})
			manifest, _ := json.Marshal(map[string]any{"outputs": outputs, "items": manifestItems, "completed": idx + 1, "total": total})
			report(min(99, int(basePct+itemSpan)), fmt.Sprintf("已完成 %d/%d", idx+1, total), string(manifest))
		}
		if len(outputs) == 1 {
			return outputs[0], nil
		}
		manifest, _ := json.Marshal(map[string]any{"outputs": outputs, "items": manifestItems})
		report(100, fmt.Sprintf("全部 %d 张超分完成", len(outputs)), string(manifest))
		return outputs[0], nil
	})
	return jobRec, nil
}

// SaveBlob 将前端产物（Base64）原子落盘，兼容既有 RPC 调用方。
func (r *Runtime) SaveBlob(req SaveBlobRequest) (SaveBlobResult, error) {
	raw := strings.TrimSpace(req.DataBase64)
	if raw == "" {
		return SaveBlobResult{}, fmt.Errorf("写入内容为空")
	}
	if comma := strings.Index(raw, ","); comma >= 0 && strings.HasPrefix(raw[:comma], "data:") {
		raw = raw[comma+1:]
	}
	data, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		return SaveBlobResult{}, fmt.Errorf("Base64 解码失败: %w", err)
	}
	return r.SaveBinaryFile(data, req.FileName, req.OutputDir, req.SourcePath)
}

// SaveBinaryFile 将原始二进制字节原子写入目标目录（避免 Base64 膨胀）。
func (r *Runtime) SaveBinaryFile(data []byte, fileName, outputDir, sourcePath string) (SaveBlobResult, error) {
	if len(data) == 0 {
		return SaveBlobResult{}, fmt.Errorf("写入内容为空")
	}
	if len(data) > 200*1024*1024 {
		return SaveBlobResult{}, fmt.Errorf("单文件大小超过 200 MB 上限")
	}
	safeName := sanitizeFileName(fileName)
	targetDir := strings.TrimSpace(outputDir)
	if targetDir == "" && strings.TrimSpace(sourcePath) != "" {
		srcDir := filepath.Dir(filepath.Clean(strings.TrimSpace(sourcePath)))
		if info, statErr := os.Stat(srcDir); statErr == nil && info.IsDir() {
			targetDir = srcDir
		}
	}
	if targetDir == "" {
		targetDir = filepath.Join(os.TempDir(), "boundless-vision-exports")
	}
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return SaveBlobResult{}, fmt.Errorf("创建导出目录失败: %w", err)
	}
	outPath := deduplicatePath(filepath.Join(targetDir, safeName))
	if err := persistence.AtomicWriteFile(outPath, data, 0o644); err != nil {
		return SaveBlobResult{}, err
	}
	return SaveBlobResult{
		Path:      outPath,
		FileName:  filepath.Base(outPath),
		SizeBytes: int64(len(data)),
	}, nil
}

// WriteExactPath 原子写入用户通过原生保存对话框显式选定的绝对目标路径。
func (r *Runtime) WriteExactPath(destPath string, data []byte) (SaveBlobResult, error) {
	clean := filepath.Clean(strings.TrimSpace(destPath))
	if clean == "" || clean == "." {
		return SaveBlobResult{}, fmt.Errorf("目标保存路径不能为空")
	}
	if !filepath.IsAbs(clean) {
		return SaveBlobResult{}, fmt.Errorf("目标保存路径必须为有效绝对路径")
	}
	if info, err := os.Stat(clean); err == nil && info.IsDir() {
		return SaveBlobResult{}, fmt.Errorf("目标保存路径不能为目录: %s", clean)
	}
	if len(data) == 0 {
		return SaveBlobResult{}, fmt.Errorf("写入内容为空")
	}
	if len(data) > 200*1024*1024 {
		return SaveBlobResult{}, fmt.Errorf("单文件大小超过 200 MB 上限")
	}
	if err := os.MkdirAll(filepath.Dir(clean), 0o755); err != nil {
		return SaveBlobResult{}, err
	}
	if err := persistence.AtomicWriteFile(clean, data, 0o644); err != nil {
		return SaveBlobResult{}, err
	}
	return SaveBlobResult{
		Path:      clean,
		FileName:  filepath.Base(clean),
		SizeBytes: int64(len(data)),
	}, nil
}

func sanitizeFileName(name string) string {
	base := filepath.Base(strings.TrimSpace(name))
	base = strings.NewReplacer(":", "_", "*", "_", "?", "_", "\"", "_", "<", "_", ">", "_", "|", "_").Replace(base)
	if base == "" || base == "." || base == ".." {
		return "boundless_export.png"
	}
	return base
}

func deduplicatePath(candidate string) string {
	if _, err := os.Stat(candidate); os.IsNotExist(err) {
		return candidate
	}
	ext := filepath.Ext(candidate)
	stem := strings.TrimSuffix(candidate, ext)
	for i := 1; i <= 999; i++ {
		next := fmt.Sprintf("%s_%d%s", stem, i, ext)
		if _, err := os.Stat(next); os.IsNotExist(err) {
			return next
		}
	}
	return fmt.Sprintf("%s_%d%s", stem, time.Now().UnixNano(), ext)
}
