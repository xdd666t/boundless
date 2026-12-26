package server

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	maxRegisteredLocalFiles = 512
	maxStageUploadBytes     = 512 * 1024 * 1024 // 512 MB per staged file
	maxStagedNameBytes      = 180
	maxStagedFileAge        = 24 * time.Hour
	stagedCleanupInterval   = time.Hour
	jsonContentTypeUTF8     = "application/json; charset=utf-8"
)

// LocalFileMeta 描述后端签发的受控本地文件句柄（供视频播放、PDF 渲染、图片画布与跨工坊文件接力共享）。
type LocalFileMeta struct {
	Token     string `json:"token"`
	Path      string `json:"path"`
	Name      string `json:"name"`
	Ext       string `json:"ext"`
	SizeBytes int64  `json:"sizeBytes"`
	MimeType  string `json:"mimeType"`
	StreamURL string `json:"streamUrl"`
	AddedAt   int64  `json:"addedAt"`
}

type localFileEntry struct {
	token string
	path  string
}

// LocalFileRegistry 维护不透明 192-bit 随机令牌与本地白名单路径的有界映射。
type LocalFileRegistry struct {
	mu            sync.RWMutex
	byToken       map[string]string
	byPath        map[string]string
	order         []localFileEntry
	stageDir      string
	lastCleanupAt time.Time
	nowFn         func() time.Time
}

func NewLocalFileRegistry(stageDir string) *LocalFileRegistry {
	cleanStageDir := strings.TrimSpace(stageDir)
	now := time.Now()
	if cleanStageDir != "" {
		cleanupExpiredStagedFiles(cleanStageDir, maxStagedFileAge, now)
	}
	return &LocalFileRegistry{
		byToken:       make(map[string]string),
		byPath:        make(map[string]string),
		order:         make([]localFileEntry, 0, 64),
		stageDir:      cleanStageDir,
		lastCleanupAt: now,
		nowFn:         time.Now,
	}
}

func (r *LocalFileRegistry) maybeCleanupExpired(stageDir string) {
	if r == nil || strings.TrimSpace(stageDir) == "" {
		return
	}
	r.mu.Lock()
	nowFn := r.nowFn
	if nowFn == nil {
		nowFn = time.Now
	}
	now := nowFn()
	if !r.lastCleanupAt.IsZero() && now.Sub(r.lastCleanupAt) < stagedCleanupInterval {
		r.mu.Unlock()
		return
	}
	r.lastCleanupAt = now
	r.mu.Unlock()
	cleanupExpiredStagedFiles(stageDir, maxStagedFileAge, now)
}

func isStrictChildOfDir(dir, target string) bool {
	if strings.TrimSpace(dir) == "" || strings.TrimSpace(target) == "" {
		return false
	}
	absDir, err := filepath.Abs(filepath.Clean(dir))
	if err != nil {
		return false
	}
	absTarget, err := filepath.Abs(filepath.Clean(target))
	if err != nil {
		return false
	}
	rel, err := filepath.Rel(absDir, absTarget)
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return false
	}
	return true
}

func cleanupExpiredStagedFiles(stageDir string, maxAge time.Duration, now time.Time) {
	entries, err := os.ReadDir(stageDir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		candidate := filepath.Join(stageDir, entry.Name())
		if !isStrictChildOfDir(stageDir, candidate) {
			continue
		}
		info, statErr := os.Lstat(candidate)
		if statErr != nil || !info.Mode().IsRegular() {
			continue
		}
		if now.Sub(info.ModTime()) > maxAge {
			_ = os.Remove(candidate)
		}
	}
}

func (r *LocalFileRegistry) RegisterPath(absPath string, baseURL string) (LocalFileMeta, error) {
	cleaned := filepath.Clean(strings.TrimSpace(absPath))
	if cleaned == "" || cleaned == "." {
		return LocalFileMeta{}, fmt.Errorf("文件路径不能为空")
	}
	abs, err := filepath.Abs(cleaned)
	if err != nil {
		return LocalFileMeta{}, fmt.Errorf("解析文件路径失败: %w", err)
	}
	info, err := os.Stat(abs)
	if err != nil {
		return LocalFileMeta{}, fmt.Errorf("文件不存在: %s", abs)
	}
	if info.IsDir() {
		return LocalFileMeta{}, fmt.Errorf("目标为目录而非文件: %s", abs)
	}

	var evictedPath string
	normKey := strings.ToLower(filepath.ToSlash(abs))
	r.mu.Lock()
	token, exists := r.byPath[normKey]
	if exists {
		for i, entry := range r.order {
			if entry.path == normKey {
				if i != len(r.order)-1 {
					copy(r.order[i:], r.order[i+1:])
					r.order[len(r.order)-1] = entry
				}
				break
			}
		}
	} else {
		token = randomFileToken()
		r.byToken[token] = abs
		r.byPath[normKey] = token
		r.order = append(r.order, localFileEntry{token: token, path: normKey})
		if len(r.order) > maxRegisteredLocalFiles {
			evict := r.order[0]
			r.order = r.order[1:]
			evictedPath = r.byToken[evict.token]
			delete(r.byToken, evict.token)
			delete(r.byPath, evict.path)
		}
	}
	r.mu.Unlock()

	if evictedPath != "" && isStrictChildOfDir(r.stageDir, evictedPath) {
		_ = os.Remove(evictedPath)
	}

	return buildLocalFileMeta(token, abs, info.Size(), baseURL), nil
}

func (r *LocalFileRegistry) Resolve(token string) (string, bool) {
	cleanToken := strings.TrimSpace(token)
	if cleanToken == "" {
		return "", false
	}
	r.mu.RLock()
	p, ok := r.byToken[cleanToken]
	r.mu.RUnlock()
	return p, ok
}

func (s *IPCServer) RegisterLocalFile(absPath string) (LocalFileMeta, error) {
	return s.fileRegistry.RegisterPath(absPath, s.BaseURL())
}

func (s *IPCServer) RegisterLocalFiles(paths []string) []LocalFileMeta {
	out := make([]LocalFileMeta, 0, len(paths))
	for _, p := range paths {
		if meta, err := s.RegisterLocalFile(p); err == nil {
			out = append(out, meta)
		}
	}
	return out
}

func (s *IPCServer) handleLocalFile(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	token := strings.TrimPrefix(r.URL.Path, "/api/local-file/")
	if idx := strings.IndexByte(token, '/'); idx >= 0 {
		token = token[:idx]
	}
	absPath, ok := s.fileRegistry.Resolve(token)
	if !ok {
		http.Error(w, "file token not found", http.StatusNotFound)
		return
	}
	f, err := os.Open(absPath)
	if err != nil {
		http.Error(w, "file unavailable", http.StatusNotFound)
		return
	}
	defer f.Close()

	info, err := f.Stat()
	if err != nil || info.IsDir() {
		http.Error(w, "file unavailable", http.StatusNotFound)
		return
	}

	mimeType := detectLocalMime(absPath)
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=300")
	w.Header().Set("Accept-Ranges", "bytes")
	http.ServeContent(w, r, filepath.Base(absPath), info.ModTime(), f)
}

func (s *IPCServer) handleStageFile(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if !s.checkAuth(r, false) {
		writeStageJSONError(w, http.StatusUnauthorized, "本地会话鉴权失败，请重新连接无界引擎")
		return
	}
	if r.ContentLength > maxStageUploadBytes {
		writeStageJSONError(w, http.StatusRequestEntityTooLarge, "单文件超出 512MB 暂存上限")
		return
	}
	stageDir := s.fileRegistry.stageDir
	if stageDir == "" {
		stageDir = filepath.Join(os.TempDir(), "boundless-staged")
	}
	if err := os.MkdirAll(stageDir, 0o755); err != nil {
		writeStageJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.fileRegistry.maybeCleanupExpired(stageDir)

	var src io.Reader
	var fileName string
	contentType := strings.ToLower(r.Header.Get("Content-Type"))
	if strings.HasPrefix(contentType, "multipart/form-data") {
		if err := parseStageMultipart(w, r, maxStageUploadBytes+1024*1024); err != nil {
			var maxBytesErr *http.MaxBytesError
			if errors.As(err, &maxBytesErr) || strings.Contains(strings.ToLower(err.Error()), "request body too large") {
				writeStageJSONError(w, http.StatusRequestEntityTooLarge, "单文件超出 512MB 暂存上限")
				return
			}
			writeStageJSONError(w, http.StatusBadRequest, "解析上传表单失败: "+err.Error())
			return
		}
		defer func() {
			if r.MultipartForm != nil {
				_ = r.MultipartForm.RemoveAll()
			}
		}()
		mf, hdr, err := r.FormFile("file")
		if err != nil {
			writeStageJSONError(w, http.StatusBadRequest, "缺少 file 字段: "+err.Error())
			return
		}
		defer mf.Close()
		src = mf
		fileName = hdr.Filename
	} else {
		src = r.Body
		fileName = r.Header.Get("X-File-Name")
		if fileName != "" {
			if decoded, err := url.PathUnescape(fileName); err == nil && utf8.ValidString(decoded) && !strings.ContainsRune(decoded, '\uFFFD') {
				fileName = decoded
			}
		} else {
			fileName = r.URL.Query().Get("name")
		}
	}

	safeName := sanitizeStagedName(fileName)
	destPath := filepath.Join(stageDir, fmt.Sprintf("%s-%s", randomFileToken()[:10], safeName))
	tmpFile, err := os.CreateTemp(stageDir, ".boundless-stage-*.tmp")
	if err != nil {
		writeStageJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	tmpPath := tmpFile.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	written, copyErr := io.Copy(tmpFile, io.LimitReader(src, maxStageUploadBytes+1))
	syncErr := tmpFile.Sync()
	closeErr := tmpFile.Close()
	if copyErr != nil || syncErr != nil || closeErr != nil {
		writeStageJSONError(w, http.StatusInternalServerError, "写入暂存文件失败")
		return
	}
	if written > maxStageUploadBytes {
		writeStageJSONError(w, http.StatusRequestEntityTooLarge, "单文件超出 512MB 暂存上限")
		return
	}
	if err = os.Rename(tmpPath, destPath); err != nil {
		writeStageJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	cleanup = false

	meta, err := s.RegisterLocalFile(destPath)
	if err != nil {
		writeStageJSONError(w, http.StatusInternalServerError, err.Error())
		return
	}
	meta.Name = safeName
	w.Header().Set("Content-Type", jsonContentTypeUTF8)
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "file": meta})
}

func parseStageMultipart(w http.ResponseWriter, r *http.Request, limitBytes int64) error {
	r.Body = http.MaxBytesReader(w, r.Body, limitBytes)
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		return err
	}
	return nil
}

func writeStageJSONError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", jsonContentTypeUTF8)
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": msg})
}

func buildLocalFileMeta(token, absPath string, sizeBytes int64, baseURL string) LocalFileMeta {
	name := filepath.Base(absPath)
	ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(name), "."))
	streamPath := "/api/local-file/" + token
	if strings.TrimSpace(baseURL) != "" {
		streamPath = strings.TrimRight(baseURL, "/") + streamPath
	}
	return LocalFileMeta{
		Token:     token,
		Path:      absPath,
		Name:      name,
		Ext:       ext,
		SizeBytes: sizeBytes,
		MimeType:  detectLocalMime(absPath),
		StreamURL: streamPath,
		AddedAt:   time.Now().UnixMilli(),
	}
}

func detectLocalMime(path string) string {
	ext := strings.ToLower(filepath.Ext(path))
	switch ext {
	case ".mp4", ".m4v":
		return "video/mp4"
	case ".webm":
		return "video/webm"
	case ".mkv":
		return "video/x-matroska"
	case ".mov":
		return "video/quicktime"
	case ".mp3":
		return "audio/mpeg"
	case ".wav":
		return "audio/wav"
	case ".flac":
		return "audio/flac"
	case ".m4a":
		return "audio/mp4"
	case ".ogg":
		return "audio/ogg"
	case ".pdf":
		return "application/pdf"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".avif":
		return "image/avif"
	case ".gif":
		return "image/gif"
	case ".svg":
		return "image/svg+xml"
	case ".ico":
		return "image/x-icon"
	case ".bmp":
		return "image/bmp"
	case ".tif", ".tiff":
		return "image/tiff"
	}
	if guessed := mime.TypeByExtension(ext); guessed != "" {
		return guessed
	}
	return "application/octet-stream"
}

func sanitizeStagedName(raw string) string {
	base := filepath.Base(strings.TrimSpace(raw))
	if base == "" || base == "." || base == ".." || base == "/" || base == `\` || strings.Trim(base, ". ") == "" {
		return "dropped-file.bin"
	}
	cleaned := strings.Map(func(r rune) rune {
		if r < 32 || r == '<' || r == '>' || r == ':' || r == '"' || r == '/' || r == '\\' || r == '|' || r == '?' || r == '*' {
			return '_'
		}
		return r
	}, base)
	cleaned = strings.TrimRight(cleaned, ". ")
	if cleaned == "" || strings.Trim(cleaned, ". ") == "" {
		return "dropped-file.bin"
	}
	return truncateStagedNameUTF8(cleaned, maxStagedNameBytes)
}

func truncateStagedNameUTF8(name string, maxBytes int) string {
	if len(name) <= maxBytes {
		return name
	}
	ext := filepath.Ext(name)
	if len(ext) >= maxBytes/2 || ext == name {
		return truncateUTF8Bytes(name, maxBytes)
	}
	stem := strings.TrimSuffix(name, ext)
	budget := maxBytes - len(ext)
	if budget <= 0 {
		return truncateUTF8Bytes(name, maxBytes)
	}
	truncatedStem := strings.TrimRight(truncateUTF8Bytes(stem, budget), ". ")
	if truncatedStem == "" {
		truncatedStem = "file"
	}
	return truncatedStem + ext
}

func truncateUTF8Bytes(s string, maxBytes int) string {
	if len(s) <= maxBytes {
		return s
	}
	out := 0
	for i := range s {
		if i > maxBytes {
			break
		}
		out = i
	}
	return s[:out]
}

func randomFileToken() string {
	var b [24]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}
