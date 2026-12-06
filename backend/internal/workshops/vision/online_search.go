package vision

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	maxTokenCacheSize = 3000
	maxItemsPerPage   = 50
)

var allowedSearchAPIHosts = map[string]struct{}{
	"cn.bing.com":           {},
	"www.bing.com":          {},
	"api.huaban.com":        {},
	"image.baidu.com":       {},
	"www.baidu.com":         {},
	"pic.sogou.com":         {},
	"image.so.com":          {},
	"commons.wikimedia.org": {},
	"api.openverse.org":     {},
}

var providerReferers = map[string]string{
	"bing":      "https://cn.bing.com/images/search",
	"huaban":    "https://huaban.com/",
	"baidu":     "https://image.baidu.com/",
	"sogou":     "https://pic.sogou.com/",
	"so360":     "https://image.so.com/",
	"wikimedia": "https://commons.wikimedia.org/",
	"openverse": "https://openverse.org/",
}

var (
	transparentHintRe = regexp.MustCompile(`(?i)png|透明|免扣|抠图`)
	gifHintRe         = regexp.MustCompile(`(?i)gif|动图`)
)

type OnlineSearchRequest struct {
	Provider     string `json:"provider"`
	Query        string `json:"query"`
	Page         int    `json:"page,omitempty"`
	SceneFilter  string `json:"sceneFilter,omitempty"`
	AspectFilter string `json:"aspectFilter,omitempty"`
}

type OnlineSearchResponse struct {
	Provider string            `json:"provider"`
	Items    []OnlineImageItem `json:"items"`
	HasMore  bool              `json:"hasMore"`
}

type assetTokenEntry struct {
	OrigURL          string
	FallbackURL      string
	ThumbFallbackURL string
	ThumbURL         string
	Provider         string
	Title            string
}

type assetTokenRegistry struct {
	mu      sync.Mutex
	maxSize int
	order   []string
	entries map[string]assetTokenEntry
}

func newAssetTokenRegistry(maxSize int) *assetTokenRegistry {
	if maxSize <= 0 {
		maxSize = maxTokenCacheSize
	}
	return &assetTokenRegistry{
		maxSize: maxSize,
		order:   make([]string, 0, 256),
		entries: make(map[string]assetTokenEntry, 256),
	}
}

func (r *assetTokenRegistry) Issue(entry assetTokenEntry) string {
	var raw [12]byte
	_, _ = rand.Read(raw[:])
	token := "tok_" + hex.EncodeToString(raw[:])

	r.mu.Lock()
	defer r.mu.Unlock()
	for len(r.entries) >= r.maxSize && len(r.order) > 0 {
		oldest := r.order[0]
		r.order = r.order[1:]
		delete(r.entries, oldest)
	}
	r.entries[token] = entry
	r.order = append(r.order, token)
	return token
}

func (r *assetTokenRegistry) Resolve(token string) (assetTokenEntry, bool) {
	if !strings.HasPrefix(token, "tok_") {
		return assetTokenEntry{}, false
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	entry, ok := r.entries[token]
	return entry, ok
}

// OnlineSearchService 封装合规公开图源检索、联想词、不透明令牌图片代理与 Bing 视觉以图搜图。
type OnlineSearchService struct {
	tokens   *assetTokenRegistry
	lru      *binaryMemoryLRU
	lookupFn func(context.Context, string) ([]netip.Addr, error)
	customDo func(*http.Request) (*http.Response, error)
}

func NewOnlineSearchService() *OnlineSearchService {
	return &OnlineSearchService{
		tokens: newAssetTokenRegistry(maxTokenCacheSize),
		lru:    newBinaryMemoryLRU(maxOnlineCacheItems, maxOnlineCacheBytes),
	}
}

func assertAllowedSearchAPIHost(u *url.URL) error {
	host := strings.ToLower(strings.TrimSpace(u.Hostname()))
	if _, ok := allowedSearchAPIHosts[host]; !ok {
		return fmt.Errorf("未授权的搜图 API 域名: %s", host)
	}
	return nil
}

func sanitizeSearchQuery(raw string) string {
	runes := []rune(strings.TrimSpace(raw))
	if len(runes) > 100 {
		runes = runes[:100]
	}
	return string(runes)
}

func appendSceneHint(query, sceneFilter string) string {
	if sceneFilter == "transparent" && !transparentHintRe.MatchString(query) {
		return query + " png 透明"
	}
	if sceneFilter == "gif" && !gifHintRe.MatchString(query) {
		return query + " gif"
	}
	return query
}

func buildBingQft(sceneFilter, aspectFilter string) string {
	parts := make([]string, 0, 2)
	switch sceneFilter {
	case "hd":
		parts = append(parts, "filterui:imagesize-large")
	case "transparent":
		parts = append(parts, "filterui:photo-transparent")
	case "gif":
		parts = append(parts, "filterui:photo-animatedgif")
	}
	switch aspectFilter {
	case "wide":
		parts = append(parts, "filterui:aspect-wide")
	case "tall":
		parts = append(parts, "filterui:aspect-tall")
	case "square":
		parts = append(parts, "filterui:aspect-square")
	}
	if len(parts) == 0 {
		return ""
	}
	return "&qft=+" + strings.Join(parts, "+")
}

func (s *OnlineSearchService) fetchAllowedAPI(ctx context.Context, rawURL string, headers map[string]string, ua string, timeout time.Duration) (string, error) {
	if timeout <= 0 {
		timeout = 8500 * time.Millisecond
	}
	res, err := executeSafeRequest(ctx, rawURL, safeRequestOptions{
		Method:       http.MethodGet,
		RequireHTTPS: true,
		Headers:      headers,
		UserAgent:    ua,
		MaxBytes:     maxAPIResponseBytes,
		Timeout:      timeout,
		ValidateHost: assertAllowedSearchAPIHost,
	}, s.lookupFn, s.customDo)
	if err != nil {
		return "", err
	}
	if res.Status < 200 || res.Status >= 300 {
		return "", fmt.Errorf("搜图源返回 HTTP %d", res.Status)
	}
	return string(res.Body), nil
}

func (s *OnlineSearchService) Search(ctx context.Context, req OnlineSearchRequest) (OnlineSearchResponse, error) {
	provider := strings.ToLower(strings.TrimSpace(req.Provider))
	query := sanitizeSearchQuery(req.Query)
	if query == "" {
		return OnlineSearchResponse{Provider: provider, Items: []OnlineImageItem{}, HasMore: false}, nil
	}
	page := req.Page
	if page < 1 {
		page = 1
	} else if page > 20 {
		page = 20
	}
	scene := req.SceneFilter
	if scene != "hd" && scene != "transparent" && scene != "gif" {
		scene = "all"
	}
	aspect := req.AspectFilter
	if aspect != "wide" && aspect != "tall" && aspect != "square" {
		aspect = "all"
	}

	targetURL, headers, ua, err := buildProviderRequest(provider, query, page, scene, aspect)
	if err != nil {
		return OnlineSearchResponse{}, err
	}
	body, err := s.fetchAllowedAPI(ctx, targetURL, headers, ua, 8500*time.Millisecond)
	if err != nil {
		return OnlineSearchResponse{}, err
	}

	var parsed []OnlineImageItem
	switch provider {
	case "bing":
		parsed = parseBingResults(body, scene == "gif", scene == "transparent")
	case "huaban":
		parsed = parseHuabanResults(body)
	case "baidu":
		parsed, err = parseBaiduResults(body, scene == "gif")
		if err != nil {
			return OnlineSearchResponse{}, err
		}
	case "sogou":
		parsed = parseSogouResults(body, scene == "gif")
	case "so360":
		parsed = parseSo360Results(body, scene == "gif")
	case "wikimedia":
		parsed = parseWikimediaResults(body)
	case "openverse":
		parsed = parseOpenverseResults(body)
	}
	if len(parsed) > maxItemsPerPage {
		parsed = parsed[:maxItemsPerPage]
	}
	for i := range parsed {
		parsed[i].AssetToken = s.tokens.Issue(assetTokenEntry{
			OrigURL:          parsed[i].OrigURL,
			FallbackURL:      parsed[i].FallbackURL,
			ThumbFallbackURL: parsed[i].ThumbFallbackURL,
			ThumbURL:         parsed[i].ThumbURL,
			Provider:         parsed[i].Provider,
			Title:            parsed[i].Title,
		})
	}
	if parsed == nil {
		parsed = []OnlineImageItem{}
	}
	return OnlineSearchResponse{
		Provider: provider,
		Items:    parsed,
		HasMore:  len(parsed) >= 6,
	}, nil
}

func buildProviderRequest(provider, query string, page int, scene, aspect string) (string, map[string]string, string, error) {
	switch provider {
	case "bing":
		first := (page-1)*35 + 1
		u := fmt.Sprintf("https://cn.bing.com/images/async?q=%s&first=%d&count=35&mmasync=1%s", url.QueryEscape(query), first, buildBingQft(scene, aspect))
		return u, map[string]string{"Referer": providerReferers["bing"], "Accept-Language": "zh-CN,zh;q=0.9"}, "", nil
	case "huaban":
		eff := appendSceneHint(query, scene)
		u := fmt.Sprintf("https://api.huaban.com/search/file?text=%s&page=%d&per_page=24", url.QueryEscape(eff), page)
		return u, map[string]string{"Referer": providerReferers["huaban"]}, "", nil
	case "baidu":
		eff := query
		if scene == "transparent" {
			eff = appendSceneHint(query, "transparent")
		}
		kw := url.QueryEscape(eff)
		pn := (page - 1) * 30
		lm, z := "", ""
		if scene == "gif" {
			lm = "&lm=6"
		}
		if scene == "hd" {
			z = "&z=3"
		}
		u := fmt.Sprintf("https://image.baidu.com/search/acjson?tn=resultjson_com&ipn=rj&ct=201326592&fp=result&queryWord=%s&word=%s%s%s&pn=%d&rn=30&ie=utf-8&oe=utf-8", kw, kw, lm, z, pn)
		hdrs := map[string]string{
			"Referer":          "https://image.baidu.com/search/index?tn=baiduimage&word=" + kw,
			"Accept":           "application/json, text/plain, */*",
			"Accept-Language":  "zh-CN,zh;q=0.9",
			"X-Requested-With": "XMLHttpRequest",
		}
		return u, hdrs, "", nil
	case "sogou":
		eff := query
		if scene == "transparent" {
			eff = appendSceneHint(query, "transparent")
		}
		start := (page - 1) * 36
		size, mood := "", ""
		if scene == "hd" {
			size = "&size=3"
		}
		if scene == "gif" {
			mood = "&mood=7"
		}
		u := fmt.Sprintf("https://pic.sogou.com/napi/pc/searchList?mode=1&start=%d&xml_len=36%s%s&query=%s", start, size, mood, url.QueryEscape(eff))
		return u, map[string]string{"Referer": providerReferers["sogou"], "Accept": "application/json, text/plain, */*"}, "", nil
	case "so360":
		eff := appendSceneHint(query, scene)
		sn := (page - 1) * 30
		z := ""
		if scene == "hd" {
			z = "&z=3"
		}
		u := fmt.Sprintf("https://image.so.com/j?q=%s&sn=%d&pn=30%s", url.QueryEscape(eff), sn, z)
		return u, map[string]string{"Referer": providerReferers["so360"]}, "", nil
	case "wikimedia":
		offset := (page - 1) * 24
		gsr := query
		if scene == "transparent" {
			gsr = query + " filemime:png"
		} else if scene == "gif" {
			gsr = query + " filemime:gif"
		}
		u := fmt.Sprintf("https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=24&gsroffset=%d&gsrsearch=%s&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=480", offset, url.QueryEscape(gsr))
		return u, map[string]string{"Accept": "application/json"}, wikimediaUA, nil
	case "openverse":
		q := url.Values{}
		q.Set("q", query)
		q.Set("page", strconv.Itoa(page))
		q.Set("page_size", "24")
		if aspect != "all" {
			q.Set("aspect_ratio", aspect)
		}
		if scene == "hd" {
			q.Set("size", "large")
		}
		if scene == "transparent" {
			q.Set("extension", "png")
		}
		return "https://api.openverse.org/v1/images/?" + q.Encode(), map[string]string{"Accept": "application/json"}, wikimediaUA, nil
	default:
		return "", nil, "", fmt.Errorf("不支持的搜图源: %s", provider)
	}
}

func (s *OnlineSearchService) Suggest(ctx context.Context, rawQuery string) []string {
	query := sanitizeSearchQuery(rawQuery)
	if query == "" {
		return []string{}
	}
	enc := url.QueryEscape(query)
	var (
		wg         sync.WaitGroup
		baiduList  []string
		huabanList []string
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		if body, err := s.fetchAllowedAPI(ctx, "https://www.baidu.com/sugrec?prod=pc&wd="+enc, nil, "", 3*time.Second); err == nil {
			baiduList = parseBaiduSuggestions(body)
		}
	}()
	go func() {
		defer wg.Done()
		if body, err := s.fetchAllowedAPI(ctx, "https://api.huaban.com/search/hint?q="+enc, map[string]string{"Referer": providerReferers["huaban"]}, "", 3*time.Second); err == nil {
			huabanList = parseHuabanSuggestions(body)
		}
	}()
	wg.Wait()

	merged := make([]string, 0, 20)
	seen := make(map[string]struct{}, 20)
	pushUnique := func(word string) {
		trimmed := strings.TrimSpace(word)
		if trimmed == "" || len(merged) >= 20 {
			return
		}
		key := strings.ToLower(trimmed)
		if _, exists := seen[key]; exists {
			return
		}
		seen[key] = struct{}{}
		merged = append(merged, trimmed)
	}
	maxLen := len(baiduList)
	if len(huabanList) > maxLen {
		maxLen = len(huabanList)
	}
	for i := 0; i < maxLen && len(merged) < 20; i++ {
		if i < len(baiduList) {
			pushUnique(baiduList[i])
		}
		if i < len(huabanList) {
			pushUnique(huabanList[i])
		}
	}
	return merged
}
