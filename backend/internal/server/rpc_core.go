package server

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/contract"
	"github.com/xdd666t/boundless/backend/internal/core/foundation"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
	"github.com/xdd666t/boundless/backend/internal/core/platform"
)

// CoreRPCSchemaCatalog 声明 Boundless 无界守护进程核心底座的 JSON-RPC 契约。
var CoreRPCSchemaCatalog = []contract.RPCSchemaEntry{
	{Method: "host.status", ReqTS: "Record<string, never>", RespTS: "{ appVersion: string; platformKey: string; httpBaseUrl: string; nativeBackend: boolean; enginesDir: string; dataDir: string }"},
	{Method: "host.openPath", ReqTS: "{ path: string }", RespTS: "{ ok: boolean }"},
	{Method: "host.showInFolder", ReqTS: "{ path: string }", RespTS: "{ ok: boolean }"},
	{Method: "host.openExternal", ReqTS: "{ url: string }", RespTS: "{ ok: boolean }"},
	{Method: "host.pickFile", ReqTS: "{ title?: string; defaultDir?: string }", RespTS: "{ path: string | null }"},
	{Method: "host.pickFiles", ReqTS: "{ title?: string; defaultDir?: string; extensions?: string[] }", RespTS: "{ paths: string[] }"},
	{Method: "host.pickDirectory", ReqTS: "{ title?: string; defaultDir?: string }", RespTS: "{ path: string | null }"},
	{Method: "host.saveFileAs", ReqTS: "{ sourcePath: string; title?: string; defaultName?: string }", RespTS: "{ savedPath: string | null }"},
	{Method: "host.writeClipboard", ReqTS: "{ text: string }", RespTS: "{ ok: boolean }"},
	{Method: "host.readClipboard", ReqTS: "Record<string, never>", RespTS: "{ text: string }"},
	{Method: "host.registerLocalFiles", ReqTS: "{ paths: string[] }", RespTS: "{ files: unknown[] }"},
	{Method: "host.moveToTrash", ReqTS: "{ paths: string[] }", RespTS: "{ trashed: number }"},
	{Method: "trace.snapshot", ReqTS: "Record<string, never>", RespTS: "Record<string, string>"},
	{Method: "trace.writeBatch", ReqTS: "{ updates: Record<string, string> }", RespTS: "Record<string, string>"},
	{Method: "jobs.snapshot", ReqTS: "Record<string, never>", RespTS: "{ jobs: unknown[]; activeCount: number }"},
	{Method: "jobs.cancel", ReqTS: "{ jobId: string }", RespTS: "{ cancelled: boolean }"},
	{Method: "jobs.clearCompleted", ReqTS: "Record<string, never>", RespTS: "{ removed: number }"},
	{Method: "diagnostics.queryLogs", ReqTS: "{ level?: string; scope?: string; keyword?: string; limit?: number }", RespTS: "{ entries: unknown[] }"},
	{Method: "diagnostics.clearLogs", ReqTS: "Record<string, never>", RespTS: "{ ok: boolean }"},
}

// CoreEventTopicCatalog 声明 Boundless 核心事件主题。
var CoreEventTopicCatalog = []contract.EventTopicEntry{
	{Topic: "jobs.updated", PayloadTS: "Record<string, unknown>"},
	{Topic: "jobs.snapshot", PayloadTS: "Record<string, unknown>"},
}

func (r *BoundlessRuntime) registerCoreRPC() {
	reg := r.IPCServer.Register

	reg("host.status", func(_ context.Context, _ json.RawMessage) (any, error) {
		return map[string]any{
			"appVersion":    foundation.AppVersion(),
			"platformKey":   platform.PlatformKey(),
			"httpBaseUrl":   r.IPCServer.BaseURL(),
			"nativeBackend": true,
			"enginesDir":    r.Paths.EnginesDir,
			"dataDir":       r.Paths.DataDir,
		}, nil
	})
	reg("host.openPath", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Path string `json:"path"` }](raw)
		if err != nil {
			return nil, err
		}
		return map[string]any{"ok": true}, foundation.OpenPath(p.Path)
	})
	reg("host.showInFolder", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Path string `json:"path"` }](raw)
		if err != nil {
			return nil, err
		}
		return map[string]any{"ok": true}, foundation.ShowItemInFolder(p.Path)
	})
	reg("host.openExternal", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ URL string `json:"url"` }](raw)
		if err != nil {
			return nil, err
		}
		return map[string]any{"ok": true}, foundation.OpenExternalURL(p.URL)
	})
	reg("host.pickFile", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			Title      string `json:"title"`
			DefaultDir string `json:"defaultDir"`
		}](raw)
		if err != nil {
			return nil, err
		}
		files, pickErr := foundation.PickFiles(p.Title, p.DefaultDir, false, nil)
		if pickErr != nil {
			return nil, pickErr
		}
		if len(files) == 0 {
			return map[string]any{"path": nil}, nil
		}
		return map[string]any{"path": files[0]}, nil
	})
	reg("host.pickFiles", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			Title      string   `json:"title"`
			DefaultDir string   `json:"defaultDir"`
			Extensions []string `json:"extensions"`
		}](raw)
		if err != nil {
			return nil, err
		}
		var filters []foundation.FileFilter
		if len(p.Extensions) > 0 {
			filters = []foundation.FileFilter{{Name: "支持的文件", Extensions: p.Extensions}}
		}
		files, pickErr := foundation.PickFiles(p.Title, p.DefaultDir, true, filters)
		if pickErr != nil {
			return nil, pickErr
		}
		if files == nil {
			return map[string]any{"paths": []string{}}, nil
		}
		return map[string]any{"paths": files}, nil
	})
	reg("host.pickDirectory", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			Title      string `json:"title"`
			DefaultDir string `json:"defaultDir"`
		}](raw)
		if err != nil {
			return nil, err
		}
		dirs, pickErr := foundation.PickDirectories(p.Title, p.DefaultDir, false)
		if pickErr != nil {
			return nil, pickErr
		}
		if len(dirs) == 0 {
			return map[string]any{"path": nil}, nil
		}
		return map[string]any{"path": dirs[0]}, nil
	})
	reg("host.saveFileAs", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			SourcePath  string `json:"sourcePath"`
			Title       string `json:"title"`
			DefaultName string `json:"defaultName"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return saveFileAsWithDialog(p.SourcePath, p.Title, p.DefaultName, foundation.SaveFileDialog)
	})
	reg("host.writeClipboard", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Text string `json:"text"` }](raw)
		if err != nil {
			return nil, err
		}
		if err := foundation.WriteClipboardText(p.Text); err != nil {
			return nil, err
		}
		return map[string]any{"ok": true}, nil
	})
	reg("host.readClipboard", func(_ context.Context, _ json.RawMessage) (any, error) {
		return map[string]any{"text": foundation.ReadClipboardText()}, nil
	})
	reg("host.registerLocalFiles", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Paths []string `json:"paths"` }](raw)
		if err != nil {
			return nil, err
		}
		return map[string]any{"files": r.IPCServer.RegisterLocalFiles(p.Paths)}, nil
	})
	reg("host.moveToTrash", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Paths []string `json:"paths"` }](raw)
		if err != nil {
			return nil, err
		}
		if err = platform.MoveToTrash(p.Paths); err != nil {
			return nil, err
		}
		return map[string]any{"trashed": len(p.Paths)}, nil
	})

	reg("trace.snapshot", func(_ context.Context, _ json.RawMessage) (any, error) {
		return r.Store.TraceSnapshot(), nil
	})
	reg("trace.writeBatch", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			Updates map[string]string `json:"updates"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.Store.WriteTraceBatch(ctx, p.Updates, time.Now().UnixMilli())
	})

	reg("jobs.snapshot", func(_ context.Context, _ json.RawMessage) (any, error) {
		return map[string]any{
			"jobs":        r.JobManager.Snapshot(),
			"activeCount": r.JobManager.ActiveCount(),
		}, nil
	})
	reg("jobs.cancel", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ JobID string `json:"jobId"` }](raw)
		if err != nil {
			return nil, err
		}
		return map[string]any{"cancelled": r.JobManager.Cancel(p.JobID)}, nil
	})
	reg("jobs.clearCompleted", func(_ context.Context, _ json.RawMessage) (any, error) {
		return map[string]any{"removed": r.JobManager.ClearCompleted()}, nil
	})

	reg("diagnostics.queryLogs", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			Level   string `json:"level"`
			Scope   string `json:"scope"`
			Keyword string `json:"keyword"`
			Limit   int    `json:"limit"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return map[string]any{"entries": r.Logger.Query(p.Level, p.Scope, p.Keyword, p.Limit)}, nil
	})
	reg("diagnostics.clearLogs", func(_ context.Context, _ json.RawMessage) (any, error) {
		r.Logger.Clear()
		return map[string]any{"ok": true}, nil
	})
}

func saveFileAsWithDialog(
	sourcePath string,
	title string,
	defaultName string,
	dialogFn func(title, defaultPath string, filters []foundation.FileFilter) (string, error),
) (any, error) {
	rawSrc := strings.TrimSpace(sourcePath)
	if rawSrc == "" {
		return nil, fmt.Errorf("源文件路径不能为空")
	}
	src := filepath.Clean(rawSrc)
	srcInfo, err := os.Stat(src)
	if err != nil {
		return nil, fmt.Errorf("读取源文件信息失败: %w", err)
	}
	if srcInfo.IsDir() {
		return nil, fmt.Errorf("源路径为目录而非文件: %s", src)
	}
	defPath := defaultName
	if defPath == "" {
		defPath = filepath.Base(src)
	}
	dest, err := dialogFn(title, defPath, nil)
	if err != nil {
		return nil, err
	}
	if dest == "" {
		return map[string]any{"savedPath": nil}, nil
	}
	cleanDest := filepath.Clean(dest)
	if isSameExistingFile(src, srcInfo, cleanDest) {
		return map[string]any{"savedPath": cleanDest}, nil
	}
	if err = copyFileAtomic(src, cleanDest); err != nil {
		return nil, err
	}
	return map[string]any{"savedPath": cleanDest}, nil
}

func isSameExistingFile(src string, srcInfo os.FileInfo, dest string) bool {
	if persistence.IsSameFilePath(src, dest) {
		return true
	}
	if destInfo, err := os.Stat(dest); err == nil && os.SameFile(srcInfo, destInfo) {
		return true
	}
	return false
}

func copyFileAtomic(srcPath, destPath string) error {
	in, err := os.Open(srcPath)
	if err != nil {
		return fmt.Errorf("打开源文件失败: %w", err)
	}
	defer in.Close()

	dir := filepath.Dir(destPath)
	if err = os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("创建目标目录失败 (%s): %w", dir, err)
	}

	tmp, err := os.CreateTemp(dir, ".boundless-save-*.tmp")
	if err != nil {
		return fmt.Errorf("创建临时文件失败 (%s): %w", dir, err)
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	if runtime.GOOS != "windows" {
		if chmodErr := tmp.Chmod(0o644); chmodErr != nil {
			_ = tmp.Close()
			return fmt.Errorf("设置临时文件权限失败: %w", chmodErr)
		}
	}
	if _, copyErr := io.Copy(tmp, in); copyErr != nil {
		_ = tmp.Close()
		return fmt.Errorf("流式拷贝文件失败: %w", copyErr)
	}
	if syncErr := tmp.Sync(); syncErr != nil {
		_ = tmp.Close()
		return fmt.Errorf("刷盘临时文件失败: %w", syncErr)
	}
	if closeErr := tmp.Close(); closeErr != nil {
		return fmt.Errorf("关闭临时文件句柄失败: %w", closeErr)
	}
	if renameErr := persistence.RenameFileAtomic(tmpPath, destPath); renameErr != nil {
		return fmt.Errorf("原子替换目标文件失败 (%s): %w", destPath, renameErr)
	}
	cleanup = false

	if runtime.GOOS != "windows" {
		if dirFile, openErr := os.Open(dir); openErr == nil {
			_ = dirFile.Sync()
			_ = dirFile.Close()
		}
	}
	return nil
}
