package media

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/xdd666t/boundless/backend/internal/core/jobs"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

type YTDLPFormatOption struct {
	FormatID      string  `json:"formatId"`
	Ext           string  `json:"ext"`
	Resolution    string  `json:"resolution"`
	Height        int     `json:"height"`
	FPS           float64 `json:"fps"`
	VCodec        string  `json:"vcodec"`
	ACodec        string  `json:"acodec"`
	FilesizeBytes int64   `json:"filesizeBytes"`
	TBR           float64 `json:"tbr"`
	Note          string  `json:"note"`
	HasVideo      bool    `json:"hasVideo"`
	HasAudio      bool    `json:"hasAudio"`
}

type YTDLPPlaylistItem struct {
	Index       int     `json:"index"`
	ID          string  `json:"id"`
	Title       string  `json:"title"`
	DurationSec float64 `json:"durationSec"`
	URL         string  `json:"url"`
}

type YTDLPProbeRequest struct {
	URL            string `json:"url"`
	CookiesBrowser string `json:"cookiesBrowser"` // "" | "edge" | "chrome" | "firefox"
	ProxyURL       string `json:"proxyUrl"`
}

type YTDLPProbeResult struct {
	URL             string              `json:"url"`
	Title           string              `json:"title"`
	Uploader        string              `json:"uploader"`
	DurationSec     float64             `json:"durationSec"`
	Thumbnail       string              `json:"thumbnail"`
	WebpageURL      string              `json:"webpageUrl"`
	IsPlaylist      bool                `json:"isPlaylist"`
	Formats         []YTDLPFormatOption `json:"formats"`
	Subtitles       []string            `json:"subtitles"`
	PlaylistEntries []YTDLPPlaylistItem `json:"playlistEntries"`
}

type YTDLPDownloadRequest struct {
	URL            string `json:"url"`
	OutputDir      string `json:"outputDir"`
	Mode           string `json:"mode"`     // "best_video" | "1080p" | "720p" | "audio_mp3" | "audio_flac" | "custom_format"
	FormatID       string `json:"formatId"` // 当指定具体清晰度流时自动与最佳音频合流
	FormatHasVideo *bool  `json:"formatHasVideo,omitempty"`
	FormatHasAudio *bool  `json:"formatHasAudio,omitempty"`
	PlaylistItems  string `json:"playlistItems"`
	CookiesBrowser string `json:"cookiesBrowser"`
	ProxyURL       string `json:"proxyUrl"`
	Subtitles      bool   `json:"subtitles"`
	EmbedThumbnail bool   `json:"embedThumbnail"`
}

// ProbeYTDLP 真实解析视频封面、清晰度格式矩阵、字幕语种与播放列表分集。
func (r *Runtime) ProbeYTDLP(ctx context.Context, req YTDLPProbeRequest) (YTDLPProbeResult, error) {
	trimmed, err := validateYTDLPURL(req.URL)
	if err != nil {
		return YTDLPProbeResult{}, err
	}
	if err := validateYTDLPProxyURL(req.ProxyURL); err != nil {
		return YTDLPProbeResult{}, err
	}
	ytBin, ok := r.lookup("yt-dlp")
	if !ok {
		return YTDLPProbeResult{}, fmt.Errorf("尚未安装 yt-dlp 引擎，请前往引擎中心一键拉取")
	}

	// 将 info.json 写入临时目录再读取，彻底规避子进程 16KB 环形缓冲与 256KB 单行扫描截断问题。
	probeDir, mkErr := os.MkdirTemp(r.ensureTempDir(), "mote-ytprobe-*")
	if mkErr != nil {
		return YTDLPProbeResult{}, fmt.Errorf("创建 yt-dlp 探测临时目录失败: %w", mkErr)
	}
	defer func() { _ = os.RemoveAll(probeDir) }()

	outTemplate := filepath.Join(probeDir, "probe")
	args := []string{"--skip-download", "--write-info-json", "--flat-playlist", "--no-warnings", "-o", outTemplate}
	if b := normalizeCookiesBrowser(req.CookiesBrowser); b != "" {
		args = append(args, "--cookies-from-browser", b)
	}
	if p := strings.TrimSpace(req.ProxyURL); p != "" {
		args = append(args, "--proxy", p)
	}
	args = append(args, "--", trimmed)

	c, cancel := context.WithTimeout(ctx, 35*time.Second)
	defer cancel()
	out, err := process.RunOneShot(c, process.StartOptions{
		Name:       "yt-dlp-probe",
		Executable: ytBin,
		Args:       args,
	})
	if err != nil {
		return YTDLPProbeResult{}, fmt.Errorf("解析视频链接失败: %w (%s)", err, tailLine(out))
	}

	rawJSON, readErr := readProbeInfoJSON(probeDir)
	if readErr != nil {
		return YTDLPProbeResult{}, fmt.Errorf("读取 yt-dlp 解析结果失败: %w", readErr)
	}
	return parseYTDLPProbeJSON(trimmed, rawJSON)
}

func readProbeInfoJSON(probeDir string) ([]byte, error) {
	primary := filepath.Join(probeDir, "probe.info.json")
	if raw, err := os.ReadFile(primary); err == nil && len(raw) > 0 {
		return raw, nil
	}
	matches, _ := filepath.Glob(filepath.Join(probeDir, "*.info.json"))
	sort.Strings(matches)
	for _, fp := range matches {
		if raw, err := os.ReadFile(fp); err == nil && len(raw) > 0 {
			return raw, nil
		}
	}
	return nil, fmt.Errorf("未生成有效的视频元数据文件")
}

func parseYTDLPProbeJSON(trimmed string, rawJSON []byte) (YTDLPProbeResult, error) {
	var payload struct {
		Type       string  `json:"_type"`
		Title      string  `json:"title"`
		Uploader   string  `json:"uploader"`
		Channel    string  `json:"channel"`
		Duration   float64 `json:"duration"`
		Thumbnail  string  `json:"thumbnail"`
		WebpageURL string  `json:"webpage_url"`
		Formats    []struct {
			FormatID       string  `json:"format_id"`
			Ext            string  `json:"ext"`
			Resolution     string  `json:"resolution"`
			Height         int     `json:"height"`
			FPS            float64 `json:"fps"`
			VCodec         string  `json:"vcodec"`
			ACodec         string  `json:"acodec"`
			Filesize       int64   `json:"filesize"`
			FilesizeApprox int64   `json:"filesize_approx"`
			TBR            float64 `json:"tbr"`
			FormatNote     string  `json:"format_note"`
		} `json:"formats"`
		Subtitles map[string]any `json:"subtitles"`
		Entries   []struct {
			ID       string  `json:"id"`
			Title    string  `json:"title"`
			Duration float64 `json:"duration"`
			URL      string  `json:"url"`
		} `json:"entries"`
	}
	if unmarshalErr := json.Unmarshal(rawJSON, &payload); unmarshalErr != nil {
		return YTDLPProbeResult{}, fmt.Errorf("解析 yt-dlp JSON 响应失败: %w", unmarshalErr)
	}

	formats := make([]YTDLPFormatOption, 0, len(payload.Formats))
	for _, f := range payload.Formats {
		hasV := f.VCodec != "" && f.VCodec != "none"
		hasA := f.ACodec != "" && f.ACodec != "none"
		if !hasV && !hasA {
			continue
		}
		sz := f.Filesize
		if sz <= 0 {
			sz = f.FilesizeApprox
		}
		resLabel := f.Resolution
		if !hasV {
			resLabel = "纯音频"
		} else if resLabel == "" && f.Height > 0 {
			resLabel = fmt.Sprintf("%dp", f.Height)
		}
		formats = append(formats, YTDLPFormatOption{
			FormatID:      f.FormatID,
			Ext:           f.Ext,
			Resolution:    resLabel,
			Height:        f.Height,
			FPS:           f.FPS,
			VCodec:        f.VCodec,
			ACodec:        f.ACodec,
			FilesizeBytes: sz,
			TBR:           f.TBR,
			Note:          f.FormatNote,
			HasVideo:      hasV,
			HasAudio:      hasA,
		})
	}
	sort.Slice(formats, func(i, j int) bool {
		if formats[i].HasVideo != formats[j].HasVideo {
			return formats[i].HasVideo
		}
		if formats[i].Height != formats[j].Height {
			return formats[i].Height > formats[j].Height
		}
		return formats[i].TBR > formats[j].TBR
	})

	subs := make([]string, 0, len(payload.Subtitles))
	for lang := range payload.Subtitles {
		subs = append(subs, lang)
	}
	sort.Strings(subs)

	entries := make([]YTDLPPlaylistItem, 0, len(payload.Entries))
	for idx, ent := range payload.Entries {
		entries = append(entries, YTDLPPlaylistItem{
			Index:       idx + 1,
			ID:          ent.ID,
			Title:       ent.Title,
			DurationSec: ent.Duration,
			URL:         ent.URL,
		})
	}
	uploader := payload.Uploader
	if uploader == "" {
		uploader = payload.Channel
	}
	return YTDLPProbeResult{
		URL:             trimmed,
		Title:           payload.Title,
		Uploader:        uploader,
		DurationSec:     payload.Duration,
		Thumbnail:       payload.Thumbnail,
		WebpageURL:      payload.WebpageURL,
		IsPlaylist:      payload.Type == "playlist" || len(entries) > 1,
		Formats:         formats,
		Subtitles:       subs,
		PlaylistEntries: entries,
	}, nil
}

var (
	ytdlpPctRe           = regexp.MustCompile(`^\[download\]\s+(\d{1,3}(?:\.\d+)?)%`)
	ytdlpFormatIDRe      = regexp.MustCompile(`^[A-Za-z0-9_.+-]{1,48}$`)
	ytdlpPlaylistItemsRe = regexp.MustCompile(`^[0-9,:\-\s]{1,120}$`)
)

func validateYTDLPURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || strings.HasPrefix(trimmed, "-") {
		return "", fmt.Errorf("请输入合法的 http/https 视频链接")
	}
	if strings.IndexFunc(trimmed, func(r rune) bool { return unicode.IsSpace(r) || r < 0x20 || r == 0x7f }) >= 0 {
		return "", fmt.Errorf("视频链接非法：不得包含空白或控制字符")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return "", fmt.Errorf("请输入合法的 http/https 视频链接")
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", fmt.Errorf("视频链接协议不受支持 (%s)，仅允许 http/https", parsed.Scheme)
	}
	return trimmed, nil
}

func validateYTDLPProxyURL(raw string) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	if strings.HasPrefix(trimmed, "-") {
		return fmt.Errorf("代理地址非法：不得以 - 开头")
	}
	if strings.IndexFunc(trimmed, unicode.IsSpace) >= 0 {
		return fmt.Errorf("代理地址非法：不得包含空白字符")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return fmt.Errorf("代理地址格式无效，请填写如 http://127.0.0.1:7890 或 socks5://127.0.0.1:7890")
	}
	switch strings.ToLower(parsed.Scheme) {
	case "http", "https", "socks5", "socks5h":
		return nil
	default:
		return fmt.Errorf("代理协议不受支持 (%s)，仅允许 http/https/socks5/socks5h", parsed.Scheme)
	}
}

func validateYTDLPFormatID(raw string) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	if strings.HasPrefix(trimmed, "-") || !ytdlpFormatIDRe.MatchString(trimmed) {
		return fmt.Errorf("清晰度格式标识 (formatId) 非法，仅允许字母、数字及 _.+-（1-48 位且不得以 - 开头）")
	}
	return nil
}

func validateYTDLPPlaylistItems(raw string) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	if strings.HasPrefix(trimmed, "-") || !ytdlpPlaylistItemsRe.MatchString(trimmed) {
		return fmt.Errorf("分集范围 (playlistItems) 非法，仅允许数字、逗号、冒号、连字符与空格")
	}
	return nil
}

func validateYTDLPOptions(proxyURL, formatID, playlistItems string) error {
	if err := validateYTDLPProxyURL(proxyURL); err != nil {
		return err
	}
	if err := validateYTDLPFormatID(formatID); err != nil {
		return err
	}
	return validateYTDLPPlaylistItems(playlistItems)
}

// SubmitYTDLPDownload 提交后台视频/音频/播放列表/字幕下载，支持浏览器 Cookie 与代理，自动配合 FFmpeg 合流。
func (r *Runtime) SubmitYTDLPDownload(req YTDLPDownloadRequest) (jobs.JobRecord, error) {
	trimmed, err := validateYTDLPURL(req.URL)
	if err != nil {
		return jobs.JobRecord{}, err
	}
	if err := validateYTDLPOptions(req.ProxyURL, req.FormatID, req.PlaylistItems); err != nil {
		return jobs.JobRecord{}, err
	}
	ytBin, ok := r.lookup("yt-dlp")
	if !ok {
		return jobs.JobRecord{}, fmt.Errorf("尚未安装 yt-dlp 引擎，请前往引擎中心一键拉取")
	}
	ffBin, ffOK := r.lookup("ffmpeg")
	if !ffOK && (req.Mode == "audio_mp3" || req.Mode == "audio_flac") {
		return jobs.JobRecord{}, fmt.Errorf("提取 MP3 / FLAC 音频需要同时安装 FFmpeg 引擎，请前往引擎中心拉取")
	}
	outDir := strings.TrimSpace(req.OutputDir)
	if outDir == "" {
		home, _ := os.UserHomeDir()
		outDir = filepath.Join(home, "Downloads")
	}
	if mkErr := os.MkdirAll(outDir, 0o755); mkErr != nil {
		return jobs.JobRecord{}, fmt.Errorf("无法创建下载目录 %s: %w", outDir, mkErr)
	}

	return r.jobManager.Submit("media.ytdlp", "yt-dlp 下载 · "+trimmed, func(ctx context.Context, report jobs.Reporter) (string, error) {
		args := buildYTDLPDownloadArgs(req, trimmed, outDir, ffBin, ffOK)
		var lineMu sync.Mutex
		out, err := process.RunOneShot(ctx, process.StartOptions{
			Name:       "yt-dlp",
			Executable: ytBin,
			Args:       args,
			OnLine: func(line string) {
				trimmedLine := strings.TrimSpace(line)
				if m := ytdlpPctRe.FindStringSubmatch(trimmedLine); len(m) > 1 {
					if pct, pErr := strconv.ParseFloat(m[1], 64); pErr == nil {
						lineMu.Lock()
						report(min(98, int(pct)), "流媒体下载中", trimmedLine)
						lineMu.Unlock()
					}
				}
			},
		})
		if err != nil {
			return "", fmt.Errorf("yt-dlp 下载失败: %w (%s)", err, tailLine(out))
		}
		return outDir, nil
	}), nil
}

func buildYTDLPDownloadArgs(req YTDLPDownloadRequest, trimmedURL, outDir, ffBin string, ffOK bool) []string {
	args := []string{"--newline", "-P", outDir}
	if strings.TrimSpace(req.PlaylistItems) != "" {
		args = append(args, "--playlist-items", strings.TrimSpace(req.PlaylistItems))
	} else {
		args = append(args, "--no-playlist")
	}
	if ffOK && strings.TrimSpace(ffBin) != "" {
		args = append(args, "--ffmpeg-location", filepath.Dir(ffBin))
	}
	if b := normalizeCookiesBrowser(req.CookiesBrowser); b != "" {
		args = append(args, "--cookies-from-browser", b)
	}
	if p := strings.TrimSpace(req.ProxyURL); p != "" {
		args = append(args, "--proxy", p)
	}

	if fid := strings.TrimSpace(req.FormatID); fid != "" && req.Mode == "custom_format" {
		needMergeAudio := true
		if req.FormatHasVideo != nil && !*req.FormatHasVideo {
			needMergeAudio = false
		} else if req.FormatHasAudio != nil && *req.FormatHasAudio {
			needMergeAudio = false
		}
		if needMergeAudio && ffOK {
			args = append(args, "-f", fid+"+bestaudio/"+fid, "--merge-output-format", "mp4")
		} else {
			args = append(args, "-f", fid)
		}
	} else {
		switch req.Mode {
		case "audio_mp3":
			args = append(args, "-x", "--audio-format", "mp3", "--audio-quality", "0")
		case "audio_flac":
			args = append(args, "-x", "--audio-format", "flac")
		case "720p":
			if ffOK {
				args = append(args, "-f", "bestvideo[height<=720]+bestaudio/best[height<=720]", "--merge-output-format", "mp4")
			} else {
				args = append(args, "-f", "best[height<=720]/best")
			}
		case "1080p":
			if ffOK {
				args = append(args, "-f", "bestvideo[height<=1080]+bestaudio/best[height<=1080]", "--merge-output-format", "mp4")
			} else {
				args = append(args, "-f", "best[height<=1080]/best")
			}
		default:
			if ffOK {
				args = append(args, "-f", "bestvideo+bestaudio/best", "--merge-output-format", "mp4")
			} else {
				args = append(args, "-f", "best")
			}
		}
	}
	if req.Subtitles {
		args = append(args, "--write-subs", "--sub-langs", "zh.*,en.*")
	}
	if req.EmbedThumbnail && ffOK {
		args = append(args, "--embed-thumbnail")
	}
	return append(args, "--", trimmedURL)
}

func normalizeCookiesBrowser(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "edge", "chrome", "firefox", "brave", "chromium":
		return strings.ToLower(strings.TrimSpace(raw))
	default:
		return ""
	}
}
