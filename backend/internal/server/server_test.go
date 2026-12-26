package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/xdd666t/boundless/backend/internal/core/foundation"
)

func TestBoundlessRuntimeAlignmentAuthAndManifest(t *testing.T) {
	dir := t.TempDir()
	rt, err := NewBoundlessRuntime(RuntimeConfig{
		CustomDataRoot: filepath.Join(dir, "boundless-data"),
		ListenAddr:     "127.0.0.1:0",
		SessionToken:   "boundless-secret-test-token",
		RequireToken:   true,
	})
	if err != nil {
		t.Fatalf("NewBoundlessRuntime failed: %v", err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if shutErr := rt.Shutdown(ctx); shutErr != nil {
			t.Errorf("Shutdown failed: %v", shutErr)
		}
	}()

	if err = rt.VerifyCatalogAlignment(); err != nil {
		t.Fatalf("VerifyCatalogAlignment failed: %v", err)
	}

	client := &http.Client{Timeout: 3 * time.Second}
	defer client.CloseIdleConnections()

	// 1. /boundless/manifest.json 可公开被宿主发现，且包含全部 5 大工坊
	mResp, err := client.Get(rt.IPCServer.BaseURL() + "/boundless/manifest.json")
	if err != nil {
		t.Fatal(err)
	}
	defer mResp.Body.Close()
	if mResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 manifest, got %d", mResp.StatusCode)
	}
	var manifest BoundlessManifest
	if err = json.NewDecoder(mResp.Body).Decode(&manifest); err != nil {
		t.Fatalf("decode manifest failed: %v", err)
	}
	if manifest.ProtocolVersion != "1.0" || !manifest.Capabilities.NativeBackend || len(manifest.Workshops) != 5 {
		t.Fatalf("unexpected manifest: %+v", manifest)
	}

	// 2. 缺令牌必须 401
	rpcURL := rt.IPCServer.BaseURL() + "/api/rpc"
	unauthResp, err := client.Post(rpcURL, "application/json", bytes.NewBufferString(`{"method":"engines.snapshot"}`))
	if err != nil {
		t.Fatal(err)
	}
	unauthResp.Body.Close()
	if unauthResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", unauthResp.StatusCode)
	}

	// 3. 非法 JSON 必须 400
	badReq, _ := http.NewRequest(http.MethodPost, rpcURL, bytes.NewBufferString(`{bad-json`))
	badReq.Header.Set("X-Boundless-Token", "boundless-secret-test-token")
	badResp, err := client.Do(badReq)
	if err != nil {
		t.Fatal(err)
	}
	badResp.Body.Close()
	if badResp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 on bad json, got %d", badResp.StatusCode)
	}

	// 4. 合法令牌 + 方法调用必须 200
	okReq, _ := http.NewRequest(http.MethodPost, rpcURL, bytes.NewBufferString(`{"requestId":"r1","method":"engines.snapshot","params":{}}`))
	okReq.Header.Set("X-Boundless-Token", "boundless-secret-test-token")
	okResp, err := client.Do(okReq)
	if err != nil {
		t.Fatal(err)
	}
	okResp.Body.Close()
	if okResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on valid rpc, got %d", okResp.StatusCode)
	}
}

func TestHandleStageFileDecodesEncodedFileNameAndSanitizesPath(t *testing.T) {
	dir := t.TempDir()
	rt, err := NewBoundlessRuntime(RuntimeConfig{
		CustomDataRoot: filepath.Join(dir, "boundless-data"),
		ListenAddr:     "127.0.0.1:0",
		SessionToken:   "stage-token",
		RequireToken:   true,
	})
	if err != nil {
		t.Fatalf("NewBoundlessRuntime failed: %v", err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if shutErr := rt.Shutdown(ctx); shutErr != nil {
			t.Errorf("Shutdown failed: %v", shutErr)
		}
	}()

	client := &http.Client{Timeout: 3 * time.Second}
	defer client.CloseIdleConnections()

	stageURL := rt.IPCServer.BaseURL() + "/api/stage-file"

	// 1. 缺令牌必须 401
	unauthReq, _ := http.NewRequest(http.MethodPost, stageURL, bytes.NewBufferString("abc"))
	unauthResp, err := client.Do(unauthReq)
	if err != nil {
		t.Fatal(err)
	}
	unauthResp.Body.Close()
	if unauthResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", unauthResp.StatusCode)
	}

	// 2. X-File-Name 经过 URL 编码（含中文、空格与路径穿越）应正确解码并净化文件名
	rawName := "../../中文 报告.pdf"
	req, _ := http.NewRequest(http.MethodPost, stageURL, bytes.NewBufferString("%PDF-demo"))
	req.Header.Set("X-Boundless-Token", "stage-token")
	req.Header.Set("Content-Type", "application/pdf")
	req.Header.Set("X-File-Name", url.PathEscape(rawName))

	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 staging file, got %d", resp.StatusCode)
	}
	var payload struct {
		OK   bool          `json:"ok"`
		File LocalFileMeta `json:"file"`
	}
	if err = json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		t.Fatalf("decode stage response failed: %v", err)
	}
	if !payload.OK || payload.File.Name != "中文 报告.pdf" {
		t.Fatalf("unexpected staged file meta: %+v", payload)
	}
	if filepath.Dir(payload.File.Path) != filepath.Join(rt.Paths.TempDir, "staged") {
		t.Fatalf("staged file escaped stage dir: %s", payload.File.Path)
	}

	// 3. 退化文件名（%2e%2e / .. / . . / .）必须统一回退 dropped-file.bin，且与落盘文件名一致
	for _, headerVal := range []string{"%2e%2e", "..", ". .", "."} {
		edgeReq, _ := http.NewRequest(http.MethodPost, stageURL, bytes.NewBufferString("edge-data"))
		edgeReq.Header.Set("X-Boundless-Token", "stage-token")
		edgeReq.Header.Set("Content-Type", "application/octet-stream")
		edgeReq.Header.Set("X-File-Name", headerVal)

		edgeResp, edgeErr := client.Do(edgeReq)
		if edgeErr != nil {
			t.Fatalf("stage %q failed: %v", headerVal, edgeErr)
		}
		var edgePayload struct {
			OK   bool          `json:"ok"`
			File LocalFileMeta `json:"file"`
		}
		decErr := json.NewDecoder(edgeResp.Body).Decode(&edgePayload)
		edgeResp.Body.Close()
		if edgeResp.StatusCode != http.StatusOK || decErr != nil {
			t.Fatalf("stage %q unexpected response: status=%d err=%v", headerVal, edgeResp.StatusCode, decErr)
		}
		if !edgePayload.OK || edgePayload.File.Name != "dropped-file.bin" {
			t.Fatalf("stage %q expected name dropped-file.bin, got %q", headerVal, edgePayload.File.Name)
		}
		if !strings.HasSuffix(filepath.Base(edgePayload.File.Path), "-dropped-file.bin") {
			t.Fatalf("stage %q disk filename mismatch: %s", headerVal, edgePayload.File.Path)
		}
	}
}

func TestStageCleanupEvictionContentLengthAndCharsetUTF8(t *testing.T) {
	root := t.TempDir()
	stageDir := filepath.Join(root, "staged")
	outsideDir := filepath.Join(root, "outside")
	if err := os.MkdirAll(stageDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(outsideDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// 1. 启动清理仅删除 stageDir 中超过 24h 的普通文件，保留新文件、子目录与外部文件
	expiredFile := filepath.Join(stageDir, "old.tmp")
	freshFile := filepath.Join(stageDir, "fresh.tmp")
	subDir := filepath.Join(stageDir, "keepdir")
	outsideOld := filepath.Join(outsideDir, "user-old.txt")
	for _, p := range []string{expiredFile, freshFile, outsideOld} {
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatal(err)
	}
	oldTime := time.Now().Add(-26 * time.Hour)
	_ = os.Chtimes(expiredFile, oldTime, oldTime)
	_ = os.Chtimes(outsideOld, oldTime, oldTime)

	reg := NewLocalFileRegistry(stageDir)
	if _, err := os.Stat(expiredFile); !os.IsNotExist(err) {
		t.Fatalf("expected expired staged file to be removed, err=%v", err)
	}
	if _, err := os.Stat(freshFile); err != nil {
		t.Fatalf("expected fresh staged file preserved, err=%v", err)
	}
	if _, err := os.Stat(subDir); err != nil {
		t.Fatalf("expected subdir preserved, err=%v", err)
	}
	if _, err := os.Stat(outsideOld); err != nil {
		t.Fatalf("expected outside file untouched, err=%v", err)
	}

	// 2. 超容量淘汰仅删除 stageDir 内旧文件，绝不删除外部原文件
	firstStaged := filepath.Join(stageDir, "evict-staged.bin")
	firstOutside := filepath.Join(outsideDir, "evict-outside.bin")
	if err := os.WriteFile(firstStaged, []byte("s"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(firstOutside, []byte("o"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := reg.RegisterPath(firstStaged, "http://127.0.0.1:1"); err != nil {
		t.Fatal(err)
	}
	if _, err := reg.RegisterPath(firstOutside, "http://127.0.0.1:1"); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < maxRegisteredLocalFiles; i++ {
		p := filepath.Join(outsideDir, fmt.Sprintf("pad-%d.bin", i))
		if err := os.WriteFile(p, []byte("p"), 0o644); err != nil {
			t.Fatal(err)
		}
		if _, err := reg.RegisterPath(p, "http://127.0.0.1:1"); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := os.Stat(firstStaged); !os.IsNotExist(err) {
		t.Fatalf("expected evicted staged file removed, err=%v", err)
	}
	if _, err := os.Stat(firstOutside); err != nil {
		t.Fatalf("expected evicted outside file untouched, err=%v", err)
	}

	// 3. Content-Length 超限立即返回 413 且不写入临时文件，并校验所有 JSON 响应含 charset=utf-8
	beforeEntries, _ := os.ReadDir(stageDir)
	srv := NewIPCServer(IPCServerConfig{
		DataDir:      filepath.Join(root, "data"),
		StageDir:     stageDir,
		SessionToken: "tok",
		RequireToken: true,
	})
	oversizeReq := httptest.NewRequest(http.MethodPost, "/api/stage-file", bytes.NewReader([]byte("x")))
	oversizeReq.Header.Set("X-Boundless-Token", "tok")
	oversizeReq.ContentLength = maxStageUploadBytes + 1
	rec := httptest.NewRecorder()
	srv.handleStageFile(rec, oversizeReq)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for oversized Content-Length, got %d", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.Contains(strings.ToLower(ct), "charset=utf-8") {
		t.Fatalf("expected utf-8 charset in stage 413 Content-Type, got %q", ct)
	}
	afterEntries, _ := os.ReadDir(stageDir)
	if len(afterEntries) != len(beforeEntries) {
		t.Fatalf("expected no temp file created on 413, before=%d after=%d", len(beforeEntries), len(afterEntries))
	}

	// 4. ipc_server JSON 响应（health / rpc 401 / rpc 400）均包含 charset=utf-8
	for _, tc := range []struct {
		name string
		call func(*httptest.ResponseRecorder)
		code int
	}{
		{
			name: "health",
			code: http.StatusOK,
			call: func(w *httptest.ResponseRecorder) {
				srv.handleHealth(w, httptest.NewRequest(http.MethodGet, "/api/health", nil))
			},
		},
		{
			name: "rpc-401",
			code: http.StatusUnauthorized,
			call: func(w *httptest.ResponseRecorder) {
				srv.handleRPC(w, httptest.NewRequest(http.MethodPost, "/api/rpc", bytes.NewBufferString(`{}`)))
			},
		},
		{
			name: "rpc-400",
			code: http.StatusBadRequest,
			call: func(w *httptest.ResponseRecorder) {
				r := httptest.NewRequest(http.MethodPost, "/api/rpc", bytes.NewBufferString(`{bad`))
				r.Header.Set("X-Boundless-Token", "tok")
				srv.handleRPC(w, r)
			},
		},
	} {
		w := httptest.NewRecorder()
		tc.call(w)
		if w.Code != tc.code {
			t.Fatalf("%s expected %d, got %d", tc.name, tc.code, w.Code)
		}
		if ct := w.Header().Get("Content-Type"); !strings.Contains(strings.ToLower(ct), "charset=utf-8") {
			t.Fatalf("%s expected utf-8 charset, got %q", tc.name, ct)
		}
	}
}

func TestStaticManifestAlignedWithGoManifest(t *testing.T) {
	staticPath := filepath.Join("..", "..", "..", "web", "apps", "workshop-runtime", "public", "boundless", "manifest.json")
	raw, err := os.ReadFile(staticPath)
	if err != nil {
		if os.IsNotExist(err) {
			t.Skipf("static manifest not present at %s", staticPath)
		}
		t.Fatalf("read static manifest failed: %v", err)
	}
	var staticM BoundlessManifest
	if err = json.Unmarshal(raw, &staticM); err != nil {
		t.Fatalf("parse static manifest failed: %v", err)
	}
	goM := BuildManifest(staticM.Version, false)

	if vpRaw, vpErr := os.ReadFile(filepath.Join("..", "..", "..", "version.properties")); vpErr == nil {
		for _, line := range strings.Split(strings.ReplaceAll(string(vpRaw), "\r\n", "\n"), "\n") {
			trimmed := strings.TrimSpace(line)
			if strings.HasPrefix(trimmed, "version=") {
				wantVer := strings.TrimSpace(strings.TrimPrefix(trimmed, "version="))
				if wantVer != "" && staticM.Version != wantVer {
					t.Fatalf("static manifest version drift: static=%q version.properties=%q", staticM.Version, wantVer)
				}
				break
			}
		}
	}
	if staticM.ProtocolVersion != goM.ProtocolVersion {
		t.Fatalf("protocolVersion drift: static=%q go=%q", staticM.ProtocolVersion, goM.ProtocolVersion)
	}
	if len(staticM.Workshops) != len(goM.Workshops) {
		t.Fatalf("workshop count drift: static=%d go=%d", len(staticM.Workshops), len(goM.Workshops))
	}

	assertSetEq := func(label string, a, b []string) {
		t.Helper()
		ma := make(map[string]bool, len(a))
		mb := make(map[string]bool, len(b))
		for _, v := range a {
			ma[v] = true
		}
		for _, v := range b {
			mb[v] = true
		}
		if len(ma) != len(mb) {
			t.Fatalf("%s drift: static=%v go=%v", label, a, b)
		}
		for k := range ma {
			if !mb[k] {
				t.Fatalf("%s missing %q in go manifest (static=%v go=%v)", label, k, a, b)
			}
		}
	}

	for i := range goM.Workshops {
		gw := goM.Workshops[i]
		sw := staticM.Workshops[i]
		if sw.ID != gw.ID {
			t.Fatalf("workshop order/id drift at %d: static=%q go=%q", i, sw.ID, gw.ID)
		}
		if sw.RequiresNativeBackend != gw.RequiresNativeBackend {
			t.Fatalf("workshop %s requiresNativeBackend drift: static=%v go=%v", gw.ID, sw.RequiresNativeBackend, gw.RequiresNativeBackend)
		}
		assertSetEq(gw.ID+".smartSniffPresets", sw.SmartSniffPresets, gw.SmartSniffPresets)

		if gw.ID == "doc" {
			var sIDs, gIDs []string
			for _, c := range sw.CommandEntries {
				sIDs = append(sIDs, c.ID)
			}
			for _, c := range gw.CommandEntries {
				gIDs = append(gIDs, c.ID)
			}
			assertSetEq("doc.commandEntries", sIDs, gIDs)
		}
	}
}

func TestNativeDialogAndClipboardRPCsFailWithoutBridge(t *testing.T) {
	dir := t.TempDir()
	srcFile := filepath.Join(dir, "sample.txt")
	if err := os.WriteFile(srcFile, []byte("hello"), 0o600); err != nil {
		t.Fatal(err)
	}
	rt, err := NewBoundlessRuntime(RuntimeConfig{
		CustomDataRoot: filepath.Join(dir, "boundless-data"),
		ListenAddr:     "127.0.0.1:0",
		SessionToken:   "tok-r3",
		RequireToken:   true,
	})
	if err != nil {
		t.Fatalf("NewBoundlessRuntime failed: %v", err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = rt.Shutdown(ctx)
	}()

	client := &http.Client{Timeout: 3 * time.Second}
	defer client.CloseIdleConnections()
	rpcURL := rt.IPCServer.BaseURL() + "/api/rpc"

	cases := []struct {
		method string
		params map[string]any
	}{
		{"host.pickFile", map[string]any{"title": "选择文件"}},
		{"host.pickFiles", map[string]any{"title": "多选文件"}},
		{"host.pickDirectory", map[string]any{"title": "选择目录"}},
		{"host.saveFileAs", map[string]any{"sourcePath": srcFile, "title": "另存为"}},
		{"host.writeClipboard", map[string]any{"text": "copied"}},
		{"vision.pickSavePath", map[string]any{"title": "保存图片", "defaultName": "out.png"}},
	}

	for _, tc := range cases {
		bodyBytes, _ := json.Marshal(map[string]any{
			"requestId": "r3-" + tc.method,
			"method":    tc.method,
			"params":    tc.params,
		})
		req, _ := http.NewRequest(http.MethodPost, rpcURL, bytes.NewReader(bodyBytes))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Boundless-Token", "tok-r3")
		resp, doErr := client.Do(req)
		if doErr != nil {
			t.Fatalf("%s request failed: %v", tc.method, doErr)
		}
		var env struct {
			OK    bool `json:"ok"`
			Error *struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		decErr := json.NewDecoder(resp.Body).Decode(&env)
		resp.Body.Close()
		if decErr != nil {
			t.Fatalf("%s decode failed: %v", tc.method, decErr)
		}
		if env.OK || env.Error == nil || strings.TrimSpace(env.Error.Message) == "" {
			t.Fatalf("%s expected ok=false with error message without bridge, got %+v", tc.method, env)
		}
	}
}

func TestStageFileThrottledExpiredCleanup(t *testing.T) {
	root := t.TempDir()
	stageDir := filepath.Join(root, "staged")
	if err := os.MkdirAll(stageDir, 0o755); err != nil {
		t.Fatal(err)
	}

	srv := NewIPCServer(IPCServerConfig{
		DataDir:      filepath.Join(root, "data"),
		StageDir:     stageDir,
		SessionToken: "tok-r5",
		RequireToken: true,
	})
	baseNow := time.Now()
	curNow := baseNow
	srv.fileRegistry.mu.Lock()
	srv.fileRegistry.lastCleanupAt = baseNow
	srv.fileRegistry.nowFn = func() time.Time { return curNow }
	srv.fileRegistry.mu.Unlock()

	oldPath := filepath.Join(stageDir, "expired-after-init.bin")
	freshPath := filepath.Join(stageDir, "fresh-after-init.bin")
	if err := os.WriteFile(oldPath, []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(freshPath, []byte("fresh"), 0o600); err != nil {
		t.Fatal(err)
	}
	oldMtime := baseNow.Add(-25 * time.Hour)
	freshMtime := baseNow.Add(-1 * time.Hour)
	_ = os.Chtimes(oldPath, oldMtime, oldMtime)
	_ = os.Chtimes(freshPath, freshMtime, freshMtime)

	doUpload := func(name string) {
		req := httptest.NewRequest(http.MethodPost, "/api/stage-file?name="+name, bytes.NewBufferString("payload"))
		req.Header.Set("X-Boundless-Token", "tok-r5")
		rec := httptest.NewRecorder()
		srv.handleStageFile(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("upload %s failed: code=%d body=%s", name, rec.Code, rec.Body.String())
		}
	}

	// 未满 1 小时：节流跳过扫描，expired-after-init.bin 暂不删除
	curNow = baseNow.Add(30 * time.Minute)
	doUpload("first.bin")
	if _, err := os.Stat(oldPath); err != nil {
		t.Fatalf("expected expired file untouched before 1h throttle window, err=%v", err)
	}

	// 推进超过 1 小时：自动触发清理，移除 >24h 文件，保留未过期文件
	curNow = baseNow.Add(61 * time.Minute)
	doUpload("second.bin")
	if _, err := os.Stat(oldPath); !os.IsNotExist(err) {
		t.Fatalf("expected expired file removed after 1h window, err=%v", err)
	}
	if _, err := os.Stat(freshPath); err != nil {
		t.Fatalf("expected fresh file preserved, err=%v", err)
	}
}

func TestRound2HealthCSPQueryTokenAndRPCLimit(t *testing.T) {
	dir := t.TempDir()
	srv := NewIPCServer(IPCServerConfig{
		DataDir:      filepath.Join(dir, "data"),
		StageDir:     filepath.Join(dir, "staged"),
		SessionToken: "r2-secret",
		RequireToken: true,
	})
	if err := srv.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}()

	client := &http.Client{Timeout: 3 * time.Second}
	defer client.CloseIdleConnections()

	// 1. /api/health 返回 requireToken 且不泄露令牌，CSP 含 tauri://* 与 app://*
	hResp, err := client.Get(srv.BaseURL() + "/api/health")
	if err != nil {
		t.Fatal(err)
	}
	defer hResp.Body.Close()
	csp := hResp.Header.Get("Content-Security-Policy")
	if !strings.Contains(csp, "tauri://*") || !strings.Contains(csp, "app://*") {
		t.Fatalf("expected CSP to include tauri://* and app://*, got %q", csp)
	}
	var hBody map[string]any
	if err = json.NewDecoder(hResp.Body).Decode(&hBody); err != nil {
		t.Fatal(err)
	}
	if hBody["requireToken"] != true {
		t.Fatalf("expected requireToken=true in /api/health, got %+v", hBody)
	}
	if encoded, _ := json.Marshal(hBody); strings.Contains(string(encoded), "r2-secret") {
		t.Fatalf("/api/health must never leak session token: %s", encoded)
	}

	// 2. /api/rpc 与 /api/stage-file 拒绝 query ?token=，仅接受请求头
	rpcQueryResp, err := client.Post(
		srv.BaseURL()+"/api/rpc?token=r2-secret",
		"application/json",
		bytes.NewBufferString(`{"method":"host.status"}`),
	)
	if err != nil {
		t.Fatal(err)
	}
	rpcQueryResp.Body.Close()
	if rpcQueryResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected /api/rpc?token= rejected with 401, got %d", rpcQueryResp.StatusCode)
	}

	stageQueryResp, err := client.Post(
		srv.BaseURL()+"/api/stage-file?token=r2-secret&name=a.txt",
		"text/plain",
		bytes.NewBufferString("hi"),
	)
	if err != nil {
		t.Fatal(err)
	}
	stageQueryResp.Body.Close()
	if stageQueryResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected /api/stage-file?token= rejected with 401, got %d", stageQueryResp.StatusCode)
	}

	// 3. /api/events 保留 ?token= 兼容浏览器 EventSource
	sseCtx, sseCancel := context.WithCancel(context.Background())
	sseReq, _ := http.NewRequestWithContext(sseCtx, http.MethodGet, srv.BaseURL()+"/api/events?token=r2-secret", nil)
	sseResp, err := client.Do(sseReq)
	if err != nil {
		t.Fatal(err)
	}
	if sseResp.StatusCode != http.StatusOK {
		sseResp.Body.Close()
		sseCancel()
		t.Fatalf("expected /api/events?token= allowed with 200, got %d", sseResp.StatusCode)
	}
	sseCancel()
	sseResp.Body.Close()

	// 4. /api/rpc 超出 8MB 返回 413 PAYLOAD_TOO_LARGE
	oversizedBody := bytes.Repeat([]byte("a"), maxRPCBodyBytes+16)
	ovReq := httptest.NewRequest(http.MethodPost, "/api/rpc", bytes.NewReader(oversizedBody))
	ovReq.Header.Set("X-Boundless-Token", "r2-secret")
	ovRec := httptest.NewRecorder()
	srv.handleRPC(ovRec, ovReq)
	if ovRec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for oversized RPC body, got %d body=%s", ovRec.Code, ovRec.Body.String())
	}
	if !strings.Contains(ovRec.Body.String(), "PAYLOAD_TOO_LARGE") {
		t.Fatalf("expected PAYLOAD_TOO_LARGE error code, got %s", ovRec.Body.String())
	}
}

func TestRound2SaveFileAsAtomic(t *testing.T) {
	dir := t.TempDir()
	srcFile := filepath.Join(dir, "source.bin")
	payload := bytes.Repeat([]byte("boundless-stream-"), 1024)
	if err := os.WriteFile(srcFile, payload, 0o600); err != nil {
		t.Fatal(err)
	}

	// 1. 源文件不存在 -> 不弹窗直接报错
	dialogCalled := false
	if _, err := saveFileAsWithDialog(filepath.Join(dir, "missing.bin"), "保存", "", func(string, string, []foundation.FileFilter) (string, error) {
		dialogCalled = true
		return "", nil
	}); err == nil || dialogCalled {
		t.Fatalf("expected missing source error without opening dialog, err=%v called=%v", err, dialogCalled)
	}

	// 2. 源路径为目录 -> 不弹窗直接报错
	subDir := filepath.Join(dir, "adir")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := saveFileAsWithDialog(subDir, "保存", "", func(string, string, []foundation.FileFilter) (string, error) {
		dialogCalled = true
		return "", nil
	}); err == nil || dialogCalled {
		t.Fatalf("expected directory error without opening dialog, err=%v called=%v", err, dialogCalled)
	}

	// 3. 用户取消弹窗 -> 返回 savedPath: nil
	resCancel, err := saveFileAsWithDialog(srcFile, "保存", "", func(string, string, []foundation.FileFilter) (string, error) {
		return "", nil
	})
	if err != nil {
		t.Fatalf("expected nil error on dialog cancel, got %v", err)
	}
	if resCancel.(map[string]any)["savedPath"] != nil {
		t.Fatalf("expected savedPath=nil on cancel, got %+v", resCancel)
	}

	// 4. 目标与源相同 -> 短路返回不损坏源文件
	resSame, err := saveFileAsWithDialog(srcFile, "保存", "", func(string, string, []foundation.FileFilter) (string, error) {
		return srcFile, nil
	})
	if err != nil {
		t.Fatalf("same file save failed: %v", err)
	}
	if resSame.(map[string]any)["savedPath"] != srcFile {
		t.Fatalf("unexpected same-file result: %+v", resSame)
	}
	if got, _ := os.ReadFile(srcFile); !bytes.Equal(got, payload) {
		t.Fatalf("source file corrupted after same-file save")
	}

	// 5. 正常原子流式拷贝 -> 内容一致且无残留 .tmp 文件
	destDir := filepath.Join(dir, "out")
	destFile := filepath.Join(destDir, "copied.bin")
	resOK, err := saveFileAsWithDialog(srcFile, "保存", "", func(string, string, []foundation.FileFilter) (string, error) {
		return destFile, nil
	})
	if err != nil {
		t.Fatalf("atomic save failed: %v", err)
	}
	if resOK.(map[string]any)["savedPath"] != destFile {
		t.Fatalf("unexpected dest result: %+v", resOK)
	}
	if got, _ := os.ReadFile(destFile); !bytes.Equal(got, payload) {
		t.Fatalf("copied file mismatch")
	}
	entries, _ := os.ReadDir(destDir)
	if len(entries) != 1 || entries[0].Name() != "copied.bin" {
		t.Fatalf("unexpected leftover files in destDir: %+v", entries)
	}
}

func TestRound2FileStreamLRUTruncateMultipartAndPercentName(t *testing.T) {
	root := t.TempDir()
	stageDir := filepath.Join(root, "staged")
	if err := os.MkdirAll(stageDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// 1. 真 LRU：注册 A, B，再注册 510 个填充项（总数 512），重访 A（移至队尾 MRU），再加 1 项 -> 淘汰 B 保留 A
	reg := NewLocalFileRegistry(stageDir)
	fileA := filepath.Join(stageDir, "a.bin")
	fileB := filepath.Join(stageDir, "b.bin")
	_ = os.WriteFile(fileA, []byte("a"), 0o644)
	_ = os.WriteFile(fileB, []byte("b"), 0o644)
	if _, err := reg.RegisterPath(fileA, "http://127.0.0.1:1"); err != nil {
		t.Fatal(err)
	}
	if _, err := reg.RegisterPath(fileB, "http://127.0.0.1:1"); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < maxRegisteredLocalFiles-2; i++ {
		p := filepath.Join(root, fmt.Sprintf("fill-%d.bin", i))
		_ = os.WriteFile(p, []byte("f"), 0o644)
		if _, err := reg.RegisterPath(p, "http://127.0.0.1:1"); err != nil {
			t.Fatal(err)
		}
	}
	// 重访 A，使其成为 MRU
	if _, err := reg.RegisterPath(fileA, "http://127.0.0.1:1"); err != nil {
		t.Fatal(err)
	}
	extra := filepath.Join(root, "extra.bin")
	_ = os.WriteFile(extra, []byte("e"), 0o644)
	if _, err := reg.RegisterPath(extra, "http://127.0.0.1:1"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(fileA); err != nil {
		t.Fatalf("expected MRU fileA preserved, err=%v", err)
	}
	if _, err := os.Stat(fileB); !os.IsNotExist(err) {
		t.Fatalf("expected LRU fileB evicted, err=%v", err)
	}

	// 2. 超长 UTF-8 汉字文件名安全截断 <= 180 字节且保留 .png 扩展名
	longChinese := strings.Repeat("超长中文测试", 30) + ".png"
	sanitized := sanitizeStagedName(longChinese)
	if len(sanitized) > maxStagedNameBytes {
		t.Fatalf("expected sanitized len <= %d, got %d", maxStagedNameBytes, len(sanitized))
	}
	if !utf8.ValidString(sanitized) {
		t.Fatalf("sanitized name is not valid UTF-8: %q", sanitized)
	}
	if !strings.HasSuffix(sanitized, ".png") {
		t.Fatalf("expected .png extension preserved, got %q", sanitized)
	}

	// 3. Multipart 超限返回 *http.MaxBytesError
	var mpBuf bytes.Buffer
	mw := multipart.NewWriter(&mpBuf)
	fw, _ := mw.CreateFormFile("file", "big.bin")
	_, _ = fw.Write(bytes.Repeat([]byte("z"), 4096))
	_ = mw.Close()
	mpReq := httptest.NewRequest(http.MethodPost, "/api/stage-file", &mpBuf)
	mpReq.Header.Set("Content-Type", mw.FormDataContentType())
	mpRec := httptest.NewRecorder()
	mpErr := parseStageMultipart(mpRec, mpReq, 512)
	var maxErr *http.MaxBytesError
	if !errors.As(mpErr, &maxErr) && (mpErr == nil || !strings.Contains(strings.ToLower(mpErr.Error()), "request body too large")) {
		t.Fatalf("expected MaxBytesError for oversized multipart, got %v", mpErr)
	}

	// 4. 非法 % 序列 X-File-Name 原样安全回退
	srv := NewIPCServer(IPCServerConfig{
		DataDir:      filepath.Join(root, "data"),
		StageDir:     stageDir,
		SessionToken: "tok-pct",
		RequireToken: true,
	})
	pctReq := httptest.NewRequest(http.MethodPost, "/api/stage-file", bytes.NewBufferString("ok"))
	pctReq.Header.Set("X-Boundless-Token", "tok-pct")
	pctReq.Header.Set("X-File-Name", "100%bad.txt")
	pctRec := httptest.NewRecorder()
	srv.handleStageFile(pctRec, pctReq)
	if pctRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for 100%%bad.txt, got %d body=%s", pctRec.Code, pctRec.Body.String())
	}
	var pctPayload struct {
		File LocalFileMeta `json:"file"`
	}
	if err := json.NewDecoder(pctRec.Body).Decode(&pctPayload); err != nil {
		t.Fatal(err)
	}
	if pctPayload.File.Name != "100%bad.txt" {
		t.Fatalf("expected literal name 100%%bad.txt preserved, got %q", pctPayload.File.Name)
	}
}

func TestPostWriteAndReverseSearchRejectQueryToken(t *testing.T) {
	dir := t.TempDir()
	const tok = "header-only-secret"
	rt, err := NewBoundlessRuntime(RuntimeConfig{
		CustomDataRoot: filepath.Join(dir, "boundless-data"),
		ListenAddr:     "127.0.0.1:0",
		SessionToken:   tok,
		RequireToken:   true,
	})
	if err != nil {
		t.Fatalf("NewBoundlessRuntime failed: %v", err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = rt.Shutdown(ctx)
	}()

	client := &http.Client{Timeout: 3 * time.Second}
	defer client.CloseIdleConnections()
	base := rt.IPCServer.BaseURL()

	// POST 写/上传接口必须拒绝 ?token= 查询参数（返回 401）
	for _, ep := range []string{
		"/api/doc/write-file?token=" + tok,
		"/api/vision/write-file?token=" + tok,
		"/api/vision/reverse-search?token=" + tok,
	} {
		req, _ := http.NewRequest(http.MethodPost, base+ep, bytes.NewBufferString("payload"))
		resp, doErr := client.Do(req)
		if doErr != nil {
			t.Fatalf("POST %s failed: %v", ep, doErr)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusUnauthorized {
			t.Fatalf("expected 401 for query-token POST %s, got %d", ep, resp.StatusCode)
		}
	}

	// X-Boundless-Token 请求头可正常通过 doc/write-file
	outDir := filepath.Join(dir, "out")
	okReq, _ := http.NewRequest(http.MethodPost, base+"/api/doc/write-file", bytes.NewBufferString("%PDF-ok"))
	okReq.Header.Set("X-Boundless-Token", tok)
	okReq.Header.Set("X-Doc-Dir", url.PathEscape(outDir))
	okReq.Header.Set("X-Doc-File-Name", "a+b.pdf")
	okResp, err := client.Do(okReq)
	if err != nil {
		t.Fatal(err)
	}
	okResp.Body.Close()
	if okResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 with header token on /api/doc/write-file, got %d", okResp.StatusCode)
	}

	// GET /api/vision/online-binary 仍允许 CheckAuth 的 ?token=（非 401，因缺有效 assetToken 返回 502）
	getResp, err := client.Get(base + "/api/vision/online-binary?token=" + tok)
	if err != nil {
		t.Fatal(err)
	}
	getResp.Body.Close()
	if getResp.StatusCode == http.StatusUnauthorized {
		t.Fatalf("expected GET /api/vision/online-binary?token= to keep query-token compat (non-401), got 401")
	}
}
