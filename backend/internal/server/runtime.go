package server

import (
	"context"
	"fmt"
	"io/fs"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/contract"
	"github.com/xdd666t/boundless/backend/internal/core/foundation"
	netutil "github.com/xdd666t/boundless/backend/internal/core/http"
	"github.com/xdd666t/boundless/backend/internal/core/jobs"
	"github.com/xdd666t/boundless/backend/internal/core/logging"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
	"github.com/xdd666t/boundless/backend/internal/workshops/doc"
	"github.com/xdd666t/boundless/backend/internal/workshops/engines"
	"github.com/xdd666t/boundless/backend/internal/workshops/media"
	"github.com/xdd666t/boundless/backend/internal/workshops/sysgeek"
	"github.com/xdd666t/boundless/backend/internal/workshops/vision"
)

// WorkshopFeatureContracts 返回 Boundless 全部 5 大自治工坊的静态契约清单。
func WorkshopFeatureContracts() []contract.FeatureContract {
	return []contract.FeatureContract{
		vision.Contract(),
		doc.Contract(),
		media.Contract(),
		sysgeek.Contract(),
		engines.Contract(),
	}
}

// AllRPCSchemas 汇聚 Boundless 底座与全部 5 大工坊的 JSON-RPC 契约。
func AllRPCSchemas() []contract.RPCSchemaEntry {
	out := make([]contract.RPCSchemaEntry, 0, len(CoreRPCSchemaCatalog)+80)
	out = append(out, CoreRPCSchemaCatalog...)
	for _, fc := range WorkshopFeatureContracts() {
		out = append(out, fc.RPCSchemas...)
	}
	return out
}

// ValidateFeatureContracts 校验各工坊契约的命名空间前缀与全局唯一性。
func ValidateFeatureContracts() []string {
	var errs []string
	seenMethods := make(map[string]string, len(CoreRPCSchemaCatalog)+80)
	seenTopics := make(map[string]string, len(CoreEventTopicCatalog)+8)
	seenTraces := make(map[string]string, len(persistence.DefaultOperationTraceValues)+64)

	for _, entry := range CoreRPCSchemaCatalog {
		if prev, dup := seenMethods[entry.Method]; dup {
			errs = append(errs, fmt.Sprintf("RPC 方法重复声明 (%s): %s 与 core", entry.Method, prev))
		}
		seenMethods[entry.Method] = "core"
	}
	for _, ev := range CoreEventTopicCatalog {
		if prev, dup := seenTopics[ev.Topic]; dup {
			errs = append(errs, fmt.Sprintf("Event 主题重复声明 (%s): %s 与 core", ev.Topic, prev))
		}
		seenTopics[ev.Topic] = "core"
	}
	for k := range persistence.DefaultOperationTraceValues {
		seenTraces[k] = "core"
	}

	for _, fc := range WorkshopFeatureContracts() {
		for _, entry := range fc.RPCSchemas {
			if !hasAnyPrefix(entry.Method, fc.RPCPrefixes) {
				errs = append(errs, fmt.Sprintf("工坊 %s 声明了越界 RPC 方法 %q（合法前缀: %v）", fc.ID, entry.Method, fc.RPCPrefixes))
			}
			if prev, dup := seenMethods[entry.Method]; dup {
				errs = append(errs, fmt.Sprintf("RPC 方法重复声明 (%s): %s 与 %s", entry.Method, prev, fc.ID))
			}
			seenMethods[entry.Method] = fc.ID
		}
		for _, ev := range fc.EventTopics {
			if !hasAnyPrefix(ev.Topic, fc.RPCPrefixes) {
				errs = append(errs, fmt.Sprintf("工坊 %s 声明了越界 Event 主题 %q（合法前缀: %v）", fc.ID, ev.Topic, fc.RPCPrefixes))
			}
			if prev, dup := seenTopics[ev.Topic]; dup {
				errs = append(errs, fmt.Sprintf("Event 主题重复声明 (%s): %s 与 %s", ev.Topic, prev, fc.ID))
			}
			seenTopics[ev.Topic] = fc.ID
		}
		if fc.Trace != nil {
			wantPrefix := fc.Trace.Prefix + "."
			for k := range fc.Trace.Defaults {
				if !strings.HasPrefix(k, wantPrefix) {
					errs = append(errs, fmt.Sprintf("工坊 %s 声明了越界 OperationTrace 键 %q（合法前缀: %q）", fc.ID, k, wantPrefix))
				}
				if prev, dup := seenTraces[k]; dup {
					errs = append(errs, fmt.Sprintf("OperationTrace 键重复声明 (%s): %s 与 %s", k, prev, fc.ID))
				}
				seenTraces[k] = fc.ID
			}
		}
	}
	return errs
}

func hasAnyPrefix(value string, prefixes []string) bool {
	for _, p := range prefixes {
		if strings.HasPrefix(value, p) {
			return true
		}
	}
	return false
}

// RuntimeConfig 配置独立运行的 Boundless 守护实例。
type RuntimeConfig struct {
	CustomDataRoot   string
	CustomEnginesDir string
	ListenAddr       string
	SessionToken     string
	RequireToken     bool
	StaticFS         fs.FS
	MirrorPrefix     string
}

// BoundlessRuntime 是无界（Boundless）纯 Go 守护进程的唯一组合根。
type BoundlessRuntime struct {
	Paths         foundation.AppPaths
	Store         *persistence.Store
	Logger        *logging.Logger
	HTTPClient    *netutil.Client
	JobManager    *jobs.Manager
	EngineRuntime *engines.Runtime
	VisionRuntime *vision.Runtime
	DocRuntime    *doc.Runtime
	MediaRuntime  *media.Runtime
	SysGeekRuntime *sysgeek.Runtime
	IPCServer     *IPCServer

	shutdownOnce sync.Once
}

func NewBoundlessRuntime(cfg RuntimeConfig) (*BoundlessRuntime, error) {
	paths, err := foundation.ResolveAppPaths(cfg.CustomDataRoot, cfg.CustomEnginesDir)
	if err != nil {
		return nil, err
	}
	store, err := persistence.OpenStore(paths.DBPath)
	if err != nil {
		return nil, err
	}
	logger := logging.NewLogger(1000)
	httpClient := netutil.NewClient(10 * time.Minute)

	rt := &BoundlessRuntime{
		Paths:      paths,
		Store:      store,
		Logger:     logger,
		HTTPClient: httpClient,
	}

	rt.IPCServer = NewIPCServer(IPCServerConfig{
		ListenAddr:   cfg.ListenAddr,
		DataDir:      paths.DataDir,
		StageDir:     filepath.Join(paths.TempDir, "staged"),
		SessionToken: cfg.SessionToken,
		RequireToken: cfg.RequireToken,
		StaticFS:     cfg.StaticFS,
		ManifestProvider: func() BoundlessManifest {
			return BuildManifest(foundation.AppVersion(), true)
		},
		HealthExtra: func() map[string]any {
			return map[string]any{
				"version":     foundation.AppVersion(),
				"activeJobs":  rt.ActiveWorkCount(),
				"enginesDir":  paths.EnginesDir,
			}
		},
	})

	for _, fc := range WorkshopFeatureContracts() {
		if fc.Trace != nil {
			if err = store.RegisterTraceNamespace(*fc.Trace); err != nil {
				_ = store.Close()
				return nil, fmt.Errorf("注册工坊 %s OperationTrace 命名空间失败: %w", fc.ID, err)
			}
		}
		if len(fc.CORSHeaders) > 0 {
			rt.IPCServer.AllowCORSHeaders(fc.CORSHeaders...)
		}
	}

	broadcast := func(topic string, payload any) {
		rt.IPCServer.Broadcast(topic, payload)
	}

	rt.JobManager = jobs.NewManager(store, 3, broadcast)
	mirror := strings.TrimSpace(cfg.MirrorPrefix)
	rt.EngineRuntime = engines.NewRuntime(
		paths,
		store,
		httpClient,
		rt.JobManager,
		logger,
		func() string { return mirror },
		broadcast,
	)
	rt.VisionRuntime = vision.NewRuntime(rt.EngineRuntime.ResolveBinary, rt.JobManager, logger)
	rt.VisionRuntime.SetStore(store)
	rt.DocRuntime = doc.NewRuntime(rt.EngineRuntime.ResolveBinary, logger)
	rt.MediaRuntime = media.NewRuntime(rt.EngineRuntime.ResolveBinary, rt.EngineRuntime.ResolveModelDir, rt.JobManager, logger, paths.TempDir)
	rt.SysGeekRuntime = sysgeek.NewRuntime(paths, store, logger)
	rt.SysGeekRuntime.SetBinaryResolver(rt.EngineRuntime.ResolveBinary)

	rt.registerCoreRPC()
	rt.EngineRuntime.RegisterRPC(rt.IPCServer)
	rt.VisionRuntime.RegisterRPC(rt.IPCServer)
	rt.DocRuntime.RegisterRPC(rt.IPCServer)
	rt.MediaRuntime.RegisterRPC(rt.IPCServer)
	rt.SysGeekRuntime.RegisterRPC(rt.IPCServer)

	if err = rt.IPCServer.Start(); err != nil {
		_ = rt.Shutdown(context.Background())
		return nil, err
	}

	logger.Info("runtime", "Boundless 无界本地运行时就绪 (v%s, %s)", foundation.AppVersion(), rt.IPCServer.BaseURL())
	return rt, nil
}

func (r *BoundlessRuntime) ActiveWorkCount() int {
	n := 0
	if r.JobManager != nil {
		n += r.JobManager.ActiveCount()
	}
	if r.SysGeekRuntime != nil && r.SysGeekRuntime.LANShareStatus().Running {
		n++
	}
	return n
}

func (r *BoundlessRuntime) VerifyCatalogAlignment() error {
	if contractErrs := ValidateFeatureContracts(); len(contractErrs) > 0 {
		return fmt.Errorf("工坊契约校验失败: %s", strings.Join(contractErrs, "; "))
	}
	registered := make(map[string]struct{})
	for _, m := range r.IPCServer.RegisteredMethods() {
		registered[m] = struct{}{}
	}
	allSchemas := AllRPCSchemas()
	catalogSet := make(map[string]struct{}, len(allSchemas))
	for _, entry := range allSchemas {
		catalogSet[entry.Method] = struct{}{}
		if _, ok := registered[entry.Method]; !ok {
			return fmt.Errorf("RPC 目录中声明了 %s，但后台未注册", entry.Method)
		}
	}
	for m := range registered {
		if _, ok := catalogSet[m]; !ok {
			return fmt.Errorf("后台注册了未声明的 RPC 方法: %s", m)
		}
	}
	return nil
}

// Shutdown 按逆依赖顺序优雅停机：先停接流 -> 停工坊 -> 排空任务 -> 关闭 HTTP 连接 -> 关闭 SQLite。
func (r *BoundlessRuntime) Shutdown(ctx context.Context) error {
	var firstErr error
	r.shutdownOnce.Do(func() {
		if r.IPCServer != nil {
			if err := r.IPCServer.Shutdown(ctx); err != nil && firstErr == nil {
				firstErr = err
			}
		}
		if r.SysGeekRuntime != nil {
			_ = r.SysGeekRuntime.Shutdown(ctx)
		}
		if r.JobManager != nil {
			if err := r.JobManager.Shutdown(ctx); err != nil && firstErr == nil {
				firstErr = err
			}
		}
		if r.HTTPClient != nil {
			r.HTTPClient.CloseIdleConnections()
		}
		if r.Store != nil {
			if err := r.Store.Close(); err != nil && firstErr == nil {
				firstErr = err
			}
		}
	})
	return firstErr
}
