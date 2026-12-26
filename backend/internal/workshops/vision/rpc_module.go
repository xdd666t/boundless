package vision

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/xdd666t/boundless/backend/internal/core/contract"
	"github.com/xdd666t/boundless/backend/internal/core/foundation"
)

// Contract 返回视觉 AI 与图像处理工坊的自治契约清单。
func Contract() contract.FeatureContract {
	return contract.FeatureContract{
		ID:          "vision",
		RPCPrefixes: []string{"vision."},
		FrontendPkg: "workshops/vision",
		CORSHeaders: []string{
			"X-Vision-Target-Path",
			"X-Vision-Dir",
			"X-Vision-File-Name",
		},
		RPCSchemas: []contract.RPCSchemaEntry{
			{Method: "vision.availability", ReqTS: "Record<string, never>", RespTS: "Record<string, unknown>"},
			{Method: "vision.inspect", ReqTS: "{ path: string }", RespTS: "Record<string, unknown>"},
			{Method: "vision.processBatch", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "vision.scrubExif", ReqTS: "{ paths: string[] }", RespTS: "Record<string, unknown>"},
			{Method: "vision.upscaleAI", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "vision.upscaleBatch", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "vision.discoverUpscaleModels", ReqTS: "{ customDir?: string }", RespTS: "{ models: unknown[] }"},
			{Method: "vision.saveBlob", ReqTS: "{ dataBase64: string; fileName: string; outputDir?: string; sourcePath?: string }", RespTS: "{ path: string; fileName: string; sizeBytes: number }"},
			{Method: "vision.pickSavePath", ReqTS: "{ title?: string; defaultName?: string; extensions?: string[] }", RespTS: "{ path: string | null }"},
			{Method: "vision.kvGet", ReqTS: "{ key: string }", RespTS: "{ found: boolean; payload: string }"},
			{Method: "vision.kvPut", ReqTS: "{ key: string; payload: string }", RespTS: "{ ok: boolean }"},
			{Method: "vision.kvDelete", ReqTS: "{ key: string }", RespTS: "{ ok: boolean }"},
			{Method: "vision.kvList", ReqTS: "{ prefix?: string }", RespTS: "{ entries: Array<{ key: string; payload: string; updatedAt: number }> }"},
			{Method: "vision.onlineSearch", ReqTS: "{ provider: string; query: string; page?: number; sceneFilter?: string; aspectFilter?: string }", RespTS: "Record<string, unknown>"},
			{Method: "vision.onlineSuggest", ReqTS: "{ query: string }", RespTS: "{ suggestions: string[] }"},
		},
	}
}

// RegisterRPC 自治注册视觉工坊全部 RPC 方法、受控本地二进制 HTTP 端点及自定义 CORS 请求头。
func (r *Runtime) RegisterRPC(reg contract.RPCRegistrar) {
	bind := reg.Register

	bind("vision.availability", func(_ context.Context, _ json.RawMessage) (any, error) {
		return r.Availability(), nil
	})
	bind("vision.inspect", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Path string `json:"path"` }](raw)
		if err != nil {
			return nil, err
		}
		return r.InspectImage(ctx, p.Path)
	})
	bind("vision.processBatch", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[BatchProcessRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.ProcessBatch(ctx, p)
	})
	bind("vision.scrubExif", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Paths []string `json:"paths"` }](raw)
		if err != nil {
			return nil, err
		}
		return r.ScrubExifWithEngine(ctx, p.Paths)
	})
	bind("vision.upscaleAI", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[AIUpscaleRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.SubmitAIUpscale(p)
	})
	bind("vision.upscaleBatch", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[BatchUpscaleRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.SubmitAIUpscaleBatch(p)
	})
	bind("vision.discoverUpscaleModels", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			CustomDir string `json:"customDir"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return map[string]any{"models": r.DiscoverModels(p.CustomDir)}, nil
	})
	bind("vision.saveBlob", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[SaveBlobRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.SaveBlob(p)
	})
	bind("vision.pickSavePath", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			Title       string   `json:"title"`
			DefaultName string   `json:"defaultName"`
			Extensions  []string `json:"extensions"`
		}](raw)
		if err != nil {
			return nil, err
		}
		var filters []foundation.FileFilter
		if len(p.Extensions) > 0 {
			filters = []foundation.FileFilter{{Name: "导出文件", Extensions: p.Extensions}}
		}
		dest, pickErr := foundation.SaveFileDialog(p.Title, p.DefaultName, filters)
		if pickErr != nil {
			return nil, pickErr
		}
		if strings.TrimSpace(dest) == "" {
			return map[string]any{"path": nil}, nil
		}
		return map[string]any{"path": dest}, nil
	})
	bind("vision.kvGet", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Key string `json:"key"` }](raw)
		if err != nil {
			return nil, err
		}
		payload, found, err := r.KVGet(ctx, p.Key)
		if err != nil {
			return nil, err
		}
		return map[string]any{"found": found, "payload": payload}, nil
	})
	bind("vision.kvPut", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			Key     string `json:"key"`
			Payload string `json:"payload"`
		}](raw)
		if err != nil {
			return nil, err
		}
		if err := r.KVPut(ctx, p.Key, p.Payload); err != nil {
			return nil, err
		}
		return map[string]any{"ok": true}, nil
	})
	bind("vision.kvDelete", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Key string `json:"key"` }](raw)
		if err != nil {
			return nil, err
		}
		if err := r.KVDelete(ctx, p.Key); err != nil {
			return nil, err
		}
		return map[string]any{"ok": true}, nil
	})
	bind("vision.kvList", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Prefix string `json:"prefix"` }](raw)
		if err != nil {
			return nil, err
		}
		entries, err := r.KVList(ctx, p.Prefix)
		if err != nil {
			return nil, err
		}
		return map[string]any{"entries": entries}, nil
	})
	bind("vision.onlineSearch", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[OnlineSearchRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.Online().Search(ctx, p)
	})
	bind("vision.onlineSuggest", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Query string `json:"query"` }](raw)
		if err != nil {
			return nil, err
		}
		return map[string]any{"suggestions": r.Online().Suggest(ctx, p.Query)}, nil
	})

	reg.RegisterHTTPHandler("/api/vision/online-binary", func(w http.ResponseWriter, req *http.Request) {
		r.handleOnlineBinary(reg, w, req)
	})
	reg.RegisterHTTPHandler("/api/vision/reverse-search", func(w http.ResponseWriter, req *http.Request) {
		r.handleReverseSearch(reg, w, req)
	})
	reg.RegisterHTTPHandler("/api/vision/write-file", func(w http.ResponseWriter, req *http.Request) {
		r.handleWriteFile(reg, w, req)
	})
}

func (r *Runtime) handleOnlineBinary(reg contract.RPCRegistrar, w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if !reg.CheckAuth(req) {
		writeVisionJSONError(w, http.StatusUnauthorized, "本地会话鉴权失败，请重启应用")
		return
	}
	q := req.URL.Query()
	res, err := r.Online().FetchBinary(
		req.Context(),
		q.Get("token"),
		q.Get("preferThumb") == "1",
		q.Get("strictOriginal") == "1",
	)
	if err != nil {
		writeVisionJSONError(w, http.StatusBadGateway, err.Error())
		return
	}
	w.Header().Set("Content-Type", res.MimeType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox")
	mimeBase := strings.TrimSpace(strings.Split(res.MimeType, ";")[0])
	if strings.EqualFold(mimeBase, "image/svg+xml") {
		w.Header().Set("Content-Disposition", "attachment")
	}
	w.Header().Set("X-Mote-Ext", res.Ext)
	w.Header().Set("X-Mote-Width", strconv.Itoa(res.Width))
	w.Header().Set("X-Mote-Height", strconv.Itoa(res.Height))
	if res.DegradedToThumb {
		w.Header().Set("X-Mote-Degraded-To-Thumb", "1")
	} else {
		w.Header().Set("X-Mote-Degraded-To-Thumb", "0")
	}
	w.Header().Set("Cache-Control", "private, max-age=300")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(res.Bytes)
}

func (r *Runtime) handleReverseSearch(reg contract.RPCRegistrar, w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if !reg.CheckAuthHeaderOnly(req) {
		writeVisionJSONError(w, http.StatusUnauthorized, "本地会话鉴权失败，请重启应用")
		return
	}
	const maxBody = 8*1024*1024 + 1
	data, err := io.ReadAll(io.LimitReader(req.Body, maxBody))
	if err != nil {
		writeVisionJSONError(w, http.StatusBadRequest, "读取查询图片失败")
		return
	}
	res, err := r.Online().ReverseSearchByImage(req.Context(), data)
	if err != nil {
		writeVisionJSONError(w, http.StatusBadGateway, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(res)
}

func decodeVisionHeaderValue(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	unescaped, err := url.PathUnescape(trimmed)
	if err != nil || !utf8.ValidString(unescaped) || strings.ContainsRune(unescaped, '\uFFFD') {
		return trimmed
	}
	return unescaped
}

func (r *Runtime) handleWriteFile(reg contract.RPCRegistrar, w http.ResponseWriter, req *http.Request) {
	if req.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if !reg.CheckAuthHeaderOnly(req) {
		writeVisionJSONError(w, http.StatusUnauthorized, "本地会话鉴权失败，请重启应用")
		return
	}
	const maxBody = 200*1024*1024 + 1
	data, err := io.ReadAll(io.LimitReader(req.Body, maxBody))
	if err != nil {
		writeVisionJSONError(w, http.StatusBadRequest, "读取写入数据失败")
		return
	}
	targetPath := decodeVisionHeaderValue(req.Header.Get("X-Vision-Target-Path"))
	outputDir := decodeVisionHeaderValue(req.Header.Get("X-Vision-Dir"))
	fileName := decodeVisionHeaderValue(req.Header.Get("X-Vision-File-Name"))
	if fileName == "" {
		fileName = strings.TrimSpace(req.URL.Query().Get("name"))
	}

	var result SaveBlobResult
	if targetPath != "" {
		result, err = r.WriteExactPath(targetPath, data)
	} else {
		result, err = r.SaveBinaryFile(data, fileName, outputDir, "")
	}
	if err != nil {
		writeVisionJSONError(w, http.StatusBadRequest, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "result": result})
}

func writeVisionJSONError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": msg})
}
