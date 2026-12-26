package engines

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	goruntime "runtime"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/xdd666t/boundless/backend/internal/core/foundation"
	netutil "github.com/xdd666t/boundless/backend/internal/core/http"
	"github.com/xdd666t/boundless/backend/internal/core/jobs"
	"github.com/xdd666t/boundless/backend/internal/core/logging"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
)

func newTestRuntime(t *testing.T, maxConcurrent int) (*Runtime, *jobs.Manager, string) {
	t.Helper()
	dir := t.TempDir()
	paths, err := foundation.ResolveAppPaths(filepath.Join(dir, "data"))
	if err != nil {
		t.Fatal(err)
	}
	store, err := persistence.OpenStore(paths.DBPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })

	httpClient := netutil.NewClient(0)
	t.Cleanup(httpClient.CloseIdleConnections)

	jobMgr := jobs.NewManager(store, maxConcurrent, nil)
	t.Cleanup(func() { _ = jobMgr.Shutdown(context.Background()) })

	rt := NewRuntime(paths, store, httpClient, jobMgr, logging.NewLogger(100), nil, nil)
	return rt, jobMgr, dir
}

func waitForJobTerminal(t *testing.T, mgr *jobs.Manager, jobID string, timeout time.Duration) jobs.JobRecord {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		for _, rec := range mgr.Snapshot() {
			if rec.ID == jobID && rec.Status != jobs.StatusQueued && rec.Status != jobs.StatusRunning {
				return rec
			}
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for job %s to finish", jobID)
	return jobs.JobRecord{}
}

func buildZipBytes(t *testing.T, files map[string][]byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, content := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = w.Write(content); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestEngineHubProbeAndBindCustomPath(t *testing.T) {
	rt, _, dir := newTestRuntime(t, 2)
	snap := rt.Snapshot()
	if snap.TotalCount < 10 {
		t.Fatalf("expected full engine catalog, got %d", snap.TotalCount)
	}

	// 内置引擎（pdfcpu / age）必须默认处于 builtin 就绪态
	builtinReady := 0
	for _, e := range snap.Engines {
		if e.Spec.Tier == "builtin" && e.Status == "builtin" {
			builtinReady++
		}
	}
	if builtinReady < 2 {
		t.Fatalf("expected >=2 builtin engines ready, got %d", builtinReady)
	}

	// 内置引擎禁止绑定外部路径与卸载
	badTxt := filepath.Join(dir, "not-an-engine.txt")
	if err := os.WriteFile(badTxt, []byte("plain text"), 0o644); err != nil {
		t.Fatal(err)
	}
	var fakeBin string
	if goruntime.GOOS == "windows" {
		fakeBin = filepath.Join(dir, "ffmpeg.cmd")
		if err := os.WriteFile(fakeBin, []byte("@echo off\r\necho ffmpeg version stub-6.1\r\n"), 0o755); err != nil {
			t.Fatal(err)
		}
	} else {
		fakeBin = filepath.Join(dir, "ffmpeg")
		if err := os.WriteFile(fakeBin, []byte("#!/bin/sh\necho 'ffmpeg version stub-6.1'\n"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := rt.BindCustomPath(context.Background(), "pdfcpu-builtin", fakeBin); err == nil {
		t.Fatal("expected BindCustomPath on builtin engine to fail")
	}
	if _, err := rt.Uninstall("pdfcpu-builtin"); err == nil {
		t.Fatal("expected Uninstall on builtin engine to fail")
	}
	if _, err := rt.Install("pdfcpu-builtin"); err == nil {
		t.Fatal("expected Install on builtin engine to fail")
	}

	// 目录、不存在的文件、纯文本伪造文件禁止绑定（且不得置为 ready）
	if _, err := rt.BindCustomPath(context.Background(), "ffmpeg", dir); err == nil {
		t.Fatal("expected BindCustomPath on directory to fail")
	}
	if _, err := rt.BindCustomPath(context.Background(), "ffmpeg", filepath.Join(dir, "missing.exe")); err == nil {
		t.Fatal("expected BindCustomPath on missing file to fail")
	}
	if snapAfterBad, err := rt.BindCustomPath(context.Background(), "ffmpeg", badTxt); err == nil {
		t.Fatal("expected BindCustomPath on not-an-engine.txt to fail")
	} else {
		for _, e := range snapAfterBad.Engines {
			if e.Spec.ID == "ffmpeg" && e.Status == "ready" {
				t.Fatalf("ffmpeg must not become ready after rejecting %s", badTxt)
			}
		}
	}

	// 绑定自定义本机可执行路径必须立即生效并持久化
	updated, err := rt.BindCustomPath(context.Background(), "ffmpeg", fakeBin)
	if err != nil {
		t.Fatalf("BindCustomPath failed: %v", err)
	}
	resolved, ok := rt.ResolveBinary("ffmpeg")
	if !ok || resolved != fakeBin {
		t.Fatalf("expected resolved binary %q, got %q (ok=%v)", fakeBin, resolved, ok)
	}
	if updated.ReadyCount < snap.ReadyCount {
		t.Fatalf("ready count should not drop after bind")
	}

	// 留空应清除自定义绑定
	if _, err = rt.BindCustomPath(context.Background(), "ffmpeg", ""); err != nil {
		t.Fatalf("clear custom path failed: %v", err)
	}
	if got, _ := rt.ResolveBinary("ffmpeg"); got == fakeBin {
		t.Fatalf("expected custom path %q to be cleared", fakeBin)
	}
}

func TestInstallGitHubZipAndUninstallFlow(t *testing.T) {
	rt, jobMgr, _ := newTestRuntime(t, 2)

	zipData := buildZipBytes(t, map[string][]byte{
		"ripgrep-16.0.0/rg.exe": []byte("stub-rg-binary"),
		"ripgrep-16.0.0/rg":     []byte("stub-rg-unix"),
	})
	sum := sha256.Sum256(zipData)
	shaHex := hex.EncodeToString(sum[:])

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/BurntSushi/ripgrep/releases/latest":
			resp := ghReleaseResp{
				TagName: "16.0.0",
				Assets: []ghReleaseAsset{
					// 故意把 .sha256 伴生文件排在前面，验证不会被误匹配
					{
						Name:               "ripgrep-16.0.0-x86_64-pc-windows-msvc.zip.sha256",
						BrowserDownloadURL: srv.URL + "/bad.sha256",
					},
					{
						Name:               "ripgrep-16.0.0-x86_64-pc-windows-msvc.zip",
						BrowserDownloadURL: srv.URL + "/rg.zip",
						Digest:             "sha256:" + shaHex,
					},
				},
			}
			_ = json.NewEncoder(w).Encode(resp)
		case "/rg.zip":
			w.Header().Set("Content-Type", "application/zip")
			_, _ = w.Write(zipData)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	rt.githubAPIBase = srv.URL

	jobRec, err := rt.Install("ripgrep")
	if err != nil {
		t.Fatalf("Install ripgrep failed: %v", err)
	}
	doneRec := waitForJobTerminal(t, jobMgr, jobRec.ID, 5*time.Second)
	if doneRec.Status != jobs.StatusSucceeded {
		t.Fatalf("expected ripgrep install to succeed, got status=%s err=%s", doneRec.Status, doneRec.ErrorMessage)
	}

	binPath, ok := rt.ResolveBinary("ripgrep")
	if !ok || !strings.Contains(strings.ToLower(binPath), "rg") {
		t.Fatalf("expected managed rg binary to resolve, got %q (ok=%v)", binPath, ok)
	}

	// 卸载受管目录后，托管文件必须彻底移除
	if _, err = rt.Uninstall("ripgrep"); err != nil {
		t.Fatalf("Uninstall ripgrep failed: %v", err)
	}
	if _, statErr := os.Stat(filepath.Join(rt.paths.EnginesDir, "ripgrep")); !os.IsNotExist(statErr) {
		t.Fatalf("expected managed ripgrep directory removed, statErr=%v", statErr)
	}
}

func TestInstallExifToolDynamicVersionAndRename(t *testing.T) {
	rt, jobMgr, _ := newTestRuntime(t, 2)

	zipData := buildZipBytes(t, map[string][]byte{
		"exiftool-13.99_64/exiftool(-k).exe":        []byte("stub-exiftool"),
		"exiftool-13.99_64/exiftool_files/perl.dll": []byte("stub-perl"),
	})

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/ver.txt":
			_, _ = w.Write([]byte("13.99\n"))
		case "/files/exiftool-13.99_64.zip/download":
			w.Header().Set("Content-Type", "application/octet-stream")
			_, _ = w.Write(zipData)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	rt.exiftoolVerURL = srv.URL + "/ver.txt"
	rt.exiftoolURLTpl = srv.URL + "/files/exiftool-%s_64.zip/download"

	jobRec, err := rt.Install("exiftool")
	if err != nil {
		t.Fatalf("Install exiftool failed: %v", err)
	}
	doneRec := waitForJobTerminal(t, jobMgr, jobRec.ID, 5*time.Second)
	if doneRec.Status != jobs.StatusSucceeded {
		t.Fatalf("expected exiftool install succeeded, got %s (%s)", doneRec.Status, doneRec.ErrorMessage)
	}
	if !strings.EqualFold(filepath.Base(doneRec.OutputPath), "exiftool.exe") {
		t.Fatalf("expected exiftool(-k).exe normalized to exiftool.exe, got %q", doneRec.OutputPath)
	}
}

func TestInstallConcurrentGuardAndQueuedCancelSelfHeal(t *testing.T) {
	// 仅 1 个并发槽位：先占满槽位，确保引擎安装任务处于 queued 状态
	rt, jobMgr, _ := newTestRuntime(t, 1)
	releaseBlocker := make(chan struct{})
	blockerStarted := make(chan struct{})
	jobMgr.Submit("test.blocker", "blocker", func(ctx context.Context, _ jobs.Reporter) (string, error) {
		close(blockerStarted)
		select {
		case <-releaseBlocker:
		case <-ctx.Done():
		}
		return "", nil
	})
	<-blockerStarted

	// 并发调用 5 次 Install("ripgrep")，只允许成功提交 1 次（防 TOCTOU）
	var wg sync.WaitGroup
	var mu sync.Mutex
	var succeeded []jobs.JobRecord
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rec, err := rt.Install("ripgrep")
			if err == nil {
				mu.Lock()
				succeeded = append(succeeded, rec)
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if len(succeeded) != 1 {
		t.Fatalf("expected exactly 1 concurrent Install to succeed, got %d", len(succeeded))
	}

	// 安装进行中/排队中必须拒绝卸载
	if _, err := rt.Uninstall("ripgrep"); err == nil {
		t.Fatal("expected Uninstall during active install to be rejected")
	}

	// 在排队中取消安装任务（runner 不会被执行），Rescan 与后续重装必须自动自愈不卡死
	if !jobMgr.Cancel(succeeded[0].ID) {
		t.Fatal("expected queued install job to cancel")
	}
	waitForJobTerminal(t, jobMgr, succeeded[0].ID, 3*time.Second)
	close(releaseBlocker)

	snap := rt.Rescan()
	for _, e := range snap.Engines {
		if e.Spec.ID == "ripgrep" && e.Status == "installing" {
			t.Fatalf("expected ripgrep to self-heal out of installing state after queued cancel")
		}
	}
}

func TestInstallFastFailureDoesNotStickInstalling(t *testing.T) {
	rt, jobMgr, _ := newTestRuntime(t, 2)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "rate limited", http.StatusTooManyRequests)
	}))
	defer srv.Close()
	rt.githubAPIBase = srv.URL

	jobRec, err := rt.Install("pandoc")
	if err != nil {
		t.Fatalf("Install pandoc returned sync err: %v", err)
	}
	done := waitForJobTerminal(t, jobMgr, jobRec.ID, 5*time.Second)
	if done.Status != jobs.StatusFailed {
		t.Fatalf("expected failed status on 429, got %s", done.Status)
	}
	if !strings.Contains(done.ErrorMessage, "速率限制") {
		t.Fatalf("expected rate-limit hint in error message, got %q", done.ErrorMessage)
	}

	// 确认不会残留 installing 标记，可立即重试
	snap := rt.Rescan()
	for _, e := range snap.Engines {
		if e.Spec.ID == "pandoc" && e.Status == "installing" {
			t.Fatal("pandoc remained stuck in installing after fast failure")
		}
	}
}

func TestMatchReleaseAssetAndHelpers(t *testing.T) {
	assets := []ghReleaseAsset{
		{Name: "ripgrep-16.0.0-x86_64-pc-windows-msvc.zip.sha256", BrowserDownloadURL: "https://ex/sha"},
		{Name: "ripgrep-16.0.0-x86_64-pc-windows-msvc.zip.asc", BrowserDownloadURL: "https://ex/asc"},
		{Name: "ripgrep-16.0.0-x86_64-pc-windows-msvc.zip", BrowserDownloadURL: "https://ex/zip"},
	}
	got, ok := matchReleaseAsset(assets, "x86_64-pc-windows-msvc.zip")
	if !ok || got.Name != "ripgrep-16.0.0-x86_64-pc-windows-msvc.zip" {
		t.Fatalf("unexpected matched asset: ok=%v got=%+v", ok, got)
	}

	// URL 文件名解析（支持 SourceForge /download 与 query 参数）
	if name := resolveAssetNameFromURL("https://sourceforge.net/projects/exiftool/files/exiftool-13.65_64.zip/download?use_mirror=net", "exiftool"); name != "exiftool-13.65_64.zip" {
		t.Fatalf("unexpected resolved asset name: %q", name)
	}

	// 二进制优先级查找必须遵循 BinaryNames 顺序而非字母序
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "7za.exe"), []byte("a"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, "7zz.exe"), []byte("z"), 0o755)
	picked := findBinaryInDir(dir, []string{"7zz.exe", "7za.exe"})
	if !strings.EqualFold(filepath.Base(picked), "7zz.exe") {
		t.Fatalf("expected 7zz.exe by priority, got %q", picked)
	}

	// UTF-8 中文截断不得产生非法字符
	longCN := strings.Repeat("开源引擎版本信息测试", 12)
	trunc := truncateRunes(longCN, 20)
	if !utf8.ValidString(trunc) {
		t.Fatalf("truncateRunes produced invalid UTF-8: %q", trunc)
	}

	// 7z 清单安全校验：必须拦截路径穿越与符号链接
	if err := validate7zListing("Path = bin/app.exe\nSize = 1024\n"); err != nil {
		t.Fatalf("expected clean 7z listing to pass, got %v", err)
	}
	if err := validate7zListing("Path = ../evil.exe\nSize = 100\n"); err == nil {
		t.Fatal("expected 7z traversal path to be rejected")
	}
	if err := validate7zListing("Path = link\nSymbolic Link = /etc/passwd\n"); err == nil {
		t.Fatal("expected 7z symlink to be rejected")
	}

	// 不支持的压缩格式必须报错，不可当作裸文件静默写入
	rt, _, _ := newTestRuntime(t, 1)
	dummy := filepath.Join(dir, "pkg.tar.xz")
	_ = os.WriteFile(dummy, []byte("xz-bytes"), 0o644)
	if err := rt.extractOrStageFile(context.Background(), dummy, "typst-linux.tar.xz", filepath.Join(dir, "stage"), 0o755); err == nil {
		t.Fatal("expected unsupported .tar.xz archive to fail with clear error")
	}
}

func TestSwapDirAtomicallyPreservesExistingOnFailure(t *testing.T) {
	dir := t.TempDir()
	finalDir := filepath.Join(dir, "engine")
	stageDir := filepath.Join(dir, "stage")
	_ = os.MkdirAll(finalDir, 0o755)
	_ = os.MkdirAll(stageDir, 0o755)
	_ = os.WriteFile(filepath.Join(finalDir, "v1.txt"), []byte("v1"), 0o644)
	_ = os.WriteFile(filepath.Join(stageDir, "v2.txt"), []byte("v2"), 0o644)

	if err := swapDirAtomically(stageDir, finalDir); err != nil {
		t.Fatalf("swapDirAtomically failed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(finalDir, "v2.txt")); err != nil {
		t.Fatalf("expected v2.txt after swap, got %v", err)
	}

	// 如果 stageDir 不存在，原有 finalDir 必须完好回滚
	if err := swapDirAtomically(filepath.Join(dir, "nonexistent-stage"), finalDir); err == nil {
		t.Fatal("expected swap with missing stageDir to fail")
	}
	if _, err := os.Stat(filepath.Join(finalDir, "v2.txt")); err != nil {
		t.Fatalf("expected existing finalDir restored after failed swap, got %v", err)
	}
}

func TestModelDirResolveAndUninstall(t *testing.T) {
	rt, _, _ := newTestRuntime(t, 2)
	modelDir := filepath.Join(rt.modelsRootDir(), "sherpa-silero-vad")
	if err := os.MkdirAll(modelDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(modelDir, "silero_vad.onnx"), []byte("onnx-stub"), 0o644); err != nil {
		t.Fatal(err)
	}

	snap := rt.Rescan()
	foundReady := false
	for _, m := range snap.Models {
		if m.Spec.ID == "sherpa-silero-vad" && m.Status == "ready" && m.CanUninstall {
			foundReady = true
		}
	}
	if !foundReady {
		t.Fatal("expected sherpa-silero-vad model detected as ready")
	}

	resolved, ok := rt.ResolveModelDir("sherpa-silero-vad")
	if !ok || resolved != modelDir {
		t.Fatalf("expected ResolveModelDir=%q, got %q (ok=%v)", modelDir, resolved, ok)
	}

	// 正在安装时，ResolveModelDir 必须返回 false 且禁止卸载
	rt.mu.Lock()
	rt.installing["model:sherpa-silero-vad"] = installPendingMarker
	rt.mu.Unlock()
	if _, activeOK := rt.ResolveModelDir("sherpa-silero-vad"); activeOK {
		t.Fatal("expected ResolveModelDir false while model is installing")
	}
	if _, err := rt.UninstallModel("sherpa-silero-vad"); err == nil {
		t.Fatal("expected UninstallModel rejected while installing")
	}
	rt.mu.Lock()
	delete(rt.installing, "model:sherpa-silero-vad")
	rt.mu.Unlock()

	if _, err := rt.UninstallModel("sherpa-silero-vad"); err != nil {
		t.Fatalf("UninstallModel failed: %v", err)
	}
	if _, ok = rt.ResolveModelDir("sherpa-silero-vad"); ok {
		t.Fatal("expected model unavailable after UninstallModel")
	}
}

func TestValidate7zListingBlocksHardLinkAndAlternateStream(t *testing.T) {
	if err := validate7zListing("Path = safe/file.txt\nSize = 100\nAlternate Stream = -\n"); err != nil {
		t.Fatalf("expected clean listing with Alternate Stream = - to pass, got %v", err)
	}
	if err := validate7zListing("Path = link.txt\nHard Link = target.txt\n"); err == nil {
		t.Fatal("expected Hard Link entry to be rejected")
	}
	if err := validate7zListing("Path = ads.txt\nAlternate Stream = +\n"); err == nil {
		t.Fatal("expected Alternate Stream = + entry to be rejected")
	}
	if err := validate7zListing("Path = ads2.txt\nAlternate Stream = secret\n"); err == nil {
		t.Fatal("expected named Alternate Stream entry to be rejected")
	}
}

func TestIsDisallowedEngineExt(t *testing.T) {
	for _, p := range []string{"a.txt", "b.md", "c.JSON", "d.yaml", "e.yml", "f.log", "g.csv"} {
		if !isDisallowedEngineExt(p) {
			t.Fatalf("expected %s to be disallowed", p)
		}
	}
	if isDisallowedEngineExt("ffmpeg.exe") || isDisallowedEngineExt("rg") {
		t.Fatal("expected executable paths to be allowed")
	}
}

func TestRound3CancelNoLastError7zPreflightFlagsAndCustomPathMissing(t *testing.T) {
	rt, jobMgr, dir := newTestRuntime(t, 2)

	// 1. 取消下载不留 lastError、不标红为 error
	startedDL := make(chan struct{}, 1)
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/BurntSushi/ripgrep/releases/latest":
			_ = json.NewEncoder(w).Encode(ghReleaseResp{
				TagName: "16.0.0",
				Assets: []ghReleaseAsset{
					{Name: "ripgrep-16.0.0-x86_64-pc-windows-msvc.zip", BrowserDownloadURL: srv.URL + "/slow.zip"},
				},
			})
		case "/slow.zip":
			flusher, _ := w.(http.Flusher)
			_, _ = w.Write([]byte("head"))
			if flusher != nil {
				flusher.Flush()
			}
			select {
			case startedDL <- struct{}{}:
			default:
			}
			<-r.Context().Done()
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	rt.githubAPIBase = srv.URL

	cancelJob, err := rt.Install("ripgrep")
	if err != nil {
		t.Fatal(err)
	}
	<-startedDL
	jobMgr.Cancel(cancelJob.ID)
	doneCancel := waitForJobTerminal(t, jobMgr, cancelJob.ID, 5*time.Second)
	if doneCancel.Status != jobs.StatusCancelled {
		t.Fatalf("expected cancelled job status, got %s (%s)", doneCancel.Status, doneCancel.ErrorMessage)
	}
	snapAfterCancel := rt.Rescan()
	for _, e := range snapAfterCancel.Engines {
		if e.Spec.ID == "ripgrep" && (e.LastError != "" || e.Status == "error") {
			t.Fatalf("expected cancelled install not to set lastError/error, got %+v", e)
		}
	}

	// 2. .7z 安装在无 7zz 时于下载前拦截（downloadHits == 0）
	if goruntime.GOOS == "windows" {
		var dlHits int
		var ocrSrv *httptest.Server
		ocrSrv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.Contains(r.URL.Path, "releases/latest") {
				_ = json.NewEncoder(w).Encode(ghReleaseResp{
					TagName: "1.0.0",
					Assets: []ghReleaseAsset{
						{Name: "PaddleOCR-json_v1_windows_x64.7z", BrowserDownloadURL: ocrSrv.URL + "/ocr.7z"},
					},
				})
				return
			}
			dlHits++
			_, _ = w.Write([]byte("should-never-download"))
		}))
		defer ocrSrv.Close()
		rt.githubAPIBase = ocrSrv.URL
		rt.sevenZipFinder = func() string { return "" }
		ocrJob, ocrErr := rt.Install("paddleocr-json")
		if ocrErr != nil {
			t.Fatal(ocrErr)
		}
		ocrDone := waitForJobTerminal(t, jobMgr, ocrJob.ID, 5*time.Second)
		if ocrDone.Status != jobs.StatusFailed || !strings.Contains(ocrDone.ErrorMessage, "7zz") {
			t.Fatalf("expected .7z preflight failure mentioning 7zz, got %+v", ocrDone)
		}
		if dlHits != 0 {
			t.Fatalf("expected 0 download hits before 7zz preflight, got %d", dlHits)
		}
	}

	// 3. safeExtract7z 必须向 7z l 与 7z x 传递 -p-
	argsLog := filepath.Join(dir, "7z-args.log")
	var fake7z string
	if goruntime.GOOS == "windows" {
		fake7z = filepath.Join(dir, "7zz.cmd")
		script := "@echo off\r\necho %*>>\"" + argsLog + "\"\r\necho Path = app.exe\r\necho Size = 12\r\n"
		if err = os.WriteFile(fake7z, []byte(script), 0o755); err != nil {
			t.Fatal(err)
		}
	} else {
		fake7z = filepath.Join(dir, "7zz")
		script := "#!/bin/sh\necho \"$@\" >> \"" + argsLog + "\"\necho 'Path = app'\necho 'Size = 12'\n"
		if err = os.WriteFile(fake7z, []byte(script), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	rt.sevenZipFinder = func() string { return fake7z }
	dummy7z := filepath.Join(dir, "pkg.7z")
	_ = os.WriteFile(dummy7z, []byte("stub"), 0o644)
	if err = rt.safeExtract7z(context.Background(), dummy7z, filepath.Join(dir, "ext")); err != nil {
		t.Fatalf("safeExtract7z stub failed: %v", err)
	}
	rawArgs, err := os.ReadFile(argsLog)
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(string(rawArgs)), "\n")
	if len(lines) < 2 || !strings.Contains(lines[0], "-p-") || !strings.Contains(lines[1], "-p-") {
		t.Fatalf("expected -p- passed to both 7z list and extract, got %q", string(rawArgs))
	}

	// 4. customPath 失效后保留 CustomPath 并置 CustomPathMissing=true
	var fakeBin string
	if goruntime.GOOS == "windows" {
		fakeBin = filepath.Join(dir, "ffmpeg-custom.cmd")
		_ = os.WriteFile(fakeBin, []byte("@echo off\r\necho ffmpeg version 1.0\r\n"), 0o755)
	} else {
		fakeBin = filepath.Join(dir, "ffmpeg-custom")
		_ = os.WriteFile(fakeBin, []byte("#!/bin/sh\necho ffmpeg version 1.0\n"), 0o755)
	}
	if _, err = rt.BindCustomPath(context.Background(), "ffmpeg", fakeBin); err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(fakeBin); err != nil {
		t.Fatal(err)
	}
	snapMissing := rt.Rescan()
	var ffSnap *EngineStatusSnapshot
	for i := range snapMissing.Engines {
		if snapMissing.Engines[i].Spec.ID == "ffmpeg" {
			ffSnap = &snapMissing.Engines[i]
		}
	}
	if ffSnap == nil || !ffSnap.CustomPathMissing || ffSnap.CustomPath != fakeBin {
		t.Fatalf("expected CustomPathMissing=true with preserved CustomPath %q, got %+v", fakeBin, ffSnap)
	}
}

func TestHandleInstallErrDeadlineAnd7zSizeValidation(t *testing.T) {
	rt, _, _ := newTestRuntime(t, 1)

	// 1. context.DeadlineExceeded 必须保留明确超时报错写入 lastError（不得误清）
	dlCtx, dlCancel := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer dlCancel()
	gotErr := rt.handleInstallErr("ripgrep", dlCtx, context.DeadlineExceeded)
	if !errors.Is(gotErr, context.DeadlineExceeded) {
		t.Fatalf("expected wrapped DeadlineExceeded, got %v", gotErr)
	}
	rt.mu.RLock()
	lastErr := rt.lastErrors["ripgrep"]
	rt.mu.RUnlock()
	if !strings.Contains(lastErr, "超时") {
		t.Fatalf("expected timeout error preserved in lastErrors, got %q", lastErr)
	}

	// 底层错误非 DeadlineExceeded 但 ctx 已超时，同样保留超时报错
	gotSubErr := rt.handleInstallErr("ffmpeg", dlCtx, errors.New("socket reset"))
	if !errors.Is(gotSubErr, context.DeadlineExceeded) {
		t.Fatalf("expected DeadlineExceeded chain, got %v", gotSubErr)
	}
	rt.mu.RLock()
	ffLastErr := rt.lastErrors["ffmpeg"]
	rt.mu.RUnlock()
	if !strings.Contains(ffLastErr, "超时") || !strings.Contains(ffLastErr, "socket reset") {
		t.Fatalf("expected timeout + detail preserved in lastErrors, got %q", ffLastErr)
	}

	// 2. context.Canceled 应清空此前写入的 lastError
	cancelCtx, cancel := context.WithCancel(context.Background())
	cancel()
	gotCancel := rt.handleInstallErr("ripgrep", cancelCtx, context.Canceled)
	if !errors.Is(gotCancel, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", gotCancel)
	}
	rt.mu.RLock()
	cleared := rt.lastErrors["ripgrep"]
	rt.mu.RUnlock()
	if cleared != "" {
		t.Fatalf("expected canceled install to clear lastError, got %q", cleared)
	}

	// 3. validate7zListing 必须拒绝溢出/非法/负数/累加超限的 Size 字段
	badListings := []struct {
		name string
		out  string
	}{
		{"range overflow", "Path = huge.bin\nSize = 99999999999999999999999999\n"},
		{"non numeric", "Path = bad.bin\nSize = abc\n"},
		{"negative", "Path = neg.bin\nSize = -5\n"},
		{"cumulative overflow", "Path = a.bin\nSize = 2000000000\nPath = b.bin\nSize = 2000000000\n"},
	}
	for _, tc := range badListings {
		if err := validate7zListing(tc.out); err == nil {
			t.Errorf("validate7zListing(%s): expected error, got nil", tc.name)
		}
	}
	if err := validate7zListing("Path = empty.bin\nSize = 0\n"); err != nil {
		t.Errorf("validate7zListing(0 byte): unexpected error: %v", err)
	}
}
