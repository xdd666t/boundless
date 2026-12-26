package netutil

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestDownloadFileSHA256AndZipSlipGuard(t *testing.T) {
	payload := []byte("mote-engine-binary-content")
	sumBytes := sha256.Sum256(payload)
	wantHash := hex.EncodeToString(sumBytes[:])

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(payload)
	}))
	defer srv.Close()

	client := NewClient(0)
	defer client.CloseIdleConnections()

	dir := t.TempDir()
	dest := filepath.Join(dir, "tool.bin")
	gotHash, err := client.DownloadFile(context.Background(), DownloadOptions{
		URLs:           []string{srv.URL},
		DestPath:       dest,
		ExpectedSHA256: wantHash,
	})
	if err != nil || gotHash != wantHash {
		t.Fatalf("expected clean verified download, got hash=%q err=%v", gotHash, err)
	}

	if _, badErr := client.DownloadFile(context.Background(), DownloadOptions{
		URLs:           []string{srv.URL},
		DestPath:       filepath.Join(dir, "bad.bin"),
		ExpectedSHA256: "0000000000000000000000000000000000000000000000000000000000000000",
	}); badErr == nil {
		t.Fatal("expected SHA-256 mismatch error")
	}

	// Verify Zip-Slip rejection
	evilZip := filepath.Join(dir, "evil.zip")
	f, err := os.Create(evilZip)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	w, err := zw.Create("../escape.txt")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = w.Write([]byte("pwn"))
	_ = zw.Close()
	_ = f.Close()

	if extractErr := SafeExtractZip(evilZip, filepath.Join(dir, "out")); extractErr == nil {
		t.Fatal("expected Zip-Slip traversal to be rejected")
	}
}

func TestDownloadFileRejectsHTMLAndFallsBack(t *testing.T) {
	payload := []byte("real-binary-bytes")
	sumBytes := sha256.Sum256(payload)
	wantHash := hex.EncodeToString(sumBytes[:])

	badMirror := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte("<html><body>Proxy Error</body></html>"))
	}))
	defer badMirror.Close()

	goodOrigin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/octet-stream")
		_, _ = w.Write(payload)
	}))
	defer goodOrigin.Close()

	client := NewClient(0)
	defer client.CloseIdleConnections()

	dir := t.TempDir()
	dest := filepath.Join(dir, "tool.exe")
	gotHash, err := client.DownloadFile(context.Background(), DownloadOptions{
		URLs:     []string{badMirror.URL, goodOrigin.URL},
		DestPath: dest,
	})
	if err != nil {
		t.Fatalf("expected fallback to origin after HTML mirror page, got err: %v", err)
	}
	if gotHash != wantHash {
		t.Fatalf("hash mismatch: got %s want %s", gotHash, wantHash)
	}

	// Only HTML source should fail
	if _, err = client.DownloadFile(context.Background(), DownloadOptions{
		URLs:     []string{badMirror.URL},
		DestPath: filepath.Join(dir, "only-html.exe"),
	}); err == nil {
		t.Fatal("expected HTML response to be rejected for binary download")
	}
}

func TestSafeJoinDestGuardsCrossPlatformTraversal(t *testing.T) {
	root := t.TempDir()
	cases := []struct {
		entry   string
		wantErr bool
	}{
		{"bin/tool.exe", false},
		{"..hidden-leading-dots.txt", false},
		{"../escape.txt", true},
		{`..\escape.txt`, true},
		{`sub\..\..\escape.txt`, true},
		{"/etc/passwd", true},
		{"", true},
	}
	for _, tc := range cases {
		_, err := safeJoinDest(root, tc.entry)
		if (err != nil) != tc.wantErr {
			t.Errorf("safeJoinDest(%q): err=%v wantErr=%v", tc.entry, err, tc.wantErr)
		}
	}
}

func TestDownloadProgressThrottleAndFinalCallback(t *testing.T) {
	chunk := make([]byte, 4096)
	const chunkCount = 40
	totalBytes := int64(len(chunk) * chunkCount)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Length", "163840")
		flusher, _ := w.(http.Flusher)
		for i := 0; i < chunkCount; i++ {
			_, _ = w.Write(chunk)
			if flusher != nil {
				flusher.Flush()
			}
		}
	}))
	defer srv.Close()

	client := NewClient(0)
	defer client.CloseIdleConnections()

	var mu sync.Mutex
	var calls [][2]int64
	_, err := client.DownloadFile(context.Background(), DownloadOptions{
		URLs:             []string{srv.URL},
		DestPath:         filepath.Join(t.TempDir(), "throttled.bin"),
		ProgressInterval: 200 * time.Millisecond,
		OnProgress: func(downloaded, total int64) {
			mu.Lock()
			calls = append(calls, [2]int64{downloaded, total})
			mu.Unlock()
		},
	})
	if err != nil {
		t.Fatalf("DownloadFile failed: %v", err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(calls) == 0 || len(calls) > 4 {
		t.Fatalf("expected throttled progress callbacks (1..4), got %d: %v", len(calls), calls)
	}
	last := calls[len(calls)-1]
	if last[0] != totalBytes || last[1] != totalBytes {
		t.Fatalf("expected final callback to report 100%% (%d/%d), got %v", totalBytes, totalBytes, last)
	}
}

func TestDownloadSlowStreamAndIdleTimeout(t *testing.T) {
	slowSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/octet-stream")
		flusher, _ := w.(http.Flusher)
		for i := 0; i < 4; i++ {
			_, _ = w.Write([]byte("chunk-data"))
			if flusher != nil {
				flusher.Flush()
			}
			if i < 3 {
				time.Sleep(40 * time.Millisecond)
			}
		}
	}))
	defer slowSrv.Close()

	client := NewClient(0)
	defer client.CloseIdleConnections()

	slowDest := filepath.Join(t.TempDir(), "slow.bin")
	if _, err := client.DownloadFile(context.Background(), DownloadOptions{
		URLs:        []string{slowSrv.URL},
		DestPath:    slowDest,
		IdleTimeout: 100 * time.Millisecond,
	}); err != nil {
		t.Fatalf("expected continuous slow stream (> idleTimeout total) to succeed, got %v", err)
	}

	stallSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/octet-stream")
		flusher, _ := w.(http.Flusher)
		_, _ = w.Write([]byte("start"))
		if flusher != nil {
			flusher.Flush()
		}
		<-r.Context().Done()
	}))
	defer stallSrv.Close()

	stallDir := t.TempDir()
	_, err := client.DownloadFile(context.Background(), DownloadOptions{
		URLs:        []string{stallSrv.URL},
		DestPath:    filepath.Join(stallDir, "stall.bin"),
		IdleTimeout: 80 * time.Millisecond,
	})
	if err == nil || !strings.Contains(err.Error(), "空闲超时") {
		t.Fatalf("expected idle timeout error for stalled stream, got %v", err)
	}
	entries, _ := os.ReadDir(stallDir)
	if len(entries) != 0 {
		t.Fatalf("expected temp part file cleaned up after idle timeout, found %v", entries)
	}
}

func TestDownloadRetryAndChunkedUnknownLengthProgress(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := hits.Add(1)
		if n == 1 {
			w.Header().Set("Retry-After", "0")
			http.Error(w, "temporary unavailable", http.StatusServiceUnavailable)
			return
		}
		// 强制 chunked 无 Content-Length（total == -1）
		w.Header().Set("Content-Type", "application/octet-stream")
		flusher, _ := w.(http.Flusher)
		for i := 0; i < 3; i++ {
			_, _ = w.Write(bytes.Repeat([]byte("D"), 1024))
			if flusher != nil {
				flusher.Flush()
			}
		}
	}))
	defer srv.Close()

	client := NewClient(0)
	defer client.CloseIdleConnections()

	var mu sync.Mutex
	var progress [][2]int64
	_, err := client.DownloadFile(context.Background(), DownloadOptions{
		URLs:             []string{srv.URL},
		DestPath:         filepath.Join(t.TempDir(), "retry.bin"),
		ProgressInterval: 10 * time.Millisecond,
		OnProgress: func(downloaded, total int64) {
			mu.Lock()
			progress = append(progress, [2]int64{downloaded, total})
			mu.Unlock()
		},
	})
	if err != nil {
		t.Fatalf("expected 503->200 retry to succeed, got %v", err)
	}
	if hits.Load() != 2 {
		t.Fatalf("expected exactly 2 HTTP attempts, got %d", hits.Load())
	}
	mu.Lock()
	defer mu.Unlock()
	if len(progress) == 0 || progress[len(progress)-1][0] != 3072 {
		t.Fatalf("expected chunked progress callbacks ending at 3072, got %v", progress)
	}
	for _, code := range []int{429, 502, 503, 504} {
		if !isRetryableHTTPStatus(code) {
			t.Fatalf("expected HTTP %d retryable", code)
		}
	}
}

func TestSafeExtractStopsAtRemainingTotalLimit(t *testing.T) {
	dir := t.TempDir()

	// 1. ZIP: 文件 1 = 600B，文件 2 = 800B，总上限 = 1000B -> 必须在剩余 400B 边界中止且删除文件 2
	zipPath := filepath.Join(dir, "cap.zip")
	zf, err := os.Create(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(zf)
	w1, _ := zw.Create("f1.bin")
	_, _ = w1.Write(bytes.Repeat([]byte("1"), 600))
	w2, _ := zw.Create("f2.bin")
	_, _ = w2.Write(bytes.Repeat([]byte("2"), 800))
	_ = zw.Close()
	_ = zf.Close()

	zipOut := filepath.Join(dir, "zip-out")
	if extractErr := safeExtractZipWithLimits(zipPath, zipOut, 2000, 1000); extractErr == nil || !strings.Contains(extractErr.Error(), "总解压体积") {
		t.Fatalf("expected zip total cap error, got %v", extractErr)
	}
	if _, statErr := os.Stat(filepath.Join(zipOut, "f2.bin")); !os.IsNotExist(statErr) {
		t.Fatalf("expected oversized partial f2.bin removed, err=%v", statErr)
	}

	// 2. TAR: 同样验证 remaining 上限
	var tarBuf bytes.Buffer
	tw := tar.NewWriter(&tarBuf)
	_ = tw.WriteHeader(&tar.Header{Name: "t1.bin", Mode: 0o644, Size: 600})
	_, _ = tw.Write(bytes.Repeat([]byte("a"), 600))
	_ = tw.WriteHeader(&tar.Header{Name: "t2.bin", Mode: 0o644, Size: 800})
	_, _ = tw.Write(bytes.Repeat([]byte("b"), 800))
	_ = tw.Close()

	tarOut := filepath.Join(dir, "tar-out")
	if extractErr := safeExtractTarReaderWithLimits(&tarBuf, tarOut, 2000, 1000); extractErr == nil || !strings.Contains(extractErr.Error(), "总解压体积") {
		t.Fatalf("expected tar total cap error, got %v", extractErr)
	}
	if _, statErr := os.Stat(filepath.Join(tarOut, "t2.bin")); !os.IsNotExist(statErr) {
		t.Fatalf("expected oversized partial t2.bin removed, err=%v", statErr)
	}
}

func TestSafeExtractExactMaxTotalAllowsEmptyFileAndBlocksOneByte(t *testing.T) {
	dir := t.TempDir()

	buildZip := func(name string, second []byte) string {
		p := filepath.Join(dir, name)
		f, err := os.Create(p)
		if err != nil {
			t.Fatal(err)
		}
		zw := zip.NewWriter(f)
		w1, _ := zw.Create("full.bin")
		_, _ = w1.Write(bytes.Repeat([]byte("z"), 1000))
		w2, _ := zw.Create("tail.bin")
		_, _ = w2.Write(second)
		_ = zw.Close()
		_ = f.Close()
		return p
	}

	buildTar := func(second []byte) *bytes.Buffer {
		var buf bytes.Buffer
		tw := tar.NewWriter(&buf)
		_ = tw.WriteHeader(&tar.Header{Name: "full.bin", Mode: 0o644, Size: 1000})
		_, _ = tw.Write(bytes.Repeat([]byte("t"), 1000))
		_ = tw.WriteHeader(&tar.Header{Name: "tail.bin", Mode: 0o644, Size: int64(len(second))})
		if len(second) > 0 {
			_, _ = tw.Write(second)
		}
		_ = tw.Close()
		return &buf
	}

	// ZIP: total == maxTotal 后允许 0B 空文件，拦截 1B 文件
	zipOKOut := filepath.Join(dir, "zip-exact-ok")
	if err := safeExtractZipWithLimits(buildZip("exact-ok.zip", nil), zipOKOut, 2000, 1000); err != nil {
		t.Fatalf("expected zip exact maxTotal + 0B file to succeed, got %v", err)
	}
	if info, err := os.Stat(filepath.Join(zipOKOut, "tail.bin")); err != nil || info.Size() != 0 {
		t.Fatalf("expected empty tail.bin extracted, info=%v err=%v", info, err)
	}

	zipFailOut := filepath.Join(dir, "zip-exact-fail")
	if err := safeExtractZipWithLimits(buildZip("exact-fail.zip", []byte("x")), zipFailOut, 2000, 1000); err == nil || !strings.Contains(err.Error(), "总解压体积") {
		t.Fatalf("expected zip exact maxTotal + 1B file rejected, got %v", err)
	}
	if _, err := os.Stat(filepath.Join(zipFailOut, "tail.bin")); !os.IsNotExist(err) {
		t.Fatalf("expected 1B overflow tail.bin removed, err=%v", err)
	}

	// TAR: total == maxTotal 后允许 0B 空文件，拦截 1B 文件
	tarOKOut := filepath.Join(dir, "tar-exact-ok")
	if err := safeExtractTarReaderWithLimits(buildTar(nil), tarOKOut, 2000, 1000); err != nil {
		t.Fatalf("expected tar exact maxTotal + 0B file to succeed, got %v", err)
	}
	if info, err := os.Stat(filepath.Join(tarOKOut, "tail.bin")); err != nil || info.Size() != 0 {
		t.Fatalf("expected empty tar tail.bin extracted, info=%v err=%v", info, err)
	}

	tarFailOut := filepath.Join(dir, "tar-exact-fail")
	if err := safeExtractTarReaderWithLimits(buildTar([]byte("y")), tarFailOut, 2000, 1000); err == nil || !strings.Contains(err.Error(), "总解压体积") {
		t.Fatalf("expected tar exact maxTotal + 1B file rejected, got %v", err)
	}
	if _, err := os.Stat(filepath.Join(tarFailOut, "tail.bin")); !os.IsNotExist(err) {
		t.Fatalf("expected 1B overflow tar tail.bin removed, err=%v", err)
	}
}
