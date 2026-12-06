package vision

import (
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	maxOnlineImageBytes = 20 * 1024 * 1024
	maxOnlineCacheItems = 30
	maxOnlineCacheBytes = 40 * 1024 * 1024
	minRasterImageBytes = 64
)

type OnlineBinaryResult struct {
	Bytes           []byte
	MimeType        string
	Ext             string
	Width           int
	Height          int
	Size            int
	DegradedToThumb bool
}

type scopedRefererRule struct {
	suffixes []string
	referer  string
}

var scopedRefererRules = []scopedRefererRule{
	{suffixes: []string{"baidu.com", "bdimg.com", "bdstatic.com"}, referer: "https://image.baidu.com/"},
	{suffixes: []string{"huaban.com"}, referer: "https://huaban.com/"},
	{suffixes: []string{"bing.net", "bing.com"}, referer: "https://cn.bing.com/"},
	{suffixes: []string{"sogoucdn.com", "sogou.com"}, referer: "https://pic.sogou.com/"},
	{suffixes: []string{"qhimgs1.com", "qhimgs2.com", "qhimgs3.com", "qhimg.com", "so.com"}, referer: "https://image.so.com/"},
	{suffixes: []string{"wikimedia.org", "wikipedia.org"}, referer: "https://commons.wikimedia.org/"},
}

func resolveScopedReferer(hostname string) string {
	for _, rule := range scopedRefererRules {
		if matchesHostSuffix(hostname, rule.suffixes) {
			return rule.referer
		}
	}
	return ""
}

type binaryMemoryLRU struct {
	mu         sync.Mutex
	maxItems   int
	maxBytes   int
	totalBytes int
	order      []string
	items      map[string]OnlineBinaryResult
}

func newBinaryMemoryLRU(maxItems, maxBytes int) *binaryMemoryLRU {
	return &binaryMemoryLRU{
		maxItems: maxItems,
		maxBytes: maxBytes,
		order:    make([]string, 0, maxItems),
		items:    make(map[string]OnlineBinaryResult, maxItems),
	}
}

func (c *binaryMemoryLRU) Get(key string) (OnlineBinaryResult, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	v, ok := c.items[key]
	if !ok {
		return OnlineBinaryResult{}, false
	}
	return v, true
}

func (c *binaryMemoryLRU) Set(key string, val OnlineBinaryResult) {
	if val.Size > c.maxBytes {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if prev, ok := c.items[key]; ok {
		c.totalBytes -= prev.Size
		if c.totalBytes < 0 {
			c.totalBytes = 0
		}
	} else {
		c.order = append(c.order, key)
	}
	c.items[key] = val
	c.totalBytes += val.Size
	for (len(c.items) > c.maxItems || c.totalBytes > c.maxBytes) && len(c.order) > 0 {
		oldest := c.order[0]
		c.order = c.order[1:]
		if old, ok := c.items[oldest]; ok {
			delete(c.items, oldest)
			c.totalBytes -= old.Size
			if c.totalBytes < 0 {
				c.totalBytes = 0
			}
		}
	}
}

type magicFormat struct {
	ext      string
	mimeType string
}

// DetectOnlineImageMagic 按字节魔数识别常见在线图像格式，拒绝伪装 HTML/脚本载荷。
func DetectOnlineImageMagic(buf []byte) (magicFormat, bool) {
	if len(buf) < 12 {
		return magicFormat{}, false
	}
	if buf[0] == 0x89 && buf[1] == 0x50 && buf[2] == 0x4e && buf[3] == 0x47 {
		return magicFormat{ext: "png", mimeType: "image/png"}, true
	}
	if buf[0] == 0xff && buf[1] == 0xd8 && buf[2] == 0xff {
		return magicFormat{ext: "jpg", mimeType: "image/jpeg"}, true
	}
	if buf[0] == 0x47 && buf[1] == 0x49 && buf[2] == 0x46 && buf[3] == 0x38 {
		return magicFormat{ext: "gif", mimeType: "image/gif"}, true
	}
	if buf[0] == 'R' && buf[1] == 'I' && buf[2] == 'F' && buf[3] == 'F' &&
		buf[8] == 'W' && buf[9] == 'E' && buf[10] == 'B' && buf[11] == 'P' {
		return magicFormat{ext: "webp", mimeType: "image/webp"}, true
	}
	if string(buf[4:8]) == "ftyp" {
		brand := string(buf[8:12])
		if brand == "avif" || brand == "avis" || brand == "mif1" {
			return magicFormat{ext: "avif", mimeType: "image/avif"}, true
		}
	}
	if isSafeSVGPayload(buf) {
		return magicFormat{ext: "svg", mimeType: "image/svg+xml"}, true
	}
	return magicFormat{}, false
}

func isSafeSVGPayload(buf []byte) bool {
	if len(buf) < 16 {
		return false
	}
	limit := 512
	if len(buf) < limit {
		limit = len(buf)
	}
	head := strings.TrimSpace(strings.TrimPrefix(string(buf[:limit]), "\uFEFF"))
	lower := strings.ToLower(head)
	if strings.HasPrefix(lower, "<!doctype html") || strings.HasPrefix(lower, "<html") || strings.Contains(lower, "<body") {
		return false
	}
	if strings.HasPrefix(lower, "<svg") {
		return true
	}
	return strings.HasPrefix(lower, "<?xml") && strings.Contains(lower, "<svg")
}

func readRasterDimensions(buf []byte, ext string) (int, int) {
	switch ext {
	case "png":
		if len(buf) >= 24 && string(buf[12:16]) == "IHDR" {
			return int(binary.BigEndian.Uint32(buf[16:20])), int(binary.BigEndian.Uint32(buf[20:24]))
		}
	case "gif":
		if len(buf) >= 10 {
			return int(binary.LittleEndian.Uint16(buf[6:8])), int(binary.LittleEndian.Uint16(buf[8:10]))
		}
	case "jpg":
		return readJPEGDims(buf)
	case "webp":
		return readWebPDims(buf)
	}
	return 0, 0
}

func readJPEGDims(buf []byte) (int, int) {
	off := 2
	for off+3 < len(buf) {
		if buf[off] != 0xff {
			return 0, 0
		}
		for off < len(buf) && buf[off] == 0xff {
			off++
		}
		if off >= len(buf) {
			return 0, 0
		}
		marker := buf[off]
		off++
		if marker == 0xd9 || marker == 0xda {
			return 0, 0
		}
		if marker == 0x01 || (marker >= 0xd0 && marker <= 0xd8) {
			continue
		}
		if off+1 >= len(buf) {
			return 0, 0
		}
		segLen := int(binary.BigEndian.Uint16(buf[off : off+2]))
		if segLen < 2 || off+segLen > len(buf) {
			return 0, 0
		}
		if marker >= 0xc0 && marker <= 0xcf && marker != 0xc4 && marker != 0xc8 && marker != 0xcc {
			if segLen < 7 {
				return 0, 0
			}
			h := int(binary.BigEndian.Uint16(buf[off+3 : off+5]))
			w := int(binary.BigEndian.Uint16(buf[off+5 : off+7]))
			return w, h
		}
		off += segLen
	}
	return 0, 0
}

func readWebPDims(buf []byte) (int, int) {
	if len(buf) < 30 {
		return 0, 0
	}
	chunk := string(buf[12:16])
	if chunk == "VP8 " && buf[23] == 0x9d && buf[24] == 0x01 && buf[25] == 0x2a {
		return int(binary.LittleEndian.Uint16(buf[26:28]) & 0x3fff), int(binary.LittleEndian.Uint16(buf[28:30]) & 0x3fff)
	}
	if chunk == "VP8L" && buf[20] == 0x2f {
		bits := binary.LittleEndian.Uint32(buf[21:25])
		return int(bits&0x3fff) + 1, int((bits>>14)&0x3fff) + 1
	}
	if chunk == "VP8X" {
		w := 1 + (int(buf[24]) | int(buf[25])<<8 | int(buf[26])<<16)
		h := 1 + (int(buf[27]) | int(buf[28])<<8 | int(buf[29])<<16)
		return w, h
	}
	return 0, 0
}

type authImageCandidate struct {
	URL             string
	Hostname        string
	Origin          string
	IsThumbFallback bool
}

func (s *OnlineSearchService) FetchBinary(ctx context.Context, token string, preferThumb, strictOriginal bool) (OnlineBinaryResult, error) {
	cleanTok := strings.TrimSpace(token)
	if cleanTok == "" {
		return OnlineBinaryResult{}, errors.New("缺少有效 assetToken")
	}
	entry, ok := s.tokens.Resolve(cleanTok)
	if !ok {
		return OnlineBinaryResult{}, errors.New("未知或已过期的 assetToken")
	}
	strict := !preferThumb && strictOriginal
	cacheKey := cleanTok + ":o"
	if preferThumb {
		cacheKey = cleanTok + ":t"
	}
	if cached, hit := s.lru.Get(cacheKey); hit && (!strict || !cached.DegradedToThumb) {
		return cached, nil
	}

	candidates := buildAuthCandidates(entry, preferThumb, strict)
	if len(candidates) == 0 {
		if strict {
			return OnlineBinaryResult{}, errors.New("原图受源站防盗链拦截，无法获取原图（已拒绝降级为缩略图）")
		}
		return OnlineBinaryResult{}, errors.New("该令牌未绑定安全公网图片地址")
	}
	var lastErr error
	for _, cand := range candidates {
		res, err := s.downloadCandidate(ctx, cand)
		if err == nil {
			s.lru.Set(cacheKey, res)
			return res, nil
		}
		lastErr = err
	}
	if strict {
		return OnlineBinaryResult{}, errors.New("原图受源站防盗链拦截，无法获取原图（已拒绝降级为缩略图）")
	}
	if lastErr != nil {
		return OnlineBinaryResult{}, lastErr
	}
	return OnlineBinaryResult{}, errors.New("下载在线图片失败")
}

func buildAuthCandidates(entry assetTokenEntry, preferThumb, strict bool) []authImageCandidate {
	type rawCand struct {
		url      string
		fallback bool
	}
	var rawList []rawCand
	if preferThumb {
		rawList = []rawCand{{entry.ThumbURL, false}, {entry.ThumbFallbackURL, false}, {entry.OrigURL, false}, {entry.FallbackURL, false}}
	} else if strict {
		rawList = []rawCand{{entry.OrigURL, false}, {entry.FallbackURL, false}}
	} else {
		rawList = []rawCand{{entry.OrigURL, false}, {entry.FallbackURL, false}, {entry.ThumbFallbackURL, true}, {entry.ThumbURL, true}}
	}
	seen := make(map[string]struct{}, len(rawList))
	out := make([]authImageCandidate, 0, len(rawList))
	normOrig := strings.TrimSpace(entry.OrigURL)
	normThumb := strings.TrimSpace(entry.ThumbURL)
	for _, item := range rawList {
		if strings.TrimSpace(item.url) == "" {
			continue
		}
		parsed, err := AssertSafePublicURL(item.url, false)
		if err != nil {
			continue
		}
		href := parsed.String()
		if _, dup := seen[href]; dup {
			continue
		}
		seen[href] = struct{}{}
		isThumbFb := !preferThumb && (item.fallback || (normThumb != "" && href == normThumb && href != normOrig))
		if strict && isThumbFb {
			continue
		}
		out = append(out, authImageCandidate{
			URL:             href,
			Hostname:        parsed.Hostname(),
			Origin:          parsed.Scheme + "://" + parsed.Host,
			IsThumbFallback: isThumbFb,
		})
	}
	return out
}

func (s *OnlineSearchService) downloadCandidate(ctx context.Context, cand authImageCandidate) (OnlineBinaryResult, error) {
	scoped := resolveScopedReferer(cand.Hostname)
	referers := []string{}
	if cand.IsThumbFallback {
		referers = []string{scoped}
	} else {
		if scoped != "" {
			referers = append(referers, scoped)
		}
		if self := cand.Origin + "/"; self != scoped {
			referers = append(referers, self)
		}
		referers = append(referers, "")
	}
	var lastErr error
	for _, ref := range referers {
		hdrs := map[string]string{
			"Accept": "image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml,*/*;q=0.8",
		}
		if ref != "" {
			hdrs["Referer"] = ref
		}
		resp, err := executeSafeRequest(ctx, cand.URL, safeRequestOptions{
			Method:   http.MethodGet,
			Headers:  hdrs,
			MaxBytes: maxOnlineImageBytes,
			Timeout:  12 * time.Second,
		}, s.lookupFn, s.customDo)
		if err != nil {
			lastErr = err
			continue
		}
		if resp.Status < 200 || resp.Status >= 300 {
			lastErr = fmt.Errorf("图片下载失败 (HTTP %d)", resp.Status)
			continue
		}
		mf, ok := DetectOnlineImageMagic(resp.Body)
		if !ok {
			lastErr = errors.New("响应载荷未通过图像魔数校验")
			continue
		}
		if mf.ext != "svg" && len(resp.Body) < minRasterImageBytes {
			lastErr = errors.New("拒绝极小占位图载荷")
			continue
		}
		w, h := readRasterDimensions(resp.Body, mf.ext)
		if mf.ext != "svg" && w > 0 && h > 0 && (w < 16 || h < 16) {
			lastErr = errors.New("拒绝跟踪像素 (<16px)")
			continue
		}
		return OnlineBinaryResult{
			Bytes:           resp.Body,
			MimeType:        mf.mimeType,
			Ext:             mf.ext,
			Width:           w,
			Height:          h,
			Size:            len(resp.Body),
			DegradedToThumb: cand.IsThumbFallback,
		}, nil
	}
	if lastErr != nil {
		return OnlineBinaryResult{}, lastErr
	}
	return OnlineBinaryResult{}, errors.New("候选地址全部下载失败")
}
