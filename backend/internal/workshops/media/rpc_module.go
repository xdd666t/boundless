package media

import (
	"context"
	"encoding/json"

	"github.com/xdd666t/boundless/backend/internal/core/contract"
)

// Contract 返回音视频与离线转写工坊的自治契约清单。
func Contract() contract.FeatureContract {
	return contract.FeatureContract{
		ID:               "media",
		RPCPrefixes:      []string{"media."},
		FrontendPkg:      "workshops/media",
		TraceConstPrefix: "Media",
		Trace: &contract.TraceNamespace{
			Prefix: "media",
			Defaults: map[string]string{
				"media.active_tab":           "ffmpeg",
				"media.ffmpeg_mode":          "trim",
				"media.ffmpeg_preset":        "mp4_h264",
				"media.ffmpeg_encoder":       "auto",
				"media.ffmpeg_crf":           "23",
				"media.ffmpeg_audio_bitrate": "192",
				"media.ffmpeg_accurate_trim": "false",
				"media.ffmpeg_scale_height":  "0",
				"media.ffmpeg_fps":           "0",
				"media.ffmpeg_speed":         "1",
				"media.ffmpeg_rotate":        "0",
				"media.ffmpeg_loudnorm":      "false",
				"media.ffmpeg_mute_audio":    "false",
				"media.ffmpeg_hard_burn":     "true",
				"media.concat_submode":       "gif",
				"media.concat_gif_fps":       "15",
				"media.concat_gif_width":     "640",
				"media.concat_reencode":      "false",
				"media.ytdlp_mode":           "1080p",
				"media.ytdlp_cookies":        "",
				"media.ytdlp_proxy":          "",
				"media.ytdlp_output_dir":     "",
				"media.ytdlp_subtitles":      "false",
				"media.ytdlp_embed_thumb":    "true",
				"media.ytdlp_format_filter":  "video",
				"media.sherpa_language":      "auto",
				"media.sherpa_chunk_sec":     "25",
				"media.sherpa_use_itn":       "true",
				"media.sherpa_model_dir":     "",
			},
			NonPortableKeys: []string{
				"media.ytdlp_output_dir",
				"media.sherpa_model_dir",
			},
		},
		RPCSchemas: []contract.RPCSchemaEntry{
			{Method: "media.availability", ReqTS: "Record<string, never>", RespTS: "Record<string, unknown>"},
			{Method: "media.probe", ReqTS: "{ path: string }", RespTS: "Record<string, unknown>"},
			{Method: "media.extractTimeline", ReqTS: "{ path: string }", RespTS: "Record<string, unknown>"},
			{Method: "media.trimLossless", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "media.transcode", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "media.makeGIF", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "media.concatVideos", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "media.burnSubtitle", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "media.probeYTDLP", ReqTS: "{ url: string; cookiesBrowser?: string; proxyUrl?: string }", RespTS: "Record<string, unknown>"},
			{Method: "media.downloadYTDLP", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "media.transcribeOffline", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "media.readTranscript", ReqTS: "{ path: string }", RespTS: "Record<string, unknown>"},
			{Method: "media.exportTranscript", ReqTS: "{ outputPath: string; format: string; segments: unknown[] }", RespTS: "{ outputPath: string }"},
		},
	}
}

// RegisterRPC 自治注册音视频工坊全部 RPC 方法。
func (r *Runtime) RegisterRPC(reg contract.RPCRegistrar) {
	bind := reg.Register

	bind("media.availability", func(_ context.Context, _ json.RawMessage) (any, error) {
		return r.Availability(), nil
	})
	bind("media.probe", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Path string `json:"path"` }](raw)
		if err != nil {
			return nil, err
		}
		return r.ProbeMedia(ctx, p.Path)
	})
	bind("media.extractTimeline", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Path string `json:"path"` }](raw)
		if err != nil {
			return nil, err
		}
		return r.ExtractTimelinePreview(ctx, p.Path)
	})
	bind("media.trimLossless", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[TrimRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.SubmitTrimLossless(p)
	})
	bind("media.transcode", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[TranscodeRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.SubmitTranscode(p)
	})
	bind("media.makeGIF", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[GIFRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.SubmitMakeGIF(p)
	})
	bind("media.concatVideos", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[ConcatRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.SubmitConcatVideos(p)
	})
	bind("media.burnSubtitle", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[BurnSubtitleRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.SubmitBurnSubtitle(p)
	})
	bind("media.probeYTDLP", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[YTDLPProbeRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.ProbeYTDLP(ctx, p)
	})
	bind("media.downloadYTDLP", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[YTDLPDownloadRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.SubmitYTDLPDownload(p)
	})
	bind("media.transcribeOffline", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[TranscribeRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.SubmitOfflineTranscribe(p)
	})
	bind("media.readTranscript", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Path string `json:"path"` }](raw)
		if err != nil {
			return nil, err
		}
		return ReadTranscript(p.Path)
	})
	bind("media.exportTranscript", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			OutputPath string              `json:"outputPath"`
			Format     string              `json:"format"`
			Segments   []TranscriptSegment `json:"segments"`
		}](raw)
		if err != nil {
			return nil, err
		}
		out, err := ExportTranscript(p.OutputPath, p.Format, p.Segments)
		return map[string]any{"outputPath": out}, err
	})
}
