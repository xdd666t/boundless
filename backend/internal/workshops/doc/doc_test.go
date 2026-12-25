package doc

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPDFCPUFullRoundtripAndOfficeScrub(t *testing.T) {
	dir := t.TempDir()
	img1 := filepath.Join(dir, "p1.png")
	img2 := filepath.Join(dir, "p2.png")
	writeSolidPNG(t, img1, color.RGBA{R: 37, G: 99, B: 235, A: 255})
	writeSolidPNG(t, img2, color.RGBA{R: 16, G: 185, B: 129, A: 255})

	rt := NewRuntime(nil, nil)
	ctx := context.Background()

	// 1. 图片合成 2 页 PDF
	pdfPath := filepath.Join(dir, "built.pdf")
	made, err := rt.ImagesToPDF(ctx, []string{img1, img2}, pdfPath)
	if err != nil {
		t.Fatalf("ImagesToPDF failed: %v", err)
	}
	if made.PageCount != 2 {
		t.Fatalf("expected 2 pages, got %d", made.PageCount)
	}

	// 2. 探测页数
	insp, err := rt.InspectPDF(ctx, pdfPath)
	if err != nil || insp.PageCount != 2 || insp.Encrypted {
		t.Fatalf("unexpected inspect: %+v err=%v", insp, err)
	}

	// 3. 文字水印（含中文与透明 PNG 印章）+ AES-256 加密 + 解密 + 优化
	wmRes, err := rt.WatermarkPDF(ctx, pdfPath, "", "CONFIDENTIAL", 0.3)
	if err != nil {
		t.Fatalf("WatermarkPDF ASCII failed: %v", err)
	}
	if _, err = rt.WatermarkPDF(ctx, pdfPath, "", "机密合同 严禁外传", 0.25); err != nil {
		t.Fatalf("WatermarkPDF CJK failed: %v", err)
	}
	var pngBuf bytes.Buffer
	stampImg := image.NewRGBA(image.Rect(0, 0, 64, 64))
	stampImg.Set(10, 10, color.RGBA{R: 220, G: 38, B: 38, A: 200})
	_ = png.Encode(&pngBuf, stampImg)
	if _, err = rt.WatermarkPDFWithImage(ctx, pdfPath, "", base64.StdEncoding.EncodeToString(pngBuf.Bytes()), 0.8, 0.4, 0, ""); err != nil {
		t.Fatalf("WatermarkPDFWithImage failed: %v", err)
	}
	encRes, err := rt.EncryptPDF(ctx, wmRes.OutputPath, "", "mote-pass", "mote-owner")
	if err != nil {
		t.Fatalf("EncryptPDF failed: %v", err)
	}
	encInsp, err := rt.InspectPDF(ctx, encRes.OutputPath)
	if err != nil || !encInsp.Encrypted {
		t.Fatalf("expected encrypted PDF inspect, got %+v err=%v", encInsp, err)
	}
	decRes, err := rt.DecryptPDF(ctx, encRes.OutputPath, "", "mote-pass")
	if err != nil || decRes.PageCount != 2 {
		t.Fatalf("DecryptPDF failed: %+v err=%v", decRes, err)
	}

	// 4. Office OOXML 隐私属性透视与剥离
	fakeDocx := filepath.Join(dir, "report.docx")
	createFakeDocx(t, fakeDocx)
	meta, err := InspectOfficeMetadata(fakeDocx)
	if err != nil || meta.Props["creator"] != "SecretAuthor" {
		t.Fatalf("expected SecretAuthor metadata, got %+v err=%v", meta, err)
	}
	scrubbed, err := ScrubOfficeMetadata(fakeDocx)
	if err != nil {
		t.Fatalf("ScrubOfficeMetadata failed: %v", err)
	}
	afterMeta, err := InspectOfficeMetadata(scrubbed)
	if err != nil || afterMeta.Props["creator"] != "" {
		t.Fatalf("expected metadata stripped, got %+v err=%v", afterMeta, err)
	}

	// 5. OCR JSON 坐标框解析与 SaveBlob 落盘
	blocks := parsePaddleOCRJSONOutput(`{"code":100,"data":[{"text":"发票代码 0123","score":0.99,"box":[[10,20],[100,20],[100,45],[10,45]]}]}`)
	if len(blocks) != 1 || blocks[0].Text != "发票代码 0123" || blocks[0].Box[1][0] != 100 {
		t.Fatalf("unexpected OCR blocks: %+v", blocks)
	}
	saved, err := rt.SaveBlob(SaveDocBlobRequest{
		DataBase64: "JVBERi0xLjQK",
		FileName:   "../contract?.pdf",
		OutputDir:  dir,
	})
	if err != nil || saved.FileName != "contract_.pdf" {
		t.Fatalf("SaveBlob failed: %+v err=%v", saved, err)
	}
}

func TestDocHardeningEdgeCases(t *testing.T) {
	dir := t.TempDir()
	rt := NewRuntime(nil, nil)
	ctx := context.Background()

	// 1. OCR JSON 解析：正常 100 / 无字 101 / 报错 200
	blocks, hasPayload, err := parsePaddleOCRJSONResult(`{"code":101,"data":"No text found"}`)
	if err != nil || !hasPayload || len(blocks) != 0 {
		t.Fatalf("expected empty clean result for code 101, got blocks=%+v hasPayload=%v err=%v", blocks, hasPayload, err)
	}
	if _, hasErrPayload, ocrErr := parsePaddleOCRJSONResult(`{"code":200,"data":"Image path invalid"}`); ocrErr == nil || !hasErrPayload {
		t.Fatalf("expected error for code 200, got hasPayload=%v err=%v", hasErrPayload, ocrErr)
	}

	// 2. SaveBlob 支持 data URL、Windows 尾部点/空格与控制字符清洗及重名去重
	saved1, err := rt.SaveBlob(SaveDocBlobRequest{
		DataBase64: "data:application/pdf;base64,JVBERi0xLjQK",
		FileName:   "report\x00.pdf .",
		OutputDir:  dir,
	})
	if err != nil || saved1.FileName != "report.pdf" {
		t.Fatalf("unexpected sanitized save1: %+v err=%v", saved1, err)
	}
	saved2, err := rt.SaveBlob(SaveDocBlobRequest{
		DataBase64: "JVBERi0xLjQK",
		FileName:   "report.pdf",
		OutputDir:  dir,
	})
	if err != nil || saved2.FileName != "report_1.pdf" {
		t.Fatalf("expected deduplicated filename report_1.pdf, got %+v err=%v", saved2, err)
	}

	// 3. pruneOldTypstPreviews 仅保留最新 N 个预览 PDF，防止临时目录无限增长
	previewDir := filepath.Join(dir, "typst-previews")
	if err := os.MkdirAll(previewDir, 0o755); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 6; i++ {
		p := filepath.Join(previewDir, "live_"+string(rune('a'+i))+".pdf")
		if err := os.WriteFile(p, []byte("%PDF-1.4"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	pruneOldTypstPreviews(previewDir, 3)
	remaining, err := os.ReadDir(previewDir)
	if err != nil || len(remaining) != 3 {
		t.Fatalf("expected 3 remaining preview PDFs after prune, got %d err=%v", len(remaining), err)
	}

	// 4. LibreOffice 拒绝不支持的 markdown 导出
	fakeSrc := filepath.Join(dir, "Report.DOCX")
	createFakeDocx(t, fakeSrc)
	if _, convErr := rt.ConvertDocument(ctx, ConvertDocRequest{
		InputPath:    fakeSrc,
		TargetFormat: "markdown",
		EngineHint:   "libreoffice",
	}); convErr == nil {
		t.Fatalf("expected error when forcing libreoffice -> markdown")
	}

	// 5. PDF 输出至尚未创建的子目录可自动建目录
	img := filepath.Join(dir, "nested.png")
	writeSolidPNG(t, img, color.RGBA{R: 12, G: 120, B: 210, A: 255})
	nestedOut := filepath.Join(dir, "sub", "deep", "out.pdf")
	res, err := rt.ImagesToPDF(ctx, []string{img}, nestedOut)
	if err != nil || res.PageCount != 1 {
		t.Fatalf("expected nested ImagesToPDF success, got %+v err=%v", res, err)
	}
	nestedOpt := filepath.Join(dir, "sub2", "opt.pdf")
	if _, err := rt.OptimizePDF(ctx, nestedOut, nestedOpt); err != nil {
		t.Fatalf("expected nested OptimizePDF success, got %v", err)
	}
}

func writeSolidPNG(t *testing.T, p string, c color.RGBA) {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 120, 120))
	for y := 0; y < 120; y++ {
		for x := 0; x < 120; x++ {
			img.Set(x, y, c)
		}
	}
	f, err := os.Create(p)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err = png.Encode(f, img); err != nil {
		t.Fatal(err)
	}
}

func createFakeDocx(t *testing.T, p string) {
	t.Helper()
	f, err := os.Create(p)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	w, _ := zw.Create("docProps/core.xml")
	_, _ = w.Write([]byte(`<?xml version="1.0"?><cp:coreProperties xmlns:cp="urn:cp" xmlns:dc="urn:dc"><dc:creator>SecretAuthor</dc:creator></cp:coreProperties>`))
	w2, _ := zw.Create("word/document.xml")
	_, _ = w2.Write([]byte(`<w:document/>`))
	_ = zw.Close()
	_ = f.Close()
}

func TestDocRound4SafetyGuardsAndBatchOCR(t *testing.T) {
	dir := t.TempDir()
	rt := NewRuntime(func(id string) (string, bool) {
		if id == "paddleocr-json" {
			return filepath.Join(dir, "missing-ocr.exe"), true
		}
		return "", false
	}, nil)
	ctx := context.Background()

	// 1. ConvertDocument 白名单 + 防同路径覆盖
	srcDoc := filepath.Join(dir, "note.md")
	_ = os.WriteFile(srcDoc, []byte("# hi"), 0o600)
	if _, err := rt.ConvertDocument(ctx, ConvertDocRequest{InputPath: srcDoc, TargetFormat: "exe"}); err == nil {
		t.Fatal("expected unsupported targetFormat 'exe' to be rejected")
	}
	if _, err := rt.ConvertDocument(ctx, ConvertDocRequest{InputPath: srcDoc, OutputPath: srcDoc, TargetFormat: "md"}); err == nil {
		t.Fatal("expected same-path overwrite in ConvertDocument to be rejected")
	}

	// 2. ScrubOfficeMetadata >200MB 体积拒绝 & 重名去重
	hugeDocx := filepath.Join(dir, "huge.docx")
	hf, err := os.Create(hugeDocx)
	if err != nil {
		t.Fatal(err)
	}
	if err = hf.Truncate(maxScrubOfficeBytes + 1024); err != nil {
		_ = hf.Close()
		t.Fatal(err)
	}
	_ = hf.Close()
	if _, err = ScrubOfficeMetadata(hugeDocx); err == nil {
		t.Fatal("expected ScrubOfficeMetadata to reject >200MB file")
	}

	normalDocx := filepath.Join(dir, "safe.docx")
	createFakeDocx(t, normalDocx)
	s1, err := ScrubOfficeMetadata(normalDocx)
	if err != nil {
		t.Fatalf("first ScrubOfficeMetadata failed: %v", err)
	}
	s2, err := ScrubOfficeMetadata(normalDocx)
	if err != nil {
		t.Fatalf("second ScrubOfficeMetadata failed: %v", err)
	}
	if s1 == s2 || !strings.Contains(filepath.Base(s2), "_scrubbed_1") {
		t.Fatalf("expected deduplicated scrubbed docx output, got s1=%s s2=%s", s1, s2)
	}

	// 3. MergePDFs / DecryptPDF / OptimizePDF / ImagesToPDF 默认命名、防同路径、防覆盖既有文件
	img1 := filepath.Join(dir, "i1.png")
	writeSolidPNG(t, img1, color.RGBA{R: 10, G: 20, B: 30, A: 255})
	if _, err := rt.ImagesToPDF(ctx, []string{img1}, img1); err == nil {
		t.Fatal("expected ImagesToPDF to block overwriting input image")
	}
	defImgPDF, err := rt.ImagesToPDF(ctx, []string{img1}, "")
	if err != nil || !strings.HasSuffix(defImgPDF.OutputPath, "images_boundless.pdf") {
		t.Fatalf("expected default images_boundless.pdf, got %+v err=%v", defImgPDF, err)
	}
	defImgPDF2, err := rt.ImagesToPDF(ctx, []string{img1}, defImgPDF.OutputPath)
	if err != nil || defImgPDF2.OutputPath == defImgPDF.OutputPath {
		t.Fatalf("expected deduplicated output for existing pdf path, got %+v err=%v", defImgPDF2, err)
	}
	if _, err := rt.OptimizePDF(ctx, defImgPDF.OutputPath, defImgPDF.OutputPath); err == nil {
		t.Fatal("expected OptimizePDF to block same-path overwrite")
	}
	if _, err := rt.DecryptPDF(ctx, defImgPDF.OutputPath, defImgPDF.OutputPath, "pw"); err == nil {
		t.Fatal("expected DecryptPDF to block same-path overwrite")
	}
	if _, err := rt.MergePDFs(ctx, []string{defImgPDF.OutputPath, defImgPDF2.OutputPath}, defImgPDF.OutputPath); err == nil {
		t.Fatal("expected MergePDFs to block overwriting input pdf")
	}
	merged1, err := rt.MergePDFs(ctx, []string{defImgPDF.OutputPath, defImgPDF2.OutputPath}, "")
	if err != nil || !strings.HasSuffix(merged1.OutputPath, "merged_boundless.pdf") {
		t.Fatalf("expected default merged_boundless.pdf, got %+v err=%v", merged1, err)
	}

	// 4. sanitizeDocName 与 deduplicateDocPath >999 兜底
	if got := sanitizeDocName(".."); got != "boundless_document.pdf" {
		t.Fatalf("expected boundless_document.pdf fallback, got %s", got)
	}
	crowd := filepath.Join(dir, "doc.pdf")
	_ = os.WriteFile(crowd, []byte("0"), 0o600)
	for i := 1; i <= 999; i++ {
		_ = os.WriteFile(filepath.Join(dir, fmt.Sprintf("doc_%d.pdf", i)), []byte("x"), 0o600)
	}
	fb := deduplicateDocPath(crowd)
	if fb == crowd {
		t.Fatalf("expected timestamp fallback after 999 collisions, got %s", fb)
	}

	// 5. RunOCRBatch 部分失败/多图错误不提前中断丢弃条目记录
	batchRes, batchErr := rt.RunOCRBatch(ctx, []string{
		filepath.Join(dir, "missing_a.png"),
		filepath.Join(dir, "missing_b.png"),
	})
	if batchErr == nil {
		t.Fatal("expected error when all OCR images fail")
	}
	if len(batchRes.Items) != 2 || batchRes.Failed != 2 || batchRes.Succeeded != 0 {
		t.Fatalf("expected RunOCRBatch to record both failed items instead of aborting early, got %+v", batchRes)
	}
	if batchRes.Items[0].Error == "" || batchRes.Items[1].Error == "" {
		t.Fatalf("expected per-item error details, got %+v", batchRes.Items)
	}

	// 6. moveLibreOfficeOutput 去重移动产物且缺产物时显式报错
	loTmp := filepath.Join(dir, "lo-tmp")
	_ = os.MkdirAll(loTmp, 0o755)
	_ = os.WriteFile(filepath.Join(loTmp, "report.pdf"), []byte("%PDF-new"), 0o600)
	existingPDF := filepath.Join(dir, "report.pdf")
	_ = os.WriteFile(existingPDF, []byte("%PDF-old"), 0o600)
	moved, mvErr := moveLibreOfficeOutput(loTmp, filepath.Join(dir, "report.docx"), ".docx", "pdf", existingPDF)
	if mvErr != nil {
		t.Fatalf("moveLibreOfficeOutput failed: %v", mvErr)
	}
	if moved == existingPDF {
		t.Fatalf("expected moveLibreOfficeOutput to deduplicate existing target, got %s", moved)
	}
	oldBytes, _ := os.ReadFile(existingPDF)
	if string(oldBytes) != "%PDF-old" {
		t.Fatalf("existing pdf was overwritten: %q", oldBytes)
	}
	emptyTmp := filepath.Join(dir, "lo-empty")
	_ = os.MkdirAll(emptyTmp, 0o755)
	if _, missErr := moveLibreOfficeOutput(emptyTmp, filepath.Join(dir, "report.docx"), ".docx", "pdf", existingPDF); missErr == nil {
		t.Fatal("expected error when LibreOffice output is missing")
	}
}

func TestFivePDFWriteOpsBlockSamePathAndDeduplicate(t *testing.T) {
	dir := t.TempDir()
	img := filepath.Join(dir, "page.png")
	writeSolidPNG(t, img, color.RGBA{R: 59, G: 130, B: 246, A: 255})
	rt := NewRuntime(nil, nil)
	ctx := context.Background()

	src := filepath.Join(dir, "source.pdf")
	if _, err := rt.ImagesToPDF(ctx, []string{img}, src); err != nil {
		t.Fatalf("ImagesToPDF failed: %v", err)
	}
	var pngBuf bytes.Buffer
	stampImg := image.NewRGBA(image.Rect(0, 0, 16, 16))
	stampImg.Set(4, 4, color.RGBA{R: 220, G: 38, B: 38, A: 200})
	_ = png.Encode(&pngBuf, stampImg)
	stampB64 := base64.StdEncoding.EncodeToString(pngBuf.Bytes())

	ops := []struct {
		name string
		run  func(out string) (PDFActionResult, error)
	}{
		{"ExtractPages", func(out string) (PDFActionResult, error) { return rt.ExtractPages(ctx, src, out, "1") }},
		{"RotatePDF", func(out string) (PDFActionResult, error) { return rt.RotatePDF(ctx, src, out, 90, "1") }},
		{"WatermarkPDF", func(out string) (PDFActionResult, error) { return rt.WatermarkPDF(ctx, src, out, "TEST", 0.3) }},
		{"WatermarkPDFWithImage", func(out string) (PDFActionResult, error) {
			return rt.WatermarkPDFWithImage(ctx, src, out, stampB64, 0.8, 0.5, 0, "1")
		}},
		{"EncryptPDF", func(out string) (PDFActionResult, error) { return rt.EncryptPDF(ctx, src, out, "pw1", "pw2") }},
	}

	for _, op := range ops {
		if _, err := op.run(src); err == nil {
			t.Fatalf("%s must block overwriting source PDF", op.name)
		}
		first, err := op.run("")
		if err != nil {
			t.Fatalf("%s first run failed: %v", op.name, err)
		}
		second, err := op.run(first.OutputPath)
		if err != nil {
			t.Fatalf("%s second run failed: %v", op.name, err)
		}
		if second.OutputPath == first.OutputPath {
			t.Fatalf("%s must deduplicate existing output path, got same %s", op.name, second.OutputPath)
		}
	}
}
