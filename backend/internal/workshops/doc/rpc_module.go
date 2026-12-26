package doc

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/xdd666t/boundless/backend/internal/core/contract"
)

// Contract 返回 PDF 与 Office 硬核文档工坊的自治契约清单。
func Contract() contract.FeatureContract {
	return contract.FeatureContract{
		ID:               "doc",
		RPCPrefixes:      []string{"doc."},
		FrontendPkg:      "workshops/doc",
		TraceConstPrefix: "Doc",
		CORSHeaders: []string{
			"X-Doc-Target-Path",
			"X-Doc-Dir",
			"X-Doc-File-Name",
		},
		Trace: &contract.TraceNamespace{
			Prefix: "doc",
			Defaults: map[string]string{
				"doc.active_tool":       "pdf-pages",
				"doc.sidebar_collapsed": "false",
				"doc.sidebar_width":     "192",
				"doc.sidebar_space":     "all",
			},
		},
		RPCSchemas: []contract.RPCSchemaEntry{
			{Method: "doc.availability", ReqTS: "Record<string, never>", RespTS: "Record<string, unknown>"},
			{Method: "doc.inspectPDF", ReqTS: "{ path: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.mergePDFs", ReqTS: "{ inputPaths: string[]; outputPath?: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.splitPDF", ReqTS: "{ inputPath: string; outDir?: string; span?: number }", RespTS: "Record<string, unknown>"},
			{Method: "doc.extractPages", ReqTS: "{ inputPath: string; outputPath?: string; pageRanges: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.rotatePDF", ReqTS: "{ inputPath: string; outputPath?: string; rotation: number; pageRanges?: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.watermarkPDF", ReqTS: "{ inputPath: string; outputPath?: string; text: string; opacity?: number }", RespTS: "Record<string, unknown>"},
			{Method: "doc.watermarkPDFImage", ReqTS: "{ inputPath: string; outputPath?: string; pngBase64: string; opacity?: number; scale?: number; rotation?: number; pageRanges?: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.encryptPDF", ReqTS: "{ inputPath: string; outputPath?: string; userPw: string; ownerPw?: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.decryptPDF", ReqTS: "{ inputPath: string; outputPath?: string; password: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.optimizePDF", ReqTS: "{ inputPath: string; outputPath?: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.imagesToPDF", ReqTS: "{ imagePaths: string[]; outputPath?: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.extractPDFImages", ReqTS: "{ inputPath: string; outDir?: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.inspectOfficeMeta", ReqTS: "{ path: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.scrubOfficeMeta", ReqTS: "{ path: string }", RespTS: "{ outputPath: string }"},
			{Method: "doc.runOCR", ReqTS: "{ imagePath: string }", RespTS: "Record<string, unknown>"},
			{Method: "doc.runOCRBatch", ReqTS: "{ imagePaths: string[] }", RespTS: "Record<string, unknown>"},
			{Method: "doc.convertDocument", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "doc.compileTypstPreview", ReqTS: "{ source: string }", RespTS: "{ pdfPath: string; sizeBytes: number; elapsedMs: number }"},
			{Method: "doc.saveBlob", ReqTS: "{ dataBase64: string; fileName: string; outputDir?: string; sourcePath?: string }", RespTS: "{ path: string; fileName: string; sizeBytes: number }"},
		},
	}
}

// RegisterRPC 自治注册文档工坊全部 RPC 方法。
func (r *Runtime) RegisterRPC(reg contract.RPCRegistrar) {
	bind := reg.Register

	bind("doc.availability", func(_ context.Context, _ json.RawMessage) (any, error) {
		return r.Availability(), nil
	})
	bind("doc.inspectPDF", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Path string `json:"path"` }](raw)
		if err != nil {
			return nil, err
		}
		return r.InspectPDF(ctx, p.Path)
	})
	bind("doc.mergePDFs", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPaths []string `json:"inputPaths"`
			OutputPath string   `json:"outputPath"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.MergePDFs(ctx, p.InputPaths, p.OutputPath)
	})
	bind("doc.splitPDF", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPath string `json:"inputPath"`
			OutDir    string `json:"outDir"`
			Span      int    `json:"span"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.SplitPDF(ctx, p.InputPath, p.OutDir, p.Span)
	})
	bind("doc.extractPages", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPath  string `json:"inputPath"`
			OutputPath string `json:"outputPath"`
			PageRanges string `json:"pageRanges"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.ExtractPages(ctx, p.InputPath, p.OutputPath, p.PageRanges)
	})
	bind("doc.rotatePDF", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPath  string `json:"inputPath"`
			OutputPath string `json:"outputPath"`
			Rotation   int    `json:"rotation"`
			PageRanges string `json:"pageRanges"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.RotatePDF(ctx, p.InputPath, p.OutputPath, p.Rotation, p.PageRanges)
	})
	bind("doc.watermarkPDF", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPath  string  `json:"inputPath"`
			OutputPath string  `json:"outputPath"`
			Text       string  `json:"text"`
			Opacity    float64 `json:"opacity"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.WatermarkPDF(ctx, p.InputPath, p.OutputPath, p.Text, p.Opacity)
	})
	bind("doc.watermarkPDFImage", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPath  string  `json:"inputPath"`
			OutputPath string  `json:"outputPath"`
			PNGBase64  string  `json:"pngBase64"`
			Opacity    float64 `json:"opacity"`
			Scale      float64 `json:"scale"`
			Rotation   int     `json:"rotation"`
			PageRanges string  `json:"pageRanges"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.WatermarkPDFWithImage(ctx, p.InputPath, p.OutputPath, p.PNGBase64, p.Opacity, p.Scale, p.Rotation, p.PageRanges)
	})
	bind("doc.encryptPDF", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPath  string `json:"inputPath"`
			OutputPath string `json:"outputPath"`
			UserPW     string `json:"userPw"`
			OwnerPW    string `json:"ownerPw"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.EncryptPDF(ctx, p.InputPath, p.OutputPath, p.UserPW, p.OwnerPW)
	})
	bind("doc.decryptPDF", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPath  string `json:"inputPath"`
			OutputPath string `json:"outputPath"`
			Password   string `json:"password"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.DecryptPDF(ctx, p.InputPath, p.OutputPath, p.Password)
	})
	bind("doc.optimizePDF", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPath  string `json:"inputPath"`
			OutputPath string `json:"outputPath"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.OptimizePDF(ctx, p.InputPath, p.OutputPath)
	})
	bind("doc.imagesToPDF", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			ImagePaths []string `json:"imagePaths"`
			OutputPath string   `json:"outputPath"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.ImagesToPDF(ctx, p.ImagePaths, p.OutputPath)
	})
	bind("doc.extractPDFImages", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPath string `json:"inputPath"`
			OutDir    string `json:"outDir"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.ExtractPDFImages(ctx, p.InputPath, p.OutDir)
	})
	bind("doc.inspectOfficeMeta", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Path string `json:"path"` }](raw)
		if err != nil {
			return nil, err
		}
		return InspectOfficeMetadata(p.Path)
	})
	bind("doc.scrubOfficeMeta", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Path string `json:"path"` }](raw)
		if err != nil {
			return nil, err
		}
		out, err := ScrubOfficeMetadata(p.Path)
		return map[string]any{"outputPath": out}, err
	})
	bind("doc.runOCR", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ ImagePath string `json:"imagePath"` }](raw)
		if err != nil {
			return nil, err
		}
		return r.RunOfflineOCR(ctx, p.ImagePath)
	})
	bind("doc.runOCRBatch", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ ImagePaths []string `json:"imagePaths"` }](raw)
		if err != nil {
			return nil, err
		}
		return r.RunOCRBatch(ctx, p.ImagePaths)
	})
	bind("doc.convertDocument", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[ConvertDocRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.ConvertDocument(ctx, p)
	})
	bind("doc.compileTypstPreview", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Source string `json:"source"` }](raw)
		if err != nil {
			return nil, err
		}
		return r.CompileTypstPreview(ctx, p.Source)
	})
	bind("doc.saveBlob", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[SaveDocBlobRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.SaveBlob(p)
	})

	reg.RegisterHTTPHandler("/api/doc/write-file", func(w http.ResponseWriter, req *http.Request) {
		r.handleWriteFile(reg, w, req)
	})
}

func decodeDocHeaderValue(raw string) string {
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
		writeDocJSONError(w, http.StatusUnauthorized, "本地会话鉴权失败，请重启应用")
		return
	}
	targetPath := decodeDocHeaderValue(req.Header.Get("X-Doc-Target-Path"))
	outputDir := decodeDocHeaderValue(req.Header.Get("X-Doc-Dir"))
	fileName := decodeDocHeaderValue(req.Header.Get("X-Doc-File-Name"))
	if fileName == "" {
		fileName = strings.TrimSpace(req.URL.Query().Get("name"))
	}
	result, status, err := r.SaveStream(req.Body, fileName, outputDir, "", targetPath)
	if err != nil {
		writeDocJSONError(w, status, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "result": result})
}

func writeDocJSONError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": msg})
}
