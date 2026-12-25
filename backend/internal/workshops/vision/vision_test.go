package vision

import (
	"context"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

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
