package sysgeek

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"sync"

	"github.com/xdd666t/boundless/backend/internal/core/foundation"
	"github.com/xdd666t/boundless/backend/internal/core/logging"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
)

type renameUndoEntry struct {
	OldPath string `json:"oldPath"`
	NewPath string `json:"newPath"`
}

type EngineAvailability struct {
	SevenZipReady bool `json:"sevenZipReady"`
	RipgrepReady  bool `json:"ripgrepReady"`
	CzkawkaReady  bool `json:"czkawkaReady"`
}

type Runtime struct {
	mu            sync.RWMutex
	paths         foundation.AppPaths
	store         *persistence.Store
	logger        *logging.Logger
	resolveBinary func(engineID string) (string, bool)
	lastRenameLog []renameUndoEntry
	lanServer     *lanShareServer
}

func NewRuntime(paths foundation.AppPaths, store *persistence.Store, logger *logging.Logger) *Runtime {
	return &Runtime{
		paths:     paths,
		store:     store,
		logger:    logger,
		lanServer: &lanShareServer{},
	}
}

func (r *Runtime) SetBinaryResolver(fn func(engineID string) (string, bool)) {
	r.mu.Lock()
	r.resolveBinary = fn
	r.mu.Unlock()
}

func (r *Runtime) lookupBinary(id string) (string, bool) {
	r.mu.RLock()
	fn := r.resolveBinary
	r.mu.RUnlock()
	if fn == nil {
		return "", false
	}
	return fn(id)
}

func (r *Runtime) Availability() EngineAvailability {
	_, sz := r.lookupBinary("7zz")
	_, rg := r.lookupBinary("ripgrep")
	_, cz := r.lookupBinary("czkawka-cli")
	return EngineAvailability{
		SevenZipReady: sz,
		RipgrepReady:  rg,
		CzkawkaReady:  cz,
	}
}

func randomBatchToken() string {
	var b [6]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

// runTwoPhaseRenames 先将全部待改名文件移至同目录唯一临时名，再统一落盘目标名。
// 这样可安全处理链式改名 (1->2, 2->3)、循环互换 (a<->b) 与 Windows 仅大小写变更，避免覆盖原文件。
func runTwoPhaseRenames(pairs []renameUndoEntry) ([]renameUndoEntry, error) {
	if len(pairs) == 0 {
		return nil, nil
	}
	token := randomBatchToken()
	staged := make([]struct {
		oldPath string
		tmpPath string
		newPath string
	}, 0, len(pairs))

	for i, p := range pairs {
		tmpPath := filepath.Join(filepath.Dir(p.OldPath), fmt.Sprintf(".mote-ren-%s-%d.tmp", token, i))
		if err := os.Rename(p.OldPath, tmpPath); err != nil {
			for j := len(staged) - 1; j >= 0; j-- {
				_ = os.Rename(staged[j].tmpPath, staged[j].oldPath)
			}
			return nil, fmt.Errorf("暂存重命名 %s 失败: %w", filepath.Base(p.OldPath), err)
		}
		staged = append(staged, struct {
			oldPath string
			tmpPath string
			newPath string
		}{oldPath: p.OldPath, tmpPath: tmpPath, newPath: p.NewPath})
	}

	done := make([]renameUndoEntry, 0, len(staged))
	for i, s := range staged {
		if err := os.Rename(s.tmpPath, s.newPath); err != nil {
			// 回滚已落盘文件到临时名，再把全部临时名还原为原名
			for j := len(done) - 1; j >= 0; j-- {
				_ = os.Rename(done[j].NewPath, staged[j].tmpPath)
			}
			for j := len(staged) - 1; j >= 0; j-- {
				_ = os.Rename(staged[j].tmpPath, staged[j].oldPath)
			}
			return nil, fmt.Errorf("重命名 %s -> %s 失败: %w", filepath.Base(s.oldPath), filepath.Base(s.newPath), err)
		}
		done = append(done, renameUndoEntry{OldPath: s.oldPath, NewPath: s.newPath})
		_ = i
	}
	return done, nil
}

// ExecuteBatchRename 按预览计划执行批量重命名，并保存可逆撤销事务日志。
func (r *Runtime) ExecuteBatchRename(req RenamePlanRequest) (int, error) {
	items, err := PreviewBatchRename(req)
	if err != nil {
		return 0, err
	}
	pairs := make([]renameUndoEntry, 0, len(items))
	for _, item := range items {
		if item.Conflict {
			if item.Reason != "" {
				return 0, fmt.Errorf("检测到重命名冲突/非法文件名 (%s: %s)，已中止执行防止覆盖", item.NewName, item.Reason)
			}
			return 0, fmt.Errorf("检测到目标文件名冲突 (%s)，已中止执行防止覆盖", item.NewName)
		}
		if !item.Changed {
			continue
		}
		newPath := filepath.Join(filepath.Dir(item.OldPath), item.NewName)
		pairs = append(pairs, renameUndoEntry{OldPath: item.OldPath, NewPath: newPath})
	}
	if len(pairs) == 0 {
		return 0, nil
	}
	undo, err := runTwoPhaseRenames(pairs)
	if err != nil {
		return 0, err
	}
	r.mu.Lock()
	r.lastRenameLog = undo
	r.mu.Unlock()
	return len(undo), nil
}

// UndoLastRename 一键完整回滚最近一次批量重命名。
func (r *Runtime) UndoLastRename() (int, error) {
	r.mu.Lock()
	undo := append([]renameUndoEntry(nil), r.lastRenameLog...)
	r.mu.Unlock()
	if len(undo) == 0 {
		return 0, fmt.Errorf("暂无可撤销的重命名记录")
	}
	reversePairs := make([]renameUndoEntry, 0, len(undo))
	for i := len(undo) - 1; i >= 0; i-- {
		reversePairs = append(reversePairs, renameUndoEntry{
			OldPath: undo[i].NewPath,
			NewPath: undo[i].OldPath,
		})
	}
	restored, err := runTwoPhaseRenames(reversePairs)
	if err != nil {
		return 0, fmt.Errorf("回滚失败: %w", err)
	}
	r.mu.Lock()
	r.lastRenameLog = nil
	r.mu.Unlock()
	return len(restored), nil
}

func (r *Runtime) StartLANShare(shareDir string, port int, allowUpload bool) (LANShareStatus, error) {
	return r.lanServer.Start(shareDir, port, allowUpload)
}

func (r *Runtime) StopLANShare(ctx context.Context) LANShareStatus {
	return r.lanServer.Stop(ctx)
}

func (r *Runtime) LANShareStatus() LANShareStatus {
	return r.lanServer.Status()
}

func (r *Runtime) SetLANSharedText(text string) LANShareStatus {
	return r.lanServer.SetSharedText(text)
}

func (r *Runtime) Shutdown(ctx context.Context) error {
	r.lanServer.Stop(ctx)
	return nil
}
