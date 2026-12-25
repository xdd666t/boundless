package vision

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	onlineBrowserUA     = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
	wikimediaUA         = "BoundlessVisionStudio/1.0.0 (local desktop image studio; non-commercial)"
	defaultOnlineTime   = 10 * time.Second
	maxAPIResponseBytes = 4 * 1024 * 1024
	maxRedirectHops     = 3
)

type safeHTTPResult struct {
	Status   int
	Headers  http.Header
	Body     []byte
	FinalURL string
}

type safeRequestOptions struct {
	Method       string
	RequireHTTPS bool
	Headers      map[string]string
	UserAgent    string
	Body         []byte
	MaxBytes     int64
	Timeout      time.Duration
	MaxRedirects int
	ValidateHost func(*url.URL) error
}

// isTunnelFakeIP 允许本地透明代理 TUN/Fake-IP (RFC 2544: 198.18.0.0/15) 仅在 DNS 解析结果中通过，
// 严禁字面 IP URL 直接命中。
func isTunnelFakeIP(addr netip.Addr) bool {
	a := addr.Unmap()
	if !a.Is4() {
		return false
	}
	b := a.As4()
	return b[0] == 198 && (b[1] == 18 || b[1] == 19)
}

// IsForbiddenIP 判断目标 IP 是否属于环回、私网、链路本地、CGNAT、文档保留或多播地址。
func IsForbiddenIP(addr netip.Addr) bool {
	if !addr.IsValid() {
		return true
	}
	if addr.Is4In6() {
		return IsForbiddenIP(addr.Unmap())
	}
	if addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() || addr.IsMulticast() || addr.IsUnspecified() {
		return true
	}
	if addr.Is4() {
		b := addr.As4()
		if b[0] == 0 || b[0] == 10 || b[0] == 127 || b[0] >= 224 {
			return true
		}
		if b[0] == 100 && b[1] >= 64 && b[1] <= 127 {
			return true
		}
		if b[0] == 169 && b[1] == 254 {
			return true
		}
		if b[0] == 172 && b[1] >= 16 && b[1] <= 31 {
			return true
		}
		if b[0] == 192 && b[1] == 0 && (b[2] == 0 || b[2] == 2) {
			return true
		}
		if b[0] == 192 && b[1] == 168 {
			return true
		}
		if b[0] == 198 && (b[1] == 18 || b[1] == 19) {
			return true
		}
		if b[0] == 198 && b[1] == 51 && b[2] == 100 {
			return true
		}
		if b[0] == 203 && b[1] == 0 && b[2] == 113 {
			return true
		}
		return false
	}
	b := addr.As16()
	if b[0] == 0x00 && b[1] == 0x64 && b[2] == 0xff && b[3] == 0x9b {
		return true
	}
	if b[0] == 0x01 && b[1] == 0x00 && b[2] == 0x00 && b[3] == 0x00 {
		return true
	}
	if (b[0] == 0x20 && b[1] == 0x01 && ((b[2] == 0x00 && b[3] == 0x00) || (b[2] == 0x0d && b[3] == 0xb8))) ||
		(b[0] == 0x20 && b[1] == 0x02) {
		return true
	}
	if b[0] == 0xfe && (b[1]&0xc0) == 0xc0 {
		return true
	}
	return false
}

// IsForbiddenHostname 拒绝 localhost、内网后缀以及字面保留 IP。
func IsForbiddenHostname(hostname string) bool {
	clean := strings.TrimRight(strings.Trim(strings.ToLower(strings.TrimSpace(hostname)), "[]"), ".")
	if clean == "" {
		return true
	}
	if clean == "localhost" ||
		strings.HasSuffix(clean, ".localhost") ||
		strings.HasSuffix(clean, ".local") ||
		strings.HasSuffix(clean, ".internal") ||
		strings.HasSuffix(clean, ".localdomain") ||
		strings.HasSuffix(clean, ".home.arpa") {
		return true
	}
	if ip, err := netip.ParseAddr(clean); err == nil {
		return IsForbiddenIP(ip)
	}
	return false
}

// AssertSafePublicURL 校验 URL 合法性、协议、无内嵌凭据且目标主机为公网安全地址。
func AssertSafePublicURL(rawURL string, requireHTTPS bool) (*url.URL, error) {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return nil, errors.New("URL 不能为空")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return nil, fmt.Errorf("非法 URL: %s", rawURL)
	}
	if parsed.User != nil {
		return nil, errors.New("禁止在 URL 中内嵌账号密码")
	}
	scheme := strings.ToLower(parsed.Scheme)
	if requireHTTPS {
		if scheme != "https" {
			return nil, fmt.Errorf("必须使用 HTTPS 协议: %s", scheme)
		}
	} else if scheme != "http" && scheme != "https" {
		return nil, fmt.Errorf("不支持的 URL 协议: %s", scheme)
	}
	if IsForbiddenHostname(parsed.Hostname()) {
		return nil, fmt.Errorf("禁止访问本机或私网主机: %s", parsed.Hostname())
	}
	return parsed, nil
}

func resolveSafePublicAddrs(ctx context.Context, host string, lookupFn func(context.Context, string) ([]netip.Addr, error)) ([]netip.Addr, error) {
	clean := strings.Trim(strings.TrimSpace(host), "[]")
	if ip, err := netip.ParseAddr(clean); err == nil {
		if IsForbiddenIP(ip) {
			return nil, fmt.Errorf("禁止访问保留 IP: %s", clean)
		}
		return []netip.Addr{ip}, nil
	}
	var (
		addrs []netip.Addr
		err   error
	)
	if lookupFn != nil {
		addrs, err = lookupFn(ctx, clean)
	} else {
		addrs, err = net.DefaultResolver.LookupNetIP(ctx, "ip", clean)
	}
	if err != nil {
		return nil, err
	}
	if len(addrs) == 0 {
		return nil, fmt.Errorf("DNS 解析未返回任何地址: %s", clean)
	}
	for _, addr := range addrs {
		if IsForbiddenIP(addr) && !isTunnelFakeIP(addr) {
			return nil, fmt.Errorf("DNS 解析命中受禁内网地址 (%s -> %s)", clean, addr.String())
		}
	}
	return addrs, nil
}

func executeSafeRequest(
	ctx context.Context,
	rawURL string,
	opts safeRequestOptions,
	lookupFn func(context.Context, string) ([]netip.Addr, error),
	customDo func(*http.Request) (*http.Response, error),
) (safeHTTPResult, error) {
	method := strings.ToUpper(strings.TrimSpace(opts.Method))
	if method == "" {
		method = http.MethodGet
	}
	timeout := opts.Timeout
	if timeout <= 0 || timeout > 30*time.Second {
		timeout = defaultOnlineTime
	}
	maxBytes := opts.MaxBytes
	if maxBytes <= 0 {
		maxBytes = maxAPIResponseBytes
	}
	maxRedirs := opts.MaxRedirects
	if maxRedirs <= 0 {
		maxRedirs = maxRedirectHops
	}

	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	currentURL, err := AssertSafePublicURL(rawURL, opts.RequireHTTPS)
	if err != nil {
		return safeHTTPResult{}, err
	}

	for hop := 0; hop <= maxRedirs; hop++ {
		if opts.ValidateHost != nil {
			if err = opts.ValidateHost(currentURL); err != nil {
				return safeHTTPResult{}, err
			}
		}
		resp, doErr := dispatchPinnedHTTP(reqCtx, method, currentURL, opts, lookupFn, customDo)
		if doErr != nil {
			return safeHTTPResult{}, doErr
		}
		if isRedirectCode(resp.StatusCode) && resp.Header.Get("Location") != "" {
			loc := resp.Header.Get("Location")
			_ = resp.Body.Close()
			if hop == maxRedirs {
				return safeHTTPResult{}, fmt.Errorf("超出最大重定向次数 (%d)", maxRedirs)
			}
			ref, parseErr := url.Parse(loc)
			if parseErr != nil {
				return safeHTTPResult{}, parseErr
			}
			nextURL := currentURL.ResolveReference(ref)
			currentURL, err = AssertSafePublicURL(nextURL.String(), opts.RequireHTTPS)
			if err != nil {
				return safeHTTPResult{}, err
			}
			continue
		}
		return readBoundedResponse(resp, maxBytes, currentURL.String())
	}
	return safeHTTPResult{}, errors.New("重定向异常中止")
}

func dispatchPinnedHTTP(
	ctx context.Context,
	method string,
	targetURL *url.URL,
	opts safeRequestOptions,
	lookupFn func(context.Context, string) ([]netip.Addr, error),
	customDo func(*http.Request) (*http.Response, error),
) (*http.Response, error) {
	var bodyReader io.Reader
	if len(opts.Body) > 0 {
		bodyReader = bytes.NewReader(opts.Body)
	}
	req, err := http.NewRequestWithContext(ctx, method, targetURL.String(), bodyReader)
	if err != nil {
		return nil, err
	}
	ua := opts.UserAgent
	if ua == "" {
		ua = onlineBrowserUA
	}
	req.Header.Set("User-Agent", ua)
	for k, v := range opts.Headers {
		if strings.TrimSpace(v) != "" {
			req.Header.Set(k, v)
		}
	}
	if customDo != nil {
		return customDo(req)
	}

	resolvedAddrs, err := resolveSafePublicAddrs(ctx, targetURL.Hostname(), lookupFn)
	if err != nil {
		return nil, err
	}
	port := targetURL.Port()
	if port == "" {
		if strings.EqualFold(targetURL.Scheme, "https") {
			port = "443"
		} else {
			port = "80"
		}
	}
	dialer := &net.Dialer{Timeout: 8 * time.Second, KeepAlive: 15 * time.Second}
	tr := &http.Transport{
		DisableKeepAlives: true,
		DialContext: func(dctx context.Context, network, _ string) (net.Conn, error) {
			var lastErr error
			for _, addr := range resolvedAddrs {
				conn, dErr := dialer.DialContext(dctx, network, net.JoinHostPort(addr.String(), port))
				if dErr == nil {
					return conn, nil
				}
				lastErr = dErr
			}
			if lastErr != nil {
				return nil, lastErr
			}
			return nil, errors.New("无可用公网 IP 地址")
		},
		TLSHandshakeTimeout: 8 * time.Second,
	}
	defer tr.CloseIdleConnections()
	client := &http.Client{
		Transport: tr,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	return client.Do(req)
}

func readBoundedResponse(resp *http.Response, maxBytes int64, finalURL string) (safeHTTPResult, error) {
	defer resp.Body.Close()
	if cl := resp.Header.Get("Content-Length"); cl != "" {
		if n, err := strconv.ParseInt(strings.TrimSpace(cl), 10, 64); err == nil && n > maxBytes {
			return safeHTTPResult{}, fmt.Errorf("响应体超过 %d 字节上限", maxBytes)
		}
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil {
		return safeHTTPResult{}, err
	}
	if int64(len(data)) > maxBytes {
		return safeHTTPResult{}, fmt.Errorf("响应体超过 %d 字节上限", maxBytes)
	}
	return safeHTTPResult{
		Status:   resp.StatusCode,
		Headers:  resp.Header.Clone(),
		Body:     data,
		FinalURL: finalURL,
	}, nil
}

func isRedirectCode(status int) bool {
	return status == http.StatusMovedPermanently ||
		status == http.StatusFound ||
		status == http.StatusSeeOther ||
		status == http.StatusTemporaryRedirect ||
		status == http.StatusPermanentRedirect
}
