package doc

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/persistence"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

type OfficeMetadataResult struct {
	Path      string            `json:"path"`
	FileName  string            `json:"fileName"`
	Format    string            `json:"format"`
	Props     map[string]string `json:"props"`
	HasHidden bool              `json:"hasHidden"`
}

const maxScrubOfficeBytes int64 = 200 * 1024 * 1024

var allowedDocTargetFormats = map[string]bool{
	"pdf": true, "docx": true, "doc": true, "html": true,
	"md": true, "markdown": true, "epub": true, "txt": true,
	"rtf": true, "odt": true, "xlsx": true, "pptx": true,
}

type OCRResult struct {
	InputPath string     `json:"inputPath"`
	Engine    string     `json:"engine"`
	PlainText string     `json:"plainText"`
	Markdown  string     `json:"markdown"`
	Blocks    []OCRBlock `json:"blocks"`
	ElapsedMs int64      `json:"elapsedMs"`
	Error     string     `json:"error,omitempty"`
}

type OCRBlock struct {
	Text  string        `json:"text"`
	Score float64       `json:"score"`
	Box   [4][2]float64 `json:"box,omitempty"`
}

type ConvertDocRequest struct {
	InputPath    string `json:"inputPath"`
	OutputPath   string `json:"outputPath"`
	TargetFormat string `json:"targetFormat"` // "pdf" | "docx" | "html" | "markdown" | "epub"
	EngineHint   string `json:"engineHint"`   // "auto" | "pandoc" | "typst" | "libreoffice"
}

type ConvertDocResult struct {
	InputPath  string `json:"inputPath"`
	OutputPath string `json:"outputPath"`
	EngineUsed string `json:"engineUsed"`
	AfterBytes int64  `json:"afterBytes"`
}

// InspectOfficeMetadata 纯 Go 零依赖解析 OOXML (.docx/.xlsx/.pptx) 的 docProps/core.xml 隐私属性。
func InspectOfficeMetadata(filePath string) (OfficeMetadataResult, error) {
	clean := filepath.Clean(strings.TrimSpace(filePath))
	zr, err := zip.OpenReader(clean)
	if err != nil {
		return OfficeMetadataResult{}, fmt.Errorf("无法作为 Office OOXML 文件打开 (%s): %w", filepath.Base(clean), err)
	}
	defer zr.Close()

	props := make(map[string]string)
	for _, f := range zr.File {
		low := strings.ToLower(f.Name)
		if low == "docprops/core.xml" || low == "docprops/app.xml" {
			rc, openErr := f.Open()
			if openErr != nil {
				continue
			}
			raw, _ := io.ReadAll(io.LimitReader(rc, 512*1024))
			_ = rc.Close()
			extractXMLFlatTags(raw, props)
		}
	}

	return OfficeMetadataResult{
		Path:      clean,
		FileName:  filepath.Base(clean),
		Format:    strings.ToUpper(strings.TrimPrefix(filepath.Ext(clean), ".")),
		Props:     props,
		HasHidden: len(props) > 0,
	}, nil
}

// ScrubOfficeMetadata 纯 Go 零损坏剥离 .docx/.xlsx/.pptx 中的作者、公司、最后修改人与编辑统计信息。
func ScrubOfficeMetadata(filePath string) (string, error) {
	clean := filepath.Clean(strings.TrimSpace(filePath))
	fi, statErr := os.Stat(clean)
	if statErr != nil || fi.IsDir() {
		return "", fmt.Errorf("Office 文件不存在: %s", clean)
	}
	if fi.Size() > maxScrubOfficeBytes {
		return "", fmt.Errorf("Office 文件体积超出 200 MB 安全处理上限")
	}
	zr, err := zip.OpenReader(clean)
	if err != nil {
		return "", fmt.Errorf("打开 Office 文件失败: %w", err)
	}
	defer zr.Close()

	ext := filepath.Ext(clean)
	outPath := strings.TrimSuffix(clean, ext) + "_scrubbed" + ext
	if isSameFilePath(clean, outPath) {
		return "", fmt.Errorf("输出路径不能与源文件相同: %s", outPath)
	}
	outPath = deduplicateDocPath(outPath)

	tmp, err := os.CreateTemp(filepath.Dir(outPath), ".mote-scrub-*.tmp")
	if err != nil {
		return "", fmt.Errorf("创建元数据清理临时文件失败: %w", err)
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()
	zw := zip.NewWriter(tmp)

	cleanCoreXML := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"></cp:coreProperties>`
	cleanAppXML := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"></Properties>`

	for _, f := range zr.File {
		low := strings.ToLower(f.Name)
		if low == "docprops/core.xml" || low == "docprops/app.xml" {
			hdr := &zip.FileHeader{
				Name:     f.Name,
				Method:   zip.Deflate,
				Modified: time.Unix(0, 0).UTC(),
			}
			w, createErr := zw.CreateHeader(hdr)
			if createErr != nil {
				_ = zw.Close()
				_ = tmp.Close()
				return "", createErr
			}
			if low == "docprops/core.xml" {
				if _, wErr := w.Write([]byte(cleanCoreXML)); wErr != nil {
					_ = zw.Close()
					_ = tmp.Close()
					return "", wErr
				}
			} else {
				if _, wErr := w.Write([]byte(cleanAppXML)); wErr != nil {
					_ = zw.Close()
					_ = tmp.Close()
					return "", wErr
				}
			}
			continue
		}
		if copyErr := zw.Copy(f); copyErr != nil {
			_ = zw.Close()
			_ = tmp.Close()
			return "", copyErr
		}
	}
	if err = zw.Close(); err != nil {
		_ = tmp.Close()
		return "", err
	}
	if err = tmp.Sync(); err != nil {
		_ = tmp.Close()
		return "", fmt.Errorf("刷盘临时文件失败: %w", err)
	}
	if err = tmp.Close(); err != nil {
		return "", fmt.Errorf("关闭临时文件句柄失败: %w", err)
	}
	outPath = deduplicateDocPath(outPath)
	if err = persistence.RenameFileAtomic(tmpPath, outPath); err != nil {
		return "", fmt.Errorf("原子落盘清理后文档失败: %w", err)
	}
	cleanup = false
	return outPath, nil
}

func extractXMLFlatTags(raw []byte, dst map[string]string) {
	dec := xml.NewDecoder(bytes.NewReader(raw))
	var currentTag string
	for {
		tok, err := dec.Token()
		if err != nil {
			break
		}
		switch t := tok.(type) {
		case xml.StartElement:
			currentTag = t.Name.Local
		case xml.CharData:
			if currentTag != "" {
				val := strings.TrimSpace(string(t))
				if val != "" {
					dst[currentTag] = val
				}
			}
		case xml.EndElement:
			currentTag = ""
		}
	}
}

// RunOfflineOCR 调用 PaddleOCR-json.exe 执行 100% 离线高精度中英日韩 OCR 识别。
func (r *Runtime) RunOfflineOCR(ctx context.Context, imagePath string) (OCRResult, error) {
	binPath, ok := r.lookup("paddleocr-json")
	if !ok {
		return OCRResult{}, fmt.Errorf("尚未安装 PaddleOCR-json 引擎，请先前往引擎中心一键拉取")
	}
	clean := filepath.Clean(strings.TrimSpace(imagePath))
	if _, err := os.Stat(clean); err != nil {
		return OCRResult{}, fmt.Errorf("待识别图片不存在: %s", clean)
	}

	t0 := time.Now()
	out, err := process.RunOneShot(ctx, process.StartOptions{
		Name:       "PaddleOCR-json",
		Executable: binPath,
		Args:       []string{fmt.Sprintf("-image_path=%s", clean)},
		WorkDir:    filepath.Dir(binPath),
	})
	blocks, hasPayload, ocrErr := parsePaddleOCRJSONResult(out)
	if ocrErr != nil {
		return OCRResult{}, ocrErr
	}
	if err != nil && !hasPayload {
		detail := strings.TrimSpace(out)
		if detail != "" {
			return OCRResult{}, fmt.Errorf("离线 OCR 执行失败: %w (%s)", err, detail)
		}
		return OCRResult{}, fmt.Errorf("离线 OCR 执行失败: %w", err)
	}
	lines := make([]string, 0, len(blocks))
	for _, b := range blocks {
		lines = append(lines, b.Text)
	}
	plain := strings.Join(lines, "\n")
	return OCRResult{
		InputPath: clean,
		Engine:    "PaddleOCR-json",
		PlainText: plain,
		Markdown:  strings.Join(lines, "\n\n"),
		Blocks:    blocks,
		ElapsedMs: time.Since(t0).Milliseconds(),
	}, nil
}

func parsePaddleOCRJSONOutput(raw string) []OCRBlock {
	blocks, _, _ := parsePaddleOCRJSONResult(raw)
	return blocks
}

func parsePaddleOCRJSONResult(raw string) ([]OCRBlock, bool, error) {
	blocks := make([]OCRBlock, 0)
	for _, line := range strings.Split(raw, "\n") {
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(trimmed, "{") {
			continue
		}
		var envelope struct {
			Code int             `json:"code"`
			Data json.RawMessage `json:"data"`
		}
		if json.Unmarshal([]byte(trimmed), &envelope) != nil || envelope.Code == 0 {
			continue
		}
		if envelope.Code == 101 {
			return blocks, true, nil
		}
		if envelope.Code != 100 {
			var msg string
			if json.Unmarshal(envelope.Data, &msg) != nil || strings.TrimSpace(msg) == "" {
				msg = strings.TrimSpace(string(envelope.Data))
			}
			return nil, true, fmt.Errorf("PaddleOCR 返回错误码 %d: %s", envelope.Code, msg)
		}
		var data []struct {
			Text  string        `json:"text"`
			Score float64       `json:"score"`
			Box   [4][2]float64 `json:"box"`
		}
		if json.Unmarshal(envelope.Data, &data) == nil {
			for _, d := range data {
				if t := strings.TrimSpace(d.Text); t != "" {
					blocks = append(blocks, OCRBlock{Text: t, Score: d.Score, Box: d.Box})
				}
			}
			return blocks, true, nil
		}
	}
	return blocks, false, nil
}

// ConvertDocument 根据目标格式自动路由至 Typst / 本机 LibreOffice / Pandoc 执行本地无损转换。
func (r *Runtime) ConvertDocument(ctx context.Context, req ConvertDocRequest) (ConvertDocResult, error) {
	inPath := filepath.Clean(strings.TrimSpace(req.InputPath))
	if _, err := os.Stat(inPath); err != nil {
		return ConvertDocResult{}, fmt.Errorf("源文档不存在: %s", inPath)
	}
	targetFmt := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(req.TargetFormat)), ".")
	if targetFmt == "" {
		targetFmt = "pdf"
	}
	if !allowedDocTargetFormats[targetFmt] {
		return ConvertDocResult{}, fmt.Errorf("不支持的目标文档格式: %s", req.TargetFormat)
	}
	outPath := strings.TrimSpace(req.OutputPath)
	if outPath == "" {
		ext := "." + targetFmt
		if targetFmt == "markdown" {
			ext = ".md"
		}
		outPath = strings.TrimSuffix(inPath, filepath.Ext(inPath)) + "_converted" + ext
	}
	if isSameFilePath(inPath, outPath) {
		return ConvertDocResult{}, fmt.Errorf("输出路径不能与源文档相同，避免覆盖原文件")
	}
	outPath = deduplicateDocPath(outPath)

	origExt := filepath.Ext(inPath)
	inExt := strings.ToLower(origExt)
	hint := strings.ToLower(strings.TrimSpace(req.EngineHint))
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return ConvertDocResult{}, fmt.Errorf("创建输出目录失败: %w", err)
	}

	// 1. Typst 编译 (.typ -> .pdf)
	if hint == "typst" || (inExt == ".typ" && targetFmt == "pdf") {
		if inExt != ".typ" {
			return ConvertDocResult{}, fmt.Errorf("Typst 仅支持编译 .typ 源码文件")
		}
		bin, ok := r.lookup("typst")
		if !ok {
			return ConvertDocResult{}, fmt.Errorf("未安装 Typst 引擎，请在引擎中心一键拉取")
		}
		out, err := process.RunOneShot(ctx, process.StartOptions{
			Name:       "typst",
			Executable: bin,
			Args:       []string{"compile", inPath, outPath},
		})
		if err != nil {
			return ConvertDocResult{}, fmt.Errorf("Typst 编译失败: %w (%s)", err, strings.TrimSpace(out))
		}
		return finalizeConvertResult(inPath, outPath, "Typst")
	}

	// 2. Office -> PDF 优先走本机 LibreOffice 100% 排版还原
	isOfficeSrc := inExt == ".docx" || inExt == ".doc" || inExt == ".xlsx" || inExt == ".xls" || inExt == ".pptx" || inExt == ".ppt"
	if hint == "libreoffice" || (isOfficeSrc && targetFmt == "pdf") {
		if targetFmt == "markdown" || targetFmt == "md" {
			return ConvertDocResult{}, fmt.Errorf("LibreOffice 不支持直接导出 Markdown，请切换引擎为「自动」或「Pandoc」")
		}
		if bin, ok := r.lookup("libreoffice"); ok {
			outDir := filepath.Dir(outPath)
			tmpDir, mkErr := os.MkdirTemp(outDir, ".boundless-lo-*")
			if mkErr != nil {
				return ConvertDocResult{}, fmt.Errorf("创建 LibreOffice 隔离临时目录失败: %w", mkErr)
			}
			defer func() { _ = os.RemoveAll(tmpDir) }()
			out, err := process.RunOneShot(ctx, process.StartOptions{
				Name:       "libreoffice",
				Executable: bin,
				Args:       []string{"--headless", "--convert-to", targetFmt, "--outdir", tmpDir, inPath},
			})
			if err != nil {
				return ConvertDocResult{}, fmt.Errorf("LibreOffice 转换失败: %w (%s)", err, strings.TrimSpace(out))
			}
			finalPath, moveErr := moveLibreOfficeOutput(tmpDir, inPath, origExt, targetFmt, outPath)
			if moveErr != nil {
				return ConvertDocResult{}, moveErr
			}
			return finalizeConvertResult(inPath, finalPath, "LibreOffice")
		}
		if hint == "libreoffice" {
			return ConvertDocResult{}, fmt.Errorf("未探测到本机 LibreOffice，请安装或在引擎中心绑定 soffice 路径")
		}
	}

	// 3. 万能格式互转走 Pandoc
	bin, ok := r.lookup("pandoc")
	if !ok {
		return ConvertDocResult{}, fmt.Errorf("未安装 Pandoc 引擎，请前往引擎中心一键拉取")
	}
	out, err := process.RunOneShot(ctx, process.StartOptions{
		Name:       "pandoc",
		Executable: bin,
		Args:       []string{inPath, "-o", outPath},
	})
	if err != nil {
		return ConvertDocResult{}, fmt.Errorf("Pandoc 转换失败: %w (%s)", err, strings.TrimSpace(out))
	}
	return finalizeConvertResult(inPath, outPath, "Pandoc")
}

func moveLibreOfficeOutput(tmpDir, inPath, origExt, targetFmt, desiredOut string) (string, error) {
	expected := filepath.Join(tmpDir, strings.TrimSuffix(filepath.Base(inPath), origExt)+"."+targetFmt)
	generated := ""
	if info, err := os.Stat(expected); err == nil && !info.IsDir() {
		generated = expected
	} else {
		entries, readErr := os.ReadDir(tmpDir)
		if readErr != nil {
			return "", fmt.Errorf("读取 LibreOffice 临时输出目录失败: %w", readErr)
		}
		suffix := "." + strings.ToLower(targetFmt)
		for _, ent := range entries {
			if !ent.IsDir() && strings.HasSuffix(strings.ToLower(ent.Name()), suffix) {
				generated = filepath.Join(tmpDir, ent.Name())
				break
			}
		}
	}
	if generated == "" {
		return "", fmt.Errorf("LibreOffice 未生成预期 .%s 输出文件", targetFmt)
	}
	finalPath := persistence.DeduplicatePath(desiredOut)
	if err := persistence.RenameFileAtomic(generated, finalPath); err != nil {
		return "", fmt.Errorf("移动 LibreOffice 转换产物失败 (%s): %w", finalPath, err)
	}
	return finalPath, nil
}

func finalizeConvertResult(inPath, outPath, engineUsed string) (ConvertDocResult, error) {
	info, err := os.Stat(outPath)
	if err != nil {
		return ConvertDocResult{}, fmt.Errorf("未生成目标转换文件: %s", outPath)
	}
	return ConvertDocResult{
		InputPath:  inPath,
		OutputPath: outPath,
		EngineUsed: engineUsed,
		AfterBytes: info.Size(),
	}, nil
}
