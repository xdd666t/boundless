package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"os/signal"
	"path/filepath"
	"runtime/debug"
	"strings"
	"syscall"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/foundation"
	"github.com/xdd666t/boundless/backend/internal/server"
)

func main() {
	var (
		listenAddr   = flag.String("addr", "127.0.0.1:18280", "Boundless 本地回环监听地址（支持 127.0.0.1:0 自动选口）")
		dataRoot     = flag.String("data-dir", "", "自定义本地持久化目录")
		enginesDir   = flag.String("engines-dir", "", "自定义受管引擎目录（可复用宿主已有引擎）")
		staticDir    = flag.String("static-dir", "", "无界运行态前端产物目录 (web-dist)")
		mirrorPrefix = flag.String("mirror-prefix", "", "可选下载镜像前缀")
		parentPID    = flag.Int("parent-pid", 0, "宿主父进程 PID（父进程退出时自动优雅回收，防孤儿进程）")
		devNoToken   = flag.Bool("dev-no-token", false, "开发联调免会话令牌模式")
		smokeVerify  = flag.Bool("smoke-verify", false, "启动并核对目录对齐后立即优雅退出")
	)
	flag.Parse()

	debug.SetGCPercent(50)
	debug.SetMemoryLimit(256 * 1024 * 1024)

	staticFS := resolveStaticFS(*staticDir)
	token := strings.TrimSpace(os.Getenv("BOUNDLESS_SESSION_TOKEN"))
	if token == "" {
		token = server.GenerateSessionToken()
	}

	rt, err := server.NewBoundlessRuntime(server.RuntimeConfig{
		CustomDataRoot:   *dataRoot,
		CustomEnginesDir: *enginesDir,
		ListenAddr:       *listenAddr,
		SessionToken:     token,
		RequireToken:     !*devNoToken && !*smokeVerify,
		StaticFS:         staticFS,
		MirrorPrefix:     *mirrorPrefix,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "启动 boundlessd 失败: %v\n", err)
		os.Exit(1)
	}

	if *smokeVerify {
		if alignErr := rt.VerifyCatalogAlignment(); alignErr != nil {
			fmt.Fprintf(os.Stderr, "契约校验失败: %v\n", alignErr)
			_ = rt.Shutdown(context.Background())
			os.Exit(1)
		}
		raw, _ := json.Marshal(map[string]any{
			"ok":            true,
			"version":       foundation.AppVersion(),
			"baseUrl":       rt.IPCServer.BaseURL(),
			"registeredRPC": len(rt.IPCServer.RegisteredMethods()),
			"hasStaticFS":   staticFS != nil,
		})
		fmt.Printf("BOUNDLESS_SMOKE_OK %s\n", string(raw))
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = rt.Shutdown(ctx)
		return
	}

	readyPayload, _ := json.Marshal(map[string]any{
		"baseUrl":     rt.IPCServer.BaseURL(),
		"pid":         os.Getpid(),
		"version":     foundation.AppVersion(),
		"hasStaticFS": staticFS != nil,
	})
	fmt.Printf("BOUNDLESS_READY %s\n", string(readyPayload))

	sigCtx, stopSig := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stopSig()

	parentDone := make(chan struct{})
	if *parentPID > 0 {
		go watchParentProcess(sigCtx, *parentPID, parentDone)
	}

	select {
	case <-sigCtx.Done():
	case <-parentDone:
	}

	shutCtx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	_ = rt.Shutdown(shutCtx)
}

func resolveStaticFS(customDir string) fs.FS {
	var candidates []string
	if strings.TrimSpace(customDir) != "" {
		candidates = append(candidates, customDir)
	}
	if exePath, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exePath)
		candidates = append(candidates,
			filepath.Join(exeDir, "web-dist"),
			filepath.Join(exeDir, "..", "web", "apps", "workshop-runtime", "dist"),
		)
	}
	candidates = append(candidates,
		"web-dist",
		filepath.Join("web", "apps", "workshop-runtime", "dist"),
		filepath.Join("..", "web", "apps", "workshop-runtime", "dist"),
	)
	for _, dir := range candidates {
		idx := filepath.Join(dir, "index.html")
		if info, err := os.Stat(idx); err == nil && !info.IsDir() {
			return os.DirFS(dir)
		}
	}
	return nil
}
