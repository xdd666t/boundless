package server

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/contract"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
)

func init() {
	_ = mime.AddExtensionType(".mjs", "text/javascript; charset=utf-8")
	_ = mime.AddExtensionType(".wasm", "application/wasm")
	_ = mime.AddExtensionType(".bcmap", "application/octet-stream")
	_ = mime.AddExtensionType(".ttf", "font/ttf")
	_ = mime.AddExtensionType(".pfb", "application/octet-stream")
}

const (
	endpointFileName  = "boundless-ipc.endpoint.json"
	maxRPCBodyBytes   = 8 * 1024 * 1024
	subscriberBufSize = 64
)

type BroadcastEvent struct {
	Topic     string `json:"topic"`
	Payload   any    `json:"payload"`
	Timestamp int64  `json:"timestamp"`
}

type rpcRequest struct {
	RequestID string          `json:"requestId"`
	Method    string          `json:"method"`
	Params    json.RawMessage `json:"params"`
}

type rpcErrorBody struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type rpcResponse struct {
	RequestID string        `json:"requestId,omitempty"`
	OK        bool          `json:"ok"`
	Result    any           `json:"result,omitempty"`
	Error     *rpcErrorBody `json:"error,omitempty"`
}

type endpointMetadata struct {
	BaseURL   string `json:"baseUrl"`
	Token     string `json:"token"`
	PID       int    `json:"pid"`
	StartedAt int64  `json:"startedAt"`
}

// GenerateSessionToken 生成 256-bit 随机本地会话令牌。
func GenerateSessionToken() string {
	var b [32]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

type IPCServerConfig struct {
	ListenAddr       string
	DataDir          string
	StageDir         string
	SessionToken     string
	RequireToken     bool
	StaticFS         fs.FS
	ManifestProvider func() BoundlessManifest
	HealthExtra      func() map[string]any
}

// IPCServer 提供回环 JSON-RPC、SSE、本地文件 Range 流、Manifest 发现与静态工坊托管。
type IPCServer struct {
	cfg              IPCServerConfig
	mu               sync.RWMutex
	handlers         map[string]contract.HandlerFunc
	extraRoutes      map[string]http.HandlerFunc
	extraCORSHeaders []string
	fileRegistry     *LocalFileRegistry
	subMu            sync.Mutex
	subscribers      map[uint64]chan BroadcastEvent
	nextSubID        uint64
	httpServer       *http.Server
	listener         net.Listener
	baseURL          string
	endpointPath     string
	stopCh           chan struct{}
	stopOnce         sync.Once
}

func NewIPCServer(cfg IPCServerConfig) *IPCServer {
	if strings.TrimSpace(cfg.ListenAddr) == "" {
		cfg.ListenAddr = "127.0.0.1:0"
	}
	if strings.TrimSpace(cfg.SessionToken) == "" {
		cfg.SessionToken = GenerateSessionToken()
	}
	stageDir := strings.TrimSpace(cfg.StageDir)
	if stageDir == "" && cfg.DataDir != "" {
		stageDir = filepath.Join(cfg.DataDir, "tmp", "staged")
	}
	return &IPCServer{
		cfg:          cfg,
		handlers:     make(map[string]contract.HandlerFunc),
		extraRoutes:  make(map[string]http.HandlerFunc),
		fileRegistry: NewLocalFileRegistry(stageDir),
		subscribers:  make(map[uint64]chan BroadcastEvent),
		endpointPath: filepath.Join(cfg.DataDir, endpointFileName),
		stopCh:       make(chan struct{}),
	}
}

func (s *IPCServer) Register(method string, fn contract.HandlerFunc) {
	s.mu.Lock()
	s.handlers[method] = fn
	s.mu.Unlock()
}

func (s *IPCServer) RegisterHTTPHandler(pattern string, fn http.HandlerFunc) {
	s.mu.Lock()
	s.extraRoutes[pattern] = fn
	s.mu.Unlock()
}

func (s *IPCServer) AllowCORSHeaders(headers ...string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, h := range headers {
		clean := strings.TrimSpace(h)
		if clean == "" {
			continue
		}
		exists := false
		for _, cur := range s.extraCORSHeaders {
			if strings.EqualFold(cur, clean) {
				exists = true
				break
			}
		}
		if !exists {
			s.extraCORSHeaders = append(s.extraCORSHeaders, clean)
		}
	}
}

func (s *IPCServer) CheckAuth(r *http.Request) bool {
	return s.checkAuth(r, true)
}

func (s *IPCServer) CheckAuthHeaderOnly(r *http.Request) bool {
	return s.checkAuth(r, false)
}

func (s *IPCServer) RegisteredMethods() []string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]string, 0, len(s.handlers))
	for m := range s.handlers {
		out = append(out, m)
	}
	return out
}

func (s *IPCServer) Dispatch(ctx context.Context, method string, rawParams json.RawMessage) (any, error) {
	s.mu.RLock()
	h, ok := s.handlers[method]
	s.mu.RUnlock()
	if !ok {
		return nil, fmt.Errorf("未注册的 RPC 方法: %s", method)
	}
	if len(rawParams) == 0 {
		rawParams = json.RawMessage("{}")
	}
	return h(ctx, rawParams)
}

func (s *IPCServer) Subscribe() (<-chan BroadcastEvent, func()) {
	ch := make(chan BroadcastEvent, subscriberBufSize)
	s.subMu.Lock()
	s.nextSubID++
	id := s.nextSubID
	s.subscribers[id] = ch
	s.subMu.Unlock()

	return ch, func() {
		s.subMu.Lock()
		if existing, ok := s.subscribers[id]; ok {
			delete(s.subscribers, id)
			close(existing)
		}
		s.subMu.Unlock()
	}
}

func (s *IPCServer) Broadcast(topic string, payload any) {
	ev := BroadcastEvent{
		Topic:     topic,
		Payload:   payload,
		Timestamp: time.Now().UnixMilli(),
	}
	s.subMu.Lock()
	for _, ch := range s.subscribers {
		select {
		case ch <- ev:
		default:
			select {
			case <-ch:
			default:
			}
			select {
			case ch <- ev:
			default:
			}
		}
	}
	s.subMu.Unlock()
}

func (s *IPCServer) Start() error {
	ln, err := net.Listen("tcp", s.cfg.ListenAddr)
	if err != nil {
		ln, err = net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			return fmt.Errorf("监听本地 Boundless 端口失败: %w", err)
		}
	}
	s.listener = ln
	s.baseURL = "http://" + ln.Addr().String()

	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", s.handleHealth)
	mux.HandleFunc("/api/rpc", s.handleRPC)
	mux.HandleFunc("/api/events", s.handleSSE)
	mux.HandleFunc("/api/local-file/", s.handleLocalFile)
	mux.HandleFunc("/api/stage-file", s.handleStageFile)
	mux.HandleFunc("/boundless/manifest.json", s.handleManifest)
	s.mu.RLock()
	for pattern, fn := range s.extraRoutes {
		mux.HandleFunc(pattern, fn)
	}
	s.mu.RUnlock()
	if s.cfg.StaticFS != nil {
		mux.Handle("/", http.FileServer(http.FS(s.cfg.StaticFS)))
	}

	s.httpServer = &http.Server{
		Handler:           s.withLocalCORS(mux),
		ReadHeaderTimeout: 10 * time.Second,
	}

	if s.cfg.DataDir != "" {
		metaBytes, _ := json.Marshal(endpointMetadata{
			BaseURL:   s.baseURL,
			Token:     s.cfg.SessionToken,
			PID:       os.Getpid(),
			StartedAt: time.Now().UnixMilli(),
		})
		_ = persistence.AtomicWriteFile(s.endpointPath, metaBytes, 0o600)
	}

	go func() {
		_ = s.httpServer.Serve(ln)
	}()
	return nil
}

func (s *IPCServer) BaseURL() string {
	return s.baseURL
}

func (s *IPCServer) SessionToken() string {
	return s.cfg.SessionToken
}

func (s *IPCServer) Shutdown(ctx context.Context) error {
	s.stopOnce.Do(func() {
		close(s.stopCh)
	})
	if s.cfg.DataDir != "" {
		_ = os.Remove(s.endpointPath)
	}
	if s.httpServer != nil {
		s.httpServer.SetKeepAlivesEnabled(false)
		if err := s.httpServer.Shutdown(ctx); err != nil {
			_ = s.httpServer.Close()
			return err
		}
	}
	return nil
}

func (s *IPCServer) withLocalCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := strings.TrimSpace(r.Header.Get("Origin"))
		if isTrustedLoopbackOrigin(origin) {
			allowHeaders := "Content-Type, Authorization, X-Boundless-Token, X-Mote-Token, X-File-Name"
			s.mu.RLock()
			if len(s.extraCORSHeaders) > 0 {
				allowHeaders += ", " + strings.Join(s.extraCORSHeaders, ", ")
			}
			s.mu.RUnlock()
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Add("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Headers", allowHeaders)
			w.Header().Set("Access-Control-Expose-Headers", "X-Mote-Ext, X-Mote-Width, X-Mote-Height, X-Mote-Degraded-To-Thumb")
			w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS")
			w.Header().Set("Access-Control-Max-Age", "600")
		}
		// 允许本地回环与桌面壳内嵌无界画布
		w.Header().Set("Content-Security-Policy", "frame-ancestors 'self' http://127.0.0.1:* http://localhost:* http://*.localhost:* https://localhost:* mygo://* tauri://* app://*;")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func isTrustedLoopbackOrigin(origin string) bool {
	trimmed := strings.TrimSpace(origin)
	if trimmed == "" {
		return false
	}
	u, err := url.Parse(trimmed)
	if err != nil || u.Scheme == "" {
		return false
	}
	scheme := strings.ToLower(u.Scheme)
	host := strings.ToLower(u.Hostname())
	if scheme == "mygo" || scheme == "tauri" || scheme == "app" {
		return host != ""
	}
	if scheme != "http" && scheme != "https" {
		return false
	}
	return host == "127.0.0.1" ||
		host == "::1" ||
		host == "localhost" ||
		strings.HasSuffix(host, ".localhost")
}

func (s *IPCServer) checkAuth(r *http.Request, allowQueryToken bool) bool {
	if !s.cfg.RequireToken {
		return true
	}
	token := strings.TrimSpace(r.Header.Get("X-Boundless-Token"))
	if token == "" {
		token = strings.TrimSpace(r.Header.Get("X-Mote-Token"))
	}
	if token == "" {
		auth := strings.TrimSpace(r.Header.Get("Authorization"))
		if strings.HasPrefix(strings.ToLower(auth), "bearer ") {
			token = strings.TrimSpace(auth[7:])
		}
	}
	if allowQueryToken && token == "" {
		token = strings.TrimSpace(r.URL.Query().Get("token"))
	}
	return subtle.ConstantTimeCompare([]byte(token), []byte(s.cfg.SessionToken)) == 1
}

func (s *IPCServer) handleHealth(w http.ResponseWriter, _ *http.Request) {
	body := map[string]any{
		"ok":           true,
		"service":      "boundlessd",
		"pid":          os.Getpid(),
		"requireToken": s.cfg.RequireToken,
	}
	if s.cfg.HealthExtra != nil {
		for k, v := range s.cfg.HealthExtra() {
			body[k] = v
		}
	}
	w.Header().Set("Content-Type", jsonContentTypeUTF8)
	_ = json.NewEncoder(w).Encode(body)
}

func (s *IPCServer) handleManifest(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var manifest BoundlessManifest
	if s.cfg.ManifestProvider != nil {
		manifest = s.cfg.ManifestProvider()
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(manifest)
}

func (s *IPCServer) handleRPC(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if !s.checkAuth(r, false) {
		w.Header().Set("Content-Type", jsonContentTypeUTF8)
		w.WriteHeader(http.StatusUnauthorized)
		_ = json.NewEncoder(w).Encode(rpcResponse{
			OK:    false,
			Error: &rpcErrorBody{Code: "UNAUTHORIZED", Message: "无效的无界本地会话令牌"},
		})
		return
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxRPCBodyBytes+1))
	if err != nil {
		w.Header().Set("Content-Type", jsonContentTypeUTF8)
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(rpcResponse{
			OK:    false,
			Error: &rpcErrorBody{Code: "BAD_REQUEST", Message: "读取 JSON-RPC 请求体失败"},
		})
		return
	}
	if len(raw) > maxRPCBodyBytes {
		w.Header().Set("Content-Type", jsonContentTypeUTF8)
		w.WriteHeader(http.StatusRequestEntityTooLarge)
		_ = json.NewEncoder(w).Encode(rpcResponse{
			OK:    false,
			Error: &rpcErrorBody{Code: "PAYLOAD_TOO_LARGE", Message: "JSON-RPC 请求体超出 8MB 上限"},
		})
		return
	}
	var req rpcRequest
	if err = json.Unmarshal(raw, &req); err != nil || strings.TrimSpace(req.Method) == "" {
		w.Header().Set("Content-Type", jsonContentTypeUTF8)
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(rpcResponse{
			OK:    false,
			Error: &rpcErrorBody{Code: "BAD_REQUEST", Message: "非法 JSON-RPC 请求体"},
		})
		return
	}
	result, err := s.Dispatch(r.Context(), strings.TrimSpace(req.Method), req.Params)
	w.Header().Set("Content-Type", jsonContentTypeUTF8)
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(rpcResponse{
			RequestID: req.RequestID,
			OK:        false,
			Error:     &rpcErrorBody{Code: "RPC_ERROR", Message: err.Error()},
		})
		return
	}
	_ = json.NewEncoder(w).Encode(rpcResponse{
		RequestID: req.RequestID,
		OK:        true,
		Result:    result,
	})
}

func (s *IPCServer) handleSSE(w http.ResponseWriter, r *http.Request) {
	if !s.checkAuth(r, true) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher.Flush()

	ch, unsub := s.Subscribe()
	defer unsub()

	keepalive := time.NewTicker(25 * time.Second)
	defer keepalive.Stop()

	for {
		select {
		case <-s.stopCh:
			return
		case <-r.Context().Done():
			return
		case <-keepalive.C:
			_, _ = w.Write([]byte(": keepalive\n\n"))
			flusher.Flush()
		case ev, open := <-ch:
			if !open {
				return
			}
			encoded, err := json.Marshal(ev)
			if err != nil {
				continue
			}
			_, _ = fmt.Fprintf(w, "data: %s\n\n", encoded)
			flusher.Flush()
		}
	}
}
