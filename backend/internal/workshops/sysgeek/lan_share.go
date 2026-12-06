package sysgeek

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type LANShareStatus struct {
	Running    bool   `json:"running"`
	ShareDir   string `json:"shareDir"`
	URL        string `json:"url"`
	PinCode    string `json:"pinCode"`
	AllowUp    bool   `json:"allowUpload"`
	FileCount  int    `json:"fileCount"`
	SharedText string `json:"sharedText"`
}

// lanShareServer 零云端局域网 HTTP 扫码互传服务（带一次性 6 位访问码 + 手机电脑双向文本剪切板）。
type lanShareServer struct {
	mu         sync.Mutex
	server     *http.Server
	running    bool
	shareDir   string
	url        string
	pinCode    string
	allowUp    bool
	sharedText string
}

func (l *lanShareServer) Start(shareDir string, port int, allowUpload bool) (LANShareStatus, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.running {
		return l.statusLocked(), nil
	}
	trimmed := strings.TrimSpace(shareDir)
	if trimmed == "" {
		return LANShareStatus{}, fmt.Errorf("请先选择共享目录")
	}
	cleanDir := filepath.Clean(trimmed)
	info, err := os.Stat(cleanDir)
	if err != nil || !info.IsDir() {
		return LANShareStatus{}, fmt.Errorf("共享目录不存在: %s", cleanDir)
	}
	if port <= 0 || port > 65535 {
		port = 19090
	}
	ln, err := net.Listen("tcp", fmt.Sprintf("0.0.0.0:%d", port))
	if err != nil {
		ln, err = net.Listen("tcp", "0.0.0.0:0")
		if err != nil {
			return LANShareStatus{}, err
		}
	}

	actualPort := ln.Addr().(*net.TCPAddr).Port
	pin := randomSixDigitPin()
	lanIP := detectLANIPv4()

	l.shareDir = cleanDir
	l.pinCode = pin
	l.allowUp = allowUpload
	l.url = fmt.Sprintf("http://%s:%d/?pin=%s", lanIP, actualPort, pin)
	l.running = true

	mux := http.NewServeMux()
	mux.HandleFunc("/", l.handleIndex)
	mux.HandleFunc("/dl/", l.handleDownload)
	mux.HandleFunc("/upload", l.handleUpload)
	mux.HandleFunc("/api/text", l.handleTextSync)

	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 15 * time.Second}
	l.server = srv
	go func() {
		_ = srv.Serve(ln)
	}()
	return l.statusLocked(), nil
}

func (l *lanShareServer) Stop(ctx context.Context) LANShareStatus {
	l.mu.Lock()
	srv := l.server
	l.server = nil
	l.running = false
	l.url = ""
	l.pinCode = ""
	l.mu.Unlock()
	if srv != nil {
		srv.SetKeepAlivesEnabled(false)
		_ = srv.Shutdown(ctx)
	}
	return l.Status()
}

func (l *lanShareServer) Status() LANShareStatus {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.statusLocked()
}

func (l *lanShareServer) statusLocked() LANShareStatus {
	cnt := 0
	if l.shareDir != "" {
		if ents, err := os.ReadDir(l.shareDir); err == nil {
			for _, e := range ents {
				if !e.IsDir() {
					cnt++
				}
			}
		}
	}
	return LANShareStatus{
		Running:    l.running,
		ShareDir:   l.shareDir,
		URL:        l.url,
		PinCode:    l.pinCode,
		AllowUp:    l.allowUp,
		FileCount:  cnt,
		SharedText: l.sharedText,
	}
}

func (l *lanShareServer) SetSharedText(text string) LANShareStatus {
	l.mu.Lock()
	l.sharedText = text
	st := l.statusLocked()
	l.mu.Unlock()
	return st
}

func (l *lanShareServer) handleTextSync(w http.ResponseWriter, r *http.Request) {
	if !l.verifyPin(r) {
		http.Error(w, "401 Unauthorized", http.StatusUnauthorized)
		return
	}
	if r.Method == http.MethodPost {
		raw, err := io.ReadAll(io.LimitReader(r.Body, 512*1024))
		if err != nil {
			http.Error(w, "读取正文失败", http.StatusBadRequest)
			return
		}
		l.mu.Lock()
		l.sharedText = string(raw)
		l.mu.Unlock()
		w.WriteHeader(http.StatusNoContent)
		return
	}
	l.mu.Lock()
	txt := l.sharedText
	l.mu.Unlock()
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = w.Write([]byte(txt))
}

func (l *lanShareServer) verifyPin(r *http.Request) bool {
	l.mu.Lock()
	expected := l.pinCode
	running := l.running
	l.mu.Unlock()
	if !running || expected == "" {
		return false
	}
	qPin := r.URL.Query().Get("pin")
	hPin := r.Header.Get("X-Mote-Pin")
	return subtle.ConstantTimeCompare([]byte(qPin), []byte(expected)) == 1 ||
		subtle.ConstantTimeCompare([]byte(hPin), []byte(expected)) == 1
}

func (l *lanShareServer) handleIndex(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	if !l.verifyPin(r) {
		http.Error(w, "401 Invalid Mote PIN", http.StatusUnauthorized)
		return
	}
	l.mu.Lock()
	dir, pin, allowUp, sharedText := l.shareDir, l.pinCode, l.allowUp, l.sharedText
	l.mu.Unlock()

	entries, _ := os.ReadDir(dir)
	var listHTML strings.Builder
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		name := e.Name()
		sz := ""
		if fi, err := e.Info(); err == nil {
			sz = fmt.Sprintf(" <small style='color:#64748b'>(%d KB)</small>", (fi.Size()+1023)/1024)
		}
		escapedPath := url.PathEscape(name)
		listHTML.WriteString(fmt.Sprintf(
			`<li><a href="/dl/%s?pin=%s" download="%s">%s</a>%s</li>`,
			escapedPath,
			url.QueryEscape(pin),
			html.EscapeString(name),
			html.EscapeString(name),
			sz,
		))
	}
	uploadBlock := ""
	if allowUp {
		uploadBlock = fmt.Sprintf(`<div class="card"><h3>上传文件到电脑（支持多选）</h3><input id="f" type="file" multiple /><button id="upBtn" onclick="doUp()">开始上传</button><div id="prog" style="margin-top:8px;font-size:12px;color:#2563eb"></div></div><script>function doUp(){const fs=document.getElementById('f').files;const p=document.getElementById('prog');if(!fs.length){p.textContent='请先选择文件';return;}let i=0;function next(){if(i>=fs.length){p.textContent='全部上传完成';setTimeout(()=>location.reload(),300);return;}const fd=new FormData();fd.append('file',fs[i]);const x=new XMLHttpRequest();x.upload.onprogress=e=>{if(e.lengthComputable)p.textContent='上传 '+(i+1)+'/'+fs.length+': '+Math.round(e.loaded/e.total*100)+'%%';};x.onload=()=>{if(x.status>=200&&x.status<300){i++;next();}else{p.style.color='#dc2626';p.textContent='上传失败 ('+x.status+'): '+x.responseText;}};x.onerror=()=>{p.style.color='#dc2626';p.textContent='网络错误，上传中断';};x.open('POST','/upload?pin=%s');x.send(fd);}next();}</script>`, url.QueryEscape(pin))
	}
	textBlock := fmt.Sprintf(`<div class="card"><h3>电脑 ↔ 手机文本快传</h3><textarea id="txt" rows="3" style="width:100%%;box-sizing:border-box;padding:8px;border:1px solid #cbd5e1;border-radius:8px">%s</textarea><div style="margin-top:8px;display:flex;gap:8px;align-items:center"><button onclick="sendTxt()">发送到电脑</button><button onclick="copyTxt()">复制文本</button><span id="txtMsg" style="font-size:12px;color:#16a34a"></span></div></div><script>function setMsg(t,err){const el=document.getElementById('txtMsg');el.style.color=err?'#dc2626':'#16a34a';el.textContent=t;}function sendTxt(){fetch('/api/text?pin=%s',{method:'POST',body:document.getElementById('txt').value}).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);setMsg('已同步到电脑');}).catch(e=>setMsg('同步失败: '+e.message,true));}function copyTxt(){const ta=document.getElementById('txt');if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(ta.value).then(()=>setMsg('已复制')).catch(()=>fallbackCopy(ta));}else{fallbackCopy(ta);}}function fallbackCopy(ta){ta.focus();ta.select();try{const ok=document.execCommand('copy');setMsg(ok?'已复制':'请长按手动复制',!ok);}catch(e){setMsg('请长按手动复制',true);}}</script>`, html.EscapeString(sharedText), url.QueryEscape(pin))
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = fmt.Fprintf(w, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mote 局域网快传</title><style>body{font-family:-apple-system,sans-serif;max-width:680px;margin:18px auto;padding:0 14px;background:#f4f6fa;color:#111827}.card{margin:12px 0;padding:14px;background:#fff;border:1px solid #e2e8f0;border-radius:12px}h2,h3{margin:0 0 10px}ul{padding-left:18px}li{margin:8px 0}a{color:#2563eb;text-decoration:none}button{background:#2563eb;color:#fff;border:none;padding:7px 14px;border-radius:8px;cursor:pointer}</style></head><body><h2>Mote 局域网零云端快传</h2>%s%s<div class="card"><h3>电脑共享目录文件</h3><ul>%s</ul></div></body></html>`, textBlock, uploadBlock, listHTML.String())
}

func (l *lanShareServer) handleDownload(w http.ResponseWriter, r *http.Request) {
	if !l.verifyPin(r) {
		http.Error(w, "401 Unauthorized", http.StatusUnauthorized)
		return
	}
	rawName := strings.TrimPrefix(r.URL.Path, "/dl/")
	if rawName == "" || strings.Contains(rawName, "/") || strings.Contains(rawName, "\\") {
		http.Error(w, "400 Invalid filename", http.StatusBadRequest)
		return
	}
	name := filepath.Base(rawName)
	if name == "" || name == "." || name == ".." {
		http.Error(w, "400 Invalid filename", http.StatusBadRequest)
		return
	}
	l.mu.Lock()
	dir := l.shareDir
	l.mu.Unlock()

	target := filepath.Join(dir, name)
	fi, err := os.Stat(target)
	if err != nil || !fi.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename*=UTF-8''%s`, url.PathEscape(name)))
	http.ServeFile(w, r, target)
}

func uniqueUploadPath(dir, rawName string) (string, string) {
	normalized := strings.ReplaceAll(rawName, "\\", "/")
	safeName := filepath.Base(normalized)
	if safeName == "" || safeName == "." || safeName == ".." {
		safeName = fmt.Sprintf("upload_%d.bin", time.Now().Unix())
	}
	safeName = strings.Map(func(r rune) rune {
		if r < 32 || strings.ContainsRune(`/\:*?"<>|`, r) {
			return '_'
		}
		return r
	}, safeName)

	ext := filepath.Ext(safeName)
	stem := strings.TrimSuffix(safeName, ext)
	candidateName := safeName
	for i := 1; i <= 9999; i++ {
		full := filepath.Join(dir, candidateName)
		if _, err := os.Stat(full); os.IsNotExist(err) {
			return full, candidateName
		}
		candidateName = fmt.Sprintf("%s (%d)%s", stem, i, ext)
	}
	fallback := fmt.Sprintf("%s_%d%s", stem, time.Now().UnixNano(), ext)
	return filepath.Join(dir, fallback), fallback
}

func (l *lanShareServer) handleUpload(w http.ResponseWriter, r *http.Request) {
	if !l.verifyPin(r) || r.Method != http.MethodPost {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	l.mu.Lock()
	dir, allowUp := l.shareDir, l.allowUp
	l.mu.Unlock()
	if !allowUp {
		http.Error(w, "Upload disabled", http.StatusForbidden)
		return
	}
	file, hdr, err := r.FormFile("file")
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	defer file.Close()

	destPath, savedName := uniqueUploadPath(dir, hdr.Filename)
	out, err := os.Create(destPath)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if _, copyErr := io.Copy(out, file); copyErr != nil {
		_ = out.Close()
		_ = os.Remove(destPath)
		http.Error(w, copyErr.Error(), http.StatusInternalServerError)
		return
	}
	if closeErr := out.Close(); closeErr != nil {
		_ = os.Remove(destPath)
		http.Error(w, closeErr.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "savedAs": savedName})
}

func detectLANIPv4() string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return "127.0.0.1"
	}
	skipKeywords := []string{
		"tun", "mihomo", "clash", "sing-box", "vethernet", "wsl",
		"docker", "vmware", "vmnet", "virtualbox", "vbox", "hyper-v",
		"tailscale", "zerotier", "wireguard", "bluetooth", "npcap",
	}
	var fallback string
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		lowerName := strings.ToLower(iface.Name)
		skip := false
		for _, kw := range skipKeywords {
			if strings.Contains(lowerName, kw) {
				skip = true
				break
			}
		}
		if skip {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, a := range addrs {
			ipNet, ok := a.(*net.IPNet)
			if !ok {
				continue
			}
			v4 := ipNet.IP.To4()
			if v4 == nil || v4.IsLoopback() || v4.IsLinkLocalUnicast() {
				continue
			}
			// 跳过 Clash/TUN 虚拟网段 198.18.0.0/15
			if v4[0] == 198 && (v4[1] == 18 || v4[1] == 19) {
				continue
			}
			if v4[0] == 192 && v4[1] == 168 {
				return v4.String()
			}
			if fallback == "" && (v4[0] == 10 || (v4[0] == 172 && v4[1] >= 16 && v4[1] <= 31)) {
				fallback = v4.String()
			}
		}
	}
	if fallback != "" {
		return fallback
	}
	return "127.0.0.1"
}

func randomSixDigitPin() string {
	var b [4]byte
	_, _ = rand.Read(b[:])
	val := (uint32(b[0])<<16 | uint32(b[1])<<8 | uint32(b[2])) % 1000000
	return fmt.Sprintf("%06d", val)
}
