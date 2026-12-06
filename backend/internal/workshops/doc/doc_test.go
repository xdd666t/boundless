package doc

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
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
