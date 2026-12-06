package vision

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
)

func parseSogouResults(body string, gifOnly bool) []OnlineImageItem {
	rows := extractSogouRows(body)
	items := make([]OnlineImageItem, 0, len(rows))
	for i, raw := range rows {
		row, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		origURL := firstNonEmpty(
			normalizeHTTPURL(toStrAny(row["oriPicUrl"])),
			normalizeHTTPURL(toStrAny(row["picUrl"])),
			normalizeHTTPURL(toStrAny(row["ori_pic_url"])),
			normalizeHTTPURL(toStrAny(row["pic_url"])),
		)
		thumbURL := firstNonEmpty(
			normalizeHTTPURL(toStrAny(row["thumbUrl"])),
			normalizeHTTPURL(toStrAny(row["thumb_url"])),
			normalizeHTTPURL(toStrAny(row["picUrl"])),
			origURL,
		)
		if origURL == "" && thumbURL == "" {
			continue
		}
		if origURL == "" {
			origURL = thumbURL
		}
		fb := firstNonEmpty(normalizeHTTPURL(toStrAny(row["picUrl"])), normalizeHTTPURL(toStrAny(row["pic_url"])))
		if fb == origURL {
			fb = ""
		}
		format := inferFormatFromURLOrMime(origURL, "", "")
		isGif := gifOnly || format == "gif"
		if isGif {
			format = "gif"
		}
		items = append(items, OnlineImageItem{
			ID:                "sogou_" + firstNonEmpty(toStrAny(row["id"]), toStrAny(row["mf_id"]), strconv.Itoa(i)),
			Provider:          "sogou",
			Title:             firstNonEmpty(toStrAny(row["title"]), toStrAny(row["name"])),
			ThumbURL:          thumbURL,
			OrigURL:           origURL,
			FallbackURL:       fb,
			Width:             toIntAny(row["width"]),
			Height:            toIntAny(row["height"]),
			FileSize:          parseByteSizeAny(firstNonNil(row["size"], row["fileSize"], row["file_size"])),
			Format:            format,
			IsGif:             isGif,
			IsSvg:             format == "svg",
			IsTransparentHint: format == "png" || format == "svg",
		})
	}
	return items
}

func extractSogouRows(raw string) []any {
	text := strings.TrimSpace(raw)
	if text == "" {
		return nil
	}
	if strings.HasPrefix(text, "{") {
		var obj map[string]any
		if json.Unmarshal([]byte(text), &obj) != nil {
			return nil
		}
		if data, ok := obj["data"].(map[string]any); ok {
			if list, ok := data["items"].([]any); ok {
				return list
			}
		}
		if list, ok := obj["items"].([]any); ok {
			return list
		}
		return nil
	}
	idx := strings.Index(text, "window.__INITIAL_STATE__")
	if idx < 0 {
		return nil
	}
	eq := strings.IndexByte(text[idx:], '=')
	if eq < 0 {
		return nil
	}
	start := strings.IndexByte(text[idx+eq:], '{')
	if start < 0 {
		return nil
	}
	block := text[idx+eq+start:]
	if end := strings.Index(block, "</script>"); end >= 0 {
		block = block[:end]
	}
	block = strings.TrimRight(strings.TrimSpace(block), "; \t\r\n")
	var state map[string]any
	if json.Unmarshal([]byte(block), &state) != nil {
		return nil
	}
	if sl, ok := state["searchList"].(map[string]any); ok {
		if list, ok := sl["searchList"].([]any); ok {
			return list
		}
		if list, ok := sl["items"].([]any); ok {
			return list
		}
	}
	if data, ok := state["data"].(map[string]any); ok {
		if list, ok := data["items"].([]any); ok {
			return list
		}
	}
	return nil
}

func parseSo360Results(body string, gifOnly bool) []OnlineImageItem {
	var parsed struct {
		List []map[string]any `json:"list"`
	}
	if json.Unmarshal([]byte(body), &parsed) != nil {
		return nil
	}
	items := make([]OnlineImageItem, 0, len(parsed.List))
	for i, row := range parsed.List {
		thumbURL := firstNonEmpty(normalizeHTTPURL(toStrAny(row["thumb"])), normalizeHTTPURL(toStrAny(row["_thumb"])))
		origURL := firstNonEmpty(normalizeHTTPURL(toStrAny(row["img"])), thumbURL)
		if origURL == "" && thumbURL == "" {
			continue
		}
		if thumbURL == "" {
			thumbURL = origURL
		}
		format := inferFormatFromURLOrMime(origURL, "", toStrAny(row["imgtype"]))
		isGif := gifOnly || format == "gif"
		if isGif {
			format = "gif"
		}
		items = append(items, OnlineImageItem{
			ID:                "so360_" + firstNonEmpty(toStrAny(row["id"]), strconv.Itoa(i)),
			Provider:          "so360",
			Title:             toStrAny(row["title"]),
			ThumbURL:          thumbURL,
			OrigURL:           origURL,
			Width:             toIntAny(row["width"]),
			Height:            toIntAny(row["height"]),
			FileSize:          parseByteSizeAny(firstNonNil(row["imgsize"], row["filesize"], row["size"])),
			Format:            format,
			IsGif:             isGif,
			IsSvg:             format == "svg",
			IsTransparentHint: format == "png" || format == "svg",
		})
	}
	return items
}

func parseWikimediaResults(body string) []OnlineImageItem {
	var parsed struct {
		Query struct {
			Pages map[string]struct {
				PageID    any    `json:"pageid"`
				Title     string `json:"title"`
				ImageInfo []struct {
					URL            string `json:"url"`
					ThumbURL       string `json:"thumburl"`
					DescriptionURL string `json:"descriptionurl"`
					Width          any    `json:"width"`
					Height         any    `json:"height"`
					Size           any    `json:"size"`
					Mime           string `json:"mime"`
					ExtMetadata    map[string]struct {
						Value any `json:"value"`
					} `json:"extmetadata"`
				} `json:"imageinfo"`
			} `json:"pages"`
		} `json:"query"`
	}
	if json.Unmarshal([]byte(body), &parsed) != nil {
		return nil
	}
	items := make([]OnlineImageItem, 0, len(parsed.Query.Pages))
	for _, page := range parsed.Query.Pages {
		if len(page.ImageInfo) == 0 {
			continue
		}
		info := page.ImageInfo[0]
		mimeType := strings.ToLower(info.Mime)
		if !strings.HasPrefix(mimeType, "image/") {
			continue
		}
		origURL := normalizeHTTPURL(info.URL)
		thumbURL := firstNonEmpty(normalizeHTTPURL(info.ThumbURL), origURL)
		if origURL == "" && thumbURL == "" {
			continue
		}
		if origURL == "" {
			origURL = thumbURL
		}
		format := inferFormatFromURLOrMime(origURL, mimeType, "")
		license := "CC"
		if lic, ok := info.ExtMetadata["LicenseShortName"]; ok && toStrAny(lic.Value) != "" {
			license = toStrAny(lic.Value)
		}
		author := ""
		if art, ok := info.ExtMetadata["Artist"]; ok {
			author = truncateRunes(toStrAny(art.Value), 48)
		}
		title := strings.TrimSpace(strings.TrimPrefix(strings.TrimPrefix(page.Title, "File:"), "file:"))
		items = append(items, OnlineImageItem{
			ID:                "wikimedia_" + firstNonEmpty(toStrAny(page.PageID), strconv.Itoa(len(items))),
			Provider:          "wikimedia",
			Title:             title,
			ThumbURL:          thumbURL,
			OrigURL:           origURL,
			Width:             toIntAny(info.Width),
			Height:            toIntAny(info.Height),
			FileSize:          parseByteSizeAny(info.Size),
			Format:            format,
			MimeType:          mimeType,
			IsGif:             format == "gif",
			IsSvg:             format == "svg",
			IsTransparentHint: format == "png" || format == "svg" || format == "webp",
			License:           license,
			Author:            author,
			SourcePageURL:     normalizeHTTPURL(info.DescriptionURL),
		})
	}
	return items
}

func parseOpenverseResults(body string) []OnlineImageItem {
	var parsed struct {
		Results []map[string]any `json:"results"`
	}
	if json.Unmarshal([]byte(body), &parsed) != nil {
		return nil
	}
	items := make([]OnlineImageItem, 0, len(parsed.Results))
	for i, row := range parsed.Results {
		origURL := normalizeHTTPURL(toStrAny(row["url"]))
		thumbURL := firstNonEmpty(normalizeHTTPURL(toStrAny(row["thumbnail"])), origURL)
		if origURL == "" && thumbURL == "" {
			continue
		}
		if origURL == "" {
			origURL = thumbURL
		}
		format := inferFormatFromURLOrMime(origURL, "", toStrAny(row["filetype"]))
		licCode := strings.ToUpper(toStrAny(row["license"]))
		licVer := toStrAny(row["license_version"])
		license := "CC"
		if licCode == "CC0" || licCode == "PDM" {
			license = licCode
		} else if licCode != "" {
			if licVer != "" {
				license = fmt.Sprintf("CC %s %s", licCode, licVer)
			} else {
				license = "CC " + licCode
			}
		}
		items = append(items, OnlineImageItem{
			ID:                "openverse_" + firstNonEmpty(toStrAny(row["id"]), strconv.Itoa(i)),
			Provider:          "openverse",
			Title:             toStrAny(row["title"]),
			ThumbURL:          thumbURL,
			OrigURL:           origURL,
			Width:             toIntAny(row["width"]),
			Height:            toIntAny(row["height"]),
			FileSize:          parseByteSizeAny(firstNonNil(row["filesize"], row["size"])),
			Format:            format,
			IsGif:             format == "gif",
			IsSvg:             format == "svg",
			IsTransparentHint: format == "png" || format == "svg",
			License:           license,
			Author:            truncateRunes(toStrAny(row["creator"]), 48),
			SourcePageURL:     normalizeHTTPURL(toStrAny(row["foreign_landing_url"])),
		})
	}
	return items
}

func parseBaiduSuggestions(body string) []string {
	var parsed struct {
		G []struct {
			Q string `json:"q"`
		} `json:"g"`
	}
	if json.Unmarshal([]byte(body), &parsed) != nil {
		return nil
	}
	out := make([]string, 0, len(parsed.G))
	for _, entry := range parsed.G {
		if q := strings.TrimSpace(entry.Q); q != "" {
			out = append(out, q)
		}
	}
	return out
}

func parseHuabanSuggestions(body string) []string {
	var parsed struct {
		Result []string `json:"result"`
	}
	if json.Unmarshal([]byte(body), &parsed) != nil {
		return nil
	}
	out := make([]string, 0, len(parsed.Result))
	for _, s := range parsed.Result {
		if q := strings.TrimSpace(s); q != "" {
			out = append(out, q)
		}
	}
	return out
}
