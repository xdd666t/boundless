package engines

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sync/atomic"
	"time"

	netutil "github.com/xdd666t/boundless/backend/internal/core/http"
	"github.com/xdd666t/boundless/backend/internal/core/jobs"
)

// ModelSpec 描述受管离线 AI 权重模型（如 Sherpa-ONNX SenseVoice / Silero VAD）。
type ModelSpec struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	EngineID      string   `json:"engineId"`
	Category      string   `json:"category"` // "media" | "vision" | "doc"
	Summary       string   `json:"summary"`
	License       string   `json:"license"`
	ApproxSizeMB  int      `json:"approxSizeMB"`
	DownloadURL   string   `json:"downloadUrl"`
	ArchiveName   string   `json:"archiveName"`
	RequiredFiles []string `json:"requiredFiles"`
}

// ModelStatusSnapshot 返回给前端的模型就绪状态与本地目录路径。
type ModelStatusSnapshot struct {
	Spec         ModelSpec `json:"spec"`
	Status       string    `json:"status"` // "ready" | "not_installed" | "installing" | "error"
	ModelDir     string    `json:"modelDir"`
	DiskBytes    int64     `json:"diskBytes"`
	InstallJobID string    `json:"installJobId,omitempty"`
	LastError    string    `json:"lastError,omitempty"`
	CanUninstall bool      `json:"canUninstall"`
}

// BuiltinModelCatalog 列出 Mote 一键托管的官方离线推理权重清单。
var BuiltinModelCatalog = []ModelSpec{
	{
		ID:            "sherpa-sensevoice-zh-en",
		Name:          "SenseVoice-Small (中英日韩粤 INT8)",
		EngineID:      "sherpa-onnx",
		Category:      "media",
		Summary:       "阿里通义开源多语种离线语音识别模型（量化 INT8），支持中英混说与自动标点。",
		License:       "Apache-2.0",
		ApproxSizeMB:  158,
		DownloadURL:   "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09.tar.bz2",
		ArchiveName:   "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09.tar.bz2",
		RequiredFiles: []string{"model.int8.onnx", "tokens.txt"},
	},
	{
		ID:            "sherpa-silero-vad",
		Name:          "Silero VAD 语音断句模型",
		EngineID:      "sherpa-onnx",
		Category:      "media",
		Summary:       "轻量人声活动检测模型，配合长录音自动切分生成 SRT/VTT 字幕时间轴。",
		License:       "MIT",
		ApproxSizeMB:  2,
		DownloadURL:   "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx",
		ArchiveName:   "silero_vad.onnx",
		RequiredFiles: []string{"silero_vad.onnx"},
	},
}

func (r *Runtime) modelsRootDir() string {
	return filepath.Join(r.paths.EnginesDir, "_models")
}

func (r *Runtime) probeModelsLocked(installCopy, errCopy map[string]string) []ModelStatusSnapshot {
	out := make([]ModelStatusSnapshot, 0, len(BuiltinModelCatalog))
	for _, spec := range BuiltinModelCatalog {
		snap := ModelStatusSnapshot{
			Spec:         spec,
			Status:       "not_installed",
			InstallJobID: installCopy["model:"+spec.ID],
			LastError:    errCopy["model:"+spec.ID],
		}
		if snap.InstallJobID != "" {
			snap.Status = "installing"
			out = append(out, snap)
			continue
		}
		dir := filepath.Join(r.modelsRootDir(), spec.ID)
		if resolved := findModelDirContaining(dir, spec.RequiredFiles); resolved != "" {
			snap.Status = "ready"
			snap.ModelDir = resolved
			snap.DiskBytes = dirSizeBytes(dir)
			snap.CanUninstall = true
		} else if snap.LastError != "" {
			snap.Status = "error"
		}
		out = append(out, snap)
	}
	return out
}

// ResolveModelDir 返回已就绪离线模型的包含所需权重文件的真实目录。
func (r *Runtime) ResolveModelDir(modelID string) (string, bool) {
	spec, ok := findModelSpec(modelID)
	if !ok {
		return "", false
	}
	r.pruneFinishedInstalls()
	r.mu.RLock()
	installing := r.installing["model:"+spec.ID] != ""
	r.mu.RUnlock()
	if installing {
		return "", false
	}
	dir := filepath.Join(r.modelsRootDir(), spec.ID)
	resolved := findModelDirContaining(dir, spec.RequiredFiles)
	return resolved, resolved != ""
}

// InstallModel 异步拉取、防爆解压并校验指定离线 AI 模型。
func (r *Runtime) InstallModel(modelID string) (jobs.JobRecord, error) {
	spec, ok := findModelSpec(modelID)
	if !ok {
		return jobs.JobRecord{}, fmt.Errorf("未知离线模型标识: %s", modelID)
	}
	lockKey := "model:" + spec.ID
	r.pruneFinishedInstalls()
	r.mu.Lock()
	if existing := r.installing[lockKey]; existing != "" {
		r.mu.Unlock()
		return jobs.JobRecord{}, fmt.Errorf("%s 正在下载安装中", spec.Name)
	}
	r.installing[lockKey] = installPendingMarker
	r.mu.Unlock()

	var finished atomic.Bool
	jobRec := r.jobManager.Submit("engine.installModel", "下载模型 · "+spec.Name, func(ctx context.Context, report jobs.Reporter) (string, error) {
		defer func() {
			finished.Store(true)
			r.mu.Lock()
			delete(r.installing, lockKey)
			r.mu.Unlock()
			r.Rescan()
		}()

		urls := buildCandidateURLs(spec.DownloadURL, r.mirrorPrefix())
		tmpFile := filepath.Join(r.paths.TempDir, fmt.Sprintf("model-%s-%d-%s", spec.ID, time.Now().UnixNano(), sanitizeArchiveFileName(spec.ArchiveName)))
		defer func() { _ = os.Remove(tmpFile) }()

		report(10, "下载官方离线模型", spec.ArchiveName)
		_, err := r.httpClient.DownloadFile(ctx, netutil.DownloadOptions{
			URLs:     urls,
			DestPath: tmpFile,
			OnProgress: func(downloaded, total int64) {
				mb := float64(downloaded) / (1024 * 1024)
				if total > 0 {
					pct := 10 + int(float64(downloaded)/float64(total)*72.0)
					report(pct, "下载权重中", fmt.Sprintf("%.1f / %.1f MB", mb, float64(total)/(1024*1024)))
					return
				}
				report(10, "下载权重中", fmt.Sprintf("已下载 %.1f MB", mb))
			},
		})
		if err != nil {
			return "", r.handleInstallErr(lockKey, ctx, err)
		}

		report(86, "安全解压与校验权重", spec.ID)
		stageDir := filepath.Join(r.modelsRootDir(), spec.ID+".staging")
		_ = os.RemoveAll(stageDir)
		if mkErr := os.MkdirAll(stageDir, 0o755); mkErr != nil {
			return "", r.handleInstallErr(lockKey, ctx, mkErr)
		}
		defer func() { _ = os.RemoveAll(stageDir) }()

		if err = r.extractOrStageFile(ctx, tmpFile, spec.ArchiveName, stageDir, 0o644); err != nil {
			return "", r.handleInstallErr(lockKey, ctx, err)
		}

		if findModelDirContaining(stageDir, spec.RequiredFiles) == "" {
			err = fmt.Errorf("模型包缺少预期文件 (%v)", spec.RequiredFiles)
			return "", r.handleInstallErr(lockKey, ctx, err)
		}

		finalDir := filepath.Join(r.modelsRootDir(), spec.ID)
		if err = swapDirAtomically(stageDir, finalDir); err != nil {
			return "", r.handleInstallErr(lockKey, ctx, err)
		}
		r.setLastError(lockKey, "")
		return findModelDirContaining(finalDir, spec.RequiredFiles), nil
	})

	r.mu.Lock()
	if !finished.Load() && r.installing[lockKey] == installPendingMarker {
		r.installing[lockKey] = jobRec.ID
	}
	r.mu.Unlock()
	r.Rescan()
	return jobRec, nil
}

// UninstallModel 删除受管离线模型目录并释放磁盘空间。
func (r *Runtime) UninstallModel(modelID string) (EngineHubSnapshot, error) {
	spec, ok := findModelSpec(modelID)
	if !ok {
		return r.Snapshot(), fmt.Errorf("未知离线模型标识: %s", modelID)
	}
	lockKey := "model:" + spec.ID
	r.pruneFinishedInstalls()
	r.mu.RLock()
	installing := r.installing[lockKey] != ""
	r.mu.RUnlock()
	if installing {
		return r.Snapshot(), fmt.Errorf("%s 正在下载安装中，请先取消任务后再卸载", spec.Name)
	}
	if err := os.RemoveAll(filepath.Join(r.modelsRootDir(), spec.ID)); err != nil {
		return r.Snapshot(), err
	}
	r.setLastError(lockKey, "")
	return r.Rescan(), nil
}

func findModelSpec(id string) (ModelSpec, bool) {
	for _, s := range BuiltinModelCatalog {
		if s.ID == id {
			return s, true
		}
	}
	return ModelSpec{}, false
}

func findModelDirContaining(root string, required []string) string {
	if _, err := os.Stat(root); err != nil || len(required) == 0 {
		return ""
	}
	var found string
	_ = filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err != nil || !d.IsDir() || found != "" {
			return nil
		}
		allOK := true
		for _, req := range required {
			info, sErr := os.Stat(filepath.Join(p, req))
			if sErr != nil || info.IsDir() {
				allOK = false
				break
			}
		}
		if allOK {
			found = p
			return filepath.SkipAll
		}
		return nil
	})
	return found
}
