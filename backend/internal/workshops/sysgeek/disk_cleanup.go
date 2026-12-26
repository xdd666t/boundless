package sysgeek

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/platform"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

type CleanupScanRequest struct {
	RootDir      string `json:"rootDir"`
	Mode         string `json:"mode"` // "duplicates" | "big_files" | "empty_dirs" | "similar_images"
	MinSizeBytes int64  `json:"minSizeBytes,omitempty"`
}

type CleanupFileItem struct {
	Path      string `json:"path"`
	SizeBytes int64  `json:"sizeBytes"`
	GroupID   string `json:"groupId,omitempty"`
	Detail    string `json:"detail,omitempty"`
}

type CleanupScanResult struct {
	RootDir          string            `json:"rootDir"`
	Mode             string            `json:"mode"`
	EngineUsed       string            `json:"engineUsed"`
	Items            []CleanupFileItem `json:"items"`
	ReclaimableBytes int64             `json:"reclaimableBytes"`
	ElapsedMs        int64             `json:"elapsedMs"`
}

// ScanDiskCleanup 统一调度 czkawka-cli 极速扫描或纯 Go 引擎查找重复文件、超大文件、空目录与相似图。
func (r *Runtime) ScanDiskCleanup(ctx context.Context, req CleanupScanRequest) (CleanupScanResult, error) {
	t0 := time.Now()
	root := filepath.Clean(strings.TrimSpace(req.RootDir))
	info, err := os.Stat(root)
	if err != nil || !info.IsDir() {
		return CleanupScanResult{}, fmt.Errorf("扫描目录不存在: %s", root)
	}
	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	if mode == "" {
		mode = "duplicates"
	}

	if bin, ok := r.lookupBinary("czkawka-cli"); ok {
		res, cErr := runCzkawkaScan(ctx, bin, root, mode, req.MinSizeBytes, t0)
		if cErr == nil {
			return res, nil
		}
		if ctx.Err() != nil {
			return CleanupScanResult{}, ctx.Err()
		}
		if mode == "similar_images" {
			return CleanupScanResult{}, fmt.Errorf("czkawka-cli 相似图扫描失败: %w", cErr)
		}
	}
	if ctx.Err() != nil {
		return CleanupScanResult{}, ctx.Err()
	}

	switch mode {
	case "big_files":
		return scanBigFilesBuiltin(ctx, root, req.MinSizeBytes, t0)
	case "empty_dirs":
		return scanEmptyDirsBuiltin(ctx, root, t0)
	case "similar_images":
		return CleanupScanResult{}, fmt.Errorf("相似图片视觉去重需先前往引擎中心拉取 czkawka-cli 引擎")
	default:
		dup, dErr := ScanDuplicates(ctx, root, req.MinSizeBytes)
		if dErr != nil {
			return CleanupScanResult{}, dErr
		}
		items := make([]CleanupFileItem, 0, len(dup.DuplicateGroups)*2)
		for idx, g := range dup.DuplicateGroups {
			gid := fmt.Sprintf("重复组 #%d (%s)", idx+1, g.Hash)
			for _, p := range g.Paths {
				items = append(items, CleanupFileItem{Path: p, SizeBytes: g.SizeBytes, GroupID: gid})
			}
		}
		return CleanupScanResult{
			RootDir:          root,
			Mode:             "duplicates",
			EngineUsed:       "builtin-sha256",
			Items:            items,
			ReclaimableBytes: dup.ReclaimableBytes,
			ElapsedMs:        time.Since(t0).Milliseconds(),
		}, nil
	}
}

func runCzkawkaScan(ctx context.Context, bin, root, mode string, minSize int64, t0 time.Time) (CleanupScanResult, error) {
	tmpFile, err := os.CreateTemp("", "mote-czkawka-*.json")
	if err != nil {
		return CleanupScanResult{}, err
	}
	jsonPath := tmpFile.Name()
	_ = tmpFile.Close()
	defer func() { _ = os.Remove(jsonPath) }()

	subCmd := "dup"
	switch mode {
	case "big_files":
		subCmd = "big"
	case "empty_dirs":
		subCmd = "empty-folders"
	case "similar_images":
		subCmd = "image"
	}
	args := []string{subCmd, "-d", root, "--pretty-file-to-save", jsonPath}
	if subCmd == "dup" && minSize > 0 {
		args = append(args, "-m", fmt.Sprintf("%d", minSize))
	}
	if subCmd == "big" {
		args = append(args, "-n", "150")
	}
	c, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	out, runErr := process.RunOneShot(c, process.StartOptions{
		Name:       "czkawka-cli",
		Executable: bin,
		Args:       args,
	})
	raw, readErr := os.ReadFile(jsonPath)
	if readErr != nil || len(strings.TrimSpace(string(raw))) == 0 || !json.Valid(raw) {
		if runErr != nil {
			summary := summarizeCLIOutput(out)
			if summary != "" {
				return CleanupScanResult{}, fmt.Errorf("czkawka-cli 扫描失败: %w (%s)", runErr, summary)
			}
			return CleanupScanResult{}, fmt.Errorf("czkawka-cli 扫描失败: %w", runErr)
		}
		return CleanupScanResult{}, fmt.Errorf("czkawka 未输出有效 JSON 结果")
	}

	items := parseCzkawkaGenericJSON(raw, mode)
	if mode == "big_files" && minSize > 0 {
		filtered := items[:0]
		for _, it := range items {
			if it.SizeBytes >= minSize {
				filtered = append(filtered, it)
			}
		}
		items = filtered
	}
	var reclaim int64
	if mode == "duplicates" || mode == "similar_images" {
		seenGroup := make(map[string]bool)
		for _, it := range items {
			if it.GroupID != "" {
				if !seenGroup[it.GroupID] {
					seenGroup[it.GroupID] = true
					continue
				}
			}
			reclaim += it.SizeBytes
		}
	} else {
		for _, it := range items {
			reclaim += it.SizeBytes
		}
	}
	return CleanupScanResult{
		RootDir:          root,
		Mode:             mode,
		EngineUsed:       "czkawka-cli",
		Items:            items,
		ReclaimableBytes: reclaim,
		ElapsedMs:        time.Since(t0).Milliseconds(),
	}, nil
}

func summarizeCLIOutput(out string) string {
	trimmed := strings.TrimSpace(out)
	if trimmed == "" {
		return ""
	}
	const maxRunes = 240
	runes := []rune(trimmed)
	if len(runes) <= maxRunes {
		return trimmed
	}
	return string(runes[:maxRunes]) + "…"
}

func parseCzkawkaGenericJSON(raw []byte, mode string) []CleanupFileItem {
	items := make([]CleanupFileItem, 0)
	var generic any
	if json.Unmarshal(raw, &generic) != nil {
		return items
	}
	groupedMode := mode == "duplicates" || mode == "similar_images"
	groupIdx := 0
	isFileEntryMap := func(m map[string]any) bool {
		p, ok := m["path"].(string)
		return ok && p != ""
	}
	isGroupSlice := func(arr []any) bool {
		if len(arr) == 0 {
			return false
		}
		for _, el := range arr {
			if m, ok := el.(map[string]any); ok && isFileEntryMap(m) {
				return true
			}
		}
		return false
	}
	var walk func(v any, gid string)
	walk = func(v any, gid string) {
		switch node := v.(type) {
		case map[string]any:
			if isFileEntryMap(node) {
				var sz int64
				if f, ok := node["size"].(float64); ok {
					sz = int64(f)
				}
				items = append(items, CleanupFileItem{Path: node["path"].(string), SizeBytes: sz, GroupID: gid, Detail: mode})
				return
			}
			for _, child := range node {
				if groupedMode {
					if arr, ok := child.([]any); ok && isGroupSlice(arr) {
						groupIdx++
						walk(arr, fmt.Sprintf("分组 #%d", groupIdx))
						continue
					}
				}
				walk(child, gid)
			}
		case []any:
			if groupedMode && gid == "" && isGroupSlice(node) {
				groupIdx++
				myGid := fmt.Sprintf("分组 #%d", groupIdx)
				for _, elem := range node {
					walk(elem, myGid)
				}
				return
			}
			for _, elem := range node {
				walk(elem, gid)
			}
		}
	}
	walk(generic, "")
	return items
}

func scanBigFilesBuiltin(ctx context.Context, root string, minSize int64, t0 time.Time) (CleanupScanResult, error) {
	if minSize <= 0 {
		minSize = 10 * 1024 * 1024 // default 10 MB
	}
	items := make([]CleanupFileItem, 0, 64)
	walkErr := filepath.WalkDir(root, func(p string, d fs.DirEntry, wErr error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if wErr != nil {
			return nil
		}
		if d.IsDir() {
			if d.Name() == "$RECYCLE.BIN" || d.Name() == ".git" {
				return filepath.SkipDir
			}
			return nil
		}
		fi, err := d.Info()
		if err == nil && fi.Mode().IsRegular() && fi.Size() >= minSize {
			items = append(items, CleanupFileItem{Path: p, SizeBytes: fi.Size(), Detail: "大文件"})
		}
		return nil
	})
	if walkErr != nil {
		return CleanupScanResult{}, walkErr
	}
	if ctx.Err() != nil {
		return CleanupScanResult{}, ctx.Err()
	}
	sort.Slice(items, func(i, j int) bool { return items[i].SizeBytes > items[j].SizeBytes })
	if len(items) > 150 {
		items = items[:150]
	}
	var total int64
	for _, it := range items {
		total += it.SizeBytes
	}
	return CleanupScanResult{
		RootDir:          root,
		Mode:             "big_files",
		EngineUsed:       "builtin-go",
		Items:            items,
		ReclaimableBytes: total,
		ElapsedMs:        time.Since(t0).Milliseconds(),
	}, nil
}

func scanEmptyDirsBuiltin(ctx context.Context, root string, t0 time.Time) (CleanupScanResult, error) {
	items := make([]CleanupFileItem, 0, 32)
	walkErr := filepath.WalkDir(root, func(p string, d fs.DirEntry, wErr error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if wErr != nil || !d.IsDir() || p == root {
			return nil
		}
		if d.Name() == ".git" || d.Name() == "node_modules" || d.Name() == "$RECYCLE.BIN" {
			return filepath.SkipDir
		}
		ents, err := os.ReadDir(p)
		if err == nil && len(ents) == 0 {
			items = append(items, CleanupFileItem{Path: p, SizeBytes: 0, Detail: "空目录"})
		}
		return nil
	})
	if walkErr != nil {
		return CleanupScanResult{}, walkErr
	}
	if ctx.Err() != nil {
		return CleanupScanResult{}, ctx.Err()
	}
	return CleanupScanResult{
		RootDir:    root,
		Mode:       "empty_dirs",
		EngineUsed: "builtin-go",
		Items:      items,
		ElapsedMs:  time.Since(t0).Milliseconds(),
	}, nil
}

// TrashCleanupFiles 将选中冗余文件安全送入操作系统回收站（绝不执行不可逆永久删除）。
func (r *Runtime) TrashCleanupFiles(paths []string) (int, error) {
	safe := make([]string, 0, len(paths))
	for _, raw := range paths {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		clean := filepath.Clean(trimmed)
		abs, err := filepath.Abs(clean)
		if err != nil {
			return 0, fmt.Errorf("无效路径 %s: %w", raw, err)
		}
		// 严禁将磁盘根目录或当前盘符直接送入回收站
		if abs == filepath.Dir(abs) {
			return 0, fmt.Errorf("安全拦截：禁止将根目录 %s 移入回收站", abs)
		}
		safe = append(safe, abs)
	}
	if len(safe) == 0 {
		return 0, fmt.Errorf("请先勾选需要送入回收站的文件或目录")
	}
	if err := platform.MoveToTrash(safe); err != nil {
		return 0, err
	}
	return len(safe), nil
}
