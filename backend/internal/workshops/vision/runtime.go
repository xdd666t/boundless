package vision

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/gif"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "golang.org/x/image/bmp"
	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/tiff"
	_ "golang.org/x/image/webp"

	"github.com/xdd666t/boundless/backend/internal/core/jobs"
	"github.com/xdd666t/boundless/backend/internal/core/logging"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

type ImageInspectResult struct {
	Path          string            `json:"path"`
	FileName      string            `json:"fileName"`
	Format        string            `json:"format"`
	Width         int               `json:"width"`
	Height        int               `json:"height"`
	SizeBytes     int64             `json:"sizeBytes"`
	PreviewData   string            `json:"previewData"`
	ExifEngine    string            `json:"exifEngine"`
	MetadataTags  map[string]string `json:"metadataTags"`
}

type BatchProcessRequest struct {
	InputPaths    []string `json:"inputPaths"`
	OutputDir     string   `json:"outputDir"`
	TargetFormat  string   `json:"targetFormat"`  // "keep" | "jpeg" | "png" | "gif"
	Quality       int      `json:"quality"`       // 10..100 (JPEG)
	MaxWidth      int      `json:"maxWidth"`      // 0 = 不缩放
	MaxHeight     int      `json:"maxHeight"`     // 0 = 不缩放
	StripMetadata bool     `json:"stripMetadata"` // 剥离 EXIF / GPS / 拍摄设备信息
	Suffix        string   `json:"suffix"`        // 默认 "_boundless"
}

type ProcessedImageItem struct {
	InputPath   string `json:"inputPath"`
	OutputPath  string `json:"outputPath"`
	BeforeBytes int64  `json:"beforeBytes"`
	AfterBytes  int64  `json:"afterBytes"`
	SavedPct    int    `json:"savedPct"`
	Width       int    `json:"width"`
	Height      int    `json:"height"`
	PreviewData string `json:"previewData,omitempty"`
	Error       string `json:"error,omitempty"`
}

type BatchProcessResponse struct {
	Items      []ProcessedImageItem `json:"items"`
	TotalSaved int64                `json:"totalSaved"`
	Succeeded  int                  `json:"succeeded"`
	Failed     int                  `json:"failed"`
}

type AIUpscaleRequest struct {
	InputPath  string `json:"inputPath"`
	OutputPath string `json:"outputPath"`
	Scale      int    `json:"scale"` // 2 | 4
	ModelName  string `json:"modelName"`
}

type EngineAvailability struct {
	UpscaylReady     bool               `json:"upscaylReady"`
	UpscaylPath      string             `json:"upscaylPath"`
	UpscaylModelsDir string             `json:"upscaylModelsDir,omitempty"`
	UpscaylModels    []string           `json:"upscaylModels"`
	UpscaylModelInfo []UpscaleModelInfo `json:"upscaylModelInfo"`
	ExifToolReady    bool               `json:"exifToolReady"`
	ExifToolPath     string             `json:"exifToolPath"`
}

const visionKVNamespace = "vision"
const maxVisionKVPayloadBytes = 512 * 1024

type Runtime struct {
	store         *persistence.Store
	resolveBinary func(engineID string) (string, bool)
	jobManager    *jobs.Manager
	logger        *logging.Logger
	online        *OnlineSearchService
}

func NewRuntime(
	resolveBinary func(engineID string) (string, bool),
	jobManager *jobs.Manager,
	logger *logging.Logger,
) *Runtime {
	return &Runtime{
		resolveBinary: resolveBinary,
		jobManager:    jobManager,
		logger:        logger,
		online:        NewOnlineSearchService(),
	}
}

func (r *Runtime) SetStore(store *persistence.Store) {
	r.store = store
}

func (r *Runtime) Online() *OnlineSearchService {
	if r.online == nil {
		r.online = NewOnlineSearchService()
	}
	return r.online
}

func (r *Runtime) KVGet(ctx context.Context, key string) (string, bool, error) {
	if r.store == nil {
		return "", false, nil
	}
	cleanKey := strings.TrimSpace(key)
	if cleanKey == "" {
		return "", false, fmt.Errorf("KV 键名不能为空")
	}
	return r.store.GetDocument(ctx, visionKVNamespace, cleanKey)
}

func (r *Runtime) KVPut(ctx context.Context, key, payload string) error {
	if r.store == nil {
		return nil
	}
	cleanKey := strings.TrimSpace(key)
	if cleanKey == "" {
		return fmt.Errorf("KV 键名不能为空")
	}
	if len(payload) > maxVisionKVPayloadBytes {
		return fmt.Errorf("轻量配置文档超出 512 KB 上限，严禁写入图片二进制")
	}
	return r.store.PutDocument(ctx, visionKVNamespace, cleanKey, payload, time.Now().UnixMilli())
}

func (r *Runtime) KVDelete(ctx context.Context, key string) error {
	if r.store == nil {
		return nil
	}
	cleanKey := strings.TrimSpace(key)
	if cleanKey == "" {
		return nil
	}
	return r.store.DeleteDocument(ctx, visionKVNamespace, cleanKey)
}

func (r *Runtime) KVList(ctx context.Context, prefix string) ([]persistence.DocumentEntry, error) {
	if r.store == nil {
		return []persistence.DocumentEntry{}, nil
	}
	return r.store.ListDocuments(ctx, visionKVNamespace, strings.TrimSpace(prefix))
}

func (r *Runtime) Availability() EngineAvailability {
	upPath, upOK := r.lookup("upscayl-ncnn")
	exPath, exOK := r.lookup("exiftool")
	var (
		modelsDir string
		models    []string
		infos     []UpscaleModelInfo
	)
	if upOK {
		modelsDir = filepath.Join(filepath.Dir(upPath), "models")
		infos = DiscoverUpscaleModelInfos(upPath, "")
		models = make([]string, 0, len(infos))
		for _, m := range infos {
			models = append(models, m.ID)
		}
	} else {
		infos = DefaultUpscaleModelInfos()
		models = make([]string, 0, len(infos))
		for _, m := range infos {
			models = append(models, m.ID)
		}
	}
	return EngineAvailability{
		UpscaylReady:     upOK,
		UpscaylPath:      upPath,
		UpscaylModelsDir: modelsDir,
		UpscaylModels:    models,
		UpscaylModelInfo: infos,
		ExifToolReady:    exOK,
		ExifToolPath:     exPath,
	}
}

func (r *Runtime) lookup(id string) (string, bool) {
	if r.resolveBinary == nil {
		return "", false
	}
	return r.resolveBinary(id)
}

// InspectImage 读取本地图片尺寸、编码、缩略图预览与 EXIF 元数据（有 ExifTool 时深度解析）。
func (r *Runtime) InspectImage(ctx context.Context, imgPath string) (ImageInspectResult, error) {
	clean := filepath.Clean(strings.TrimSpace(imgPath))
	img, format, info, err := readAndDecodeImageBounded(clean)
	if err != nil {
		return ImageInspectResult{}, err
	}
	bounds := img.Bounds()
	preview, _ := encodePreviewDataURI(img, 900)

	tags := map[string]string{
		"文件名":  filepath.Base(clean),
		"格式":   strings.ToUpper(format),
		"分辨率":  fmt.Sprintf("%d × %d px", bounds.Dx(), bounds.Dy()),
		"文件大小": fmt.Sprintf("%d bytes", info.Size()),
	}
	exifEngine := "builtin"
	if exBin, ok := r.lookup("exiftool"); ok {
		exifEngine = "exiftool"
		if extra := probeExifToolTags(ctx, exBin, clean); len(extra) > 0 {
			for k, v := range extra {
				tags[k] = v
			}
		}
	}

	return ImageInspectResult{
		Path:         clean,
		FileName:     filepath.Base(clean),
		Format:       format,
		Width:        bounds.Dx(),
		Height:       bounds.Dy(),
		SizeBytes:    info.Size(),
		PreviewData:  preview,
		ExifEngine:   exifEngine,
		MetadataTags: tags,
	}, nil
}

// ProcessBatch 批量执行纯 Go 高质量格式转换、缩放与 EXIF/GPS 隐私抹除。
func (r *Runtime) ProcessBatch(ctx context.Context, req BatchProcessRequest) (BatchProcessResponse, error) {
	if len(req.InputPaths) == 0 {
		return BatchProcessResponse{Items: []ProcessedImageItem{}}, fmt.Errorf("请至少选择一张本地图片")
	}
	quality := req.Quality
	if quality < 10 || quality > 100 {
		quality = 85
	}
	suffix := strings.TrimSpace(req.Suffix)
	if suffix == "" {
		suffix = "_boundless"
	}

	items := make([]ProcessedImageItem, 0, len(req.InputPaths))
	var totalSaved int64
	succeeded, failed := 0, 0

	for idx, rawPath := range req.InputPaths {
		if ctx.Err() != nil {
			break
		}
		clean := filepath.Clean(strings.TrimSpace(rawPath))
		item := r.processOne(clean, req.OutputDir, req.TargetFormat, quality, req.MaxWidth, req.MaxHeight, suffix, idx == 0)
		if item.Error != "" {
			failed++
		} else {
			succeeded++
			if item.BeforeBytes > item.AfterBytes {
				totalSaved += item.BeforeBytes - item.AfterBytes
			}
		}
		items = append(items, item)
	}

	if r.logger != nil {
		r.logger.Info("vision", "批量图片处理完成: 成功 %d / 失败 %d, 节省 %d bytes", succeeded, failed, totalSaved)
	}
	return BatchProcessResponse{
		Items:      items,
		TotalSaved: totalSaved,
		Succeeded:  succeeded,
		Failed:     failed,
	}, nil
}

func (r *Runtime) processOne(
	inputPath, outputDir, targetFormat string,
	quality, maxW, maxH int,
	suffix string,
	includePreview bool,
) ProcessedImageItem {
	src, srcFormat, info, err := readAndDecodeImageBounded(inputPath)
	if err != nil {
		return ProcessedImageItem{InputPath: inputPath, Error: err.Error()}
	}

	dstImg := resizeIfNeeded(src, maxW, maxH)
	fmtLower := strings.ToLower(strings.TrimSpace(targetFormat))
	if fmtLower == "" || fmtLower == "keep" {
		fmtLower = srcFormat
	}
	if fmtLower == "jpg" {
		fmtLower = "jpeg"
	}
	if fmtLower != "jpeg" && fmtLower != "png" && fmtLower != "gif" {
		fmtLower = "png"
	}

	var encoded bytes.Buffer
	switch fmtLower {
	case "jpeg":
		err = jpeg.Encode(&encoded, dstImg, &jpeg.Options{Quality: quality})
	case "gif":
		err = gif.Encode(&encoded, dstImg, nil)
	default:
		enc := png.Encoder{CompressionLevel: png.BestCompression}
		err = enc.Encode(&encoded, dstImg)
	}
	if err != nil {
		return ProcessedImageItem{InputPath: inputPath, Error: "编码失败: " + err.Error()}
	}

	outDir := strings.TrimSpace(outputDir)
	if outDir == "" {
		outDir = filepath.Dir(inputPath)
	}
	ext := "." + fmtLower
	if fmtLower == "jpeg" {
		ext = ".jpg"
	}
	baseName := strings.TrimSuffix(filepath.Base(inputPath), filepath.Ext(inputPath))
	outPath := filepath.Join(outDir, baseName+suffix+ext)
	if persistence.IsSameFilePath(inputPath, outPath) {
		return ProcessedImageItem{InputPath: inputPath, Error: "输出路径不能与原图相同，避免覆盖原文件"}
	}
	outPath = persistence.DeduplicatePath(outPath)
	if err = persistence.AtomicWriteFile(outPath, encoded.Bytes(), 0o644); err != nil {
		return ProcessedImageItem{InputPath: inputPath, Error: err.Error()}
	}

	before := info.Size()
	after := int64(encoded.Len())
	savedPct := 0
	if before > 0 {
		savedPct = int(float64(before-after) / float64(before) * 100.0)
	}
	preview := ""
	if includePreview {
		preview, _ = encodePreviewDataURI(dstImg, 900)
	}
	b := dstImg.Bounds()
	return ProcessedImageItem{
		InputPath:   inputPath,
		OutputPath:  outPath,
		BeforeBytes: before,
		AfterBytes:  after,
		SavedPct:    savedPct,
		Width:       b.Dx(),
		Height:      b.Dy(),
		PreviewData: preview,
	}
}

// SubmitAIUpscale 调用受管 Vulkan GPU Real-ESRGAN / Upscayl NCNN 异步执行 2× / 4× 超分。
func (r *Runtime) SubmitAIUpscale(req AIUpscaleRequest) (jobs.JobRecord, error) {
	binPath, ok := r.lookup("upscayl-ncnn")
	if !ok {
		return jobs.JobRecord{}, fmt.Errorf("尚未安装 Real-ESRGAN / Upscayl NCNN 引擎，请先前往引擎中心一键拉取")
	}
	rawIn := strings.TrimSpace(req.InputPath)
	if rawIn == "" {
		return jobs.JobRecord{}, fmt.Errorf("输入图片路径不能为空")
	}
	inPath := filepath.Clean(rawIn)
	if info, err := os.Stat(inPath); err != nil || info.IsDir() {
		return jobs.JobRecord{}, fmt.Errorf("输入图片不存在: %s", inPath)
	}
	scale := req.Scale
	if scale != 2 && scale != 4 {
		scale = 4
	}
	outPath := strings.TrimSpace(req.OutputPath)
	if outPath == "" {
		base := strings.TrimSuffix(inPath, filepath.Ext(inPath))
		outPath = fmt.Sprintf("%s_upscale_%dx.png", base, scale)
	}
	outPath = filepath.Clean(outPath)
	if persistence.IsSameFilePath(inPath, outPath) {
		return jobs.JobRecord{}, fmt.Errorf("输出路径不能与原图相同，避免覆盖原文件")
	}
	outPath = persistence.DeduplicatePath(outPath)
	model := strings.TrimSpace(req.ModelName)
	if model == "" {
		model = "realesrgan-x4plus"
	}

	jobRec := r.jobManager.Submit("vision.upscale", fmt.Sprintf("AI %d× 超分 · %s", scale, filepath.Base(inPath)), func(ctx context.Context, report jobs.Reporter) (string, error) {
		targetDir := filepath.Dir(outPath)
		if mkErr := os.MkdirAll(targetDir, 0o755); mkErr != nil {
			return "", fmt.Errorf("创建输出目录失败: %w", mkErr)
		}
		outExt := strings.TrimPrefix(strings.ToLower(filepath.Ext(outPath)), ".")
		if outExt == "" {
			outExt = "png"
		}
		tmpOutFile, tmpOutErr := os.CreateTemp(targetDir, fmt.Sprintf(".mote-upscale-*.%s", outExt))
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

		report(18, "初始化 Vulkan GPU 推理", model)
		args := []string{"-i", inPath, "-o", tmpOutPath, "-s", fmt.Sprintf("%d", scale), "-n", model}
		modelsDir := filepath.Join(filepath.Dir(binPath), "models")
		if info, err := os.Stat(modelsDir); err == nil && info.IsDir() {
			args = append(args, "-m", modelsDir)
		}
		out, err := process.RunOneShot(ctx, process.StartOptions{
			Name:       "upscayl-ncnn",
			Executable: binPath,
			Args:       args,
			WorkDir:    filepath.Dir(binPath),
			OnLine: func(line string) {
				if strings.Contains(line, "%") {
					report(65, "GPU 逐块超分渲染中", strings.TrimSpace(line))
				}
			},
		})
		if err != nil {
			return "", fmt.Errorf("AI 超分失败: %w (%s)", err, strings.TrimSpace(out))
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
	})
	return jobRec, nil
}

// ScrubExifWithEngine 优先使用 ExifTool 无损清空全部元数据；未安装时回落纯 Go 重新编码剥离。
func (r *Runtime) ScrubExifWithEngine(ctx context.Context, paths []string) (BatchProcessResponse, error) {
	if exBin, ok := r.lookup("exiftool"); ok {
		items := make([]ProcessedImageItem, 0, len(paths))
		var totalSaved int64
		succeeded, failed := 0, 0
		for _, p := range paths {
			rawP := strings.TrimSpace(p)
			if rawP == "" {
				continue
			}
			clean := filepath.Clean(rawP)
			info, err := os.Stat(clean)
			if err != nil || info.IsDir() {
				items = append(items, ProcessedImageItem{InputPath: clean, Error: "文件不存在"})
				failed++
				continue
			}
			outPath := deduplicatePath(strings.TrimSuffix(clean, filepath.Ext(clean)) + "_clean" + filepath.Ext(clean))
			_, runErr := process.RunOneShot(ctx, process.StartOptions{
				Name:       "exiftool",
				Executable: exBin,
				Args:       []string{"-all=", "-o", outPath, clean},
			})
			if runErr != nil {
				items = append(items, ProcessedImageItem{InputPath: clean, Error: runErr.Error()})
				failed++
				continue
			}
			afterInfo, _ := os.Stat(outPath)
			var after int64
			if afterInfo != nil {
				after = afterInfo.Size()
			}
			before := info.Size()
			savedPct := 0
			if before > 0 {
				savedPct = int(float64(before-after) / float64(before) * 100.0)
			}
			if before > after {
				totalSaved += before - after
			}
			items = append(items, ProcessedImageItem{
				InputPath:   clean,
				OutputPath:  outPath,
				BeforeBytes: before,
				AfterBytes:  after,
				SavedPct:    savedPct,
			})
			succeeded++
		}
		return BatchProcessResponse{Items: items, TotalSaved: totalSaved, Succeeded: succeeded, Failed: failed}, nil
	}
	return r.ProcessBatch(ctx, BatchProcessRequest{
		InputPaths:    paths,
		TargetFormat:  "keep",
		Quality:       92,
		StripMetadata: true,
		Suffix:        "_clean",
	})
}

func resizeIfNeeded(src image.Image, maxW, maxH int) image.Image {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if (maxW <= 0 || w <= maxW) && (maxH <= 0 || h <= maxH) {
		return src
	}
	scale := 1.0
	if maxW > 0 && w > maxW {
		scale = float64(maxW) / float64(w)
	}
	if maxH > 0 && h > maxH {
		sh := float64(maxH) / float64(h)
		if sh < scale {
			scale = sh
		}
	}
	nw := max(1, int(float64(w)*scale))
	nh := max(1, int(float64(h)*scale))
	dst := image.NewNRGBA(image.Rect(0, 0, nw, nh))
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, b, xdraw.Over, nil)
	return dst
}

func encodePreviewDataURI(img image.Image, maxDim int) (string, error) {
	scaled := resizeIfNeeded(img, maxDim, maxDim)
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, scaled, &jpeg.Options{Quality: 82}); err != nil {
		return "", err
	}
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(buf.Bytes()), nil
}

func probeExifToolTags(ctx context.Context, exifBin, imgPath string) map[string]string {
	c, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	out, err := process.RunOneShot(c, process.StartOptions{
		Name:       "exiftool",
		Executable: exifBin,
		Args:       []string{"-json", "-n", imgPath},
	})
	if err != nil || strings.TrimSpace(out) == "" {
		return nil
	}
	var arr []map[string]any
	if json.Unmarshal([]byte(out), &arr) != nil || len(arr) == 0 {
		return nil
	}
	res := make(map[string]string, len(arr[0]))
	for k, v := range arr[0] {
		if k == "SourceFile" || k == "Directory" {
			continue
		}
		res[k] = fmt.Sprintf("%v", v)
	}
	return res
}
