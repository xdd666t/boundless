package vision

import (
	"context"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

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
