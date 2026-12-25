package vision

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
)

const (
	maxReverseImageBytes = 8 * 1024 * 1024
	maxReverseItems      = 60
	bingVisualEndpoint   = "https://www.bing.com/images/api/custom/knowledge?skey=1&safeSearch=Moderate&mkt=zh-CN&setlang=zh-hans"
	bingKnowledgeBody    = `{"imageInfo":{},"knowledgeRequest":{"invokedSkills":["SimilarImages","PagesIncluding","BestRepresentativeQuery","RelatedSearches"],"invokedSkillsRequestData":{"enableEntityData":"true"}}}`
)

type ReverseImageSearchResponse struct {
	Items         []OnlineImageItem `json:"items"`
	GuessKeywords []string          `json:"guessKeywords"`
	Engine        string            `json:"engine"`
}

// ReverseSearchByImage 将压缩后查询图提交至 Bing 视觉搜索以匹配原图与相似图。
func (s *OnlineSearchService) ReverseSearchByImage(ctx context.Context, imageBytes []byte) (ReverseImageSearchResponse, error) {
	if len(imageBytes) == 0 {
		return ReverseImageSearchResponse{}, errors.New("请先提供有效的查询图片")
	}
	if len(imageBytes) > maxReverseImageBytes {
		return ReverseImageSearchResponse{}, errors.New("检索图片超过 8MB 上限，请先压缩或裁切后再试")
	}
	mf, ok := DetectOnlineImageMagic(imageBytes)
	if !ok || (mf.ext != "png" && mf.ext != "jpg" && mf.ext != "gif" && mf.ext != "webp") {
		return ReverseImageSearchResponse{}, errors.New("以图搜图仅支持 PNG、JPG、GIF 或 WebP 格式的图片")
	}

	var rnd [8]byte
	_, _ = rand.Read(rnd[:])
	boundary := "----BoundlessVisualSearch" + hex.EncodeToString(rnd[:])
	var body bytes.Buffer
	body.WriteString("--" + boundary + "\r\n")
	body.WriteString("Content-Disposition: form-data; name=\"knowledgeRequest\"\r\n")
	body.WriteString("Content-Type: application/json; charset=utf-8\r\n\r\n")
	body.WriteString(bingKnowledgeBody + "\r\n")
	body.WriteString("--" + boundary + "\r\n")
	body.WriteString(fmt.Sprintf("Content-Disposition: form-data; name=\"image\"; filename=\"query.%s\"\r\n", mf.ext))
	body.WriteString("Content-Type: " + mf.mimeType + "\r\n\r\n")
	body.Write(imageBytes)
	body.WriteString("\r\n--" + boundary + "--\r\n")

	res, err := executeSafeRequest(ctx, bingVisualEndpoint, safeRequestOptions{
		Method:       http.MethodPost,
		RequireHTTPS: true,
		Headers: map[string]string{
			"Content-Type": "multipart/form-data; boundary=" + boundary,
			"Accept":       "application/json",
			"Origin":       "https://www.bing.com",
			"Referer":      "https://www.bing.com/visualsearch",
		},
		Body:         body.Bytes(),
		MaxBytes:     maxAPIResponseBytes,
		Timeout:      12 * time.Second,
		ValidateHost: assertAllowedSearchAPIHost,
	}, s.lookupFn, s.customDo)
	if err != nil {
		return ReverseImageSearchResponse{}, err
	}
	if res.Status == http.StatusTooManyRequests {
		return ReverseImageSearchResponse{}, errors.New("以图搜图请求过于频繁，请稍后再试")
	}
	if res.Status < 200 || res.Status >= 300 {
		return ReverseImageSearchResponse{}, fmt.Errorf("以图搜图服务暂不可用（HTTP %d）", res.Status)
	}
	sample := strings.ToLower(string(res.Body[:min(len(res.Body), 1200)]))
	if strings.Contains(sample, "captcha") || strings.Contains(sample, "verify you are human") || strings.HasPrefix(strings.TrimSpace(sample), "<!doctype") {
		return ReverseImageSearchResponse{}, errors.New("以图搜图触发了服务商验证限制，请稍后重试或改用关键词搜索")
	}
	return s.parseBingVisualResponse(res.Body)
}

func (s *OnlineSearchService) parseBingVisualResponse(raw []byte) (ReverseImageSearchResponse, error) {
	var parsed struct {
		Tags []struct {
			Actions []struct {
				ActionType  string `json:"actionType"`
				DisplayName string `json:"displayName"`
				Data        struct {
					Value       []map[string]any `json:"value"`
					DisplayText string           `json:"displayText"`
					Text        string           `json:"text"`
				} `json:"data"`
			} `json:"actions"`
		} `json:"tags"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return ReverseImageSearchResponse{}, errors.New("以图搜图返回数据异常，请稍后重试")
	}
	items := make([]OnlineImageItem, 0, 24)
	seen := make(map[string]struct{}, 32)
	keywords := make([]string, 0, 16)

	pushValues := func(rows []map[string]any, matchKind string) {
		for _, row := range rows {
			if len(items) >= maxReverseItems {
				return
			}
			item, ok := s.normalizeVisualRow(row, matchKind)
			if !ok {
				continue
			}
			if _, dup := seen[item.OrigURL]; dup {
				continue
			}
			seen[item.OrigURL] = struct{}{}
			items = append(items, item)
		}
	}

	for _, tag := range parsed.Tags {
		for _, act := range tag.Actions {
			switch act.ActionType {
			case "PagesIncluding":
				pushValues(act.Data.Value, "exact-original")
			case "VisualSearch":
				pushValues(act.Data.Value, "similar")
			case "BestRepresentativeQuery":
				if kw := firstNonEmpty(act.DisplayName, act.Data.DisplayText, act.Data.Text); kw != "" && len(keywords) < 16 {
					keywords = append(keywords, kw)
				}
			case "RelatedSearches":
				for _, entry := range act.Data.Value {
					if kw := firstNonEmpty(toStrAny(entry["displayText"]), toStrAny(entry["text"])); kw != "" && len(keywords) < 16 {
						keywords = append(keywords, kw)
					}
				}
			}
		}
	}
	return ReverseImageSearchResponse{
		Items:         items,
		GuessKeywords: keywords,
		Engine:        "bing-visual",
	}, nil
}

func (s *OnlineSearchService) normalizeVisualRow(row map[string]any, matchKind string) (OnlineImageItem, bool) {
	safeContent := ""
	if u, err := AssertSafePublicURL(toStrAny(row["contentUrl"]), false); err == nil {
		safeContent = u.String()
	}
	safeThumb := ""
	if u, err := AssertSafePublicURL(toStrAny(row["thumbnailUrl"]), false); err == nil {
		safeThumb = u.String()
	}
	if safeContent == "" && safeThumb == "" {
		return OnlineImageItem{}, false
	}
	hasOrig := safeContent != ""
	w, h := toIntAny(row["width"]), toIntAny(row["height"])
	if !hasOrig {
		if th, ok := row["thumbnail"].(map[string]any); ok {
			w, h = toIntAny(th["width"]), toIntAny(th["height"])
		}
	}
	origURL := firstNonEmpty(safeContent, safeThumb)
	thumbURL := firstNonEmpty(safeThumb, safeContent)
	fbURL := ""
	if hasOrig && safeThumb != "" && safeThumb != safeContent {
		fbURL = safeThumb
	}
	encFmt := strings.ToLower(toStrAny(row["encodingFormat"]))
	isGif := hasOrig && (encFmt == "animatedgif" || encFmt == "gif" || extGIFRe.MatchString(origURL))
	format := inferFormatFromURLOrMime(origURL, "", encFmt)
	if isGif {
		format = "gif"
	}
	effKind := matchKind
	if !hasOrig {
		effKind = "similar"
	}
	sum := sha1.Sum([]byte(effKind + ":" + origURL + ":" + thumbURL))
	title := truncateRunes(firstNonEmpty(toStrAny(row["name"]), toStrAny(row["hostPageDomainFriendlyName"]), "相似图片"), 120)
	srcPage := ""
	if u, err := AssertSafePublicURL(toStrAny(row["hostPageUrl"]), false); err == nil {
		srcPage = u.String()
	}
	token := s.tokens.Issue(assetTokenEntry{
		OrigURL:     origURL,
		FallbackURL: fbURL,
		ThumbURL:    thumbURL,
		Provider:    "bing",
		Title:       title,
	})
	return OnlineImageItem{
		ID:                "vis_" + hex.EncodeToString(sum[:7]),
		Provider:          "bing",
		Title:             title,
		ThumbURL:          thumbURL,
		OrigURL:           origURL,
		FallbackURL:       fbURL,
		Width:             w,
		Height:            h,
		FileSize:          parseByteSizeAny(row["contentSize"]),
		Format:            format,
		IsGif:             isGif,
		IsSvg:             format == "svg",
		IsTransparentHint: format == "png" || format == "svg" || format == "webp",
		SourcePageURL:     srcPage,
		AssetToken:        token,
		MatchKind:         effKind,
		SourceDomain:      truncateRunes(toStrAny(row["hostPageDomainFriendlyName"]), 60),
	}, true
}
