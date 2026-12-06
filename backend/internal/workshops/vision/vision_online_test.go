package vision

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/xdd666t/boundless/backend/internal/core/persistence"
)

func TestOnlineSSRFAndAllowlistGuards(t *testing.T) {
	blockedURLs := []string{
		"http://127.0.0.1/secret",
		"http://localhost:8080/a.png",
		"http://192.168.1.10/img.jpg",
		"http://10.0.0.1/a.png",
		"http://169.254.169.254/latest/meta-data",
		"http://198.18.0.1/literal-fakeip.png",
		"http://[::1]/loopback.png",
		"http://[fd00::1]/ula.png",
		"https://user:pass@example.com/a.png",
		"file:///C:/Windows/win.ini",
	}
	for _, raw := range blockedURLs {
		if _, err := AssertSafePublicURL(raw, false); err == nil {
			t.Fatalf("expected SSRF block for %q", raw)
		}
	}

	if _, err := AssertSafePublicURL("https://cn.bing.com/images/async?q=cat", true); err != nil {
		t.Fatalf("expected valid https url to pass: %v", err)
	}
	if _, err := AssertSafePublicURL("http://cn.bing.com/images/async", true); err == nil {
		t.Fatalf("expected requireHTTPS to reject http")
	}

	// DNS Rebinding 防护：解析结果命中私网必须阻断；仅 TUN Fake-IP 允许通过 DNS 解析检查
	_, err := resolveSafePublicAddrs(context.Background(), "rebind.example.com", func(_ context.Context, _ string) ([]netip.Addr, error) {
		return []netip.Addr{netip.MustParseAddr("127.0.0.1")}, nil
	})
	if err == nil {
		t.Fatalf("expected DNS rebinding to 127.0.0.1 to fail")
	}
	addrs, err := resolveSafePublicAddrs(context.Background(), "tun.example.com", func(_ context.Context, _ string) ([]netip.Addr, error) {
		return []netip.Addr{netip.MustParseAddr("198.18.0.42")}, nil
	})
	if err != nil || len(addrs) != 1 {
		t.Fatalf("expected TUN Fake-IP DNS result to pass, err=%v", err)
	}
}

func TestOnlineParsersAndTokenBinaryFlow(t *testing.T) {
	bingHTML := `<a m="{&quot;murl&quot;:&quot;https://img.example.com/cat.png&quot;,&quot;turl&quot;:&quot;https://th.example.com/cat.jpg&quot;,&quot;t&quot;:&quot;Cute Cat&quot;,&quot;w&quot;:1200,&quot;h&quot;:800}"></a>`
	bingItems := parseBingResults(bingHTML, false, false)
	if len(bingItems) != 1 || bingItems[0].Width != 1200 || bingItems[0].Format != "png" {
		t.Fatalf("unexpected bing parse result: %+v", bingItems)
	}

	baiduJSON := `{"data":[{"thumbURL":"https://t.baidu.com/1.jpg","hoverURL":"https://h.baidu.com/1.jpg","width":800,"height":600,"filesize":"614","fromPageTitleEnc":"风景"}]}`
	baiduItems, err := parseBaiduResults(baiduJSON, false)
	if err != nil || len(baiduItems) != 1 || baiduItems[0].FileSize != 614*1024 {
		t.Fatalf("unexpected baidu parse result: err=%v items=%+v", err, baiduItems)
	}

	// 构造真实 32x32 PNG 走通不透明令牌二进制拉取与魔数/尺寸校验
	var pngBuf bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, 32, 32))
	img.Set(0, 0, color.RGBA{R: 255, G: 0, B: 0, A: 255})
	if err := png.Encode(&pngBuf, img); err != nil {
		t.Fatal(err)
	}
	pngBytes := pngBuf.Bytes()

	svc := NewOnlineSearchService()
	svc.customDo = func(r *http.Request) (*http.Response, error) {
		if r.URL.Host == "cn.bing.com" {
			return &http.Response{
				StatusCode: 200,
				Header:     make(http.Header),
				Body:       io.NopCloser(bytes.NewBufferString(bingHTML)),
			}, nil
		}
		return &http.Response{
			StatusCode: 200,
			Header:     http.Header{"Content-Type": []string{"image/png"}},
			Body:       io.NopCloser(bytes.NewReader(pngBytes)),
		}, nil
	}

	searchRes, err := svc.Search(context.Background(), OnlineSearchRequest{Provider: "bing", Query: "cat"})
	if err != nil || len(searchRes.Items) != 1 || searchRes.Items[0].AssetToken == "" {
		t.Fatalf("search failed: err=%v res=%+v", err, searchRes)
	}

	binRes, err := svc.FetchBinary(context.Background(), searchRes.Items[0].AssetToken, false, true)
	if err != nil || binRes.Ext != "png" || binRes.Width != 32 || binRes.Height != 32 {
		t.Fatalf("FetchBinary failed: err=%v res=%+v", err, binRes)
	}

	// 未知令牌必须拒绝
	if _, err := svc.FetchBinary(context.Background(), "tok_nonexistent", false, false); err == nil {
		t.Fatalf("expected invalid token rejection")
	}

	// 非法 HTML 伪装载荷必须被魔数校验拒绝
	if _, ok := DetectOnlineImageMagic([]byte("<!DOCTYPE html><html><body>blocked</body></html>")); ok {
		t.Fatalf("expected HTML payload to fail image magic check")
	}
}

func TestVisionKVStoreAndUpscaleCLIArgs(t *testing.T) {
	dir := t.TempDir()
	store, err := persistence.OpenStore(filepath.Join(dir, "vision.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	rt := NewRuntime(nil, nil, nil)
	rt.SetStore(store)
	ctx := context.Background()

	if err := rt.KVPut(ctx, "preset:film1", `{"name":"Portra"}`); err != nil {
		t.Fatalf("KVPut failed: %v", err)
	}
	val, found, err := rt.KVGet(ctx, "preset:film1")
	if err != nil || !found || val != `{"name":"Portra"}` {
		t.Fatalf("KVGet mismatch: found=%v val=%q err=%v", found, val, err)
	}
	entries, err := rt.KVList(ctx, "preset:")
	if err != nil || len(entries) != 1 {
		t.Fatalf("KVList failed: entries=%+v err=%v", entries, err)
	}
	if err := rt.KVDelete(ctx, "preset:film1"); err != nil {
		t.Fatalf("KVDelete failed: %v", err)
	}
	_, found, _ = rt.KVGet(ctx, "preset:film1")
	if found {
		t.Fatalf("expected deleted key to be absent")
	}

	// 验证 Upscayl NCNN 全参数 CLI 构造与自定义模型发现
	modelsDir := filepath.Join(dir, "custom_models")
	if err := os.MkdirAll(modelsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(modelsDir, "my-sharp-4x.param"), []byte("param"), 0o644)
	_ = os.WriteFile(filepath.Join(modelsDir, "my-sharp-4x.bin"), []byte("bin"), 0o644)
	models := DiscoverUpscaleModelInfos("", modelsDir)
	if len(models) == 0 || models[0].ID != "my-sharp-4x" || models[0].Source != "custom" {
		t.Fatalf("unexpected discovered models: %+v", models)
	}

	args := buildUpscaleCLIArgs("in.png", "out.webp", modelsDir, 4, "my-sharp-4x", "webp", 256, "0,1", true, 85)
	for _, want := range []string{"-i", "in.png", "-o", "out.webp", "-s", "4", "-n", "my-sharp-4x", "-f", "webp", "-t", "256", "-g", "0,1", "-x", "-c", "85", "-m", modelsDir} {
		if !slices.Contains(args, want) {
			t.Fatalf("expected arg %q in %v", want, args)
		}
	}
}

func TestReadWebPDimsVP8XCarryBit(t *testing.T) {
	// Width = 512 (stored as 511 = 0x0001ff), Height = 1024 (stored as 1023 = 0x0003ff)
	buf := make([]byte, 30)
	copy(buf[0:4], "RIFF")
	copy(buf[8:12], "WEBP")
	copy(buf[12:16], "VP8X")
	buf[24], buf[25], buf[26] = 0xff, 0x01, 0x00
	buf[27], buf[28], buf[29] = 0xff, 0x03, 0x00

	w, h := readWebPDims(buf)
	if w != 512 || h != 1024 {
		t.Fatalf("expected 512x1024 for VP8X WebP, got %dx%d", w, h)
	}
}

func TestSubmitAIUpscaleRejectsEmptyAndDirPaths(t *testing.T) {
	rt := NewRuntime(func(id string) (string, bool) {
		if id == "upscayl-ncnn" {
			return "fake-upscayl.exe", true
		}
		return "", false
	}, nil, nil)

	if _, err := rt.SubmitAIUpscale(AIUpscaleRequest{InputPath: "   "}); err == nil {
		t.Fatal("expected error for blank InputPath")
	}
	dir := t.TempDir()
	if _, err := rt.SubmitAIUpscale(AIUpscaleRequest{InputPath: dir}); err == nil {
		t.Fatal("expected error for directory InputPath")
	}
	if _, err := rt.SubmitAIUpscaleBatch(BatchUpscaleRequest{InputPaths: []string{"", "   "}}); err == nil {
		t.Fatal("expected error for blank batch InputPaths")
	}
	if _, err := rt.SubmitAIUpscaleBatch(BatchUpscaleRequest{InputPaths: []string{dir}}); err == nil {
		t.Fatal("expected error for directory in batch InputPaths")
	}
}
