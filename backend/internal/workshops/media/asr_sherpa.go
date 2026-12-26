package media

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/jobs"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

type TranscribeRequest struct {
	InputPath   string `json:"inputPath"`
	ModelDir    string `json:"modelDir"`
	ChunkSec    int    `json:"chunkSec"` // 长音频自动切片时长（默认 25 秒），精准生成 SRT 时间轴
	Language    string `json:"language"` // "auto" | "zh" | "en" | "ja" | "ko" | "yue"
	UseITN      bool   `json:"useItn"`
}

type TranscriptSegment struct {
	Index    int     `json:"index"`
	StartSec float64 `json:"startSec"`
	EndSec   float64 `json:"endSec"`
	Text     string  `json:"text"`
}

type TranscriptDocument struct {
	SourcePath string              `json:"sourcePath"`
	SRTPath    string              `json:"srtPath"`
	JSONPath   string              `json:"jsonPath"`
	Segments   []TranscriptSegment `json:"segments"`
	PlainText  string              `json:"plainText"`
}

// SubmitOfflineTranscribe 使用 FFmpeg 抽 16kHz 音轨并按时间窗自动切片 + Sherpa-ONNX 推理，输出可编辑 SRT / VTT / JSON 时间轴。
func (r *Runtime) SubmitOfflineTranscribe(req TranscribeRequest) (jobs.JobRecord, error) {
	shBin, ok := r.lookup("sherpa-onnx")
	if !ok {
		return jobs.JobRecord{}, fmt.Errorf("尚未安装 Sherpa-ONNX 离线转写引擎，请前往引擎中心一键拉取")
	}
	inPath := filepath.Clean(strings.TrimSpace(req.InputPath))
	if _, err := os.Stat(inPath); err != nil {
		return jobs.JobRecord{}, fmt.Errorf("待转写音频/视频不存在: %s", inPath)
	}

	modelDir := strings.TrimSpace(req.ModelDir)
	if modelDir == "" {
		if managed, found := r.lookupModel("sherpa-sensevoice-zh-en"); found {
			modelDir = managed
		} else {
			modelDir = filepath.Join(filepath.Dir(shBin), "models")
		}
	}
	modelFile, tokensFile, err := resolveSenseVoiceModelFiles(modelDir)
	if err != nil {
		return jobs.JobRecord{}, err
	}

	chunkSec := req.ChunkSec
	if chunkSec < 8 || chunkSec > 60 {
		chunkSec = 25
	}
	lang := strings.TrimSpace(req.Language)
	if lang == "" {
		lang = "auto"
	}

	return r.jobManager.Submit("media.transcribe", "离线转写 · "+filepath.Base(inPath), func(ctx context.Context, report jobs.Reporter) (string, error) {
		ffBin, ffOK := r.lookup("ffmpeg")
		workDir, err := os.MkdirTemp(r.ensureTempDir(), "mote-asr-*")
		if err != nil {
			return "", err
		}
		defer func() { _ = os.RemoveAll(workDir) }()

		var chunkFiles []string
		var chunkStarts []float64
		var chunkEnds []float64

		if ffOK {
			report(10, "提取 16kHz 单声道并自动分段", filepath.Base(inPath))
			segPattern := filepath.Join(workDir, "seg_%04d.wav")
			out, segErr := process.RunOneShot(ctx, process.StartOptions{
				Name:       "ffmpeg-asr-seg",
				Executable: ffBin,
				Args: []string{
					"-y", "-hide_banner", "-loglevel", "error",
					"-i", inPath, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le",
					"-f", "segment", "-segment_time", strconv.Itoa(chunkSec),
					segPattern,
				},
			})
			if segErr != nil {
				return "", fmt.Errorf("提取分段 16kHz 音轨失败: %w (%s)", segErr, tailLine(out))
			}
			chunkFiles, _ = filepath.Glob(filepath.Join(workDir, "seg_*.wav"))
			sort.Strings(chunkFiles)
			if len(chunkFiles) == 0 {
				return "", fmt.Errorf("未能在源文件中提取到有效音频轨，请确认文件包含声音")
			}
			cursor := 0.0
			for _, wavPath := range chunkFiles {
				dur := pcm16kMonoWavDurationSec(wavPath, float64(chunkSec))
				chunkStarts = append(chunkStarts, math.Round(cursor*1000)/1000)
				cursor += dur
				chunkEnds = append(chunkEnds, math.Round(cursor*1000)/1000)
			}
		} else {
			if strings.ToLower(filepath.Ext(inPath)) != ".wav" {
				return "", fmt.Errorf("转写非 WAV 音视频需要先安装 FFmpeg 提取 16kHz 音轨")
			}
			chunkFiles = []string{inPath}
			dur := pcm16kMonoWavDurationSec(inPath, float64(chunkSec))
			chunkStarts = []float64{0}
			chunkEnds = []float64{dur}
		}

		segments := make([]TranscriptSegment, 0, len(chunkFiles))
		for i, wav := range chunkFiles {
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			pct := 15 + int(float64(i)/math.Max(1, float64(len(chunkFiles)))*80.0)
			report(pct, fmt.Sprintf("Sherpa-ONNX 推理 %d/%d 段", i+1, len(chunkFiles)), filepath.Base(wav))

			args := []string{
				"--sense-voice-model=" + modelFile,
				"--tokens=" + tokensFile,
				"--sense-voice-language=" + lang,
				"--num-threads=4",
				fmt.Sprintf("--sense-voice-use-itn=%t", req.UseITN),
				wav,
			}

			out, runErr := runCommandCollectLines(ctx, process.StartOptions{
				Name:       "sherpa-onnx",
				Executable: shBin,
				Args:       args,
			})
			if runErr != nil {
				return "", fmt.Errorf("Sherpa-ONNX 推理失败: %w (%s)", runErr, tailLine(out))
			}
			txt := extractSherpaRecognizedText(out)
			if txt != "" {
				segments = append(segments, TranscriptSegment{
					Index:    len(segments) + 1,
					StartSec: chunkStarts[i],
					EndSec:   chunkEnds[i],
					Text:     txt,
				})
			}
		}

		base := strings.TrimSuffix(inPath, filepath.Ext(inPath))
		srtPath, jsonPath := deduplicateTranscriptPair(base)
		doc := TranscriptDocument{
			SourcePath: inPath,
			SRTPath:    srtPath,
			JSONPath:   jsonPath,
			Segments:   segments,
			PlainText:  joinSegmentText(segments),
		}
		if err = persistence.AtomicWriteFile(srtPath, []byte(FormatSRT(segments)), 0o644); err != nil {
			return "", err
		}
		if rawJSON, mErr := json.MarshalIndent(doc, "", "  "); mErr == nil {
			_ = persistence.AtomicWriteFile(jsonPath, rawJSON, 0o644)
		}
		if len(segments) == 0 {
			report(100, "未检测到有效语音内容", filepath.Base(srtPath))
			if r.logger != nil {
				r.logger.Info("media", "离线转写完成但未检测到有效语音内容: %s", inPath)
			}
		}
		return srtPath, nil
	}), nil
}

// ReadTranscript 从 .transcript.json（兼容旧 .mote-transcript.json）或标准 .srt 文件加载结构化字幕片段供前端交互编辑。
func ReadTranscript(filePath string) (TranscriptDocument, error) {
	clean := filepath.Clean(strings.TrimSpace(filePath))
	raw, err := os.ReadFile(clean)
	if err != nil {
		return TranscriptDocument{}, err
	}
	if strings.HasSuffix(strings.ToLower(clean), ".json") {
		var doc TranscriptDocument
		if err = json.Unmarshal(raw, &doc); err != nil {
			return TranscriptDocument{}, err
		}
		if doc.Segments == nil {
			doc.Segments = []TranscriptSegment{}
		}
		return doc, nil
	}
	segs := ParseSRT(string(raw))
	return TranscriptDocument{
		SRTPath:   clean,
		Segments:  segs,
		PlainText: joinSegmentText(segs),
	}, nil
}

// ExportTranscript 将用户在前端校对后的字幕片段原子写入为 .srt / .vtt / .txt / .md。
func ExportTranscript(outputPath, format string, segments []TranscriptSegment) (string, error) {
	clean := filepath.Clean(strings.TrimSpace(outputPath))
	if clean == "" || clean == "." {
		return "", fmt.Errorf("导出路径不能为空")
	}
	var content string
	switch strings.ToLower(strings.TrimSpace(format)) {
	case "vtt":
		content = FormatVTT(segments)
	case "txt":
		content = joinSegmentText(segments) + "\n"
	case "md", "markdown":
		var b strings.Builder
		for _, s := range segments {
			b.WriteString(fmt.Sprintf("- **[%s]** %s\n", formatClockShort(s.StartSec), strings.TrimSpace(s.Text)))
		}
		content = b.String()
	default:
		content = FormatSRT(segments)
	}
	clean = deduplicateMediaPath(clean)
	if err := persistence.AtomicWriteFile(clean, []byte(content), 0o644); err != nil {
		return "", err
	}
	return clean, nil
}

func deduplicateTranscriptPair(base string) (string, string) {
	srt := base + ".srt"
	js := base + ".transcript.json"
	if _, err1 := os.Stat(srt); os.IsNotExist(err1) {
		if _, err2 := os.Stat(js); os.IsNotExist(err2) {
			return srt, js
		}
	}
	for i := 1; i <= 999; i++ {
		srt = fmt.Sprintf("%s_%d.srt", base, i)
		js = fmt.Sprintf("%s_%d.transcript.json", base, i)
		if _, err1 := os.Stat(srt); os.IsNotExist(err1) {
			if _, err2 := os.Stat(js); os.IsNotExist(err2) {
				return srt, js
			}
		}
	}
	stamp := time.Now().UnixNano()
	return fmt.Sprintf("%s_%d.srt", base, stamp), fmt.Sprintf("%s_%d.transcript.json", base, stamp)
}

func resolveSenseVoiceModelFiles(modelDir string) (string, string, error) {
	modelFile := filepath.Join(modelDir, "model.int8.onnx")
	if info, err := os.Stat(modelFile); err != nil || info.IsDir() {
		alt := filepath.Join(modelDir, "model.onnx")
		if altInfo, altErr := os.Stat(alt); altErr == nil && !altInfo.IsDir() {
			modelFile = alt
		} else {
			return "", "", fmt.Errorf("尚未下载 SenseVoice 离线语音模型（请点击上方「一键下载模型」或前往引擎中心模型库下载）")
		}
	}
	tokensFile := filepath.Join(modelDir, "tokens.txt")
	if info, err := os.Stat(tokensFile); err != nil || info.IsDir() {
		return "", "", fmt.Errorf("SenseVoice 模型目录缺少词表文件 tokens.txt (%s)", modelDir)
	}
	return modelFile, tokensFile, nil
}

func pcm16kMonoWavDurationSec(wavPath string, fallbackSec float64) float64 {
	info, err := os.Stat(wavPath)
	if err != nil || info.Size() <= 44 {
		return math.Max(0.2, fallbackSec)
	}
	byteRate := int64(32000)
	dataSize := int64(0)
	if f, openErr := os.Open(wavPath); openErr == nil {
		defer f.Close()
		var riff [12]byte
		if _, rErr := io.ReadFull(f, riff[:]); rErr == nil && string(riff[0:4]) == "RIFF" && string(riff[8:12]) == "WAVE" {
			var parsedRate int64
			var parsedData int64
			var chHdr [8]byte
			for steps := 0; steps < 64; steps++ {
				if _, cErr := io.ReadFull(f, chHdr[:]); cErr != nil {
					break
				}
				cid := string(chHdr[0:4])
				csz := int64(binary.LittleEndian.Uint32(chHdr[4:8]))
				if csz < 0 {
					break
				}
				switch cid {
				case "fmt ":
					if csz >= 16 {
						fmtBuf := make([]byte, 16)
						if _, fErr := io.ReadFull(f, fmtBuf); fErr != nil {
							break
						}
						ch := int64(binary.LittleEndian.Uint16(fmtBuf[2:4]))
						sr := int64(binary.LittleEndian.Uint32(fmtBuf[4:8]))
						br := int64(binary.LittleEndian.Uint32(fmtBuf[8:12]))
						bps := int64(binary.LittleEndian.Uint16(fmtBuf[14:16]))
						if br > 0 {
							parsedRate = br
						} else if sr > 0 && ch > 0 && bps > 0 {
							parsedRate = sr * ch * bps / 8
						}
						rem := csz - 16
						if rem > 0 {
							_, _ = f.Seek(rem+(csz&1), io.SeekCurrent)
						} else if csz&1 == 1 {
							_, _ = f.Seek(1, io.SeekCurrent)
						}
						continue
					}
				case "data":
					if curPos, seekErr := f.Seek(0, io.SeekCurrent); seekErr == nil {
						avail := info.Size() - curPos
						if avail < 0 {
							avail = 0
						}
						if csz > avail {
							csz = avail
						}
					}
					parsedData = csz
					if parsedRate > 0 {
						byteRate = parsedRate
						dataSize = parsedData
						steps = 64
						continue
					}
				}
				skip := csz + (csz & 1)
				if _, sErr := f.Seek(skip, io.SeekCurrent); sErr != nil {
					break
				}
			}
			if parsedRate > 0 {
				byteRate = parsedRate
			}
			if parsedData > 0 {
				dataSize = parsedData
			}
		}
	}
	if dataSize <= 0 {
		dataSize = info.Size() - 44
	}
	dur := float64(dataSize) / float64(byteRate)
	if dur < 0.1 {
		return 0.1
	}
	return math.Round(dur*1000) / 1000
}

func extractSherpaRecognizedText(raw string) string {
	// Sherpa-ONNX 输出标准 JSON 行 {"text": "...", ...}；若命中含 text 键的 JSON，以它为最终结果（空串即静音段，绝不跌落到日志行）。
	for _, line := range strings.Split(raw, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "{") && strings.Contains(trimmed, `"text"`) {
			var obj map[string]any
			if json.Unmarshal([]byte(trimmed), &obj) == nil {
				if val, exists := obj["text"]; exists {
					if str, ok := val.(string); ok {
						return strings.TrimSpace(str)
					}
				}
			}
		}
	}
	lines := strings.Split(strings.TrimSpace(raw), "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		t := strings.TrimSpace(lines[i])
		if t == "" || isSherpaDiagnosticLine(t) {
			continue
		}
		return t
	}
	return ""
}

func isSherpaDiagnosticLine(line string) bool {
	lower := strings.ToLower(line)
	for _, prefix := range []string{
		"----", "elapsed", "rtf", "real time factor", "wave duration",
		"num threads", "number of threads", "decoding", "started", "done!",
		"sherpa-onnx", "[info]", "[warn]", "[error]", "offline",
	} {
		if strings.HasPrefix(lower, prefix) {
			return true
		}
	}
	for _, sub := range []string{".wav", ".onnx", "tokens.txt", "offline-recognizer"} {
		if strings.Contains(lower, sub) {
			return true
		}
	}
	return false
}

func FormatSRT(segments []TranscriptSegment) string {
	var b strings.Builder
	for i, s := range segments {
		b.WriteString(fmt.Sprintf("%d\n%s --> %s\n%s\n\n", i+1, formatSRTTimestamp(s.StartSec), formatSRTTimestamp(s.EndSec), strings.TrimSpace(s.Text)))
	}
	return b.String()
}

func FormatVTT(segments []TranscriptSegment) string {
	var b strings.Builder
	b.WriteString("WEBVTT\n\n")
	for _, s := range segments {
		b.WriteString(fmt.Sprintf("%s --> %s\n%s\n\n", formatVTTTimestamp(s.StartSec), formatVTTTimestamp(s.EndSec), strings.TrimSpace(s.Text)))
	}
	return b.String()
}

var (
	srtTimeRe = regexp.MustCompile(`(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})`)
	vttTimeRe = regexp.MustCompile(`(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2})[,.](\d{3})`)
)

func ParseSRT(raw string) []TranscriptSegment {
	clean := strings.TrimPrefix(raw, "\uFEFF")
	clean = strings.ReplaceAll(clean, "\r\n", "\n")
	blocks := regexp.MustCompile(`\n{2,}`).Split(strings.TrimSpace(clean), -1)
	segs := make([]TranscriptSegment, 0, len(blocks))
	for _, blk := range blocks {
		lines := strings.Split(strings.TrimSpace(blk), "\n")
		for idx, l := range lines {
			var start, end float64
			matched := false
			if m := srtTimeRe.FindStringSubmatch(l); len(m) == 9 {
				start = hmsToSec(m[1], m[2], m[3], m[4])
				end = hmsToSec(m[5], m[6], m[7], m[8])
				matched = true
			} else if m := vttTimeRe.FindStringSubmatch(l); len(m) == 7 {
				start = hmsToSec("0", m[1], m[2], m[3])
				end = hmsToSec("0", m[4], m[5], m[6])
				matched = true
			}
			if matched {
				text := strings.TrimSpace(strings.Join(lines[idx+1:], "\n"))
				if text != "" {
					segs = append(segs, TranscriptSegment{Index: len(segs) + 1, StartSec: start, EndSec: end, Text: text})
				}
				break
			}
		}
	}
	return segs
}

func hmsToSec(h, m, s, ms string) float64 {
	hh, _ := strconv.Atoi(h)
	mm, _ := strconv.Atoi(m)
	ss, _ := strconv.Atoi(s)
	milli, _ := strconv.Atoi(ms)
	return float64(hh*3600+mm*60+ss) + float64(milli)/1000.0
}

func formatSRTTimestamp(sec float64) string {
	if sec < 0 {
		sec = 0
	}
	totalMs := int(math.Round(sec * 1000))
	h := totalMs / 3600000
	m := (totalMs % 3600000) / 60000
	s := (totalMs % 60000) / 1000
	ms := totalMs % 1000
	return fmt.Sprintf("%02d:%02d:%02d,%03d", h, m, s, ms)
}

func formatVTTTimestamp(sec float64) string {
	return strings.ReplaceAll(formatSRTTimestamp(sec), ",", ".")
}

func formatClockShort(sec float64) string {
	t := int(math.Max(0, sec))
	return fmt.Sprintf("%02d:%02d", t/60, t%60)
}

func joinSegmentText(segs []TranscriptSegment) string {
	parts := make([]string, 0, len(segs))
	for _, s := range segs {
		if t := strings.TrimSpace(s.Text); t != "" {
			parts = append(parts, t)
		}
	}
	return strings.Join(parts, "\n")
}
