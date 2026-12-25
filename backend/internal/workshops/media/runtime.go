package media

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/jobs"
	"github.com/xdd666t/boundless/backend/internal/core/logging"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

type EngineAvailability struct {
	FFmpegReady     bool     `json:"ffmpegReady"`
	FFmpegPath      string   `json:"ffmpegPath"`
	FFprobePath     string   `json:"ffprobePath"`
	HWEncoders      []string `json:"hwEncoders"`
	YTDLPReady      bool     `json:"ytdlpReady"`
	YTDLPPath       string   `json:"ytdlpPath"`
	SherpaReady     bool     `json:"sherpaReady"`
	SherpaPath      string   `json:"sherpaPath"`
	SenseVoiceReady bool     `json:"senseVoiceReady"`
	SenseVoiceDir   string   `json:"senseVoiceDir"`
	SileroVADReady  bool     `json:"sileroVadReady"`
	SileroVADPath   string   `json:"sileroVadPath"`
}

type MediaTrack struct {
	Index    int    `json:"index"`
	Type     string `json:"type"` // "video" | "audio" | "subtitle"
	Codec    string `json:"codec"`
	Language string `json:"language"`
	Title    string `json:"title"`
}

type MediaProbeResult struct {
	Path           string       `json:"path"`
	FileName       string       `json:"fileName"`
	FormatName     string       `json:"formatName"`
	DurationSec    float64      `json:"durationSec"`
	SizeBytes      int64        `json:"sizeBytes"`
	BitrateKbps    int          `json:"bitrateKbps"`
	Width          int          `json:"width"`
	Height         int          `json:"height"`
	FPS            float64      `json:"fps"`
	VideoCodec     string       `json:"videoCodec"`
	AudioCodec     string       `json:"audioCodec"`
	SampleRate     int          `json:"sampleRate"`
	Channels       int          `json:"channels"`
	AudioTracks    []MediaTrack `json:"audioTracks"`
	SubtitleTracks []MediaTrack `json:"subtitleTracks"`
}

type TimelinePreviewResult struct {
	Path        string    `json:"path"`
	DurationSec float64   `json:"durationSec"`
	Frames      []string  `json:"frames"`   // data:image/jpeg;base64,...
	Waveform    []float64 `json:"waveform"` // 0..1 normalized peaks
}

type Runtime struct {
	resolveBinary   func(engineID string) (string, bool)
	resolveModelDir func(modelID string) (string, bool)
	jobManager      *jobs.Manager
	logger          *logging.Logger
	tempDir         string

	hwMu        sync.Mutex
	hwProbedFor string
	hwEncoders  []string
}

func NewRuntime(
	resolveBinary func(engineID string) (string, bool),
	resolveModelDir func(modelID string) (string, bool),
	jobManager *jobs.Manager,
	logger *logging.Logger,
	tempDir string,
) *Runtime {
	return &Runtime{
		resolveBinary:   resolveBinary,
		resolveModelDir: resolveModelDir,
		jobManager:      jobManager,
		logger:          logger,
		tempDir:         tempDir,
	}
}

func (r *Runtime) lookup(id string) (string, bool) {
	if r.resolveBinary == nil {
		return "", false
	}
	return r.resolveBinary(id)
}

func (r *Runtime) lookupModel(id string) (string, bool) {
	if r.resolveModelDir == nil {
		return "", false
	}
	return r.resolveModelDir(id)
}

func (r *Runtime) findFFprobe(ffmpegPath string) string {
	if ffmpegPath == "" {
		return ""
	}
	dir := filepath.Dir(ffmpegPath)
	for _, name := range []string{"ffprobe.exe", "ffprobe"} {
		candidate := filepath.Join(dir, name)
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate
		}
	}
	return ""
}

func (r *Runtime) Availability() EngineAvailability {
	ffPath, ffOK := r.lookup("ffmpeg")
	ytPath, ytOK := r.lookup("yt-dlp")
	shPath, shOK := r.lookup("sherpa-onnx")
	svDir, svOK := r.lookupModel("sherpa-sensevoice-zh-en")
	vadDir, vadOK := r.lookupModel("sherpa-silero-vad")
	vadPath := ""
	if vadOK {
		vadPath = filepath.Join(vadDir, "silero_vad.onnx")
	}
	hw := r.detectHWEncoders(ffPath)
	return EngineAvailability{
		FFmpegReady:     ffOK,
		FFmpegPath:      ffPath,
		FFprobePath:     r.findFFprobe(ffPath),
		HWEncoders:      hw,
		YTDLPReady:      ytOK,
		YTDLPPath:       ytPath,
		SherpaReady:     shOK,
		SherpaPath:      shPath,
		SenseVoiceReady: svOK,
		SenseVoiceDir:   svDir,
		SileroVADReady:  vadOK,
		SileroVADPath:   vadPath,
	}
}

func (r *Runtime) detectHWEncoders(ffPath string) []string {
	if ffPath == "" {
		return []string{}
	}
	r.hwMu.Lock()
	if r.hwProbedFor == ffPath && r.hwEncoders != nil {
		out := append([]string(nil), r.hwEncoders...)
		r.hwMu.Unlock()
		return out
	}
	r.hwMu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	// 使用 OnLine 完整收集输出，避免 16KB 环形缓冲把靠前的视频编码器列表截断。
	raw, err := runCommandCollectLines(ctx, process.StartOptions{
		Name:       "ffmpeg-encoders",
		Executable: ffPath,
		Args:       []string{"-hide_banner", "-encoders"},
	})
	listed := []string{}
	if err == nil && raw != "" {
		candidates := []string{"h264_nvenc", "hevc_nvenc", "h264_qsv", "hevc_qsv", "h264_amf", "hevc_amf"}
		for _, enc := range candidates {
			if strings.Contains(raw, enc) {
				listed = append(listed, enc)
			}
		}
	}

	// 对编译内置的硬件编码器逐项执行极速 1 帧可用性实测，剔除本机无对应 GPU/驱动的假阳性项。
	detected := make([]string, 0, len(listed))
	if len(listed) > 0 {
		results := make([]bool, len(listed))
		var wg sync.WaitGroup
		for i, enc := range listed {
			wg.Add(1)
			go func(idx int, codec string) {
				defer wg.Done()
				results[idx] = probeHWEncoderUsable(ffPath, codec)
			}(i, enc)
		}
		wg.Wait()
		for i, ok := range results {
			if ok {
				detected = append(detected, listed[i])
			}
		}
	}

	r.hwMu.Lock()
	r.hwProbedFor = ffPath
	r.hwEncoders = detected
	r.hwMu.Unlock()
	return append([]string(nil), detected...)
}

func probeHWEncoderUsable(ffPath, codec string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 2500*time.Millisecond)
	defer cancel()
	_, err := process.RunOneShot(ctx, process.StartOptions{
		Name:       "ffmpeg-hw-probe-" + codec,
		Executable: ffPath,
		Args: []string{
			"-hide_banner", "-loglevel", "error",
			"-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.04",
			"-frames:v", "1",
			"-c:v", codec,
			"-f", "null", "-",
		},
	})
	return err == nil
}

// runCommandCollectLines 通过带锁 OnLine 完整捕获子进程全部输出，规避 16KB 环形缓冲截断与并发竞态。
func runCommandCollectLines(ctx context.Context, opts process.StartOptions) (string, error) {
	var mu sync.Mutex
	var sb strings.Builder
	userOnLine := opts.OnLine
	opts.OnLine = func(line string) {
		mu.Lock()
		sb.WriteString(line)
		sb.WriteByte('\n')
		mu.Unlock()
		if userOnLine != nil {
			userOnLine(line)
		}
	}
	recent, err := process.RunOneShot(ctx, opts)
	mu.Lock()
	collected := strings.TrimSpace(sb.String())
	mu.Unlock()
	if collected == "" {
		return recent, err
	}
	return collected, err
}

func extractJSONObject(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if strings.HasPrefix(trimmed, "{") && strings.HasSuffix(trimmed, "}") {
		return trimmed
	}
	start := strings.IndexByte(trimmed, '{')
	end := strings.LastIndexByte(trimmed, '}')
	if start >= 0 && end > start {
		return trimmed[start : end+1]
	}
	return trimmed
}

func isSameFilePath(a, b string) bool {
	absA, errA := filepath.Abs(strings.TrimSpace(a))
	absB, errB := filepath.Abs(strings.TrimSpace(b))
	if errA != nil || errB != nil {
		absA = filepath.Clean(strings.TrimSpace(a))
		absB = filepath.Clean(strings.TrimSpace(b))
	}
	if runtime.GOOS == "windows" {
		return strings.EqualFold(absA, absB)
	}
	return absA == absB
}

func deduplicateMediaPath(candidate string) string {
	if _, err := os.Stat(candidate); os.IsNotExist(err) {
		return candidate
	}
	ext := filepath.Ext(candidate)
	stem := strings.TrimSuffix(candidate, ext)
	for i := 1; i <= 999; i++ {
		next := fmt.Sprintf("%s_%d%s", stem, i, ext)
		if _, err := os.Stat(next); os.IsNotExist(err) {
			return next
		}
	}
	return fmt.Sprintf("%s_%d%s", stem, time.Now().UnixNano(), ext)
}

func (r *Runtime) ensureTempDir() string {
	dir := strings.TrimSpace(r.tempDir)
	if dir == "" {
		dir = os.TempDir()
	}
	_ = os.MkdirAll(dir, 0o755)
	return dir
}

// ProbeMedia 通过 ffprobe 解析真实视频/音频封装、编码、分辨率、帧率、多音轨/字幕轨与时长。
func (r *Runtime) ProbeMedia(ctx context.Context, mediaPath string) (MediaProbeResult, error) {
	clean := filepath.Clean(strings.TrimSpace(mediaPath))
	info, err := os.Stat(clean)
	if err != nil || info.IsDir() {
		return MediaProbeResult{}, fmt.Errorf("媒体文件不存在: %s", clean)
	}
	ffPath, ok := r.lookup("ffmpeg")
	if !ok {
		return MediaProbeResult{
			Path:           clean,
			FileName:       filepath.Base(clean),
			SizeBytes:      info.Size(),
			AudioTracks:    []MediaTrack{},
			SubtitleTracks: []MediaTrack{},
		}, fmt.Errorf("尚未安装 FFmpeg 引擎，请前往引擎中心一键拉取")
	}
	probeBin := r.findFFprobe(ffPath)
	if probeBin == "" {
		return MediaProbeResult{
			Path:           clean,
			FileName:       filepath.Base(clean),
			SizeBytes:      info.Size(),
			AudioTracks:    []MediaTrack{},
			SubtitleTracks: []MediaTrack{},
		}, nil
	}

	c, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	out, err := runCommandCollectLines(c, process.StartOptions{
		Name:       "ffprobe",
		Executable: probeBin,
		Args:       []string{"-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", clean},
	})
	if err != nil {
		return MediaProbeResult{}, fmt.Errorf("ffprobe 解析失败: %w", err)
	}
	return parseFFprobeJSON(clean, info.Size(), out), nil
}

func parseFFprobeJSON(clean string, sizeBytes int64, raw string) MediaProbeResult {
	res := MediaProbeResult{
		Path:           clean,
		FileName:       filepath.Base(clean),
		SizeBytes:      sizeBytes,
		AudioTracks:    []MediaTrack{},
		SubtitleTracks: []MediaTrack{},
	}
	var payload struct {
		Format struct {
			FormatName string `json:"format_name"`
			Duration   string `json:"duration"`
			BitRate    string `json:"bit_rate"`
		} `json:"format"`
		Streams []struct {
			Index        int               `json:"index"`
			CodecType    string            `json:"codec_type"`
			CodecName    string            `json:"codec_name"`
			Width        int               `json:"width"`
			Height       int               `json:"height"`
			AvgFrameRate string            `json:"avg_frame_rate"`
			RFrameRate   string            `json:"r_frame_rate"`
			Duration     string            `json:"duration"`
			SampleRate   string            `json:"sample_rate"`
			Channels     int               `json:"channels"`
			Tags         map[string]string `json:"tags"`
			Disposition  struct {
				AttachedPic int `json:"attached_pic"`
			} `json:"disposition"`
		} `json:"streams"`
	}
	if json.Unmarshal([]byte(extractJSONObject(raw)), &payload) != nil {
		return res
	}
	res.FormatName = payload.Format.FormatName
	res.DurationSec, _ = strconv.ParseFloat(payload.Format.Duration, 64)
	if br, err := strconv.Atoi(payload.Format.BitRate); err == nil {
		res.BitrateKbps = br / 1000
	}
	for _, st := range payload.Streams {
		if res.DurationSec <= 0 && st.Duration != "" {
			if sd, err := strconv.ParseFloat(st.Duration, 64); err == nil && sd > 0 {
				res.DurationSec = sd
			}
		}
		switch st.CodecType {
		case "video":
			// 跳过内嵌专辑封面图 (attached_pic)，避免把带封面的 MP3/FLAC 误判为视频文件。
			if st.Disposition.AttachedPic == 1 {
				continue
			}
			if res.VideoCodec == "" {
				res.VideoCodec = st.CodecName
				res.Width = st.Width
				res.Height = st.Height
				fps := parseFFprobeFraction(st.AvgFrameRate)
				if fps <= 0 {
					fps = parseFFprobeFraction(st.RFrameRate)
				}
				res.FPS = fps
			}
		case "audio":
			if res.AudioCodec == "" {
				res.AudioCodec = st.CodecName
				res.SampleRate, _ = strconv.Atoi(st.SampleRate)
				res.Channels = st.Channels
			}
			res.AudioTracks = append(res.AudioTracks, MediaTrack{
				Index:    st.Index,
				Type:     "audio",
				Codec:    st.CodecName,
				Language: st.Tags["language"],
				Title:    st.Tags["title"],
			})
		case "subtitle":
			res.SubtitleTracks = append(res.SubtitleTracks, MediaTrack{
				Index:    st.Index,
				Type:     "subtitle",
				Codec:    st.CodecName,
				Language: st.Tags["language"],
				Title:    st.Tags["title"],
			})
		}
	}
	return res
}

func parseFFprobeFraction(raw string) float64 {
	numStr, denStr, ok := strings.Cut(strings.TrimSpace(raw), "/")
	if !ok {
		v, _ := strconv.ParseFloat(raw, 64)
		return v
	}
	num, err1 := strconv.ParseFloat(numStr, 64)
	den, err2 := strconv.ParseFloat(denStr, 64)
	if err1 != nil || err2 != nil || den <= 0 {
		return 0
	}
	return float64(int(num/den*100+0.5)) / 100
}

func tailLine(s string) string {
	lines := strings.Split(strings.TrimSpace(s), "\n")
	if len(lines) == 0 {
		return ""
	}
	last := strings.TrimSpace(lines[len(lines)-1])
	if len(last) > 160 {
		return last[:160] + "…"
	}
	return last
}
