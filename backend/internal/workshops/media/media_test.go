package media

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/xdd666t/boundless/backend/internal/core/jobs"
)

func TestFFprobeProgressGPUAndSRTRoundtrip(t *testing.T) {
	sampleJSON := `{
		"format": {"format_name": "mov,mp4", "duration": "125.4", "bit_rate": "2400000"},
		"streams": [
			{"index": 0, "codec_type": "video", "codec_name": "h264", "width": 1920, "height": 1080, "avg_frame_rate": "60000/1001"},
			{"index": 1, "codec_type": "audio", "codec_name": "aac", "sample_rate": "48000", "channels": 2, "tags": {"language": "zh"}},
			{"index": 2, "codec_type": "subtitle", "codec_name": "mov_text", "tags": {"language": "en", "title": "English"}}
		]
	}`
	res := parseFFprobeJSON("/tmp/demo.mp4", 35000000, sampleJSON)
	if res.Width != 1920 || res.Height != 1080 || res.FPS < 59.9 || len(res.AudioTracks) != 1 || len(res.SubtitleTracks) != 1 {
		t.Fatalf("unexpected ffprobe parse result: %+v", res)
	}

	// GPU 硬编选择 & 目标体积码率反推
	if enc := pickVideoEncoder("mp4_h264", "auto", []string{"h264_nvenc"}); enc != "h264_nvenc" {
		t.Fatalf("expected h264_nvenc, got %s", enc)
	}
	ext, args := resolveTranscodeArgsPro("mp4_h264", TranscodeRequest{
		TargetSizeMB: 10,
		ScaleHeight:  720,
		Loudnorm:     true,
		Encoder:      "cpu",
	}, 23, 60, nil)
	joined := strings.Join(args, " ")
	if ext != ".mp4" || !strings.Contains(joined, "-b:v") || !strings.Contains(joined, "scale=-2:720") || !strings.Contains(joined, "loudnorm") || !strings.Contains(joined, "-pix_fmt yuv420p") {
		t.Fatalf("unexpected transcode args: ext=%s args=%s", ext, joined)
	}

	// 真实进度解析器
	sp := ""
	ParseFFmpegProgressLine("speed=3.5x", 100, &sp)
	pct, detail, hit := ParseFFmpegProgressLine("out_time_us=42000000", 100, &sp)
	if !hit || pct != 42 || !strings.Contains(detail, "3.5x") {
		t.Fatalf("unexpected progress parse: pct=%d detail=%q hit=%v", pct, detail, hit)
	}

	// SRT / VTT / 文件导出往返
	segs := []TranscriptSegment{
		{Index: 1, StartSec: 1.25, EndSec: 4.5, Text: "你好，这是 Mote 离线转写测试。"},
		{Index: 2, StartSec: 5.0, EndSec: 9.75, Text: "支持时间轴精准校对与字幕烧录。"},
	}
	srt := FormatSRT(segs)
	parsed := ParseSRT(srt)
	if len(parsed) != 2 || parsed[0].Text != segs[0].Text || parsed[1].EndSec != 9.75 {
		t.Fatalf("SRT roundtrip mismatch: %+v", parsed)
	}
	outVTT := filepath.Join(t.TempDir(), "sub.vtt")
	if _, err := ExportTranscript(outVTT, "vtt", segs); err != nil {
		t.Fatalf("ExportTranscript vtt failed: %v", err)
	}
}

func TestFFprobeAttachedPicAndFallbacks(t *testing.T) {
	// 带专辑封面(attached_pic=1)的 MP3 绝不能被误判为视频
	mp3WithCover := `warning: some header note
	{
		"format": {"format_name": "mp3", "duration": "", "bit_rate": "320000"},
		"streams": [
			{"index": 0, "codec_type": "audio", "codec_name": "mp3", "sample_rate": "44100", "channels": 2, "duration": "215.5"},
			{"index": 1, "codec_type": "video", "codec_name": "mjpeg", "width": 600, "height": 600, "disposition": {"attached_pic": 1}}
		]
	}`
	res := parseFFprobeJSON("/tmp/song.mp3", 8600000, mp3WithCover)
	if res.VideoCodec != "" || res.Width != 0 {
		t.Fatalf("attached_pic should not be treated as video stream: %+v", res)
	}
	if res.AudioCodec != "mp3" || res.DurationSec < 215.4 {
		t.Fatalf("expected mp3 audio and stream duration fallback: %+v", res)
	}

	// avg_frame_rate 为 0/0 时回退 r_frame_rate
	vfrJSON := `{
		"format": {"format_name": "matroska,webm", "duration": "10.0"},
		"streams": [
			{"index": 0, "codec_type": "video", "codec_name": "vp9", "width": 1280, "height": 720, "avg_frame_rate": "0/0", "r_frame_rate": "30/1"}
		]
	}`
	vfrRes := parseFFprobeJSON("/tmp/vfr.webm", 1024, vfrJSON)
	if vfrRes.FPS != 30 {
		t.Fatalf("expected r_frame_rate fallback 30, got %v", vfrRes.FPS)
	}
}

func TestTranscodeSpeedChainRotateOrderAndAudioPreset(t *testing.T) {
	// 4.0x 变速自动串联双 atempo=2.0；先旋转再缩放；按变速后时长反推目标码率
	_, args4x := resolveTranscodeArgsPro("mp4_h264", TranscodeRequest{
		Encoder:      "cpu",
		Rotate:       90,
		ScaleHeight:  720,
		Speed:        4.0,
		TargetSizeMB: 10,
	}, 23, 80, nil)
	j4 := strings.Join(args4x, " ")
	if !strings.Contains(j4, "transpose=1,scale=-2:720,setpts=0.2500*PTS") {
		t.Fatalf("expected rotate->scale->setpts order, got %s", j4)
	}
	if !strings.Contains(j4, "atempo=2.0,atempo=2.0000") {
		t.Fatalf("expected chained atempo for 4.0x speed, got %s", j4)
	}

	// 0.25x 变速串联双 atempo=0.5
	_, argsSlow := resolveTranscodeArgsPro("mp4_h264", TranscodeRequest{
		Encoder: "cpu",
		Speed:   0.25,
	}, 23, 20, nil)
	jSlow := strings.Join(argsSlow, " ")
	if !strings.Contains(jSlow, "setpts=4.0000*PTS") || !strings.Contains(jSlow, "atempo=0.5,atempo=0.5000") {
		t.Fatalf("expected 0.25x video+audio speed filters, got %s", jSlow)
	}

	// 纯音频预设即便误传 MuteAudio=true 也必须保留音频流和滤镜
	ext, mp3Args := resolveTranscodeArgsPro("mp3", TranscodeRequest{
		AudioBitrate: 320,
		MuteAudio:    true,
		Loudnorm:     true,
		Speed:        1.5,
	}, 23, 30, nil)
	jMp3 := strings.Join(mp3Args, " ")
	if ext != ".mp3" || strings.Contains(jMp3, "-an") || !strings.Contains(jMp3, "-b:a 320k") || !strings.Contains(jMp3, "loudnorm") || !strings.Contains(jMp3, "atempo=1.5000") {
		t.Fatalf("audio preset should ignore MuteAudio and keep audio filters: %s", jMp3)
	}
}

func TestBuildReencodeConcatArgs(t *testing.T) {
	// 异构分辨率 + 片段2无音轨 -> filter_complex 统一画幅并补 anullsrc 静音轨
	args := buildReencodeConcatArgs(
		[]string{"a.mp4", "b.mov"},
		[]MediaProbeResult{
			{VideoCodec: "h264", AudioCodec: "aac", Width: 1920, Height: 1080, DurationSec: 5},
			{VideoCodec: "hevc", AudioCodec: "", Width: 720, Height: 1280, DurationSec: 3},
		},
		"merged.mp4",
		"cpu",
		nil,
	)
	joined := strings.Join(args, " ")
	if !strings.Contains(joined, "-filter_complex") || !strings.Contains(joined, "scale=1920:1080") || !strings.Contains(joined, "anullsrc") || !strings.Contains(joined, "concat=n=2:v=1:a=1[outv][outa]") {
		t.Fatalf("unexpected heterogeneous concat filter_complex: %s", joined)
	}

	// 纯音频拼接
	audioArgs := buildReencodeConcatArgs(
		[]string{"a.mp3", "b.wav"},
		[]MediaProbeResult{
			{AudioCodec: "mp3", DurationSec: 4},
			{AudioCodec: "pcm_s16le", DurationSec: 6},
		},
		"merged.m4a",
		"cpu",
		nil,
	)
	audioJoined := strings.Join(audioArgs, " ")
	if !strings.Contains(audioJoined, "concat=n=2:v=0:a=1[outa]") || !strings.Contains(audioJoined, "-c:a aac") {
		t.Fatalf("unexpected audio-only concat args: %s", audioJoined)
	}
}

func TestYTDLPProbeLargeJSONAndDownloadArgs(t *testing.T) {
	// 超过 300KB 的大型 info.json（模拟 YouTube 多格式元数据，验证临时文件读盘无截断）
	tmpDir := t.TempDir()
	pad := strings.Repeat("x", 320*1024)
	largeJSON := fmt.Sprintf(`{
		"_type": "video",
		"title": "大型元数据测试 100%% 完整",
		"uploader": "MoteLab",
		"duration": 612,
		"thumbnail": "https://example.com/thumb.jpg",
		"description": "%s",
		"formats": [
			{"format_id": "137", "ext": "mp4", "height": 1080, "fps": 60, "vcodec": "avc1", "acodec": "none", "tbr": 4200},
			{"format_id": "140", "ext": "m4a", "vcodec": "none", "acodec": "mp4a", "tbr": 128}
		],
		"subtitles": {"zh-Hans": [], "en": []}
	}`, pad)
	if err := os.WriteFile(filepath.Join(tmpDir, "probe.info.json"), []byte(largeJSON), 0o600); err != nil {
		t.Fatal(err)
	}
	raw, err := readProbeInfoJSON(tmpDir)
	if err != nil {
		t.Fatalf("readProbeInfoJSON failed: %v", err)
	}
	parsed, err := parseYTDLPProbeJSON("https://example.com/watch?v=1", raw)
	if err != nil || len(parsed.Formats) != 2 || len(parsed.Subtitles) != 2 || parsed.Formats[0].FormatID != "137" {
		t.Fatalf("unexpected yt-dlp probe parse: err=%v res=%+v", err, parsed)
	}

	// 自定义纯音频流不强拼 +bestaudio 或 --merge-output-format mp4
	boolFalse := false
	boolTrue := true
	audioOnlyArgs := buildYTDLPDownloadArgs(YTDLPDownloadRequest{
		Mode:           "custom_format",
		FormatID:       "140",
		FormatHasVideo: &boolFalse,
		FormatHasAudio: &boolTrue,
		EmbedThumbnail: true,
	}, "https://example.com/v", tmpDir, "/bin/ffmpeg", true)
	aj := strings.Join(audioOnlyArgs, " ")
	if strings.Contains(aj, "+bestaudio") || strings.Contains(aj, "--merge-output-format") || !strings.Contains(aj, "-f 140") || !strings.Contains(aj, "-- https://example.com/v") {
		t.Fatalf("audio-only custom format should not force merge: %s", aj)
	}

	// 自定义纯视频流自动 +bestaudio 合流
	videoOnlyArgs := buildYTDLPDownloadArgs(YTDLPDownloadRequest{
		Mode:           "custom_format",
		FormatID:       "137",
		FormatHasVideo: &boolTrue,
		FormatHasAudio: &boolFalse,
	}, "https://example.com/v", tmpDir, "/bin/ffmpeg", true)
	vj := strings.Join(videoOnlyArgs, " ")
	if !strings.Contains(vj, "-f 137+bestaudio/137") || !strings.Contains(vj, "--merge-output-format mp4") {
		t.Fatalf("video-only custom format should merge audio: %s", vj)
	}

	// 进度正则只匹配 [download] 行，忽略标题里的百分比
	if ytdlpPctRe.MatchString("[info] Downloading video: 100% Real Tutorial") {
		t.Fatalf("progress regex should not match non-download lines")
	}
	if m := ytdlpPctRe.FindStringSubmatch("[download]  67.4% of 120.5MiB at 8.2MiB/s"); len(m) < 2 || m[1] != "67.4" {
		t.Fatalf("progress regex failed to match download line: %v", m)
	}
}

func TestSherpaSilenceParsingModelCheckAndVTT(t *testing.T) {
	// 静音段输出 {"text": ""} 加上性能日志 -> 必须返回空字符串，绝不把 RTF/Wave duration 塞进 SRT
	silentOut := `
----
/tmp/seg_0001.wav
{"text": "", "timestamps": [], "tokens": []}
Elapsed seconds: 0.42 s
Wave duration: 25.00 s
RTF = 0.017
`
	if got := extractSherpaRecognizedText(silentOut); got != "" {
		t.Fatalf("silent JSON must return empty string, got %q", got)
	}

	// 正常识别 JSON
	normalOut := "Elapsed seconds: 0.5 s\n{\"text\": \"测试语音转写\"}\nRTF = 0.02"
	if got := extractSherpaRecognizedText(normalOut); got != "测试语音转写" {
		t.Fatalf("expected recognized text, got %q", got)
	}

	// 模型目录校验：缺 tokens.txt 必须报错；支持 model.onnx 回退
	modelDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(modelDir, "model.onnx"), []byte("dummy"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, _, err := resolveSenseVoiceModelFiles(modelDir); err == nil {
		t.Fatalf("expected error when tokens.txt is missing")
	}
	if err := os.WriteFile(filepath.Join(modelDir, "tokens.txt"), []byte("a 0\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	mf, tf, err := resolveSenseVoiceModelFiles(modelDir)
	if err != nil || !strings.HasSuffix(mf, "model.onnx") || !strings.HasSuffix(tf, "tokens.txt") {
		t.Fatalf("resolveSenseVoiceModelFiles failed: %v (%s, %s)", err, mf, tf)
	}

	// WAV 真实字节时长计算（16kHz * 2B = 32000 B/s + 44B 头）
	wavFile := filepath.Join(t.TempDir(), "seg.wav")
	if err := os.WriteFile(wavFile, make([]byte, 44+32000*3+16000), 0o600); err != nil {
		t.Fatal(err)
	}
	if dur := pcm16kMonoWavDurationSec(wavFile, 25); dur != 3.5 {
		t.Fatalf("expected 3.5s wav duration, got %v", dur)
	}

	// 带 UTF-8 BOM 与 VTT MM:SS.mmm 两段时间戳解析
	vtt := "\uFEFFWEBVTT\n\n00:01.250 --> 00:04.500\n第一行字幕\n\n\n00:05.000 --> 00:08.100\n第二行字幕\n"
	segs := ParseSRT(vtt)
	if len(segs) != 2 || segs[0].StartSec != 1.25 || segs[1].EndSec != 8.1 || segs[1].Text != "第二行字幕" {
		t.Fatalf("ParseSRT failed on BOM+VTT: %+v", segs)
	}
}

func TestSubmitValidationsAndSamePathGuard(t *testing.T) {
	tmp := t.TempDir()
	src := filepath.Join(tmp, "demo.mp4")
	sub := filepath.Join(tmp, "demo.srt")
	_ = os.WriteFile(src, []byte("fake"), 0o600)
	_ = os.WriteFile(sub, []byte("1\n00:00:00,000 --> 00:00:01,000\nhi\n"), 0o600)

	jm := jobs.NewManager(nil, 1, nil)
	rt := NewRuntime(
		func(id string) (string, bool) {
			if id == "ffmpeg" || id == "yt-dlp" {
				return filepath.Join(tmp, id), true
			}
			return "", false
		},
		nil,
		jm,
		nil,
		tmp,
	)

	// 拦截覆盖源文件
	if _, err := rt.SubmitTrimLossless(TrimRequest{InputPath: src, OutputPath: src, StartSec: 0, EndSec: 5}); err == nil {
		t.Fatalf("expected same-path guard error for trim")
	}
	if _, err := rt.SubmitMakeGIF(GIFRequest{InputPath: src, OutputPath: src, StartSec: 0, EndSec: 3}); err == nil {
		t.Fatalf("expected same-path guard error for gif")
	}
	if _, err := rt.SubmitMakeGIF(GIFRequest{InputPath: src, StartSec: 5, EndSec: 2}); err == nil {
		t.Fatalf("expected invalid range error for gif")
	}
	if _, err := rt.SubmitConcatVideos(ConcatRequest{InputPaths: []string{src, src}, OutputPath: src}); err == nil {
		t.Fatalf("expected same-path guard error for concat")
	}
	if _, err := rt.SubmitBurnSubtitle(BurnSubtitleRequest{VideoPath: src}); err == nil {
		t.Fatalf("expected missing subtitle error")
	}
	if _, err := rt.SubmitBurnSubtitle(BurnSubtitleRequest{VideoPath: src, SubtitlePath: sub, OutputPath: src}); err == nil {
		t.Fatalf("expected same-path guard error for burnSubtitle")
	}

	// 无 FFmpeg 时 yt-dlp 提取 MP3 提前给出友好报错
	rtNoFFmpeg := NewRuntime(
		func(id string) (string, bool) {
			if id == "yt-dlp" {
				return filepath.Join(tmp, "yt-dlp"), true
			}
			return "", false
		},
		nil,
		jm,
		nil,
		tmp,
	)
	if _, err := rtNoFFmpeg.SubmitYTDLPDownload(YTDLPDownloadRequest{URL: "https://example.com/v", Mode: "audio_mp3"}); err == nil {
		t.Fatalf("expected ffmpeg required error for audio_mp3 download")
	}
}

func TestDeduplicateMediaPathAndOver999Fallback(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"clip.mp4", "clip.gif", "clip.srt", "clip.transcript.json"} {
		target := filepath.Join(dir, name)
		if err := os.WriteFile(target, []byte("original"), 0o600); err != nil {
			t.Fatal(err)
		}
		got := deduplicateMediaPath(target)
		if got == target {
			t.Fatalf("expected deduplicated path for %s, got same path", target)
		}
		if !strings.Contains(filepath.Base(got), "_1") {
			t.Fatalf("expected _1 suffix for %s, got %s", name, got)
		}
		raw, _ := os.ReadFile(target)
		if string(raw) != "original" {
			t.Fatalf("original file %s should remain untouched", target)
		}
	}

	// 制造 1000 个重名文件（base + _1.._999），验证超限后追加纳秒短码且绝不退回原路径
	base := filepath.Join(dir, "crowd.mp4")
	_ = os.WriteFile(base, []byte("0"), 0o600)
	for i := 1; i <= 999; i++ {
		p := filepath.Join(dir, fmt.Sprintf("crowd_%d.mp4", i))
		if err := os.WriteFile(p, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	fallback := deduplicateMediaPath(base)
	if fallback == base {
		t.Fatalf("expected timestamp fallback after 999 collisions, got %s", fallback)
	}
	if _, err := os.Stat(fallback); !os.IsNotExist(err) {
		t.Fatalf("expected fallback path %s not to exist yet", fallback)
	}
}

func TestYTDLPParameterWhitelists(t *testing.T) {
	validCases := [][3]string{
		{"", "", ""},
		{"http://127.0.0.1:7890", "137", "1,3-5"},
		{"https://proxy.example.com:8443", "bestvideo+bestaudio", "1:10:2"},
		{"socks5://127.0.0.1:1080", "251_dash-0.mp4", "1, 2, 4-6"},
		{"socks5h://user:pass@127.0.0.1:1080", "hls-1080p", ""},
	}
	for _, tc := range validCases {
		if err := validateYTDLPOptions(tc[0], tc[1], tc[2]); err != nil {
			t.Fatalf("expected valid options %v, got error: %v", tc, err)
		}
	}

	badProxies := []string{"-x", "file:///etc/passwd", "http://127.0.0.1:7890 bad", "ftp://127.0.0.1:21", "http://"}
	for _, p := range badProxies {
		if err := validateYTDLPProxyURL(p); err == nil {
			t.Fatalf("expected invalid proxy %q to be rejected", p)
		}
	}
	badFormats := []string{"-bad", "137;rm -rf", "137 best", strings.Repeat("a", 49)}
	for _, f := range badFormats {
		if err := validateYTDLPFormatID(f); err == nil {
			t.Fatalf("expected invalid formatId %q to be rejected", f)
		}
	}
	badItems := []string{"-1", "1;2", "abc", strings.Repeat("1,", 65)}
	for _, it := range badItems {
		if err := validateYTDLPPlaylistItems(it); err == nil {
			t.Fatalf("expected invalid playlistItems %q to be rejected", it)
		}
	}

	tmp := t.TempDir()
	jm := jobs.NewManager(nil, 1, nil)
	rt := NewRuntime(func(id string) (string, bool) {
		if id == "yt-dlp" {
			return filepath.Join(tmp, "yt-dlp"), true
		}
		return "", false
	}, nil, jm, nil, tmp)
	if _, err := rt.SubmitYTDLPDownload(YTDLPDownloadRequest{
		URL:      "https://example.com/v",
		ProxyURL: "--exec",
	}); err == nil {
		t.Fatal("expected SubmitYTDLPDownload to reject malicious proxyUrl")
	}

	// 未安装 yt-dlp 时，非法参数必须优先于“尚未安装”检查被拦截
	rtMissing := NewRuntime(nil, nil, jm, nil, tmp)
	probeBad := []YTDLPProbeRequest{
		{URL: "https://example.com/video", ProxyURL: "file:///etc/passwd"},
		{URL: "https://example.com/video", ProxyURL: "--exec=calc"},
		{URL: "javascript:alert(1)"},
	}
	for _, tc := range probeBad {
		_, err := rtMissing.ProbeYTDLP(context.Background(), tc)
		if err == nil || strings.Contains(err.Error(), "尚未安装") {
			t.Fatalf("ProbeYTDLP(%+v) should fail validation before engine lookup, got: %v", tc, err)
		}
	}

	downloadBad := []YTDLPDownloadRequest{
		{URL: "https://example.com/video", FormatID: "--exec"},
		{URL: "https://example.com/video", PlaylistItems: "--version"},
		{URL: "https://example.com/video", ProxyURL: "file:///etc/passwd"},
		{URL: "javascript:alert(1)"},
		{URL: "https://example.com/a b"},
	}
	for _, tc := range downloadBad {
		_, err := rtMissing.SubmitYTDLPDownload(tc)
		if err == nil || strings.Contains(err.Error(), "尚未安装") {
			t.Fatalf("SubmitYTDLPDownload(%+v) should fail validation before engine lookup, got: %v", tc, err)
		}
	}

	// 参数完全合法且未安装 yt-dlp 时，才返回“尚未安装 yt-dlp 引擎”
	if _, err := rtMissing.ProbeYTDLP(context.Background(), YTDLPProbeRequest{URL: "https://example.com/video"}); err == nil || !strings.Contains(err.Error(), "尚未安装 yt-dlp") {
		t.Fatalf("expected missing yt-dlp error for valid probe URL, got: %v", err)
	}
	if _, err := rtMissing.SubmitYTDLPDownload(YTDLPDownloadRequest{URL: "https://example.com/video"}); err == nil || !strings.Contains(err.Error(), "尚未安装 yt-dlp") {
		t.Fatalf("expected missing yt-dlp error for valid download URL, got: %v", err)
	}
}

func TestFFmpegTempCommitAndBatchErrorSummary(t *testing.T) {
	dir := t.TempDir()
	desired := filepath.Join(dir, "clip.mp4")
	if err := os.WriteFile(desired, []byte("old-clip"), 0o600); err != nil {
		t.Fatal(err)
	}

	tmp1 := prepareFFmpegTempPath(desired)
	tmp2 := prepareFFmpegTempPath(desired)
	if tmp1 == tmp2 || filepath.Ext(tmp1) != ".mp4" || !strings.Contains(filepath.Base(tmp1), ".part.mp4") {
		t.Fatalf("unexpected ffmpeg temp paths: tmp1=%s tmp2=%s", tmp1, tmp2)
	}
	if err := os.WriteFile(tmp1, []byte("new-clip"), 0o600); err != nil {
		t.Fatal(err)
	}
	finalPath, err := commitFFmpegTempFile(tmp1, desired)
	if err != nil {
		t.Fatalf("commitFFmpegTempFile failed: %v", err)
	}
	if finalPath == desired {
		t.Fatalf("expected deduplicated destination, got %s", finalPath)
	}
	oldData, _ := os.ReadFile(desired)
	if string(oldData) != "old-clip" {
		t.Fatalf("existing file was overwritten: %q", oldData)
	}
	if _, statErr := os.Stat(tmp1); !os.IsNotExist(statErr) {
		t.Fatalf("expected temp file removed after commit, err=%v", statErr)
	}

	batchErr := formatBatchTranscodeError(2, 5, "bad.mp4", fmt.Errorf("exit status 1"), "codec error")
	if !strings.Contains(batchErr.Error(), "已完成 2/5 个") || !strings.Contains(batchErr.Error(), "bad.mp4") {
		t.Fatalf("unexpected batch error message: %v", batchErr)
	}
}

func TestRound5SherpaPairDedupWavDurationAndFFmpegRuneTrim(t *testing.T) {
	dir := t.TempDir()

	// 1. ExportTranscript 默认防覆写既有字幕
	existingSRT := filepath.Join(dir, "demo_edited.srt")
	_ = os.WriteFile(existingSRT, []byte("original-srt"), 0o600)
	exported, err := ExportTranscript(existingSRT, "srt", []TranscriptSegment{
		{Index: 1, StartSec: 0, EndSec: 1.5, Text: "新字幕"},
	})
	if err != nil || exported == existingSRT {
		t.Fatalf("expected deduplicated ExportTranscript path, got %q err=%v", exported, err)
	}
	origBytes, _ := os.ReadFile(existingSRT)
	if string(origBytes) != "original-srt" {
		t.Fatalf("existing SRT was overwritten: %q", origBytes)
	}

	// 2. deduplicateTranscriptPair 确保 .srt 与 .transcript.json 成对同步递增
	base := filepath.Join(dir, "talk")
	_ = os.WriteFile(base+".srt", []byte("1"), 0o600)
	_ = os.WriteFile(base+"_1.transcript.json", []byte("{}"), 0o600)
	srtOut, jsonOut := deduplicateTranscriptPair(base)
	if !strings.HasSuffix(srtOut, "talk_2.srt") || !strings.HasSuffix(jsonOut, "talk_2.transcript.json") {
		t.Fatalf("expected paired _2 names, got srt=%s json=%s", srtOut, jsonOut)
	}

	// 3. 标准 44.1kHz 立体声 16-bit WAV 头解析（byteRate=176400, 2.0s）
	var wav bytes.Buffer
	dataLen := uint32(176400 * 2)
	wav.WriteString("RIFF")
	_ = binary.Write(&wav, binary.LittleEndian, uint32(36+dataLen))
	wav.WriteString("WAVE")
	wav.WriteString("fmt ")
	_ = binary.Write(&wav, binary.LittleEndian, uint32(16)) // PCM fmt chunk size
	_ = binary.Write(&wav, binary.LittleEndian, uint16(1))  // PCM format
	_ = binary.Write(&wav, binary.LittleEndian, uint16(2))  // stereo
	_ = binary.Write(&wav, binary.LittleEndian, uint32(44100))
	_ = binary.Write(&wav, binary.LittleEndian, uint32(176400))
	_ = binary.Write(&wav, binary.LittleEndian, uint16(4))
	_ = binary.Write(&wav, binary.LittleEndian, uint16(16))
	wav.WriteString("data")
	_ = binary.Write(&wav, binary.LittleEndian, dataLen)
	wav.Write(make([]byte, dataLen))
	stereoWav := filepath.Join(dir, "stereo44k.wav")
	if err = os.WriteFile(stereoWav, wav.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	if dur := pcm16kMonoWavDurationSec(stereoWav, 25); dur != 2.0 {
		t.Fatalf("expected 2.0s for 44.1kHz stereo WAV, got %v", dur)
	}

	// 3b. 0xFFFFFFFF 流式占位 data 块长度必须钳制到物理剩余字节，绝不算成 37 小时
	var streamWav bytes.Buffer
	streamWav.WriteString("RIFF")
	_ = binary.Write(&streamWav, binary.LittleEndian, uint32(0xFFFFFFFF))
	streamWav.WriteString("WAVE")
	streamWav.WriteString("fmt ")
	_ = binary.Write(&streamWav, binary.LittleEndian, uint32(16))
	_ = binary.Write(&streamWav, binary.LittleEndian, uint16(1))
	_ = binary.Write(&streamWav, binary.LittleEndian, uint16(2))
	_ = binary.Write(&streamWav, binary.LittleEndian, uint32(44100))
	_ = binary.Write(&streamWav, binary.LittleEndian, uint32(176400))
	_ = binary.Write(&streamWav, binary.LittleEndian, uint16(4))
	_ = binary.Write(&streamWav, binary.LittleEndian, uint16(16))
	streamWav.WriteString("data")
	_ = binary.Write(&streamWav, binary.LittleEndian, uint32(0xFFFFFFFF))
	streamWav.Write(make([]byte, 176400)) // 实际仅 1.0s
	streamPath := filepath.Join(dir, "streaming_placeholder.wav")
	if err = os.WriteFile(streamPath, streamWav.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	if dur := pcm16kMonoWavDurationSec(streamPath, 25); dur != 1.0 {
		t.Fatalf("expected clamped 1.0s for 0xFFFFFFFF data WAV, got %v", dur)
	}

	// 4. prepareFFmpegTempPath 按 Rune 安全截断中文/Emoji，保证有效 UTF-8
	longName := filepath.Join(dir, strings.Repeat("中文🎬测试", 15)+".mp4")
	tmpPath := prepareFFmpegTempPath(longName)
	if !utf8.ValidString(tmpPath) {
		t.Fatalf("temp path contains invalid UTF-8: %q", tmpPath)
	}
	tmpBase := strings.TrimPrefix(filepath.Base(tmpPath), ".")
	stem := strings.SplitN(tmpBase, ".", 2)[0]
	if len([]rune(stem)) > 32 {
		t.Fatalf("expected truncated stem <= 32 runes, got %d (%q)", len([]rune(stem)), stem)
	}
}
