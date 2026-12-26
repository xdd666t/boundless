package doc

import (
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/persistence"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

type SaveDocBlobRequest struct {
	DataBase64 string `json:"dataBase64"`
	FileName   string `json:"fileName"`
	OutputDir  string `json:"outputDir,omitempty"`
	SourcePath string `json:"sourcePath,omitempty"`
}

type SaveDocBlobResult struct {
	Path      string `json:"path"`
	FileName  string `json:"fileName"`
	SizeBytes int64  `json:"sizeBytes"`
}

type TypstPreviewResult struct {
	PDFPath   string `json:"pdfPath"`
	SizeBytes int64  `json:"sizeBytes"`
	ElapsedMs int64  `json:"elapsedMs"`
}

type BatchOCRResult struct {
	Items     []OCRResult `json:"items"`
	Merged    string      `json:"merged"`
	ElapsedMs int64       `json:"elapsedMs"`
	Succeeded int         `json:"succeeded,omitempty"`
	Failed    int         `json:"failed,omitempty"`
}

// SaveBlob 将前端生成的 PDF / DOCX / XLSX / PPTX / HTML / ZIP 原子写入本地磁盘。
func (r *Runtime) SaveBlob(req SaveDocBlobRequest) (SaveDocBlobResult, error) {
	raw := strings.TrimSpace(req.DataBase64)
	if raw == "" {
		return SaveDocBlobResult{}, fmt.Errorf("导出数据为空")
	}
	if comma := strings.Index(raw, ","); comma >= 0 && strings.HasPrefix(raw[:comma], "data:") {
		raw = raw[comma+1:]
	}
	data, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		return SaveDocBlobResult{}, fmt.Errorf("Base64 解码失败: %w", err)
	}
	if len(data) > 200*1024*1024 {
		return SaveDocBlobResult{}, fmt.Errorf("单文档体积超过 200 MB 上限")
	}

	safeName := sanitizeDocName(req.FileName)
	targetDir := strings.TrimSpace(req.OutputDir)
	if targetDir == "" && strings.TrimSpace(req.SourcePath) != "" {
		srcDir := filepath.Dir(filepath.Clean(strings.TrimSpace(req.SourcePath)))
		if info, statErr := os.Stat(srcDir); statErr == nil && info.IsDir() {
			targetDir = srcDir
		}
	}
	if targetDir == "" {
		targetDir = filepath.Join(os.TempDir(), "boundless-doc-exports")
	}
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return SaveDocBlobResult{}, fmt.Errorf("创建输出目录失败: %w", err)
	}
	outPath := deduplicateDocPath(filepath.Join(targetDir, safeName))
	if err := persistence.AtomicWriteFile(outPath, data, 0o644); err != nil {
		return SaveDocBlobResult{}, err
	}
	return SaveDocBlobResult{
		Path:      outPath,
		FileName:  filepath.Base(outPath),
		SizeBytes: int64(len(data)),
	}, nil
}

const maxDocWriteBytes int64 = 200 * 1024 * 1024

// SaveStream 流式校验并原子写入文档二进制（上限 200 MB），避免 Base64 膨胀及大文件撞上 RPC 请求体限制。
func (r *Runtime) SaveStream(body io.Reader, fileName, outputDir, sourcePath, exactTargetPath string) (SaveDocBlobResult, int, error) {
	if body == nil {
		return SaveDocBlobResult{}, http.StatusBadRequest, fmt.Errorf("导出数据为空")
	}
	var outPath string
	isExact := strings.TrimSpace(exactTargetPath) != ""
	if isExact {
		clean := filepath.Clean(strings.TrimSpace(exactTargetPath))
		if clean == "" || clean == "." || !filepath.IsAbs(clean) {
			return SaveDocBlobResult{}, http.StatusBadRequest, fmt.Errorf("目标保存路径必须为有效绝对路径")
		}
		if info, err := os.Stat(clean); err == nil && info.IsDir() {
			return SaveDocBlobResult{}, http.StatusBadRequest, fmt.Errorf("目标路径不能为目录: %s", clean)
		}
		if err := os.MkdirAll(filepath.Dir(clean), 0o755); err != nil {
			return SaveDocBlobResult{}, http.StatusInternalServerError, fmt.Errorf("创建输出目录失败: %w", err)
		}
		outPath = clean
	} else {
		safeName := sanitizeDocName(fileName)
		targetDir := strings.TrimSpace(outputDir)
		if targetDir == "" && strings.TrimSpace(sourcePath) != "" {
			srcDir := filepath.Dir(filepath.Clean(strings.TrimSpace(sourcePath)))
			if info, statErr := os.Stat(srcDir); statErr == nil && info.IsDir() {
				targetDir = srcDir
			}
		}
		if targetDir == "" {
			targetDir = filepath.Join(os.TempDir(), "boundless-doc-exports")
		}
		if err := os.MkdirAll(targetDir, 0o755); err != nil {
			return SaveDocBlobResult{}, http.StatusInternalServerError, fmt.Errorf("创建输出目录失败: %w", err)
		}
		outPath = deduplicateDocPath(filepath.Join(targetDir, safeName))
	}

	tmp, err := os.CreateTemp(filepath.Dir(outPath), ".mote-doc-stream-*.tmp")
	if err != nil {
		return SaveDocBlobResult{}, http.StatusInternalServerError, fmt.Errorf("创建临时文件失败: %w", err)
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	written, copyErr := io.Copy(tmp, io.LimitReader(body, maxDocWriteBytes+1))
	if copyErr != nil {
		_ = tmp.Close()
		return SaveDocBlobResult{}, http.StatusBadRequest, fmt.Errorf("读取写入数据失败: %w", copyErr)
	}
	if written > maxDocWriteBytes {
		_ = tmp.Close()
		return SaveDocBlobResult{}, http.StatusRequestEntityTooLarge, fmt.Errorf("单文档体积超过 200 MB 上限")
	}
	if written == 0 {
		_ = tmp.Close()
		return SaveDocBlobResult{}, http.StatusBadRequest, fmt.Errorf("导出数据为空")
	}
	if syncErr := tmp.Sync(); syncErr != nil {
		_ = tmp.Close()
		return SaveDocBlobResult{}, http.StatusInternalServerError, fmt.Errorf("刷盘临时文件失败: %w", syncErr)
	}
	if closeErr := tmp.Close(); closeErr != nil {
		return SaveDocBlobResult{}, http.StatusInternalServerError, fmt.Errorf("关闭临时文件句柄失败: %w", closeErr)
	}
	if !isExact {
		outPath = deduplicateDocPath(outPath)
	}
	if mvErr := persistence.RenameFileAtomic(tmpPath, outPath); mvErr != nil {
		return SaveDocBlobResult{}, http.StatusInternalServerError, fmt.Errorf("原子落盘文档失败: %w", mvErr)
	}
	cleanup = false
	return SaveDocBlobResult{
		Path:      outPath,
		FileName:  filepath.Base(outPath),
		SizeBytes: written,
	}, http.StatusOK, nil
}

// CompileTypstPreview 将实时编辑的 Typst 源码编译为临时 PDF 以供前端双栏预览。
func (r *Runtime) CompileTypstPreview(ctx context.Context, source string) (TypstPreviewResult, error) {
	bin, ok := r.lookup("typst")
	if !ok {
		return TypstPreviewResult{}, fmt.Errorf("尚未安装 Typst 引擎，请先前往引擎中心一键拉取")
	}
	t0 := time.Now()
	tmpDir := filepath.Join(os.TempDir(), "mote-typst-preview")
	if err := os.MkdirAll(tmpDir, 0o755); err != nil {
		return TypstPreviewResult{}, err
	}
	pruneOldTypstPreviews(tmpDir, 8)
	stamp := time.Now().UnixNano()
	srcPath := filepath.Join(tmpDir, fmt.Sprintf("live_%d.typ", stamp))
	pdfPath := filepath.Join(tmpDir, fmt.Sprintf("live_%d.pdf", stamp))
	if err := persistence.AtomicWriteFile(srcPath, []byte(source), 0o644); err != nil {
		return TypstPreviewResult{}, err
	}
	defer func() { _ = os.Remove(srcPath) }()

	out, err := process.RunOneShot(ctx, process.StartOptions{
		Name:       "typst",
		Executable: bin,
		Args:       []string{"compile", srcPath, pdfPath},
	})
	if err != nil {
		return TypstPreviewResult{}, fmt.Errorf("Typst 编译报错: %s", strings.TrimSpace(out))
	}
	info, err := os.Stat(pdfPath)
	if err != nil {
		return TypstPreviewResult{}, fmt.Errorf("未生成 Typst PDF 产物")
	}
	return TypstPreviewResult{
		PDFPath:   pdfPath,
		SizeBytes: info.Size(),
		ElapsedMs: time.Since(t0).Milliseconds(),
	}, nil
}

// RunOCRBatch 批量调用 PaddleOCR-json 识别多张图片并返回汇总纯文本（单图失败时保留已成功结果并记录条目错误）。
func (r *Runtime) RunOCRBatch(ctx context.Context, imagePaths []string) (BatchOCRResult, error) {
	if len(imagePaths) == 0 {
		return BatchOCRResult{}, fmt.Errorf("请至少提供一张待识别图片")
	}
	t0 := time.Now()
	items := make([]OCRResult, 0, len(imagePaths))
	mergedParts := make([]string, 0, len(imagePaths))
	succeeded, failed := 0, 0
	var firstErr error
	for _, p := range imagePaths {
		if ctx.Err() != nil {
			return BatchOCRResult{}, ctx.Err()
		}
		res, err := r.RunOfflineOCR(ctx, p)
		if err != nil {
			failed++
			if firstErr == nil {
				firstErr = err
			}
			items = append(items, OCRResult{
				InputPath: filepath.Clean(strings.TrimSpace(p)),
				Engine:    "PaddleOCR-json",
				Blocks:    []OCRBlock{},
				Error:     err.Error(),
			})
			continue
		}
		succeeded++
		items = append(items, res)
		mergedParts = append(mergedParts, fmt.Sprintf("--- %s ---\n%s", filepath.Base(p), res.PlainText))
	}
	if succeeded == 0 && firstErr != nil {
		return BatchOCRResult{
			Items:     items,
			ElapsedMs: time.Since(t0).Milliseconds(),
			Succeeded: 0,
			Failed:    failed,
		}, firstErr
	}
	return BatchOCRResult{
		Items:     items,
		Merged:    strings.Join(mergedParts, "\n\n"),
		ElapsedMs: time.Since(t0).Milliseconds(),
		Succeeded: succeeded,
		Failed:    failed,
	}, nil
}

func pruneOldTypstPreviews(dir string, keep int) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	type item struct {
		path    string
		modTime time.Time
	}
	pdfs := make([]item, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		name := e.Name()
		if !strings.HasPrefix(name, "live_") || !strings.HasSuffix(name, ".pdf") {
			continue
		}
		info, infoErr := e.Info()
		if infoErr != nil {
			continue
		}
		pdfs = append(pdfs, item{path: filepath.Join(dir, name), modTime: info.ModTime()})
	}
	if len(pdfs) <= keep {
		return
	}
	sort.Slice(pdfs, func(i, j int) bool {
		return pdfs[i].modTime.After(pdfs[j].modTime)
	})
	for _, old := range pdfs[keep:] {
		_ = os.Remove(old.path)
	}
}

func sanitizeDocName(name string) string {
	base := filepath.Base(strings.TrimSpace(name))
	var b strings.Builder
	for _, r := range base {
		if r < 0x20 || r == 0x7f {
			continue
		}
		b.WriteRune(r)
	}
	base = strings.NewReplacer(":", "_", "*", "_", "?", "_", "\"", "_", "<", "_", ">", "_", "|", "_").Replace(b.String())
	base = strings.TrimRight(base, ". ")
	if base == "" || base == "." || base == ".." {
		return "boundless_document.pdf"
	}
	return base
}

func isSameFilePath(a, b string) bool {
	absA, errA := filepath.Abs(strings.TrimSpace(a))
	absB, errB := filepath.Abs(strings.TrimSpace(b))
	if errA != nil || errB != nil {
		absA = filepath.Clean(strings.TrimSpace(a))
		absB = filepath.Clean(strings.TrimSpace(b))
	}
	if runtime.GOOS == "windows" {
		return strings.EqualFold(absA, absB)
	}
	return absA == absB
}

func deduplicateDocPath(candidate string) string {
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
