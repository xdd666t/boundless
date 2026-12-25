package media

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/xdd666t/boundless/backend/internal/core/jobs"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

// SubmitMakeGIF 使用 FFmpeg 两遍最优调色板算法生成高画质低噪点 GIF（带真实进度与临时文件原子落盘）。
func (r *Runtime) SubmitMakeGIF(req GIFRequest) (jobs.JobRecord, error) {
	ffBin, ok := r.lookup("ffmpeg")
	if !ok {
		return jobs.JobRecord{}, fmt.Errorf("尚未安装 FFmpeg 引擎，请前往引擎中心一键拉取")
	}
	inPath := filepath.Clean(strings.TrimSpace(req.InputPath))
	if _, err := os.Stat(inPath); err != nil {
		return jobs.JobRecord{}, fmt.Errorf("源视频不存在: %s", inPath)
	}
	if req.StartSec < 0 || (req.EndSec > 0 && req.EndSec <= req.StartSec) {
		return jobs.JobRecord{}, fmt.Errorf("GIF 截取起止时间无效 (start=%.2f, end=%.2f)", req.StartSec, req.EndSec)
	}
	fps := req.FPS
	if fps < 5 || fps > 30 {
		fps = 12
	}
	width := req.Width
	if width < 160 || width > 1280 {
		width = 640
	}
	outPath := strings.TrimSpace(req.OutputPath)
	if outPath == "" {
		outPath = strings.TrimSuffix(inPath, filepath.Ext(inPath)) + ".gif"
	}
	if isSameFilePath(inPath, outPath) {
		return jobs.JobRecord{}, fmt.Errorf("输出路径不能与源文件相同")
	}
	outPath = deduplicateMediaPath(outPath)
	clipDur := 0.0
	if req.EndSec > req.StartSec {
		clipDur = req.EndSec - req.StartSec
	}

	return r.jobManager.Submit("media.gif", "调色板 GIF · "+filepath.Base(inPath), func(ctx context.Context, report jobs.Reporter) (string, error) {
		_ = os.MkdirAll(filepath.Dir(outPath), 0o755)
		outPath = deduplicateMediaPath(outPath)
		tmpOut := prepareFFmpegTempPath(outPath)
		committed := false
		defer func() {
			if !committed {
				_ = os.Remove(tmpOut)
			}
		}()
		probe, _ := r.ProbeMedia(ctx, inPath)
		if probe.FormatName != "" && probe.VideoCodec == "" {
			return "", fmt.Errorf("纯音频文件不包含视频画面，无法导出 GIF")
		}
		totalDur := clipDur
		if totalDur <= 0 && probe.DurationSec > req.StartSec {
			totalDur = probe.DurationSec - req.StartSec
		}

		report(12, "生成最优调色板", fmt.Sprintf("%d fps · %dpx", fps, width))
		filter := fmt.Sprintf("fps=%d,scale=%d:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3", fps, width)
		args := []string{"-n", "-hide_banner", "-progress", "pipe:1", "-nostats"}
		if req.StartSec > 0 {
			args = append(args, "-ss", fmt.Sprintf("%.3f", req.StartSec))
		}
		args = append(args, "-i", inPath)
		if clipDur > 0 {
			args = append(args, "-t", fmt.Sprintf("%.3f", clipDur))
		}
		args = append(args, "-vf", filter, "-loop", "0", tmpOut)
		var lineMu sync.Mutex
		speed := ""
		out, err := process.RunOneShot(ctx, process.StartOptions{
			Name:       "ffmpeg-gif",
			Executable: ffBin,
			Args:       args,
			OnLine: func(line string) {
				lineMu.Lock()
				pct, detail, hit := ParseFFmpegProgressLine(line, totalDur, &speed)
				lineMu.Unlock()
				if hit {
					report(pct, "生成高画质 GIF", detail)
				}
			},
		})
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		if err != nil {
			return "", fmt.Errorf("制作 GIF 失败: %w (%s)", err, tailLine(out))
		}
		finalOut, commitErr := commitFFmpegTempFile(tmpOut, outPath)
		if commitErr != nil {
			return "", commitErr
		}
		committed = true
		return finalOut, nil
	}), nil
}
