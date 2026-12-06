package sysgeek

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

type RenamePreviewItem struct {
	OldPath  string `json:"oldPath"`
	OldName  string `json:"oldName"`
	NewName  string `json:"newName"`
	Changed  bool   `json:"changed"`
	Conflict bool   `json:"conflict"`
	Reason   string `json:"reason,omitempty"`
}

type RenamePlanRequest struct {
	DirPath     string `json:"dirPath"`
	FindPattern string `json:"findPattern"`
	ReplaceWith string `json:"replaceWith"`
	UseRegex    bool   `json:"useRegex"`
	Prefix      string `json:"prefix"`
	Suffix      string `json:"suffix"`
	AddSequence bool   `json:"addSequence"`
	CaseMode    string `json:"caseMode,omitempty"`   // "keep" | "lower" | "upper"
	ReplaceExt  string `json:"replaceExt,omitempty"` // e.g. ".jpg"
}

type DuplicateGroup struct {
	Hash      string   `json:"hash"`
	SizeBytes int64    `json:"sizeBytes"`
	Paths     []string `json:"paths"`
}

type DedupScanResult struct {
	RootDir          string           `json:"rootDir"`
	ScannedFiles     int              `json:"scannedFiles"`
	DuplicateGroups  []DuplicateGroup `json:"duplicateGroups"`
	ReclaimableBytes int64            `json:"reclaimableBytes"`
	ElapsedMs        int64            `json:"elapsedMs"`
}

func validateTargetFileName(name string) string {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" || trimmed == "." || trimmed == ".." {
		return "目标文件名不能为空"
	}
	if strings.ContainsAny(name, `/\:*?"<>|`) {
		return "包含系统非法文件名字符"
	}
	for _, r := range name {
		if r < 32 {
			return "包含非法控制字符"
		}
	}
	if strings.HasSuffix(name, ".") || strings.HasSuffix(name, " ") {
		return "Windows 文件名不能以空格或句点结尾"
	}
	return ""
}

// PreviewBatchRename 扫描目录并实时预览正则/模板重命名差异与冲突校验。
func PreviewBatchRename(req RenamePlanRequest) ([]RenamePreviewItem, error) {
	trimmedDir := strings.TrimSpace(req.DirPath)
	if trimmedDir == "" {
		return nil, fmt.Errorf("请先选择待重命名的目标目录")
	}
	dir := filepath.Clean(trimmedDir)
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, fmt.Errorf("读取目录失败: %w", err)
	}
	var re *regexp.Regexp
	if req.UseRegex && req.FindPattern != "" {
		re, err = regexp.Compile(req.FindPattern)
		if err != nil {
			return nil, fmt.Errorf("正则表达式无效: %w", err)
		}
	}

	existingDirs := make(map[string]bool)
	for _, ent := range entries {
		if ent.IsDir() {
			existingDirs[strings.ToLower(ent.Name())] = true
		}
	}

	items := make([]RenamePreviewItem, 0, len(entries))
	nameCount := make(map[string]int)
	seq := 1
	for _, ent := range entries {
		if ent.IsDir() {
			continue
		}
		oldName := ent.Name()
		ext := filepath.Ext(oldName)
		stem := strings.TrimSuffix(oldName, ext)

		nextStem := stem
		if req.FindPattern != "" {
			if re != nil {
				nextStem = re.ReplaceAllString(nextStem, req.ReplaceWith)
			} else {
				nextStem = strings.ReplaceAll(nextStem, req.FindPattern, req.ReplaceWith)
			}
		}
		if req.Prefix != "" {
			nextStem = req.Prefix + nextStem
		}
		if req.Suffix != "" {
			nextStem = nextStem + req.Suffix
		}
		if req.AddSequence {
			nextStem = fmt.Sprintf("%s_%03d", nextStem, seq)
			seq++
		}
		switch strings.ToLower(strings.TrimSpace(req.CaseMode)) {
		case "lower":
			nextStem = strings.ToLower(nextStem)
		case "upper":
			nextStem = strings.ToUpper(nextStem)
		}
		targetExt := ext
		if replExt := strings.TrimSpace(req.ReplaceExt); replExt != "" {
			if !strings.HasPrefix(replExt, ".") {
				replExt = "." + replExt
			}
			targetExt = replExt
		}
		newName := nextStem + targetExt
		lowerNew := strings.ToLower(newName)
		nameCount[lowerNew]++
		item := RenamePreviewItem{
			OldPath: filepath.Join(dir, oldName),
			OldName: oldName,
			NewName: newName,
			Changed: newName != oldName,
		}
		if item.Changed {
			if invalidReason := validateTargetFileName(newName); invalidReason != "" {
				item.Conflict = true
				item.Reason = invalidReason
			} else if existingDirs[lowerNew] {
				item.Conflict = true
				item.Reason = "与同名子目录冲突"
			}
		}
		items = append(items, item)
	}
	for i := range items {
		if !items[i].Conflict && nameCount[strings.ToLower(items[i].NewName)] > 1 {
			items[i].Conflict = true
			items[i].Reason = "目标文件名重复"
		}
	}
	return items, nil
}

// ScanDuplicates 两阶段闪电重复文件扫描（文件大小分组 -> 完整 SHA-256 精确零误判）。
func ScanDuplicates(ctx context.Context, rootDir string, minSizeBytes int64) (DedupScanResult, error) {
	t0 := time.Now()
	trimmed := strings.TrimSpace(rootDir)
	if trimmed == "" {
		return DedupScanResult{}, fmt.Errorf("请先选择待扫描目录")
	}
	cleanRoot := filepath.Clean(trimmed)
	info, err := os.Stat(cleanRoot)
	if err != nil || !info.IsDir() {
		return DedupScanResult{}, fmt.Errorf("扫描目录不存在: %s", cleanRoot)
	}
	if minSizeBytes < 1 {
		minSizeBytes = 1
	}

	bySize := make(map[int64][]string)
	scanned := 0
	_ = filepath.WalkDir(cleanRoot, func(p string, d os.DirEntry, walkErr error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if walkErr != nil {
			return nil
		}
		if d.IsDir() {
			name := d.Name()
			if name == ".git" || name == "node_modules" || name == "$RECYCLE.BIN" {
				return filepath.SkipDir
			}
			return nil
		}
		fi, statErr := d.Info()
		if statErr != nil || !fi.Mode().IsRegular() {
			return nil
		}
		scanned++
		if fi.Size() >= minSizeBytes {
			bySize[fi.Size()] = append(bySize[fi.Size()], p)
		}
		return nil
	})

	groups := make([]DuplicateGroup, 0)
	var reclaimable int64
	for sz, paths := range bySize {
		if len(paths) < 2 {
			continue
		}
		byHash := make(map[string][]string)
		for _, p := range paths {
			if ctx.Err() != nil {
				break
			}
			h, hErr := sha256File(p)
			if hErr == nil {
				byHash[h] = append(byHash[h], p)
			}
		}
		for h, dupPaths := range byHash {
			if len(dupPaths) >= 2 {
				sort.Strings(dupPaths)
				groups = append(groups, DuplicateGroup{
					Hash:      h[:16],
					SizeBytes: sz,
					Paths:     dupPaths,
				})
				reclaimable += sz * int64(len(dupPaths)-1)
			}
		}
	}
	sort.Slice(groups, func(i, j int) bool {
		return groups[i].SizeBytes*int64(len(groups[i].Paths)-1) > groups[j].SizeBytes*int64(len(groups[j].Paths)-1)
	})

	return DedupScanResult{
		RootDir:          cleanRoot,
		ScannedFiles:     scanned,
		DuplicateGroups:  groups,
		ReclaimableBytes: reclaimable,
		ElapsedMs:        time.Since(t0).Milliseconds(),
	}, nil
}

func sha256File(p string) (string, error) {
	f, err := os.Open(p)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err = io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
