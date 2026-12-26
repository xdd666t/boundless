package engines

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/foundation"
	netutil "github.com/xdd666t/boundless/backend/internal/core/http"
	"github.com/xdd666t/boundless/backend/internal/core/jobs"
	"github.com/xdd666t/boundless/backend/internal/core/logging"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
	"github.com/xdd666t/boundless/backend/internal/core/platform"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

const (
	enginesNamespace = "engines"
	customPathsKey   = "custom_paths"
)

type EngineHubSnapshot struct {
	PlatformKey    string                 `json:"platformKey"`
	EnginesDir     string                 `json:"enginesDir"`
	TotalDiskBytes int64                  `json:"totalDiskBytes"`
	ReadyCount     int                    `json:"readyCount"`
	TotalCount     int                    `json:"totalCount"`
	Engines        []EngineStatusSnapshot `json:"engines"`
	Models         []ModelStatusSnapshot  `json:"models"`
}

type Runtime struct {
	mu             sync.RWMutex
	scanMu         sync.Mutex
	paths          foundation.AppPaths
	store          *persistence.Store
	httpClient     *netutil.Client
	jobManager     *jobs.Manager
	logger         *logging.Logger
	mirrorFunc     func() string
	onBroadcast    func(topic string, payload any)
	githubAPIBase  string
	exiftoolVerURL string
	exiftoolURLTpl string
	sevenZipFinder func() string
	customPaths    map[string]string
	installing     map[string]string // engineID or "model:<id>" -> jobID
	lastErrors     map[string]string
	cachedSnaps    map[string]EngineStatusSnapshot
	cachedModels   []ModelStatusSnapshot
}

func NewRuntime(
	paths foundation.AppPaths,
	store *persistence.Store,
	httpClient *netutil.Client,
	jobManager *jobs.Manager,
	logger *logging.Logger,
	mirrorFunc func() string,
	onBroadcast func(topic string, payload any),
) *Runtime {
	r := &Runtime{
		paths:       paths,
		store:       store,
		httpClient:  httpClient,
		jobManager:  jobManager,
		logger:      logger,
		mirrorFunc:  mirrorFunc,
		onBroadcast: onBroadcast,
		customPaths: make(map[string]string),
		installing:  make(map[string]string),
		lastErrors:  make(map[string]string),
		cachedSnaps: make(map[string]EngineStatusSnapshot),
	}
	r.loadCustomPaths()
	r.Rescan()
	return r
}

func (r *Runtime) loadCustomPaths() {
	if r.store == nil {
		return
	}
	raw, ok, err := r.store.GetDocument(context.Background(), enginesNamespace, customPathsKey)
	if err != nil || !ok || strings.TrimSpace(raw) == "" {
		return
	}
	var m map[string]string
	if json.Unmarshal([]byte(raw), &m) == nil && m != nil {
		r.customPaths = m
	}
}

func (r *Runtime) saveCustomPaths(ctx context.Context) error {
	if r.store == nil {
		return nil
	}
	r.mu.RLock()
	raw, err := json.Marshal(r.customPaths)
	r.mu.RUnlock()
	if err != nil {
		return err
	}
	return r.store.PutDocument(ctx, enginesNamespace, customPathsKey, string(raw), time.Now().UnixMilli())
}

// pruneFinishedInstalls 清理已终结（如排队时被取消）但未触发 runner 回调的僵尸安装标记。
func (r *Runtime) pruneFinishedInstalls() {
	if r.jobManager == nil {
		return
	}
	r.mu.RLock()
	if len(r.installing) == 0 {
		r.mu.RUnlock()
		return
	}
	snapshotKeys := make(map[string]string, len(r.installing))
	for k, v := range r.installing {
		snapshotKeys[k] = v
	}
	r.mu.RUnlock()

	jobStatus := make(map[string]string)
	for _, rec := range r.jobManager.Snapshot() {
		jobStatus[rec.ID] = rec.Status
	}

	var stale []string
	for key, jobID := range snapshotKeys {
		if jobID == "" || jobID == installPendingMarker {
			continue
		}
		st, exists := jobStatus[jobID]
		if !exists || (st != jobs.StatusQueued && st != jobs.StatusRunning) {
			stale = append(stale, key)
		}
	}
	if len(stale) == 0 {
		return
	}
	r.mu.Lock()
	for _, key := range stale {
		if r.installing[key] == snapshotKeys[key] {
			delete(r.installing, key)
		}
	}
	r.mu.Unlock()
}

// Rescan 重新探测所有受管目录、自定义绑定路径与系统 PATH 中的开源引擎。
func (r *Runtime) Rescan() EngineHubSnapshot {
	r.scanMu.Lock()
	defer r.scanMu.Unlock()

	r.pruneFinishedInstalls()
	platKey := platform.PlatformKey()

	r.mu.RLock()
	customCopy := make(map[string]string, len(r.customPaths))
	for k, v := range r.customPaths {
		customCopy[k] = v
	}
	installCopy := make(map[string]string, len(r.installing))
	for k, v := range r.installing {
		installCopy[k] = v
	}
	errCopy := make(map[string]string, len(r.lastErrors))
	for k, v := range r.lastErrors {
		errCopy[k] = v
	}
	r.mu.RUnlock()

	results := make([]EngineStatusSnapshot, len(BuiltinCatalog))
	sem := make(chan struct{}, maxConcurrentEngineScan)
	var wg sync.WaitGroup
	for i, spec := range BuiltinCatalog {
		wg.Add(1)
		go func(idx int, sp EngineSpec) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			results[idx] = r.probeSingle(sp, platKey, customCopy[sp.ID], installCopy[sp.ID], errCopy[sp.ID])
		}(i, spec)
	}
	wg.Wait()

	next := make(map[string]EngineStatusSnapshot, len(BuiltinCatalog))
	for i, spec := range BuiltinCatalog {
		next[spec.ID] = results[i]
	}
	models := r.probeModelsLocked(installCopy, errCopy)

	r.mu.Lock()
	// 合并扫描期间新发起的 installing 状态，避免并发覆盖
	for id, jobID := range r.installing {
		if strings.HasPrefix(id, "model:") {
			modelID := strings.TrimPrefix(id, "model:")
			for i := range models {
				if models[i].Spec.ID == modelID && jobID != "" {
					models[i].Status = "installing"
					models[i].InstallJobID = jobID
				}
			}
			continue
		}
		if snap, exists := next[id]; exists && jobID != "" {
			snap.Status = "installing"
			snap.InstallJobID = jobID
			next[id] = snap
		}
	}
	r.cachedSnaps = next
	r.cachedModels = models
	r.mu.Unlock()

	hubSnap := r.Snapshot()
	if r.onBroadcast != nil {
		r.onBroadcast("engines.updated", hubSnap)
	}
	return hubSnap
}

func (r *Runtime) probeSingle(spec EngineSpec, platKey, customPath, installJobID, lastErr string) EngineStatusSnapshot {
	canAuto := (spec.GitHubRepo != "" && strings.TrimSpace(spec.AssetPatterns[platKey]) != "") ||
		strings.TrimSpace(spec.DirectURLs[platKey]) != ""
	if spec.Tier == "builtin" {
		return EngineStatusSnapshot{
			Spec:        spec,
			Status:      "builtin",
			Source:      "builtin",
			VersionText: "已内置",
		}
	}

	snap := EngineStatusSnapshot{
		Spec:           spec,
		Status:         "not_installed",
		InstallJobID:   installJobID,
		LastError:      lastErr,
		CanInstallAuto: canAuto,
	}
	if installJobID != "" {
		snap.Status = "installing"
		return snap
	}

	// 1. 优先检查自定义路径（失效时保留 CustomPath 并标记 CustomPathMissing，便于前端提示与清除绑定）
	if trimmed := strings.TrimSpace(customPath); trimmed != "" {
		snap.CustomPath = trimmed
		if info, err := os.Stat(trimmed); err == nil && !info.IsDir() {
			snap.Status = "ready"
			snap.Source = "custom_path"
			snap.BinaryPath = trimmed
			snap.VersionText = r.probeVersionQuick(trimmed, spec.HealthArgs)
			return snap
		}
		snap.CustomPathMissing = true
	}

	// 2. 检查 Mote 托管目录
	managedDir := filepath.Join(r.paths.EnginesDir, spec.ID)
	if binPath := findBinaryInDir(managedDir, spec.BinaryNames); binPath != "" {
		snap.Status = "ready"
		snap.Source = "managed"
		snap.BinaryPath = binPath
		snap.DiskBytes = dirSizeBytes(managedDir)
		snap.VersionText = r.probeVersionQuick(binPath, spec.HealthArgs)
		snap.CanUninstall = true
		return snap
	}

	// 3. 探测系统 PATH 与常见安装目录（零下载直接复用）
	if sysPath := platform.FindExecutable(spec.BinaryNames, platform.EngineInstallHints(spec.ID)); sysPath != "" {
		snap.Status = "ready"
		snap.Source = "system_path"
		snap.BinaryPath = sysPath
		snap.VersionText = r.probeVersionQuick(sysPath, spec.HealthArgs)
		return snap
	}

	if lastErr != "" {
		snap.Status = "error"
	}
	return snap
}

func (r *Runtime) probeVersion(binPath string, args []string) (string, error) {
	if len(args) == 0 {
		return "已就绪", nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	out, err := process.RunOneShot(ctx, process.StartOptions{
		Name:       filepath.Base(binPath),
		Executable: binPath,
		Args:       args,
	})
	if err != nil {
		return "", err
	}
	for _, line := range strings.Split(out, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed != "" {
			return truncateRunes(trimmed, 72), nil
		}
	}
	return "已就绪", nil
}

func (r *Runtime) probeVersionQuick(binPath string, args []string) string {
	ver, err := r.probeVersion(binPath, args)
	if err != nil {
		return "已就绪"
	}
	return ver
}

func isDisallowedEngineExt(filePath string) bool {
	switch strings.ToLower(filepath.Ext(filePath)) {
	case ".txt", ".md", ".json", ".yaml", ".yml", ".log", ".csv":
		return true
	default:
		return false
	}
}

func truncateRunes(s string, maxRunes int) string {
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return s
	}
	return string(runes[:maxRunes]) + "…"
}

func (r *Runtime) Snapshot() EngineHubSnapshot {
	r.mu.RLock()
	defer r.mu.RUnlock()

	list := make([]EngineStatusSnapshot, 0, len(BuiltinCatalog))
	var totalBytes int64
	readyCount := 0
	for _, spec := range BuiltinCatalog {
		s, ok := r.cachedSnaps[spec.ID]
		if !ok {
			s = EngineStatusSnapshot{Spec: spec, Status: "not_installed"}
		}
		totalBytes += s.DiskBytes
		if s.Status == "ready" || s.Status == "builtin" {
			readyCount++
		}
		list = append(list, s)
	}
	modelsCopy := make([]ModelStatusSnapshot, len(r.cachedModels))
	copy(modelsCopy, r.cachedModels)
	for _, m := range modelsCopy {
		totalBytes += m.DiskBytes
	}
	return EngineHubSnapshot{
		PlatformKey:    platform.PlatformKey(),
		EnginesDir:     r.paths.EnginesDir,
		TotalDiskBytes: totalBytes,
		ReadyCount:     readyCount,
		TotalCount:     len(list),
		Engines:        list,
		Models:         modelsCopy,
	}
}

// ResolveBinary 返回某个引擎的当前可用可执行路径（供后台组合根注入到各工坊）。
func (r *Runtime) ResolveBinary(engineID string) (string, bool) {
	r.mu.RLock()
	snap, ok := r.cachedSnaps[engineID]
	installing := r.installing[engineID] != ""
	r.mu.RUnlock()
	if installing {
		return "", false
	}
	if ok && snap.Status == "ready" && snap.BinaryPath != "" {
		return snap.BinaryPath, true
	}
	return "", false
}

// BindCustomPath 将用户本机已有的外部可执行文件绑定到指定引擎。
func (r *Runtime) BindCustomPath(ctx context.Context, engineID, binaryPath string) (EngineHubSnapshot, error) {
	spec, found := findSpec(engineID)
	if !found {
		return r.Snapshot(), fmt.Errorf("未知引擎标识: %s", engineID)
	}
	if spec.Tier == "builtin" {
		return r.Snapshot(), fmt.Errorf("%s 为内置引擎，不支持绑定外部路径", spec.Name)
	}
	trimmed := strings.TrimSpace(binaryPath)
	if trimmed != "" {
		if absPath, absErr := filepath.Abs(trimmed); absErr == nil {
			trimmed = absPath
		}
		info, err := os.Stat(trimmed)
		if err != nil || info.IsDir() {
			return r.Snapshot(), fmt.Errorf("指定的引擎可执行文件不存在: %s", trimmed)
		}
		if len(spec.HealthArgs) > 0 {
			if _, probeErr := r.probeVersion(trimmed, spec.HealthArgs); probeErr != nil {
				return r.Snapshot(), fmt.Errorf("无法执行该文件或版本探测失败，请确认选择的是正确的 %s 程序: %w", spec.Name, probeErr)
			}
		} else if isDisallowedEngineExt(trimmed) {
			return r.Snapshot(), fmt.Errorf("所选文件类型不是可执行程序，请确认选择的是正确的 %s 程序", spec.Name)
		}
	}
	r.mu.Lock()
	if trimmed == "" {
		delete(r.customPaths, spec.ID)
	} else {
		r.customPaths[spec.ID] = trimmed
	}
	delete(r.lastErrors, spec.ID)
	r.mu.Unlock()

	if err := r.saveCustomPaths(ctx); err != nil {
		return r.Snapshot(), err
	}
	return r.Rescan(), nil
}

// Uninstall 仅安全移除 Mote 托管目录下的引擎文件，绝不触碰用户系统目录。
func (r *Runtime) Uninstall(engineID string) (EngineHubSnapshot, error) {
	spec, found := findSpec(engineID)
	if !found {
		return r.Snapshot(), fmt.Errorf("未知引擎标识: %s", engineID)
	}
	if spec.Tier == "builtin" {
		return r.Snapshot(), fmt.Errorf("%s 为内置引擎，无法卸载", spec.Name)
	}
	r.pruneFinishedInstalls()
	r.mu.RLock()
	installing := r.installing[spec.ID] != ""
	r.mu.RUnlock()
	if installing {
		return r.Snapshot(), fmt.Errorf("%s 正在安装中，请先取消安装任务后再卸载", spec.Name)
	}
	managedDir := filepath.Join(r.paths.EnginesDir, spec.ID)
	if err := os.RemoveAll(managedDir); err != nil {
		return r.Snapshot(), fmt.Errorf("清理受管引擎目录失败: %w", err)
	}
	r.mu.Lock()
	delete(r.lastErrors, spec.ID)
	r.mu.Unlock()
	if r.logger != nil {
		r.logger.Info("engines", "已卸载受管引擎 %s", spec.Name)
	}
	return r.Rescan(), nil
}

func (r *Runtime) setLastError(engineID, msg string) {
	r.mu.Lock()
	if msg == "" {
		delete(r.lastErrors, engineID)
	} else {
		r.lastErrors[engineID] = msg
	}
	r.mu.Unlock()
}

func (r *Runtime) mirrorPrefix() string {
	if r.mirrorFunc != nil {
		return strings.TrimRight(strings.TrimSpace(r.mirrorFunc()), "/")
	}
	return ""
}

func buildCandidateURLs(officialURL, mirrorPrefix string) []string {
	if mirrorPrefix != "" {
		return []string{mirrorPrefix + "/" + officialURL, officialURL}
	}
	return []string{officialURL}
}

func findSpec(id string) (EngineSpec, bool) {
	for _, s := range BuiltinCatalog {
		if s.ID == id {
			return s, true
		}
	}
	return EngineSpec{}, false
}

// findBinaryInDir 按 names 声明的优先级顺序在 root 下查找目标可执行文件。
func findBinaryInDir(root string, names []string) string {
	if _, err := os.Stat(root); err != nil || len(names) == 0 {
		return ""
	}
	priority := make(map[string]int, len(names))
	for idx, n := range names {
		lower := strings.ToLower(strings.TrimSpace(n))
		if lower == "" {
			continue
		}
		if _, exists := priority[lower]; !exists {
			priority[lower] = idx
		}
	}
	bestRank := len(names) + 1
	bestPath := ""
	_ = filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if rank, ok := priority[strings.ToLower(d.Name())]; ok && rank < bestRank {
			bestRank = rank
			bestPath = p
			if bestRank == 0 {
				return filepath.SkipAll
			}
		}
		return nil
	})
	return bestPath
}

func dirSizeBytes(root string) int64 {
	var total int64
	_ = filepath.WalkDir(root, func(_ string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if info, statErr := d.Info(); statErr == nil {
			total += info.Size()
		}
		return nil
	})
	return total
}
