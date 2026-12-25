package media

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/jobs"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

type ConcatRequest struct {
	InputPaths []string `json:"inputPaths"`
	OutputPath string   `json:"outputPath"`
	Reencode   bool     `json:"reencode"`
}

type BurnSubtitleRequest struct {
	VideoPath    string `json:"videoPath"`
	SubtitlePath string `json:"subtitlePath"`
	SRTContent   string `json:"srtContent"`
	OutputPath   string `json:"outputPath"`
	HardBurn     bool   `json:"hardBurn"` // true 硬烧录, false 软封装 mov_text
}

// ExtractTimelinePreview 快速提取时间轴缩略图帧（最多 10 帧）与 72 段归一化音频波形振幅。
func (r *Runtime) ExtractTimelinePreview(ctx context.Context, mediaPath string) (TimelinePreviewResult, error) {
	ffBin, ok := r.lookup("ffmpeg")
	if !ok {
		return TimelinePreviewResult{}, fmt.Errorf("尚未安装 FFmpeg 引擎")
	}
	probe, err := r.ProbeMedia(ctx, mediaPath)
	if err != nil {
		return TimelinePreviewResult{}, err
	}
	res := TimelinePreviewResult{
		Path:        probe.Path,
		DurationSec: probe.DurationSec,
		Frames:      []string{},
		Waveform:    []float64{},
	}

	c, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	tmpRoot := r.ensureTempDir()

	if probe.VideoCodec != "" && probe.DurationSec > 0 {
		frameDir, mkErr := os.MkdirTemp(tmpRoot, "mote-frames-*")
		if mkErr == nil {
			defer func() { _ = os.RemoveAll(frameDir) }()
			if probe.DurationSec > 15 {
				// 长视频采用 10 点 fast input-seeking，避免全片解码导致 20s 超时。
				const frameCount = 10
				for i := 0; i < frameCount; i++ {
					if c.Err() != nil {
						break
					}
					seekAt := (probe.DurationSec * (float64(i) + 0.5)) / float64(frameCount)
					outFile := filepath.Join(frameDir, fmt.Sprintf("f_%02d.jpg", i+1))
					_, _ = process.RunOneShot(c, process.StartOptions{
						Name:       "ffmpeg-filmstrip-seek",
						Executable: ffBin,
						Args: []string{
							"-hide_banner", "-loglevel", "error", "-y",
							"-ss", fmt.Sprintf("%.3f", seekAt),
							"-i", probe.Path,
							"-vf", "scale=160:-1",
							"-frames:v", "1", "-q:v", "8",
							outFile,
						},
					})
				}
			} else {
				fpsRate := 10.0 / math.Max(probe.DurationSec, 1.0)
				outPattern := filepath.Join(frameDir, "f_%02d.jpg")
				_, _ = process.RunOneShot(c, process.StartOptions{
					Name:       "ffmpeg-filmstrip",
					Executable: ffBin,
					Args: []string{
						"-hide_banner", "-loglevel", "error", "-y",
						"-i", probe.Path,
						"-vf", fmt.Sprintf("fps=%.5f,scale=160:-1", fpsRate),
						"-frames:v", "10", "-q:v", "8",
						outPattern,
					},
				})
			}
			matches, _ := filepath.Glob(filepath.Join(frameDir, "f_*.jpg"))
			sort.Strings(matches)
			for _, fp := range matches {
				if raw, readErr := os.ReadFile(fp); readErr == nil && len(raw) > 0 {
					res.Frames = append(res.Frames, "data:image/jpeg;base64,"+base64.StdEncoding.EncodeToString(raw))
				}
			}
		}
	}

	if probe.AudioCodec != "" {
		pcmPath := filepath.Join(tmpRoot, fmt.Sprintf("mote-wave-%d.pcm", time.Now().UnixNano()))
		defer func() { _ = os.Remove(pcmPath) }()
		_, pcmErr := process.RunOneShot(c, process.StartOptions{
			Name:       "ffmpeg-waveform",
			Executable: ffBin,
			Args: []string{
				"-hide_banner", "-loglevel", "error", "-y",
				"-i", probe.Path, "-vn", "-ac", "1", "-ar", "4000", "-f", "s16le", pcmPath,
			},
		})
		if pcmErr == nil {
			res.Waveform = computeWaveformBins(pcmPath, 72)
		}
	}
	return res, nil
}

func computeWaveformBins(pcmPath string, bins int) []float64 {
	raw, err := os.ReadFile(pcmPath)
	if err != nil || len(raw) < 4 || bins <= 0 {
		return []float64{}
	}
	totalSamples := len(raw) / 2
	if totalSamples == 0 {
		return []float64{}
	}
	step := max(1, totalSamples/bins)
	peaks := make([]float64, 0, bins)
	var maxPeak float64 = 1
	for i := 0; i < bins; i++ {
		start := i * step
		end := min(totalSamples, start+step)
		if start >= totalSamples {
			break
		}
		var top float64
		for s := start; s < end; s++ {
			v := int16(binary.LittleEndian.Uint16(raw[s*2 : s*2+2]))
			if f := math.Abs(float64(v)); f > top {
				top = f
			}
		}
		if top > maxPeak {
			maxPeak = top
		}
		peaks = append(peaks, top)
	}
	for i := range peaks {
		peaks[i] = math.Round((peaks[i]/maxPeak)*100) / 100
	}
	return peaks
}

// SubmitConcatVideos 将多段视频/音频按序无损拼接或统一重编码合并。
func (r *Runtime) SubmitConcatVideos(req ConcatRequest) (jobs.JobRecord, error) {
	ffBin, ok := r.lookup("ffmpeg")
	if !ok {
		return jobs.JobRecord{}, fmt.Errorf("尚未安装 FFmpeg 引擎")
	}
	if len(req.InputPaths) < 2 {
		return jobs.JobRecord{}, fmt.Errorf("拼接合并至少需要 2 个音视频文件")
	}
	cleaned := make([]string, 0, len(req.InputPaths))
	for _, p := range req.InputPaths {
		cp := filepath.Clean(strings.TrimSpace(p))
		if _, err := os.Stat(cp); err != nil {
			return jobs.JobRecord{}, fmt.Errorf("找不到待拼接文件: %s", cp)
		}
		cleaned = append(cleaned, cp)
	}
	outPath := strings.TrimSpace(req.OutputPath)
	if outPath == "" {
		ext := filepath.Ext(cleaned[0])
		if req.Reencode {
			if isAudioOnlyInput(cleaned[0], MediaProbeResult{}) {
				ext = ".m4a"
			} else {
				ext = ".mp4"
			}
		}
		outPath = filepath.Join(filepath.Dir(cleaned[0]), fmt.Sprintf("merged_%d%s", time.Now().Unix(), ext))
	}
	for _, p := range cleaned {
		if isSameFilePath(p, outPath) {
			return jobs.JobRecord{}, fmt.Errorf("输出路径不能与输入片段相同: %s", outPath)
		}
	}
	outPath = deduplicateMediaPath(outPath)
	hwList := r.detectHWEncoders(ffBin)

	return r.jobManager.Submit("media.concat", fmt.Sprintf("视频拼接 (%d 段)", len(cleaned)), func(ctx context.Context, report jobs.Reporter) (string, error) {
		_ = os.MkdirAll(filepath.Dir(outPath), 0o755)
		outPath = deduplicateMediaPath(outPath)
		tmpOut := prepareFFmpegTempPath(outPath)
		committed := false
		defer func() {
			if !committed {
				_ = os.Remove(tmpOut)
			}
		}()
		tmpRoot := r.ensureTempDir()
		probes := make([]MediaProbeResult, len(cleaned))
		totalDur := 0.0
		for i, p := range cleaned {
			pr, _ := r.ProbeMedia(ctx, p)
			probes[i] = pr
			if pr.DurationSec > 0 {
				totalDur += pr.DurationSec
			}
		}

		runConcat := func(args []string) (string, error) {
			var lineMu sync.Mutex
			speed := ""
			return process.RunOneShot(ctx, process.StartOptions{
				Name:       "ffmpeg-concat",
				Executable: ffBin,
				Args:       args,
				OnLine: func(line string) {
					lineMu.Lock()
					pct, detail, hit := ParseFFmpegProgressLine(line, totalDur, &speed)
					lineMu.Unlock()
					if hit {
						report(pct, "合并分段流中", detail)
					}
				},
			})
		}

		if !req.Reencode {
			listFile := filepath.Join(tmpRoot, fmt.Sprintf("mote-concat-%d.txt", time.Now().UnixNano()))
			var sb strings.Builder
			for _, p := range cleaned {
				escaped := strings.ReplaceAll(filepath.ToSlash(p), "'", "'\\''")
				sb.WriteString(fmt.Sprintf("file '%s'\n", escaped))
			}
			if err := persistence.AtomicWriteFile(listFile, []byte(sb.String()), 0o600); err != nil {
				return "", err
			}
			defer func() { _ = os.Remove(listFile) }()

			report(15, "无损合并分段流", fmt.Sprintf("%d 个片段", len(cleaned)))
			args := []string{"-n", "-hide_banner", "-progress", "pipe:1", "-nostats", "-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", tmpOut}
			out, err := runConcat(args)
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			if err != nil {
				return "", fmt.Errorf("拼接失败（若编码参数不同请勾选「统一重编码合并」）: %w (%s)", err, tailLine(out))
			}
			finalOut, commitErr := commitFFmpegTempFile(tmpOut, outPath)
			if commitErr != nil {
				return "", commitErr
			}
			committed = true
			return finalOut, nil
		}

		report(10, "统一格式重编码合并", fmt.Sprintf("%d 个片段", len(cleaned)))
		args := buildReencodeConcatArgs(cleaned, probes, tmpOut, "auto", hwList)
		out, err := runConcat(args)
		if err != nil && isHardwareEncoderArgs(args) && ctx.Err() == nil {
			_ = os.Remove(tmpOut)
			report(15, "硬编失败，回退 CPU 统一合并", fmt.Sprintf("%d 个片段", len(cleaned)))
			args = buildReencodeConcatArgs(cleaned, probes, tmpOut, "cpu", nil)
			out, err = runConcat(args)
		}
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		if err != nil {
			return "", fmt.Errorf("统一重编码拼接失败: %w (%s)", err, tailLine(out))
		}
		finalOut, commitErr := commitFFmpegTempFile(tmpOut, outPath)
		if commitErr != nil {
			return "", commitErr
		}
		committed = true
		return finalOut, nil
	}), nil
}

func buildReencodeConcatArgs(inputs []string, probes []MediaProbeResult, outPath, encoder string, hwList []string) []string {
	hasAnyVideo := false
	hasAnyAudio := false
	targetW, targetH := 0, 0
	for i, pr := range probes {
		if pr.VideoCodec != "" {
			hasAnyVideo = true
			if targetW == 0 && pr.Width > 0 && pr.Height > 0 {
				targetW = pr.Width &^ 1
				targetH = pr.Height &^ 1
			}
		}
		if pr.AudioCodec != "" || (pr.FormatName == "" && isAudioOnlyInput(inputs[i], pr)) {
			hasAnyAudio = true
		}
	}
	if !hasAnyVideo && len(inputs) > 0 && !isAudioOnlyInput(inputs[0], probes[0]) {
		hasAnyVideo = true
	}
	if hasAnyVideo && (targetW < 2 || targetH < 2) {
		targetW, targetH = 1280, 720
	}

	args := []string{"-n", "-hide_banner", "-progress", "pipe:1", "-nostats"}
	for _, p := range inputs {
		args = append(args, "-i", p)
	}

	var filters []string
	var concatInputs strings.Builder
	if !hasAnyVideo {
		for i := range inputs {
			filters = append(filters, fmt.Sprintf("[%d:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a%d]", i, i))
			concatInputs.WriteString(fmt.Sprintf("[a%d]", i))
		}
		filters = append(filters, fmt.Sprintf("%sconcat=n=%d:v=0:a=1[outa]", concatInputs.String(), len(inputs)))
		args = append(args, "-filter_complex", strings.Join(filters, ";"), "-map", "[outa]")
		args = append(args, audioCodecArgsForExt(filepath.Ext(outPath), 192)...)
		return append(args, outPath)
	}

	for i, pr := range probes {
		probed := pr.FormatName != "" || pr.VideoCodec != "" || pr.AudioCodec != ""
		if pr.VideoCodec != "" || !probed {
			filters = append(filters, fmt.Sprintf(
				"[%d:v]scale=%d:%d:force_original_aspect_ratio=decrease,pad=%d:%d:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v%d]",
				i, targetW, targetH, targetW, targetH, i,
			))
		} else {
			dur := math.Max(pr.DurationSec, 0.5)
			filters = append(filters, fmt.Sprintf("color=c=black:s=%dx%d:r=30:d=%.3f,format=yuv420p[v%d]", targetW, targetH, dur, i))
		}
		concatInputs.WriteString(fmt.Sprintf("[v%d]", i))
		if hasAnyAudio {
			if pr.AudioCodec != "" || !probed {
				filters = append(filters, fmt.Sprintf("[%d:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a%d]", i, i))
			} else {
				dur := math.Max(pr.DurationSec, 0.5)
				filters = append(filters, fmt.Sprintf("anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:%.3f,asetpts=N/SR/TB[a%d]", dur, i))
			}
			concatInputs.WriteString(fmt.Sprintf("[a%d]", i))
		}
	}

	vEnc := pickVideoEncoder("mp4_h264", encoder, hwList)
	if hasAnyAudio {
		filters = append(filters, fmt.Sprintf("%sconcat=n=%d:v=1:a=1[outv][outa]", concatInputs.String(), len(inputs)))
		args = append(args, "-filter_complex", strings.Join(filters, ";"), "-map", "[outv]", "-map", "[outa]")
		args = append(args, "-c:v", vEnc)
		args = append(args, videoQualityArgs(vEnc, 22, 0, "fast")...)
		args = append(args, "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k")
	} else {
		filters = append(filters, fmt.Sprintf("%sconcat=n=%d:v=1:a=0[outv]", concatInputs.String(), len(inputs)))
		args = append(args, "-filter_complex", strings.Join(filters, ";"), "-map", "[outv]")
		args = append(args, "-c:v", vEnc)
		args = append(args, videoQualityArgs(vEnc, 22, 0, "fast")...)
		args = append(args, "-pix_fmt", "yuv420p", "-an")
	}
	if supportsFastStart(outPath) {
		args = append(args, "-movflags", "+faststart")
	}
	return append(args, outPath)
}

// SubmitBurnSubtitle 支持将 SRT/VTT/ASS 字幕硬烧录或软封装进视频。
func (r *Runtime) SubmitBurnSubtitle(req BurnSubtitleRequest) (jobs.JobRecord, error) {
	ffBin, ok := r.lookup("ffmpeg")
	if !ok {
		return jobs.JobRecord{}, fmt.Errorf("尚未安装 FFmpeg 引擎")
	}
	vidPath := filepath.Clean(strings.TrimSpace(req.VideoPath))
	if _, err := os.Stat(vidPath); err != nil {
		return jobs.JobRecord{}, fmt.Errorf("源视频不存在: %s", vidPath)
	}
	rawSubPath := strings.TrimSpace(req.SubtitlePath)
	if rawSubPath == "" && strings.TrimSpace(req.SRTContent) == "" {
		return jobs.JobRecord{}, fmt.Errorf("请先选择字幕文件或提供 SRT 字幕内容")
	}
	if rawSubPath != "" {
		if info, err := os.Stat(filepath.Clean(rawSubPath)); err != nil || info.IsDir() {
			return jobs.JobRecord{}, fmt.Errorf("字幕文件不存在: %s", rawSubPath)
		}
	}
	outPath := strings.TrimSpace(req.OutputPath)
	if outPath == "" {
		ext := ".mp4"
		if !req.HardBurn && strings.EqualFold(filepath.Ext(vidPath), ".mkv") {
			ext = ".mkv"
		}
		outPath = strings.TrimSuffix(vidPath, filepath.Ext(vidPath)) + "_subbed" + ext
	}
	if isSameFilePath(vidPath, outPath) {
		return jobs.JobRecord{}, fmt.Errorf("输出路径不能与源视频相同")
	}
	outPath = deduplicateMediaPath(outPath)
	hwList := r.detectHWEncoders(ffBin)

	return r.jobManager.Submit("media.burnSubtitle", "压制字幕 · "+filepath.Base(vidPath), func(ctx context.Context, report jobs.Reporter) (string, error) {
		_ = os.MkdirAll(filepath.Dir(outPath), 0o755)
		outPath = deduplicateMediaPath(outPath)
		tmpOut := prepareFFmpegTempPath(outPath)
		committed := false
		defer func() {
			if !committed {
				_ = os.Remove(tmpOut)
			}
		}()
		tmpRoot := r.ensureTempDir()
		subPath := ""
		if rawSubPath != "" {
			subPath = filepath.Clean(rawSubPath)
		} else {
			tmpSub := filepath.Join(tmpRoot, fmt.Sprintf("mote-sub-%d.srt", time.Now().UnixNano()))
			if err := persistence.AtomicWriteFile(tmpSub, []byte(req.SRTContent), 0o644); err != nil {
				return "", err
			}
			defer func() { _ = os.Remove(tmpSub) }()
			subPath = tmpSub
		}
		probe, _ := r.ProbeMedia(ctx, vidPath)
		if probe.FormatName != "" && probe.VideoCodec == "" {
			return "", fmt.Errorf("纯音频文件不支持字幕压制")
		}
		report(10, "嵌入字幕轨", filepath.Base(vidPath))

		// 硬烧录时拷贝一份到纯 ASCII 临时文件名并切 WorkDir，彻底规避 Windows 冒号/中文/引号/括号滤镜转义坑。
		workDir := ""
		burnSubName := ""
		if req.HardBurn {
			subExt := strings.ToLower(filepath.Ext(subPath))
			if subExt == "" {
				subExt = ".srt"
			}
			burnSubName = fmt.Sprintf("mote_burn_%d%s", time.Now().UnixNano(), subExt)
			stageSub := filepath.Join(tmpRoot, burnSubName)
			subBytes, readErr := os.ReadFile(subPath)
			if readErr != nil {
				return "", fmt.Errorf("读取字幕文件失败: %w", readErr)
			}
			if writeErr := persistence.AtomicWriteFile(stageSub, subBytes, 0o644); writeErr != nil {
				return "", writeErr
			}
			defer func() { _ = os.Remove(stageSub) }()
			workDir = tmpRoot
		}

		buildSubArgs := func(encoderOverride string) []string {
			if req.HardBurn {
				vEnc := pickVideoEncoder("mp4_h264", encoderOverride, hwList)
				args := []string{
					"-n", "-hide_banner", "-progress", "pipe:1", "-nostats",
					"-i", vidPath, "-vf", "subtitles=" + burnSubName,
					"-c:v", vEnc,
				}
				args = append(args, videoQualityArgs(vEnc, 21, 0, "fast")...)
				args = append(args, "-pix_fmt", "yuv420p")
				if probe.AudioCodec != "" || probe.FormatName == "" {
					args = append(args, "-c:a", "copy")
				} else {
					args = append(args, "-an")
				}
				if supportsFastStart(outPath) {
					args = append(args, "-movflags", "+faststart")
				}
				return append(args, tmpOut)
			}
			subCodec := "mov_text"
			if strings.EqualFold(filepath.Ext(outPath), ".mkv") {
				subCodec = "srt"
			}
			return []string{
				"-n", "-hide_banner", "-progress", "pipe:1", "-nostats",
				"-i", vidPath, "-i", subPath,
				"-map", "0:v?", "-map", "0:a?", "-map", "1:0",
				"-c:v", "copy", "-c:a", "copy", "-c:s", subCodec, tmpOut,
			}
		}

		runSub := func(args []string) (string, error) {
			var lineMu sync.Mutex
			speed := ""
			return process.RunOneShot(ctx, process.StartOptions{
				Name:       "ffmpeg-sub",
				Executable: ffBin,
				Args:       args,
				WorkDir:    workDir,
				OnLine: func(line string) {
					lineMu.Lock()
					pct, detail, hit := ParseFFmpegProgressLine(line, probe.DurationSec, &speed)
					lineMu.Unlock()
					if hit {
						report(pct, "压制字幕中", detail)
					}
				},
			})
		}

		args := buildSubArgs("auto")
		out, err := runSub(args)
		if err != nil && req.HardBurn && isHardwareEncoderArgs(args) && ctx.Err() == nil {
			_ = os.Remove(tmpOut)
			report(15, "硬编失败，回退 CPU 烧录字幕", filepath.Base(vidPath))
			out, err = runSub(buildSubArgs("cpu"))
		}
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		if err != nil {
			return "", fmt.Errorf("字幕压制失败: %w (%s)", err, tailLine(out))
		}
		finalOut, commitErr := commitFFmpegTempFile(tmpOut, outPath)
		if commitErr != nil {
			return "", commitErr
		}
		committed = true
		return finalOut, nil
	}), nil
}
