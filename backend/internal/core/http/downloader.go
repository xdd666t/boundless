package netutil

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

var (
	platformProxyMu sync.RWMutex
	platformProxyFn func(*http.Request) (*url.URL, error)
)

// SetPlatformProxyProvider 允许桌面宿主（如 desktophost/mygo）注入系统级代理探测函数（WinHTTP/WinINET/PAC），
// 同时保持 core/http 零 GUI 宿主依赖。
func SetPlatformProxyProvider(fn func(*http.Request) (*url.URL, error)) {
	platformProxyMu.Lock()
	platformProxyFn = fn
	platformProxyMu.Unlock()
}

func resolvePlatformProxy(req *http.Request) (*url.URL, error) {
	platformProxyMu.RLock()
	fn := platformProxyFn
	platformProxyMu.RUnlock()
	if fn != nil {
		return fn(req)
	}
	return http.ProxyFromEnvironment(req)
}

// ResolveProxy 解析当前平台生效的系统代理或环境变量代理（供核心与特性 HTTP 客户端复用）。
func ResolveProxy(req *http.Request) (*url.URL, error) {
	return resolvePlatformProxy(req)
}

const (
	DefaultMaxDownloadBytes    int64         = 2 * 1024 * 1024 * 1024 // 2 GB safety cap
	DefaultDownloadIdleTimeout time.Duration = 60 * time.Second       // 单次读流无新字节超时
	DefaultProgressInterval    time.Duration = 200 * time.Millisecond // 进度回调最小间隔
	maxDownloadRetries         int           = 2
	maxRetryAfterDelay         time.Duration = 10 * time.Second
	MaxExtractFiles            int           = 10_000
	MaxExtractSingleFile       int64         = 1024 * 1024 * 1024     // 1 GB per file
	MaxExtractTotalBytes       int64         = 3 * 1024 * 1024 * 1024 // 3 GB total cap
)

// Client 持有受控连接池与超时策略，退出时必须关闭闲置连接。
type Client struct {
	httpClient       *http.Client
	downloadClient   *http.Client
	idleTimeout      time.Duration
	progressInterval time.Duration
}

func NewClient(timeout time.Duration) *Client {
	if timeout <= 0 {
		timeout = 10 * time.Minute
	}
	transport := &http.Transport{
		Proxy:                 resolvePlatformProxy,
		MaxIdleConns:          16,
		MaxIdleConnsPerHost:   8,
		IdleConnTimeout:       60 * time.Second,
		ResponseHeaderTimeout: 30 * time.Second,
	}
	return &Client{
		httpClient: &http.Client{
			Transport: transport,
			Timeout:   timeout,
		},
		// 下载流不设整包墙钟超时，改由 ResponseHeaderTimeout + 每段读流空闲超时 + ctx 取消共同兜底。
		downloadClient: &http.Client{
			Transport: transport,
		},
		idleTimeout:      DefaultDownloadIdleTimeout,
		progressInterval: DefaultProgressInterval,
	}
}

func (c *Client) HTTPClient() *http.Client {
	return c.httpClient
}

func (c *Client) CloseIdleConnections() {
	if c != nil && c.httpClient != nil {
		c.httpClient.CloseIdleConnections()
	}
}

type idleDeadlineGuard struct {
	mu      sync.Mutex
	timer   *time.Timer
	timeout time.Duration
	stopped bool
	fired   atomic.Bool
}

func newIdleDeadlineGuard(timeout time.Duration, cancel context.CancelFunc) *idleDeadlineGuard {
	g := &idleDeadlineGuard{timeout: timeout}
	g.timer = time.AfterFunc(timeout, func() {
		g.mu.Lock()
		if g.stopped {
			g.mu.Unlock()
			return
		}
		g.fired.Store(true)
		g.mu.Unlock()
		cancel()
	})
	return g
}

func (g *idleDeadlineGuard) reset() {
	g.mu.Lock()
	if !g.stopped && !g.fired.Load() {
		g.timer.Reset(g.timeout)
	}
	g.mu.Unlock()
}

func (g *idleDeadlineGuard) stop() {
	g.mu.Lock()
	g.stopped = true
	g.timer.Stop()
	g.mu.Unlock()
}

// DownloadOptions 描述受控文件下载与强校验参数。
type DownloadOptions struct {
	URLs             []string
	DestPath         string
	ExpectedSHA256   string
	MaxBytes         int64
	IdleTimeout      time.Duration
	ProgressInterval time.Duration
	OnProgress       func(downloaded, total int64)
}

// DownloadFile 按序尝试下载源列表，自动关闭响应体、限制字节上限并校验 64 位 SHA-256。
func (c *Client) DownloadFile(ctx context.Context, opts DownloadOptions) (string, error) {
	if len(opts.URLs) == 0 {
		return "", errors.New("下载地址列表为空")
	}
	maxBytes := opts.MaxBytes
	if maxBytes <= 0 {
		maxBytes = DefaultMaxDownloadBytes
	}
	idleTimeout := opts.IdleTimeout
	if idleTimeout <= 0 {
		idleTimeout = c.idleTimeout
	}
	if idleTimeout <= 0 {
		idleTimeout = DefaultDownloadIdleTimeout
	}
	progressInterval := opts.ProgressInterval
	if progressInterval <= 0 {
		progressInterval = c.progressInterval
	}
	if progressInterval <= 0 {
		progressInterval = DefaultProgressInterval
	}
	if err := os.MkdirAll(filepath.Dir(opts.DestPath), 0o755); err != nil {
		return "", err
	}

	var lastErr error
	for _, rawURL := range opts.URLs {
		trimmed := strings.TrimSpace(rawURL)
		if trimmed == "" {
			continue
		}
		sum, err := c.downloadSingle(ctx, trimmed, opts.DestPath, maxBytes, opts.ExpectedSHA256, idleTimeout, progressInterval, opts.OnProgress)
		if err == nil {
			return sum, nil
		}
		lastErr = err
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
	}
	if lastErr == nil {
		lastErr = errors.New("所有下载地址均无效")
	}
	return "", lastErr
}

func (c *Client) downloadSingle(
	ctx context.Context,
	rawURL string,
	destPath string,
	maxBytes int64,
	expectedSHA256 string,
	idleTimeout time.Duration,
	progressInterval time.Duration,
	onProgress func(downloaded, total int64),
) (string, error) {
	dlClient := c.downloadClient
	if dlClient == nil {
		dlClient = c.httpClient
	}
	var lastErr error
	for attempt := 0; attempt <= maxDownloadRetries; attempt++ {
		sum, retryDelay, retryable, err := c.downloadAttempt(
			ctx, dlClient, rawURL, destPath, maxBytes, expectedSHA256,
			idleTimeout, progressInterval, onProgress, attempt,
		)
		if err == nil {
			return sum, nil
		}
		lastErr = err
		if !retryable || attempt == maxDownloadRetries || ctx.Err() != nil {
			return "", err
		}
		timer := time.NewTimer(retryDelay)
		select {
		case <-timer.C:
		case <-ctx.Done():
			timer.Stop()
			return "", ctx.Err()
		}
	}
	return "", lastErr
}

func isRetryableHTTPStatus(code int) bool {
	return code == http.StatusTooManyRequests ||
		code == http.StatusBadGateway ||
		code == http.StatusServiceUnavailable ||
		code == http.StatusGatewayTimeout
}

func parseRetryDelay(resp *http.Response, attempt int) time.Duration {
	if raw := strings.TrimSpace(resp.Header.Get("Retry-After")); raw != "" {
		if secs, err := strconv.Atoi(raw); err == nil && secs >= 0 {
			d := time.Duration(secs) * time.Second
			if d > maxRetryAfterDelay {
				return maxRetryAfterDelay
			}
			if d < 50*time.Millisecond {
				return 50 * time.Millisecond
			}
			return d
		}
		if t, err := http.ParseTime(raw); err == nil {
			d := time.Until(t)
			if d > maxRetryAfterDelay {
				return maxRetryAfterDelay
			}
			if d > 0 {
				return d
			}
		}
	}
	base := time.Duration(200*(attempt+1)) * time.Millisecond
	if attempt >= 1 {
		base = 600 * time.Millisecond
	}
	jitter := time.Duration(time.Now().UnixNano()%100) * time.Millisecond
	return base + jitter
}

func renameWithRetry(srcPath, dstPath string) error {
	attempts := 1
	if runtime.GOOS == "windows" {
		attempts = 5
	}
	var err error
	for i := 0; i < attempts; i++ {
		err = os.Rename(srcPath, dstPath)
		if err == nil {
			return nil
		}
		if i+1 < attempts {
			time.Sleep(time.Duration(15*(i+1)) * time.Millisecond)
		}
	}
	return err
}

func (c *Client) downloadAttempt(
	ctx context.Context,
	dlClient *http.Client,
	rawURL string,
	destPath string,
	maxBytes int64,
	expectedSHA256 string,
	idleTimeout time.Duration,
	progressInterval time.Duration,
	onProgress func(downloaded, total int64),
	attempt int,
) (string, time.Duration, bool, error) {
	reqCtx, reqCancel := context.WithCancel(ctx)
	defer reqCancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", 0, false, err
	}
	req.Header.Set("User-Agent", "Boundless-EngineHub/0.1")

	resp, err := dlClient.Do(req)
	if err != nil {
		return "", 0, false, err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		if isRetryableHTTPStatus(resp.StatusCode) {
			return "", parseRetryDelay(resp, attempt), true, fmt.Errorf("下载失败 HTTP %d (%s)", resp.StatusCode, rawURL)
		}
		return "", 0, false, fmt.Errorf("下载失败 HTTP %d (%s)", resp.StatusCode, rawURL)
	}
	lowerDest := strings.ToLower(destPath)
	contentType := strings.ToLower(strings.TrimSpace(resp.Header.Get("Content-Type")))
	if strings.Contains(contentType, "text/html") &&
		!strings.HasSuffix(lowerDest, ".html") &&
		!strings.HasSuffix(lowerDest, ".htm") {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return "", 0, false, fmt.Errorf("下载源返回了 HTML 页面而非二进制文件 (%s)", rawURL)
	}

	tmpFile, err := os.CreateTemp(filepath.Dir(destPath), ".mote-dl-*.part")
	if err != nil {
		return "", 0, false, err
	}
	tmpPath := tmpFile.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	idle := newIdleDeadlineGuard(idleTimeout, reqCancel)
	defer idle.stop()

	hasher := sha256.New()
	limited := io.LimitReader(resp.Body, maxBytes+1)
	buf := make([]byte, 32*1024)
	var written int64
	total := resp.ContentLength
	var lastProgressAt time.Time
	lastReportedBytes := int64(-1)

	for {
		n, readErr := limited.Read(buf)
		if n > 0 {
			idle.reset()
			written += int64(n)
			if written > maxBytes {
				_ = tmpFile.Close()
				return "", 0, false, fmt.Errorf("下载文件超出最大字节上限 (%d bytes)", maxBytes)
			}
			if _, wErr := tmpFile.Write(buf[:n]); wErr != nil {
				_ = tmpFile.Close()
				return "", 0, false, wErr
			}
			_, _ = hasher.Write(buf[:n])
			if onProgress != nil {
				now := time.Now()
				if lastProgressAt.IsZero() || now.Sub(lastProgressAt) >= progressInterval || (total > 0 && written >= total) {
					onProgress(written, total)
					lastProgressAt = now
					lastReportedBytes = written
				}
			}
		}
		if readErr == io.EOF {
			if onProgress != nil && written > 0 && written != lastReportedBytes {
				onProgress(written, total)
			}
			break
		}
		if readErr != nil {
			_ = tmpFile.Close()
			if ctx.Err() != nil {
				return "", 0, false, ctx.Err()
			}
			if idle.fired.Load() {
				return "", 0, false, fmt.Errorf("下载空闲超时（超过 %s 未收到新数据）: %w", idleTimeout, readErr)
			}
			return "", 0, false, readErr
		}
	}

	if err = tmpFile.Sync(); err != nil {
		_ = tmpFile.Close()
		return "", 0, false, err
	}
	if err = tmpFile.Close(); err != nil {
		return "", 0, false, err
	}

	actualHash := hex.EncodeToString(hasher.Sum(nil))
	wantHash := strings.ToLower(strings.TrimSpace(expectedSHA256))
	if wantHash != "" && actualHash != wantHash {
		return "", 0, false, fmt.Errorf("SHA-256 校验失败: 期望 %s, 实际 %s", wantHash, actualHash)
	}

	if err = renameWithRetry(tmpPath, destPath); err != nil {
		return "", 0, false, fmt.Errorf("落盘下载文件失败: %w", err)
	}
	cleanup = false
	return actualHash, 0, false, nil
}
