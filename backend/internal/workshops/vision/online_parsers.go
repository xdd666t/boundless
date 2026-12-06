package vision

import (
	"encoding/json"
	"fmt"
	"html"
	"math"
	"regexp"
	"strconv"
	"strings"
)

type OnlineImageItem struct {
	ID                string `json:"id"`
	Provider          string `json:"provider"`
	Title             string `json:"title"`
	ThumbURL          string `json:"thumbUrl"`
	OrigURL           string `json:"origUrl"`
	FallbackURL       string `json:"fallbackUrl,omitempty"`
	ThumbFallbackURL  string `json:"thumbFallbackUrl,omitempty"`
	Width             int    `json:"width"`
	Height            int    `json:"height"`
	FileSize          int64  `json:"fileSize,omitempty"`
	Format            string `json:"format"`
	MimeType          string `json:"mimeType,omitempty"`
	IsGif             bool   `json:"isGif"`
	IsSvg             bool   `json:"isSvg,omitempty"`
	IsTransparentHint bool   `json:"isTransparentHint,omitempty"`
	License           string `json:"license,omitempty"`
	Author            string `json:"author,omitempty"`
	SourcePageURL     string `json:"sourcePageUrl,omitempty"`
	NeedsProxy        bool   `json:"needsProxy"`
	AssetToken        string `json:"assetToken"`
	MatchKind         string `json:"matchKind,omitempty"`
	SourceDomain      string `json:"sourceDomain,omitempty"`
}

var (
	byteSizeRe  = regexp.MustCompile(`(?i)^(\d+(?:\.\d+)?)\s*(b|bytes?|kb|k|mb|m|gb|g)$`)
	numOnlyRe   = regexp.MustCompile(`^\d+(?:\.\d+)?$`)
	bingMAttrRe = regexp.MustCompile(`m="(\{[^"]+?\})"`)
	dimInlineRe = regexp.MustCompile(`\b(\d{2,5})\s*[×xX]\s*(\d{2,5})\b`)
	dimAttrWRe  = regexp.MustCompile(`(?i)\b(?:data-)?w(?:idth)?=["']?(\d{2,5})["']?`)
	dimAttrHRe  = regexp.MustCompile(`(?i)\b(?:data-)?h(?:eight)?=["']?(\d{2,5})["']?`)
	extSVGRe    = regexp.MustCompile(`(?i)\.svg(?:[?#]|$)`)
	extPNGRe    = regexp.MustCompile(`(?i)\.png(?:[?#]|$)`)
	extGIFRe    = regexp.MustCompile(`(?i)\.gif(?:[?#]|$)`)
	extWEBPRe   = regexp.MustCompile(`(?i)\.webp(?:[?#]|$)`)
	extAVIFRe   = regexp.MustCompile(`(?i)\.avif(?:[?#]|$)`)
	extJPGRe    = regexp.MustCompile(`(?i)\.jpe?g(?:[?#]|$)`)
)

func normalizeHTTPURL(raw string) string {
	t := strings.TrimSpace(raw)
	if t == "" {
		return ""
	}
	if strings.HasPrefix(t, "//") {
		return "https:" + t
	}
	if strings.HasPrefix(t, "http://") || strings.HasPrefix(t, "https://") {
		return t
	}
	return ""
}

func matchesHostSuffix(hostname string, suffixes []string) bool {
	clean := strings.TrimRight(strings.ToLower(strings.TrimSpace(hostname)), ".")
	if clean == "" {
		return false
	}
	for _, s := range suffixes {
		if clean == s || strings.HasSuffix(clean, "."+s) {
			return true
		}
	}
	return false
}

func parseByteSizeAny(raw any) int64 {
	switch v := raw.(type) {
	case float64:
		if v > 0 && !math.IsNaN(v) && !math.IsInf(v, 0) {
			return int64(math.Round(v))
		}
		return 0
	case int64:
		if v > 0 {
			return v
		}
		return 0
	case int:
		if v > 0 {
			return int64(v)
		}
		return 0
	case string:
		return parseByteSizeText(v)
	default:
		return 0
	}
}

func parseByteSizeText(raw string) int64 {
	text := strings.TrimSpace(raw)
	if text == "" {
		return 0
	}
	if numOnlyRe.MatchString(text) {
		if n, err := strconv.ParseFloat(text, 64); err == nil && n > 0 {
			return int64(math.Round(n))
		}
		return 0
	}
	m := byteSizeRe.FindStringSubmatch(text)
	if len(m) != 3 {
		return 0
	}
	val, err := strconv.ParseFloat(m[1], 64)
	if err != nil || val <= 0 {
		return 0
	}
	switch strings.ToLower(m[2]) {
	case "gb", "g":
		return int64(math.Round(val * 1024 * 1024 * 1024))
	case "mb", "m":
		return int64(math.Round(val * 1024 * 1024))
	case "kb", "k":
		return int64(math.Round(val * 1024))
	default:
		return int64(math.Round(val))
	}
}

func parseBaiduFileSize(raw any) int64 {
	switch v := raw.(type) {
	case float64:
		if v <= 0 {
			return 0
		}
		if v < 65536 {
			return int64(math.Round(v * 1024))
		}
		return int64(math.Round(v))
	case string:
		t := strings.TrimSpace(v)
		if t == "" {
			return 0
		}
		if numOnlyRe.MatchString(t) {
			if n, err := strconv.ParseFloat(t, 64); err == nil && n > 0 {
				if n < 65536 {
					return int64(math.Round(n * 1024))
				}
				return int64(math.Round(n))
			}
			return 0
		}
		return parseByteSizeText(t)
	default:
		return 0
	}
}

func inferFormatFromURLOrMime(rawURL, mimeType, hint string) string {
	m := strings.ToLower(mimeType)
	switch {
	case strings.Contains(m, "svg"):
		return "svg"
	case strings.Contains(m, "png"):
		return "png"
	case strings.Contains(m, "gif"):
		return "gif"
	case strings.Contains(m, "webp"):
		return "webp"
	case strings.Contains(m, "avif"):
		return "avif"
	case strings.Contains(m, "jpeg") || strings.Contains(m, "jpg"):
		return "jpg"
	}
	h := strings.ToLower(strings.TrimSpace(hint))
	switch h {
	case "png", "jpg", "webp", "gif", "avif", "svg":
		return h
	case "jpeg":
		return "jpg"
	}
	switch {
	case extSVGRe.MatchString(rawURL):
		return "svg"
	case extPNGRe.MatchString(rawURL):
		return "png"
	case extGIFRe.MatchString(rawURL):
		return "gif"
	case extWEBPRe.MatchString(rawURL):
		return "webp"
	case extAVIFRe.MatchString(rawURL):
		return "avif"
	case extJPGRe.MatchString(rawURL):
		return "jpg"
	default:
		return "jpg"
	}
}

func toIntAny(v any) int {
	switch x := v.(type) {
	case float64:
		return int(math.Round(x))
	case int:
		return x
	case string:
		n, _ := strconv.Atoi(strings.TrimSpace(x))
		return n
	default:
		return 0
	}
}

func toStrAny(v any) string {
	if s, ok := v.(string); ok {
		return strings.TrimSpace(s)
	}
	if v == nil {
		return ""
	}
	return strings.TrimSpace(fmt.Sprintf("%v", v))
}

func firstNonNil(vals ...any) any {
	for _, v := range vals {
		if v != nil {
			if s, ok := v.(string); ok && strings.TrimSpace(s) == "" {
				continue
			}
			return v
		}
	}
	return nil
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func truncateRunes(s string, maxLen int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) <= maxLen {
		return string(r)
	}
	return string(r[:maxLen])
}

func sanitizeBaiduJSON(raw string) string {
	var b strings.Builder
	b.Grow(len(raw))
	for i := 0; i < len(raw); i++ {
		c := raw[i]
		if c < 0x20 {
			b.WriteByte(' ')
			continue
		}
		if c == '\\' && i+1 < len(raw) {
			nxt := raw[i+1]
			if nxt != '"' && nxt != '\\' && nxt != '/' && nxt != 'b' && nxt != 'f' && nxt != 'n' && nxt != 'r' && nxt != 't' && nxt != 'u' {
				b.WriteString(`\\`)
				continue
			}
		}
		b.WriteByte(c)
	}
	return b.String()
}

func parseBingResults(body string, gifOnly, transparentOnly bool) []OnlineImageItem {
	matches := bingMAttrRe.FindAllStringSubmatchIndex(body, -1)
	items := make([]OnlineImageItem, 0, len(matches))
	for idx, loc := range matches {
		decoded := html.UnescapeString(body[loc[2]:loc[3]])
		var obj map[string]any
		if json.Unmarshal([]byte(decoded), &obj) != nil {
			continue
		}
		origURL := normalizeHTTPURL(toStrAny(obj["murl"]))
		thumbURL := normalizeHTTPURL(toStrAny(obj["turl"]))
		if origURL == "" && thumbURL == "" {
			continue
		}
		w, h := extractBingDims(body, loc[1], obj)
		bestURL := firstNonEmpty(origURL, thumbURL)
		if thumbURL == "" {
			thumbURL = bestURL
		}
		format := inferFormatFromURLOrMime(bestURL, "", "")
		isGif := gifOnly || format == "gif"
		if isGif {
			format = "gif"
		}
		cid := firstNonEmpty(toStrAny(obj["cid"]), strconv.Itoa(idx))
		items = append(items, OnlineImageItem{
			ID:                fmt.Sprintf("bing_%d_%s", idx, cid),
			Provider:          "bing",
			Title:             firstNonEmpty(toStrAny(obj["t"]), toStrAny(obj["desc"])),
			ThumbURL:          thumbURL,
			OrigURL:           bestURL,
			Width:             w,
			Height:            h,
			FileSize:          parseByteSizeAny(firstNonNil(obj["size"], obj["filesize"])),
			Format:            format,
			IsGif:             isGif,
			IsSvg:             format == "svg",
			IsTransparentHint: transparentOnly || format == "png" || format == "svg",
			SourcePageURL:     normalizeHTTPURL(toStrAny(obj["purl"])),
		})
	}
	return items
}

func extractBingDims(body string, endIdx int, obj map[string]any) (int, int) {
	w := toIntAny(firstNonNil(obj["w"], obj["width"]))
	h := toIntAny(firstNonNil(obj["h"], obj["height"]))
	if w > 0 && h > 0 {
		return w, h
	}
	limit := endIdx + 950
	if limit > len(body) {
		limit = len(body)
	}
	slice := body[endIdx:limit]
	if m := dimInlineRe.FindStringSubmatch(slice); len(m) == 3 {
		return toIntAny(m[1]), toIntAny(m[2])
	}
	mw := dimAttrWRe.FindStringSubmatch(slice)
	mh := dimAttrHRe.FindStringSubmatch(slice)
	if len(mw) == 2 && len(mh) == 2 {
		return toIntAny(mw[1]), toIntAny(mh[1])
	}
	return 0, 0
}

func parseHuabanResults(body string) []OnlineImageItem {
	var parsed struct {
		Pins []struct {
			PinID   any    `json:"pin_id"`
			RawText string `json:"raw_text"`
			File    *struct {
				Key    string `json:"key"`
				Bucket string `json:"bucket"`
				Type   string `json:"type"`
				Width  any    `json:"width"`
				Height any    `json:"height"`
				Size   any    `json:"size"`
				Bytes  any    `json:"bytes"`
			} `json:"file"`
		} `json:"pins"`
	}
	if json.Unmarshal([]byte(body), &parsed) != nil {
		return nil
	}
	items := make([]OnlineImageItem, 0, len(parsed.Pins))
	for _, pin := range parsed.Pins {
		if pin.File == nil || pin.File.Key == "" {
			continue
		}
		host := "https://gd-hbimg.huaban.com/"
		if pin.File.Bucket == "hbimg2" {
			host = "https://gd-hbimg2.huaban.com/"
		}
		origURL := host + pin.File.Key
		mimeType := strings.ToLower(pin.File.Type)
		format := inferFormatFromURLOrMime(origURL, mimeType, "")
		isGif := format == "gif"
		thumbURL, thumbFallback := origURL, ""
		if !isGif {
			thumbURL = origURL + "_fw480webp"
			thumbFallback = origURL + "_fw658webp"
		}
		items = append(items, OnlineImageItem{
			ID:                "huaban_" + firstNonEmpty(toStrAny(pin.PinID), pin.File.Key),
			Provider:          "huaban",
			Title:             strings.TrimSpace(pin.RawText),
			ThumbURL:          thumbURL,
			OrigURL:           origURL,
			ThumbFallbackURL:  thumbFallback,
			Width:             toIntAny(pin.File.Width),
			Height:            toIntAny(pin.File.Height),
			FileSize:          parseByteSizeAny(firstNonNil(pin.File.Size, pin.File.Bytes)),
			Format:            format,
			MimeType:          mimeType,
			IsGif:             isGif,
			IsSvg:             format == "svg",
			IsTransparentHint: format == "png" || format == "svg",
		})
	}
	return items
}

func parseBaiduResults(body string, gifOnly bool) ([]OnlineImageItem, error) {
	var parsed map[string]any
	if err := json.Unmarshal([]byte(sanitizeBaiduJSON(body)), &parsed); err != nil {
		return nil, err
	}
	if af, ok := parsed["antiFlag"]; ok && af != nil && af != false && af != float64(0) {
		return nil, fmt.Errorf("百度图源触发频率保护")
	}
	rows, _ := parsed["data"].([]any)
	items := make([]OnlineImageItem, 0, len(rows))
	for i, raw := range rows {
		row, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		var objURL string
		if reps, ok := row["replaceUrl"].([]any); ok && len(reps) > 0 {
			if first, ok := reps[0].(map[string]any); ok {
				objURL = normalizeHTTPURL(toStrAny(first["ObjURL"]))
			}
		}
		hoverURL := normalizeHTTPURL(toStrAny(row["hoverURL"]))
		midURL := normalizeHTTPURL(toStrAny(row["middleURL"]))
		thumbURL := firstNonEmpty(normalizeHTTPURL(toStrAny(row["thumbURL"])), midURL, hoverURL)
		origURL := firstNonEmpty(objURL, hoverURL, midURL, thumbURL)
		if origURL == "" && thumbURL == "" {
			continue
		}
		if thumbURL == "" {
			thumbURL = origURL
		}
		thumbFallback := ""
		if hoverURL != "" && hoverURL != origURL {
			thumbFallback = hoverURL
		} else if midURL != "" && midURL != origURL {
			thumbFallback = midURL
		}
		format := inferFormatFromURLOrMime(origURL, "", toStrAny(row["type"]))
		isGif := gifOnly || format == "gif"
		if isGif {
			format = "gif"
		}
		idPart := firstNonEmpty(toStrAny(row["di"]), toStrAny(row["cs"]), strconv.Itoa(i))
		items = append(items, OnlineImageItem{
			ID:                fmt.Sprintf("baidu_%d_%s", i, idPart),
			Provider:          "baidu",
			Title:             firstNonEmpty(toStrAny(row["fromPageTitleEnc"]), toStrAny(row["fromPageTitle"])),
			ThumbURL:          thumbURL,
			OrigURL:           origURL,
			ThumbFallbackURL:  thumbFallback,
			Width:             toIntAny(row["width"]),
			Height:            toIntAny(row["height"]),
			FileSize:          parseBaiduFileSize(firstNonNil(row["filesize"], row["fileSize"])),
			Format:            format,
			IsGif:             isGif,
			IsSvg:             format == "svg",
			IsTransparentHint: format == "png" || format == "svg",
		})
	}
	return items, nil
}
