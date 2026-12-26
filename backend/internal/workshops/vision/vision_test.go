package vision

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"hash/crc32"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/contract"
	"github.com/xdd666t/boundless/backend/internal/core/jobs"
)

func TestMain(m *testing.M) {
	if os.Getenv("BOUNDLESS_TEST_FAKE_UPSCAYL") == "1" {
		var inPath, outPath string
		for i := 1; i+1 < len(os.Args); i++ {
			if os.Args[i] == "-i" {
				inPath = os.Args[i+1]
			}
			if os.Args[i] == "-o" {
				outPath = os.Args[i+1]
			}
		}
		if strings.Contains(strings.ToLower(inPath), "b.png") {
			_ = os.WriteFile(outPath, []byte("partial"), 0o600)
			os.Exit(2)
		}
		_ = os.WriteFile(outPath, []byte("ok-image"), 0o600)
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func TestVisionInspectResizeAndConvert(t *testing.T) {
	dir := t.TempDir()
	srcPath := filepath.Join(dir, "sample.png")

	img := image.NewRGBA(image.Rect(0, 0, 320, 200))
	for y := 0; y < 200; y++ {
		for x := 0; x < 320; x++ {
			img.Set(x, y, color.RGBA{R: uint8(x % 255), G: uint8(y % 255), B: 180, A: 255})
		}
	}
	f, err := os.Create(srcPath)
	if err != nil {
		t.Fatal(err)
	}
	if err = png.Encode(f, img); err != nil {
		_ = f.Close()
		t.Fatal(err)
	}
	_ = f.Close()

	rt := NewRuntime(nil, nil, nil)
	ctx := context.Background()

	insp, err := rt.InspectImage(ctx, srcPath)
	if err != nil {
		t.Fatalf("InspectImage failed: %v", err)
	}
	if insp.Width != 320 || insp.Height != 200 || insp.PreviewData == "" {
		t.Fatalf("unexpected inspect result: %+v", insp)
	}

	res, err := rt.ProcessBatch(ctx, BatchProcessRequest{
		InputPaths:    []string{srcPath},
		OutputDir:     dir,
		TargetFormat:  "jpeg",
		Quality:       80,
		MaxWidth:      160,
		StripMetadata: true,
	})
	if err != nil {
		t.Fatalf("ProcessBatch failed: %v", err)
	}
	if res.Succeeded != 1 || len(res.Items) != 1 {
		t.Fatalf("expected 1 succeeded item, got %+v", res)
	}
	if res.Items[0].Width != 160 || res.Items[0].Height != 100 {
		t.Fatalf("expected resized 160x100, got %dx%d", res.Items[0].Width, res.Items[0].Height)
	}
	if _, statErr := os.Stat(res.Items[0].OutputPath); statErr != nil {
		t.Fatalf("output file missing: %v", statErr)
	}

	saved, err := rt.SaveBlob(SaveBlobRequest{
		DataBase64: "data:text/plain;base64,aGVsbG8gbW90ZQ==",
		FileName:   "../unsafe:name.txt",
		OutputDir:  dir,
	})
	if err != nil {
		t.Fatalf("SaveBlob failed: %v", err)
	}
	if saved.FileName != "unsafe_name.txt" || saved.SizeBytes != 10 {
		t.Fatalf("unexpected SaveBlob result: %+v", saved)
	}
	if _, statErr := os.Stat(saved.Path); statErr != nil {
		t.Fatalf("saved blob file missing: %v", statErr)
	}
}

func TestDeduplicatePathOver999AndBoundlessDefaults(t *testing.T) {
	if got := sanitizeFileName(".."); got != "boundless_export.png" {
		t.Fatalf("expected boundless_export.png fallback, got %s", got)
	}
	dir := t.TempDir()
	base := filepath.Join(dir, "img.png")
	_ = os.WriteFile(base, []byte("0"), 0o600)
	for i := 1; i <= 999; i++ {
		_ = os.WriteFile(filepath.Join(dir, fmt.Sprintf("img_%d.png", i)), []byte("x"), 0o600)
	}
	fallback := deduplicatePath(base)
	if fallback == base {
		t.Fatalf("expected timestamp fallback after 999 collisions, got %s", fallback)
	}
	if _, err := os.Stat(fallback); !os.IsNotExist(err) {
		t.Fatalf("expected fallback path %s not to exist", fallback)
	}

	// 验证 ProcessBatch 默认输出后缀为 _boundless
	src := filepath.Join(dir, "origin.png")
	img := image.NewRGBA(image.Rect(0, 0, 16, 16))
	f, err := os.Create(src)
	if err != nil {
		t.Fatal(err)
	}
	_ = png.Encode(f, img)
	_ = f.Close()
	rt := NewRuntime(nil, nil, nil)
	res, err := rt.ProcessBatch(context.Background(), BatchProcessRequest{
		InputPaths:   []string{src},
		OutputDir:    dir,
		TargetFormat: "png",
	})
	if err != nil || len(res.Items) != 1 || !strings.Contains(filepath.Base(res.Items[0].OutputPath), "_boundless") {
		t.Fatalf("expected default _boundless suffix, got %+v err=%v", res, err)
	}
}

func TestSubmitAIUpscaleBatchAtomicTempAndPartialProgress(t *testing.T) {
	dir := t.TempDir()
	outDir := filepath.Join(dir, "out")
	_ = os.MkdirAll(outDir, 0o755)

	inA := filepath.Join(dir, "a.png")
	inB := filepath.Join(dir, "b.png")
	inC := filepath.Join(dir, "c.png")
	for _, p := range []string{inA, inB, inC} {
		if err := os.WriteFile(p, []byte("src"), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	binPath, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("BOUNDLESS_TEST_FAKE_UPSCAYL", "1")

	jm := jobs.NewManager(nil, 2, nil)
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = jm.Shutdown(ctx)
	}()

	rt := NewRuntime(func(engineID string) (string, bool) {
		if engineID == "upscayl-ncnn" {
			return binPath, true
		}
		return "", false
	}, jm, nil)

	rec, err := rt.SubmitAIUpscaleBatch(BatchUpscaleRequest{
		InputPaths:   []string{inA, inB, inC},
		OutputDir:    outDir,
		Scale:        4,
		OutputFormat: "png",
	})
	if err != nil {
		t.Fatalf("SubmitAIUpscaleBatch submit failed: %v", err)
	}

	var final jobs.JobRecord
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		for _, j := range jm.Snapshot() {
			if j.ID == rec.ID {
				final = j
			}
		}
		if final.Status == jobs.StatusFailed || final.Status == jobs.StatusSucceeded {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	if final.Status != jobs.StatusFailed {
		t.Fatalf("expected failed job on b.png, got %+v", final)
	}
	if !strings.Contains(final.ErrorMessage, "已完成前 1/3 张") {
		t.Fatalf("expected partial progress message '已完成前 1/3 张', got %q", final.ErrorMessage)
	}

	entries, _ := os.ReadDir(outDir)
	var names []string
	for _, e := range entries {
		names = append(names, e.Name())
	}
	if len(names) != 1 || names[0] != "a_upscale_4x.png" {
		t.Fatalf("expected only a_upscale_4x.png with zero temp/partial leftover, got %v", names)
	}
}

type stubVisionRegistrar struct {
	authOK bool
}

func (s stubVisionRegistrar) Register(string, contract.HandlerFunc)              {}
func (s stubVisionRegistrar) RegisterHTTPHandler(string, http.HandlerFunc)       {}
func (s stubVisionRegistrar) CheckAuth(*http.Request) bool                       { return s.authOK }
func (s stubVisionRegistrar) CheckAuthHeaderOnly(*http.Request) bool             { return s.authOK }
func (s stubVisionRegistrar) BaseURL() string                                    { return "http://127.0.0.1:0" }
func (s stubVisionRegistrar) AllowCORSHeaders(...string)                         {}

func buildHeaderOnlyPNG(width, height uint32) []byte {
	var buf bytes.Buffer
	buf.Write([]byte{137, 80, 78, 71, 13, 10, 26, 10}) // PNG signature
	var ihdr bytes.Buffer
	ihdr.WriteString("IHDR")
	_ = binary.Write(&ihdr, binary.BigEndian, width)
	_ = binary.Write(&ihdr, binary.BigEndian, height)
	ihdr.Write([]byte{8, 2, 0, 0, 0}) // 8-bit RGB
	_ = binary.Write(&buf, binary.BigEndian, uint32(13))
	buf.Write(ihdr.Bytes())
	_ = binary.Write(&buf, binary.BigEndian, crc32.ChecksumIEEE(ihdr.Bytes()))
	return buf.Bytes()
}

func TestVisionRound4SafetyAndSVGSandbox(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "origin.png")
	img := image.NewRGBA(image.Rect(0, 0, 24, 24))
	img.Set(2, 2, color.RGBA{R: 37, G: 99, B: 235, A: 255})
	f, err := os.Create(src)
	if err != nil {
		t.Fatal(err)
	}
	if err = png.Encode(f, img); err != nil {
		_ = f.Close()
		t.Fatal(err)
	}
	_ = f.Close()

	origBytes, _ := os.ReadFile(src)
	origSum := sha256.Sum256(origBytes)
	origHex := hex.EncodeToString(origSum[:])

	binPath, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("BOUNDLESS_TEST_FAKE_UPSCAYL", "1")
	jm := jobs.NewManager(nil, 2, nil)
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = jm.Shutdown(ctx)
	}()

	rt := NewRuntime(func(engineID string) (string, bool) {
		if engineID == "upscayl-ncnn" {
			return binPath, true
		}
		return "", false
	}, jm, nil)

	// 1. 默认后缀连续跑两次均不覆写原图且去重生成两个产物；direct processOne 拒绝空后缀同路径覆写
	r1, err := rt.ProcessBatch(context.Background(), BatchProcessRequest{InputPaths: []string{src}, OutputDir: dir, TargetFormat: "png"})
	if err != nil || r1.Succeeded != 1 {
		t.Fatalf("first ProcessBatch failed: %+v err=%v", r1, err)
	}
	r2, err := rt.ProcessBatch(context.Background(), BatchProcessRequest{InputPaths: []string{src}, OutputDir: dir, TargetFormat: "png"})
	if err != nil || r2.Succeeded != 1 {
		t.Fatalf("second ProcessBatch failed: %+v err=%v", r2, err)
	}
	if r1.Items[0].OutputPath == r2.Items[0].OutputPath {
		t.Fatalf("expected deduplicated outputs, got same %s", r1.Items[0].OutputPath)
	}
	sameItem := rt.processOne(src, dir, "png", 85, 0, 0, "", false)
	if sameItem.Error == "" || !strings.Contains(sameItem.Error, "不能与原图相同") {
		t.Fatalf("expected same-path overwrite rejection, got %+v", sameItem)
	}
	afterBytes, _ := os.ReadFile(src)
	afterSum := sha256.Sum256(afterBytes)
	if hex.EncodeToString(afterSum[:]) != origHex {
		t.Fatalf("source image SHA-256 mutated")
	}

	// 2. SubmitAIUpscale 拒绝与原图同路径，且同名重复提交通过临时文件+原子重命名去重不残留
	if _, err := rt.SubmitAIUpscale(AIUpscaleRequest{InputPath: src, OutputPath: src, Scale: 4}); err == nil {
		t.Fatal("expected SubmitAIUpscale to block same-path overwrite")
	}
	upDir := filepath.Join(dir, "up")
	_ = os.MkdirAll(upDir, 0o755)
	targetUp := filepath.Join(upDir, "out.png")
	waitUpscale := func(id string) jobs.JobRecord {
		deadline := time.Now().Add(5 * time.Second)
		for time.Now().Before(deadline) {
			for _, j := range jm.Snapshot() {
				if j.ID == id && (j.Status == jobs.StatusSucceeded || j.Status == jobs.StatusFailed) {
					return j
				}
			}
			time.Sleep(15 * time.Millisecond)
		}
		t.Fatalf("upscale job %s timed out", id)
		return jobs.JobRecord{}
	}
	u1, err := rt.SubmitAIUpscale(AIUpscaleRequest{InputPath: src, OutputPath: targetUp, Scale: 4})
	if err != nil {
		t.Fatal(err)
	}
	j1 := waitUpscale(u1.ID)
	u2, err := rt.SubmitAIUpscale(AIUpscaleRequest{InputPath: src, OutputPath: targetUp, Scale: 4})
	if err != nil {
		t.Fatal(err)
	}
	j2 := waitUpscale(u2.ID)
	if j1.Status != jobs.StatusSucceeded || j2.Status != jobs.StatusSucceeded || j1.OutputPath == j2.OutputPath {
		t.Fatalf("expected two distinct succeeded upscale outputs, got j1=%+v j2=%+v", j1, j2)
	}
	upEntries, _ := os.ReadDir(upDir)
	for _, ent := range upEntries {
		if strings.Contains(ent.Name(), ".mote-upscale-") {
			t.Fatalf("unexpected temp file leftover: %s", ent.Name())
		}
	}

	// 3. 超大尺寸 PNG 头（20000×10）在 DecodeConfig 阶段被拒绝
	bombPath := filepath.Join(dir, "bomb.png")
	if err = os.WriteFile(bombPath, buildHeaderOnlyPNG(20000, 10), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err = rt.InspectImage(context.Background(), bombPath); err == nil || !strings.Contains(err.Error(), "尺寸超出安全上限") {
		t.Fatalf("expected InspectImage dimension cap error, got %v", err)
	}
	bombRes := rt.processOne(bombPath, dir, "png", 85, 0, 0, "_b", false)
	if !strings.Contains(bombRes.Error, "尺寸超出安全上限") {
		t.Fatalf("expected processOne dimension cap error, got %+v", bombRes)
	}

	// 4. handleOnlineBinary 对 SVG 输出 CSP sandbox 与 Content-Disposition: attachment 且保留 nosniff
	tok := rt.Online().tokens.Issue(assetTokenEntry{})
	svgPayload := []byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`)
	rt.Online().lru.Set(tok+":o", OnlineBinaryResult{
		Bytes:    svgPayload,
		MimeType: "image/svg+xml",
		Ext:      "svg",
		Size:     len(svgPayload),
	})
	req := httptest.NewRequest(http.MethodGet, "/api/vision/online-binary?token="+tok, nil)
	rec := httptest.NewRecorder()
	rt.handleOnlineBinary(stubVisionRegistrar{authOK: true}, rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for SVG binary, got %d body=%s", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing nosniff header")
	}
	if csp := rec.Header().Get("Content-Security-Policy"); !strings.Contains(csp, "sandbox") {
		t.Fatalf("expected CSP sandbox header, got %q", csp)
	}
	if cd := rec.Header().Get("Content-Disposition"); cd != "attachment" {
		t.Fatalf("expected Content-Disposition attachment for SVG, got %q", cd)
	}

	// 5. WriteExactPath 拒绝相对路径与目录；decodeVisionHeaderValue 保留非法 % 与 '+'
	if _, err := rt.WriteExactPath("relative/out.png", []byte("png")); err == nil {
		t.Fatal("expected WriteExactPath to reject relative path")
	}
	if _, err := rt.WriteExactPath(dir, []byte("png")); err == nil {
		t.Fatal("expected WriteExactPath to reject directory path")
	}
	if got := decodeVisionHeaderValue("100%bad.png"); got != "100%bad.png" {
		t.Fatalf("expected literal 100%%bad.png, got %q", got)
	}
	if got := decodeVisionHeaderValue("a+b.png"); got != "a+b.png" {
		t.Fatalf("expected '+' preserved in a+b.png, got %q", got)
	}
	if got := decodeVisionHeaderValue("%FF%FE"); got != "%FF%FE" {
		t.Fatalf("expected invalid UTF-8 escaped header preserved, got %q", got)
	}
}
