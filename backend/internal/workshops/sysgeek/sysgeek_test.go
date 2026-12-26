package sysgeek

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/xdd666t/boundless/backend/internal/core/foundation"
)

func TestMain(m *testing.M) {
	if os.Getenv("BOUNDLESS_TEST_FAKE_RG") == "1" {
		line := `{"type":"match","data":{"path":{"text":"a.go"},"lines":{"text":"hit\n"},"line_number":1,"submatches":[{"match":{"text":"hit"},"start":0}]}}`
		var wg sync.WaitGroup
		wg.Add(2)
		go func() {
			defer wg.Done()
			for i := 0; i < 120; i++ {
				fmt.Fprintln(os.Stdout, line)
			}
		}()
		go func() {
			defer wg.Done()
			for i := 0; i < 120; i++ {
				fmt.Fprintln(os.Stderr, line)
			}
		}()
		wg.Wait()
		time.Sleep(10 * time.Second)
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func TestAgeCryptoRenameDedupAndLANShare(t *testing.T) {
	dir := t.TempDir()
	paths, err := foundation.ResolveAppPaths(filepath.Join(dir, "data"))
	if err != nil {
		t.Fatal(err)
	}
	rt := NewRuntime(paths, nil, nil)
	defer func() { _ = rt.Shutdown(context.Background()) }()

	// 1. filippo.io/age 文件加密与解密往返
	secretFile := filepath.Join(dir, "secret.txt")
	if err = os.WriteFile(secretFile, []byte("mote-zero-trust-payload"), 0o600); err != nil {
		t.Fatal(err)
	}
	encRes, err := EncryptFileAge(secretFile, "", "strong-passphrase")
	if err != nil {
		t.Fatalf("EncryptFileAge failed: %v", err)
	}
	decPath := filepath.Join(dir, "restored.txt")
	if _, err = DecryptFileAge(encRes.OutputPath, decPath, "strong-passphrase"); err != nil {
		t.Fatalf("DecryptFileAge failed: %v", err)
	}
	got, _ := os.ReadFile(decPath)
	if string(got) != "mote-zero-trust-payload" {
		t.Fatalf("decrypted mismatch: %q", string(got))
	}

	// 2. 批量重命名与一键撤销
	renDir := filepath.Join(dir, "rename")
	_ = os.MkdirAll(renDir, 0o755)
	_ = os.WriteFile(filepath.Join(renDir, "photo_a.jpg"), []byte("111"), 0o644)
	_ = os.WriteFile(filepath.Join(renDir, "photo_b.jpg"), []byte("222"), 0o644)

	req := RenamePlanRequest{DirPath: renDir, FindPattern: "photo_", ReplaceWith: "shot_"}
	cnt, err := rt.ExecuteBatchRename(req)
	if err != nil || cnt != 2 {
		t.Fatalf("ExecuteBatchRename failed: cnt=%d err=%v", cnt, err)
	}
	if _, err = os.Stat(filepath.Join(renDir, "shot_a.jpg")); err != nil {
		t.Fatalf("renamed file missing: %v", err)
	}
	undone, err := rt.UndoLastRename()
	if err != nil || undone != 2 {
		t.Fatalf("UndoLastRename failed: undone=%d err=%v", undone, err)
	}
	if _, err = os.Stat(filepath.Join(renDir, "photo_a.jpg")); err != nil {
		t.Fatalf("original file not restored: %v", err)
	}

	// 3. 重复文件精确 SHA-256 去重
	dupDir := filepath.Join(dir, "dup")
	_ = os.MkdirAll(dupDir, 0o755)
	payload := strings.Repeat("duplicate-data-", 200)
	_ = os.WriteFile(filepath.Join(dupDir, "a.bin"), []byte(payload), 0o644)
	_ = os.WriteFile(filepath.Join(dupDir, "b.bin"), []byte(payload), 0o644)
	dedupRes, err := ScanDuplicates(context.Background(), dupDir, 100)
	if err != nil || len(dedupRes.DuplicateGroups) != 1 || dedupRes.ReclaimableBytes != int64(len(payload)) {
		t.Fatalf("ScanDuplicates unexpected: %+v err=%v", dedupRes, err)
	}

	// 4. 局域网快传启动 + PIN 校验 + 停止（同时验证跳过 198.18 TUN 虚拟网段）
	lanStatus, err := rt.StartLANShare(dupDir, 0, false)
	if err != nil || !lanStatus.Running || lanStatus.PinCode == "" {
		t.Fatalf("StartLANShare failed: %+v err=%v", lanStatus, err)
	}
	if strings.Contains(lanStatus.URL, "198.18.") {
		t.Fatalf("detectLANIPv4 should skip Clash/TUN 198.18.x.x, got %s", lanStatus.URL)
	}
	// 用本机回环地址测试 HTTP 服务响应避免系统防火墙拦截
	localURL := lanStatus.URL
	if idx := strings.Index(localURL, "://"); idx >= 0 {
		rest := localURL[idx+3:]
		if colon := strings.Index(rest, ":"); colon >= 0 {
			localURL = "http://127.0.0.1" + rest[colon:]
		}
	}
	client := &http.Client{Timeout: 3 * time.Second}
	defer client.CloseIdleConnections()
	resp, err := client.Get(localURL)
	if err != nil {
		t.Fatalf("LAN share GET failed: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || !strings.Contains(string(body), "a.bin") {
		t.Fatalf("unexpected LAN response: status=%d", resp.StatusCode)
	}
	rt.StopLANShare(context.Background())

	// 5. 归档打包/浏览/解压、本地 Ripgrep/Go 搜索与大文件/空目录扫描
	zipOut := filepath.Join(dir, "pack.zip")
	if _, err = rt.CreateArchive(context.Background(), ArchiveCreateRequest{
		InputPaths: []string{secretFile},
		OutputPath: zipOut,
		Format:     "zip",
	}); err != nil {
		t.Fatalf("CreateArchive failed: %v", err)
	}
	listed, err := rt.ListArchive(context.Background(), zipOut, "")
	if err != nil || len(listed.Entries) == 0 {
		t.Fatalf("ListArchive failed: %+v err=%v", listed, err)
	}
	searchRes, err := rt.RipgrepSearch(context.Background(), RipgrepSearchRequest{
		RootDir: dir,
		Pattern: "zero-trust",
	})
	if err != nil || len(searchRes.Matches) == 0 {
		t.Fatalf("RipgrepSearch failed: %+v err=%v", searchRes, err)
	}
	emptyDir := filepath.Join(dir, "empty_child")
	_ = os.MkdirAll(emptyDir, 0o755)
	cleanupRes, err := rt.ScanDiskCleanup(context.Background(), CleanupScanRequest{
		RootDir: dir,
		Mode:    "empty_dirs",
	})
	if err != nil || len(cleanupRes.Items) == 0 {
		t.Fatalf("ScanDiskCleanup empty_dirs failed: %+v err=%v", cleanupRes, err)
	}
}

func TestSysGeekHardeningRegressions(t *testing.T) {
	dir := t.TempDir()
	paths, err := foundation.ResolveAppPaths(filepath.Join(dir, "data"))
	if err != nil {
		t.Fatal(err)
	}
	rt := NewRuntime(paths, nil, nil)
	defer func() { _ = rt.Shutdown(context.Background()) }()

	t.Run("AgeValidationAndNestedOutput", func(t *testing.T) {
		if _, err := EncryptFileAge("", "", "pw"); err == nil {
			t.Fatal("expected error for empty input path")
		}
		if _, err := EncryptFileAge(dir, "", "pw"); err == nil {
			t.Fatal("expected error for directory input path")
		}
		src := filepath.Join(dir, "plain.txt")
		_ = os.WriteFile(src, []byte("secret-content"), 0o600)
		nestedOut := filepath.Join(dir, "nested", "out", "plain.age")
		if _, err := EncryptFileAge(src, nestedOut, "pw123"); err != nil {
			t.Fatalf("EncryptFileAge nested output failed: %v", err)
		}
		if _, err := DecryptFileAge(nestedOut, filepath.Join(dir, "wrong.txt"), "bad-pw"); err == nil {
			t.Fatal("expected error for wrong passphrase")
		}
		// 同路径加密/解密必须拒绝，且已存在明文解密时自动去重绝不覆写
		if _, err := EncryptFileAge(src, src, "pw123"); err == nil {
			t.Fatal("expected EncryptFileAge to block same-path overwrite")
		}
		if _, err := DecryptFileAge(nestedOut, nestedOut, "pw123"); err == nil {
			t.Fatal("expected DecryptFileAge to block same-path overwrite")
		}
		dec1, err := DecryptFileAge(nestedOut, src, "pw123")
		if err != nil {
			t.Fatalf("DecryptFileAge with existing target should deduplicate, got err=%v", err)
		}
		if dec1.OutputPath == src {
			t.Fatalf("expected deduplicated output path, got same path %s", dec1.OutputPath)
		}
		origPlain, _ := os.ReadFile(src)
		if string(origPlain) != "secret-content" {
			t.Fatalf("original plaintext was altered: %q", origPlain)
		}
	})

	t.Run("BatchRenameChainAndConflictGuards", func(t *testing.T) {
		renDir := filepath.Join(dir, "chain_ren")
		_ = os.MkdirAll(filepath.Join(renDir, "existing_sub"), 0o755)
		// 链式重命名测试：1.txt -> 2.txt, 2.txt -> 3.txt（用正则替换数字）
		_ = os.WriteFile(filepath.Join(renDir, "item_1.txt"), []byte("content-one"), 0o644)
		_ = os.WriteFile(filepath.Join(renDir, "item_2.txt"), []byte("content-two"), 0o644)
		// 将 item_1 -> item_1_001, item_2 -> item_2_002 之前先测纯链式 swap:
		// 使用两阶段互换函数直接验证 a<->b 循环与链式不丢数据
		aPath := filepath.Join(renDir, "a.txt")
		bPath := filepath.Join(renDir, "b.txt")
		_ = os.WriteFile(aPath, []byte("AAA"), 0o644)
		_ = os.WriteFile(bPath, []byte("BBB"), 0o644)
		if _, err := runTwoPhaseRenames([]renameUndoEntry{
			{OldPath: aPath, NewPath: bPath},
			{OldPath: bPath, NewPath: aPath},
		}); err != nil {
			t.Fatalf("cyclic two-phase rename failed: %v", err)
		}
		gotA, _ := os.ReadFile(aPath)
		gotB, _ := os.ReadFile(bPath)
		if string(gotA) != "BBB" || string(gotB) != "AAA" {
			t.Fatalf("cyclic swap corrupted contents: a=%q b=%q", gotA, gotB)
		}

		// 验证目录冲突与非法字符冲突检测
		_ = os.WriteFile(filepath.Join(renDir, "existing_sub.txt"), []byte("x"), 0o644)
		preview, err := PreviewBatchRename(RenamePlanRequest{
			DirPath: renDir,
			Prefix:  "bad:name_",
		})
		if err != nil {
			t.Fatalf("PreviewBatchRename failed: %v", err)
		}
		hasInvalid := false
		for _, it := range preview {
			if it.Conflict && it.Reason != "" {
				hasInvalid = true
			}
		}
		if !hasInvalid {
			t.Fatal("expected invalid character conflict in preview")
		}
		if _, err := rt.ExecuteBatchRename(RenamePlanRequest{DirPath: renDir, Prefix: "bad:name_"}); err == nil {
			t.Fatal("expected ExecuteBatchRename to block invalid filename")
		}
	})

	t.Run("LANShareSpecialFilenameUploadDedupAndSecurity", func(t *testing.T) {
		lanDir := filepath.Join(dir, "lan_special")
		_ = os.MkdirAll(filepath.Join(lanDir, "subdir"), 0o755)
		specialName := "report #1 (100%) 中文.txt"
		_ = os.WriteFile(filepath.Join(lanDir, specialName), []byte("special-ok"), 0o644)
		_ = os.WriteFile(filepath.Join(lanDir, "dup.txt"), []byte("original-data"), 0o644)

		st, err := rt.StartLANShare(lanDir, 0, true)
		if err != nil || !st.Running {
			t.Fatalf("StartLANShare failed: %v", err)
		}
		defer rt.StopLANShare(context.Background())

		portPart := st.URL[strings.LastIndex(st.URL, ":"):]
		portNum := portPart[1:strings.Index(portPart, "/")]
		base := "http://127.0.0.1:" + portNum
		client := &http.Client{Timeout: 3 * time.Second}

		// 1. 错误 PIN 拒绝
		r401, err := client.Get(base + "/?pin=000000")
		if err != nil || r401.StatusCode != http.StatusUnauthorized {
			t.Fatalf("expected 401 for wrong pin, got %v %v", r401, err)
		}
		r401.Body.Close()

		// 2. 首页中特殊文件名链接可正常下载
		rIdx, err := client.Get(base + "/?pin=" + st.PinCode)
		if err != nil || rIdx.StatusCode != http.StatusOK {
			t.Fatalf("index GET failed: %v", err)
		}
		idxHTML, _ := io.ReadAll(rIdx.Body)
		rIdx.Body.Close()
		if !strings.Contains(string(idxHTML), "execCommand('copy')") {
			t.Fatal("expected HTTP clipboard fallback in mobile page")
		}
		hrefRe := regexp.MustCompile(`href="(/dl/[^"]+)"`)
		matches := hrefRe.FindAllStringSubmatch(string(idxHTML), -1)
		downloadedSpecial := false
		for _, m := range matches {
			if strings.Contains(m[1], "report") {
				dlResp, dlErr := client.Get(base + m[1])
				if dlErr != nil {
					t.Fatalf("download special file failed: %v", dlErr)
				}
				dlBody, _ := io.ReadAll(dlResp.Body)
				dlResp.Body.Close()
				if dlResp.StatusCode != http.StatusOK || string(dlBody) != "special-ok" {
					t.Fatalf("unexpected special file download: status=%d body=%q", dlResp.StatusCode, string(dlBody))
				}
				downloadedSpecial = true
			}
		}
		if !downloadedSpecial {
			t.Fatalf("did not find escaped special file link in %s", string(idxHTML))
		}

		// 3. 阻止目录列举与路径穿越（关闭自动跟随 301 重定向，验证绝不返回 200 文件内容）
		noRedirectClient := &http.Client{
			Timeout: 3 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		}
		for _, badPath := range []string{"/dl/.", "/dl/..", "/dl/%2e%2e", "/dl/subdir"} {
			badResp, bErr := noRedirectClient.Get(base + badPath + "?pin=" + st.PinCode)
			if bErr != nil {
				t.Fatal(bErr)
			}
			badResp.Body.Close()
			if badResp.StatusCode == http.StatusOK {
				t.Fatalf("expected %s to be rejected, got 200", badPath)
			}
		}

		// 4. 上传同名文件不覆盖原文件（自动重命名为 dup (1).txt）
		var bodyBuf bytes.Buffer
		mw := multipart.NewWriter(&bodyBuf)
		fw, _ := mw.CreateFormFile("file", "dup.txt")
		_, _ = fw.Write([]byte("uploaded-new"))
		mw.Close()
		upReq, _ := http.NewRequest(http.MethodPost, base+"/upload?pin="+st.PinCode, &bodyBuf)
		upReq.Header.Set("Content-Type", mw.FormDataContentType())
		upResp, err := client.Do(upReq)
		if err != nil || upResp.StatusCode != http.StatusOK {
			t.Fatalf("upload failed: %v %v", upResp, err)
		}
		var upJSON struct {
			OK      bool   `json:"ok"`
			SavedAs string `json:"savedAs"`
		}
		_ = json.NewDecoder(upResp.Body).Decode(&upJSON)
		upResp.Body.Close()
		if !upJSON.OK || upJSON.SavedAs != "dup (1).txt" {
			t.Fatalf("expected deduplicated upload name 'dup (1).txt', got %+v", upJSON)
		}
		orig, _ := os.ReadFile(filepath.Join(lanDir, "dup.txt"))
		if string(orig) != "original-data" {
			t.Fatalf("original file was overwritten: %q", string(orig))
		}

		stopped := rt.StopLANShare(context.Background())
		if stopped.Running || stopped.PinCode != "" || stopped.URL != "" {
			t.Fatalf("StopLANShare should clear url & pin, got %+v", stopped)
		}
	})

	t.Run("ArchiveSafetyAndZipSlip", func(t *testing.T) {
		if _, err := rt.CreateArchive(context.Background(), ArchiveCreateRequest{
			InputPaths: []string{filepath.Join(dir, "does-not-exist.txt")},
			Format:     "zip",
		}); err == nil {
			t.Fatal("expected error for missing input path")
		}
		sample := filepath.Join(dir, "sample_arc.txt")
		_ = os.WriteFile(sample, []byte("hello"), 0o644)
		if _, err := rt.CreateArchive(context.Background(), ArchiveCreateRequest{
			InputPaths: []string{sample},
			Format:     "tar",
			Password:   "secret",
		}); err == nil {
			t.Fatal("expected error for encrypted tar archive")
		}
		if _, err := rt.ListArchive(context.Background(), dir, ""); err == nil {
			t.Fatal("expected error when listing a directory")
		}

		// 构造含 Zip-Slip 条目的恶意 zip
		evilZip := filepath.Join(dir, "evil.zip")
		zf, _ := os.Create(evilZip)
		zw := zip.NewWriter(zf)
		w, _ := zw.Create("../escape.txt")
		_, _ = w.Write([]byte("pwned"))
		_ = zw.Close()
		_ = zf.Close()
		if _, err := rt.ExtractArchive(context.Background(), ArchiveExtractRequest{
			ArchivePath: evilZip,
			OutputDir:   filepath.Join(dir, "evil_out"),
		}); err == nil {
			t.Fatal("expected Zip-Slip extraction to be blocked")
		}
	})

	t.Run("SearchUnicodeMultiGlobAndTruncation", func(t *testing.T) {
		sDir := filepath.Join(dir, "search_edge")
		_ = os.MkdirAll(sDir, 0o755)
		// 包含土耳其语 İ 与开尔文符号 K 以及超长中文行
		longCN := strings.Repeat("中文检索测试", 80) + " TARGET_TOKEN"
		_ = os.WriteFile(filepath.Join(sDir, "alpha.ts"), []byte("İK hello Target_Token\n"+longCN+"\n"), 0o644)
		_ = os.WriteFile(filepath.Join(sDir, "beta.min.js"), []byte("Target_Token should be excluded\n"), 0o644)

		res, err := rt.RipgrepSearch(context.Background(), RipgrepSearchRequest{
			RootDir:       sDir,
			Pattern:       "  target_token  ",
			CaseSensitive: false,
			GlobFilter:    "*.{ts,js}, !*.min.js",
		})
		if err != nil {
			t.Fatalf("RipgrepSearch failed: %v", err)
		}
		if len(res.Matches) != 2 {
			t.Fatalf("expected 2 matches in alpha.ts (excluding beta.min.js), got %d: %+v", len(res.Matches), res.Matches)
		}
		for _, m := range res.Matches {
			if !utf8.ValidString(m.LineText) {
				t.Fatalf("truncated LineText is invalid UTF-8: %q", m.LineText)
			}
		}
		if _, err := rt.RipgrepSearch(context.Background(), RipgrepSearchRequest{
			RootDir: sDir,
			Pattern: "[unclosed",
			IsRegex: true,
		}); err == nil {
			t.Fatal("expected error for invalid regex")
		}
	})

	t.Run("TrashRootGuard", func(t *testing.T) {
		rootPath := "/"
		if runtime.GOOS == "windows" {
			rootPath = `C:\`
		}
		if _, err := rt.TrashCleanupFiles([]string{rootPath}); err == nil {
			t.Fatalf("expected root path %s to be blocked by TrashCleanupFiles", rootPath)
		}
	})

	t.Run("Round3LANPinLockoutUploadLimitAndBranding", func(t *testing.T) {
		lanDir := filepath.Join(dir, "lan_r3")
		_ = os.MkdirAll(lanDir, 0o755)
		st, err := rt.StartLANShare(lanDir, 0, true)
		if err != nil || !st.Running {
			t.Fatalf("StartLANShare failed: %v", err)
		}
		defer rt.StopLANShare(context.Background())

		portPart := st.URL[strings.LastIndex(st.URL, ":"):]
		portNum := portPart[1:strings.Index(portPart, "/")]
		base := "http://127.0.0.1:" + portNum
		client := &http.Client{Timeout: 3 * time.Second}

		// 验证页面品牌已更新为 Boundless 且无 Mote 残留
		idxResp, err := client.Get(base + "/?pin=" + st.PinCode)
		if err != nil || idxResp.StatusCode != http.StatusOK {
			t.Fatalf("index GET failed: %v %v", idxResp, err)
		}
		idxBody, _ := io.ReadAll(idxResp.Body)
		idxResp.Body.Close()
		if !strings.Contains(string(idxBody), "Boundless 局域网快传") {
			t.Fatalf("expected Boundless branding in LAN page, got %s", string(idxBody))
		}
		if strings.Contains(string(idxBody), "Mote") {
			t.Fatalf("unexpected Mote branding left in LAN page: %s", string(idxBody))
		}

		// 验证超限 Content-Length 上传直接返回 413（httptest 直调以精确携带声明的 Content-Length 而不实际传输 513MB）
		req413 := httptest.NewRequest(http.MethodPost, "/upload?pin="+st.PinCode, http.NoBody)
		req413.RemoteAddr = "198.51.100.10:54321"
		req413.Header.Set("Content-Type", "multipart/form-data; boundary=boundless")
		req413.ContentLength = maxLANUploadBytes + maxLANMultipartOverhead + 1024
		rec413 := httptest.NewRecorder()
		rt.lanServer.handleUpload(rec413, req413)
		if rec413.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("expected 413 for oversized upload, got %d (%s)", rec413.Code, rec413.Body.String())
		}

		// 验证错误 4 次后输入正确 PIN 可清零计数
		for i := 0; i < 4; i++ {
			r, err := client.Get(base + "/?pin=999999")
			if err != nil {
				t.Fatal(err)
			}
			r.Body.Close()
			if r.StatusCode != http.StatusUnauthorized {
				t.Fatalf("attempt %d expected 401, got %d", i+1, r.StatusCode)
			}
		}
		rReset, err := client.Get(base + "/?pin=" + st.PinCode)
		if err != nil || rReset.StatusCode != http.StatusOK {
			t.Fatalf("expected valid PIN to succeed and reset counter, got %v %v", rReset, err)
		}
		rReset.Body.Close()

		// 连续错误 5 次后第 6 次触发 429 锁定
		for i := 0; i < 5; i++ {
			r, err := client.Get(base + "/?pin=888888")
			if err != nil {
				t.Fatal(err)
			}
			body, _ := io.ReadAll(r.Body)
			r.Body.Close()
			if r.StatusCode != http.StatusUnauthorized {
				t.Fatalf("fail %d expected 401, got %d", i+1, r.StatusCode)
			}
			if strings.Contains(string(body), "Mote") {
				t.Fatalf("unexpected Mote copy in 401 body: %q", string(body))
			}
		}
		r429, err := client.Get(base + "/?pin=888888")
		if err != nil {
			t.Fatal(err)
		}
		r429.Body.Close()
		if r429.StatusCode != http.StatusTooManyRequests {
			t.Fatalf("6th attempt expected 429, got %d", r429.StatusCode)
		}

		// 模拟锁定期满 60s 后正确 PIN 恢复可用
		rt.lanServer.mu.Lock()
		baseTime := time.Now().Add(61 * time.Second)
		rt.lanServer.nowFunc = func() time.Time { return baseTime }
		rt.lanServer.mu.Unlock()
		rAfter, err := client.Get(base + "/?pin=" + st.PinCode)
		if err != nil || rAfter.StatusCode != http.StatusOK {
			t.Fatalf("expected valid PIN after lock expiry, got %v %v", rAfter, err)
		}
		rAfter.Body.Close()
	})

	t.Run("Round3ArchiveNoOverwriteAndBombLimits", func(t *testing.T) {
		arcDir := filepath.Join(dir, "arc_r3")
		_ = os.MkdirAll(arcDir, 0o755)
		src := filepath.Join(arcDir, "hello.txt")
		_ = os.WriteFile(src, []byte("zip-payload-12345"), 0o644)

		// 默认归档文件名应使用 _boundless.zip
		created, err := rt.CreateArchive(context.Background(), ArchiveCreateRequest{
			InputPaths: []string{src},
			Format:     "zip",
		})
		if err != nil {
			t.Fatalf("CreateArchive failed: %v", err)
		}
		if !strings.HasSuffix(created.OutputPath, "_boundless.zip") {
			t.Fatalf("expected default archive suffix _boundless.zip, got %s", created.OutputPath)
		}

		// 解压到已有同名文件目录默认拒绝覆盖
		outDir := filepath.Join(arcDir, "out")
		_ = os.MkdirAll(outDir, 0o755)
		existing := filepath.Join(outDir, "hello.txt")
		_ = os.WriteFile(existing, []byte("keep-original"), 0o644)
		if _, err := rt.ExtractArchive(context.Background(), ArchiveExtractRequest{
			ArchivePath: created.OutputPath,
			OutputDir:   outDir,
		}); err == nil {
			t.Fatal("expected ExtractArchive to refuse overwriting existing file by default")
		}
		got, _ := os.ReadFile(existing)
		if string(got) != "keep-original" {
			t.Fatalf("existing file was modified: %q", string(got))
		}

		// 直接测试 extractZipEntries 文件数与总字节上限拦截
		zr, err := zip.OpenReader(created.OutputPath)
		if err != nil {
			t.Fatal(err)
		}
		defer zr.Close()
		if err := extractZipEntries(zr.File, filepath.Join(arcDir, "limit_files"), false, 1024, 0, 1024); err != nil {
			t.Fatalf("maxFiles=0 should disable cap check, got %v", err)
		}
		multiZip := filepath.Join(arcDir, "multi.zip")
		mf, _ := os.Create(multiZip)
		mw := zip.NewWriter(mf)
		w1, _ := mw.Create("a.txt")
		_, _ = w1.Write([]byte("123456"))
		w2, _ := mw.Create("b.txt")
		_, _ = w2.Write([]byte("789012"))
		_ = mw.Close()
		_ = mf.Close()

		mzr, err := zip.OpenReader(multiZip)
		if err != nil {
			t.Fatal(err)
		}
		defer mzr.Close()
		if err := extractZipEntries(mzr.File, filepath.Join(arcDir, "cap_files"), false, 1024, 1, 1024); err == nil {
			t.Fatal("expected file-count limit error")
		}
		if err := extractZipEntries(mzr.File, filepath.Join(arcDir, "cap_bytes"), false, 1024, 10, 8); err == nil {
			t.Fatal("expected total-bytes limit error")
		}
	})

	t.Run("Round3DiskCleanupPropagatesCzkawkaError", func(t *testing.T) {
		var failingBin string
		if runtime.GOOS == "windows" {
			failingBin = filepath.Join(os.Getenv("SystemRoot"), "System32", "findstr.exe")
		} else {
			failingBin = "/bin/sh"
		}
		_, err := runCzkawkaScan(context.Background(), failingBin, dir, "duplicates", 0, time.Now())
		if err == nil {
			t.Fatal("expected runCzkawkaScan to propagate process error")
		}
		if !strings.Contains(err.Error(), "czkawka-cli 扫描失败") {
			t.Fatalf("expected failure context in error, got: %v", err)
		}
		if !strings.Contains(err.Error(), "exit status") {
			t.Fatalf("expected exit status in error, got: %v", err)
		}
		if runtime.GOOS == "windows" && !strings.Contains(strings.ToUpper(err.Error()), "FINDSTR") {
			t.Fatalf("expected stderr summary from findstr in error, got: %v", err)
		}
		if summary := summarizeCLIOutput(strings.Repeat("错", 300)); !strings.HasSuffix(summary, "…") {
			t.Fatalf("expected long CLI output to be truncated with ellipsis, got %q", summary)
		}
	})

	t.Run("Round3ArchiveDedupAndOverwriteTraversalGuard", func(t *testing.T) {
		arcDir := filepath.Join(dir, "r3_arc")
		_ = os.MkdirAll(arcDir, 0o755)
		src := filepath.Join(arcDir, "doc.txt")
		_ = os.WriteFile(src, []byte("archive-data"), 0o644)
		targetZip := filepath.Join(arcDir, "out.zip")

		res1, err := rt.CreateArchive(context.Background(), ArchiveCreateRequest{
			InputPaths: []string{src},
			OutputPath: targetZip,
			Format:     "zip",
		})
		if err != nil {
			t.Fatalf("first CreateArchive failed: %v", err)
		}
		res2, err := rt.CreateArchive(context.Background(), ArchiveCreateRequest{
			InputPaths: []string{src},
			OutputPath: targetZip,
			Format:     "zip",
		})
		if err != nil {
			t.Fatalf("second CreateArchive failed: %v", err)
		}
		if res2.OutputPath == res1.OutputPath {
			t.Fatalf("expected CreateArchive to deduplicate existing output, got %s", res2.OutputPath)
		}

		// Overwrite=true 仍必须拦截 ../、绝对路径与逃逸符号链接
		absOut := filepath.Join(arcDir, "extract_out")
		for _, tc := range []ArchiveEntry{
			{Path: "../evil.txt"},
			{Path: "/etc/passwd"},
			{Path: "link_out", IsSymlink: true, LinkTarget: "../../outside"},
		} {
			if err := validate7zEntries([]ArchiveEntry{tc}, absOut, true); err == nil {
				t.Fatalf("expected validate7zEntries(overwrite=true) to reject %+v", tc)
			}
		}
		// parse7zSLT 识别 Symbolic Link 与 L 属性
		parsed, _ := parse7zSLT("Path = bad_link\nAttributes = L\nSymbolic Link = ../escape\n\n")
		if len(parsed) != 1 || !parsed[0].IsSymlink || parsed[0].LinkTarget != "../escape" {
			t.Fatalf("expected parse7zSLT to parse symlink metadata, got %+v", parsed)
		}
	})

	t.Run("Round5RipgrepConcurrentRaceAndEarlyStop", func(t *testing.T) {
		binPath, err := os.Executable()
		if err != nil {
			t.Fatal(err)
		}
		t.Setenv("BOUNDLESS_TEST_FAKE_RG", "1")

		rgRt := NewRuntime(paths, nil, nil)
		rgRt.SetBinaryResolver(func(engineID string) (string, bool) {
			if engineID == "ripgrep" {
				return binPath, true
			}
			return "", false
		})
		searchDir := t.TempDir()
		start := time.Now()
		res, err := rgRt.RipgrepSearch(context.Background(), RipgrepSearchRequest{
			RootDir:    searchDir,
			Pattern:    "hit",
			MaxResults: 3,
		})
		elapsed := time.Since(start)
		if err != nil {
			t.Fatalf("expected early-stop search to succeed cleanly, got %v", err)
		}
		if len(res.Matches) != 3 || !res.Truncated {
			t.Fatalf("expected 3 matches with Truncated=true, got len=%d truncated=%v", len(res.Matches), res.Truncated)
		}
		if elapsed > 5*time.Second {
			t.Fatalf("expected early stop to kill fake_rg well before 10s sleep, elapsed=%v", elapsed)
		}
	})

	t.Run("Round5LANConcurrentUploadAndSymlinkGuard", func(t *testing.T) {
		lanDir := filepath.Join(dir, "lan_r5_conc")
		outsideDir := filepath.Join(dir, "lan_r5_outside")
		_ = os.MkdirAll(lanDir, 0o755)
		_ = os.MkdirAll(outsideDir, 0o755)
		secretFile := filepath.Join(outsideDir, "secret.txt")
		_ = os.WriteFile(secretFile, []byte("top-secret"), 0o600)

		st, err := rt.StartLANShare(lanDir, 0, true)
		if err != nil || !st.Running {
			t.Fatalf("StartLANShare failed: %v", err)
		}
		defer rt.StopLANShare(context.Background())
		portPart := st.URL[strings.LastIndex(st.URL, ":"):]
		portNum := portPart[1:strings.Index(portPart, "/")]
		base := "http://127.0.0.1:" + portNum
		client := &http.Client{Timeout: 5 * time.Second}

		// 1. 5 并发上传同名 dup.bin，生成 5 个独立完整文件无字节交错
		const n = 5
		var wg sync.WaitGroup
		var mu sync.Mutex
		savedNames := make(map[string]string, n)
		errs := make([]error, 0)
		for i := 0; i < n; i++ {
			wg.Add(1)
			go func(idx int) {
				defer wg.Done()
				payload := fmt.Sprintf("payload-%d-%s", idx, strings.Repeat("Z", 1024))
				var buf bytes.Buffer
				mw := multipart.NewWriter(&buf)
				fw, _ := mw.CreateFormFile("file", "dup.bin")
				_, _ = fw.Write([]byte(payload))
				_ = mw.Close()
				req, _ := http.NewRequest(http.MethodPost, base+"/upload?pin="+st.PinCode, &buf)
				req.Header.Set("Content-Type", mw.FormDataContentType())
				resp, doErr := client.Do(req)
				if doErr != nil {
					mu.Lock()
					errs = append(errs, doErr)
					mu.Unlock()
					return
				}
				var up struct {
					OK      bool   `json:"ok"`
					SavedAs string `json:"savedAs"`
				}
				_ = json.NewDecoder(resp.Body).Decode(&up)
				resp.Body.Close()
				if resp.StatusCode != http.StatusOK || !up.OK || up.SavedAs == "" {
					mu.Lock()
					errs = append(errs, fmt.Errorf("upload %d bad resp status=%d json=%+v", idx, resp.StatusCode, up))
					mu.Unlock()
					return
				}
				mu.Lock()
				savedNames[up.SavedAs] = payload
				mu.Unlock()
			}(i)
		}
		wg.Wait()
		if len(errs) > 0 {
			t.Fatalf("concurrent uploads failed: %v", errs)
		}
		if len(savedNames) != n {
			t.Fatalf("expected %d distinct saved files, got %d: %v", n, len(savedNames), savedNames)
		}
		for name, want := range savedNames {
			got, readErr := os.ReadFile(filepath.Join(lanDir, name))
			if readErr != nil || string(got) != want {
				t.Fatalf("file %s content corrupted: len=%d wantLen=%d err=%v", name, len(got), len(want), readErr)
			}
		}

		// 2. escapesBaseDir 路径逃逸判定始终有效；符号链接逃逸拒绝下载（Windows 无权创建软链时诚实 Skip）
		if !escapesBaseDir(lanDir, secretFile) {
			t.Fatalf("expected escapesBaseDir to flag outside file")
		}
		linkPath := filepath.Join(lanDir, "escape_link.txt")
		if symErr := os.Symlink(secretFile, linkPath); symErr != nil {
			t.Logf("symlink creation skipped on this OS/privilege (%v)", symErr)
			return
		}
		dlResp, dlErr := client.Get(base + "/dl/escape_link.txt?pin=" + st.PinCode)
		if dlErr != nil {
			t.Fatal(dlErr)
		}
		dlResp.Body.Close()
		if dlResp.StatusCode != http.StatusForbidden {
			t.Fatalf("expected 403 for symlink download, got %d", dlResp.StatusCode)
		}
	})

	t.Run("Round5ArchiveHardLinkADSAndZipDrive", func(t *testing.T) {
		absOut := filepath.Join(dir, "r5_arc_out")
		parsed, _ := parse7zSLT("Path = hard.txt\nHard Link = ../secret\n\nPath = ads.txt\nAlternate Stream = +\n\nPath = big.bin\nSize = 999999999999999999999999\n\n")
		if len(parsed) != 3 || !parsed[0].IsHardLink || !parsed[1].IsAlternateStream || !parsed[2].InvalidSize {
			t.Fatalf("unexpected parse7zSLT output: %+v", parsed)
		}
		badCases := []ArchiveEntry{
			{Path: "hard.txt", IsHardLink: true, LinkTarget: "target.txt"},
			{Path: "ads.txt", IsAlternateStream: true},
			{Path: "C:evil.txt"},
			{Path: `foo.txt:stream`},
			{Path: `..\evil.txt`},
			{Path: "overflow.bin", InvalidSize: true},
			{Path: "a.bin", SizeBytes: 2 * 1024 * 1024 * 1024},
		}
		for _, tc := range badCases {
			if err := validate7zEntries([]ArchiveEntry{tc}, absOut, true); err == nil {
				t.Fatalf("expected validate7zEntries to block %+v", tc)
			}
		}
		if err := validate7zEntries([]ArchiveEntry{
			{Path: "p1.bin", SizeBytes: 2 * 1024 * 1024 * 1024},
			{Path: "p2.bin", SizeBytes: 2 * 1024 * 1024 * 1024},
		}, absOut, true); err == nil {
			t.Fatal("expected validate7zEntries to block cumulative > MaxExtractTotalBytes")
		}

		// 内置 ZIP 拦截盘符与反斜杠穿越
		for _, badName := range []string{"C:evil.txt", `..\evil.txt`} {
			zp := filepath.Join(dir, "bad_"+strings.NewReplacer(":", "_", "\\", "_", ".", "_").Replace(badName)+".zip")
			zf, _ := os.Create(zp)
			zw := zip.NewWriter(zf)
			fw, _ := zw.Create(badName)
			_, _ = fw.Write([]byte("evil"))
			_ = zw.Close()
			_ = zf.Close()
			zr, _ := zip.OpenReader(zp)
			err := extractZipEntries(zr.File, absOut, true, 1024, 10, 4096)
			_ = zr.Close()
			if err == nil {
				t.Fatalf("expected extractZipEntries to block %q", badName)
			}
		}
	})

	t.Run("Round5DiskCleanupCancelAndJSONGrouping", func(t *testing.T) {
		scanDir := filepath.Join(dir, "r5_scan")
		_ = os.MkdirAll(scanDir, 0o755)
		_ = os.WriteFile(filepath.Join(scanDir, "big.bin"), []byte("123456"), 0o600)

		cancelRt := NewRuntime(paths, nil, nil)
		cancelRt.SetBinaryResolver(func(id string) (string, bool) {
			if id == "czkawka-cli" {
				return filepath.Join(dir, "fake-czkawka.exe"), true
			}
			return "", false
		})
		cctx, cancel := context.WithCancel(context.Background())
		cancel()
		if _, err := cancelRt.ScanDiskCleanup(cctx, CleanupScanRequest{RootDir: scanDir, Mode: "big_files", MinSizeBytes: 1}); err != context.Canceled {
			t.Fatalf("expected context.Canceled without fallback walk, got %v", err)
		}

		bigItems := parseCzkawkaGenericJSON([]byte(`{"meta":{"ver":1},"files":[{"path":"a.bin","size":100},{"path":"b.bin","size":50}]}`), "big_files")
		if len(bigItems) != 2 || bigItems[0].GroupID != "" || bigItems[1].GroupID != "" {
			t.Fatalf("expected empty GroupID for big_files, got %+v", bigItems)
		}
		dupItems := parseCzkawkaGenericJSON([]byte(`{"meta":{"ver":1},"hash1":[{"path":"x.bin","size":10},{"path":"y.bin","size":10}]}`), "duplicates")
		if len(dupItems) != 2 || dupItems[0].GroupID == "" || dupItems[0].GroupID != dupItems[1].GroupID {
			t.Fatalf("expected single shared GroupID for duplicate file slice, got %+v", dupItems)
		}

		// 取消时 scanBigFilesBuiltin / scanEmptyDirsBuiltin 必须返回 context.Canceled，不得返回半截结果
		if _, err := scanBigFilesBuiltin(cctx, scanDir, 1, time.Now()); err != context.Canceled {
			t.Fatalf("expected scanBigFilesBuiltin to return context.Canceled, got %v", err)
		}
		if _, err := scanEmptyDirsBuiltin(cctx, scanDir, time.Now()); err != context.Canceled {
			t.Fatalf("expected scanEmptyDirsBuiltin to return context.Canceled, got %v", err)
		}

		// extractZipEntries 必须显式拒绝 ZIP 符号链接条目
		symZip := filepath.Join(dir, "symlink.zip")
		sf, _ := os.Create(symZip)
		szw := zip.NewWriter(sf)
		hdr := &zip.FileHeader{Name: "link.txt", Method: zip.Store}
		hdr.SetMode(os.ModeSymlink | 0o777)
		sw, _ := szw.CreateHeader(hdr)
		_, _ = sw.Write([]byte("../secret"))
		_ = szw.Close()
		_ = sf.Close()
		szr, _ := zip.OpenReader(symZip)
		symErr := extractZipEntries(szr.File, filepath.Join(dir, "sym_out"), true, 1024, 10, 4096)
		_ = szr.Close()
		if symErr == nil || !strings.Contains(symErr.Error(), "符号链接") {
			t.Fatalf("expected extractZipEntries to reject symlink entry, got %v", symErr)
		}
	})
}
