package server

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"path/filepath"
	"testing"
	"time"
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
