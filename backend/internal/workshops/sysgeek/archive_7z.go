package sysgeek

import (
	"archive/zip"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	netutil "github.com/xdd666t/boundless/backend/internal/core/http"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

type ArchiveEntry struct {
	Path        string `json:"path"`
	SizeBytes   int64  `json:"sizeBytes"`
	PackedBytes int64  `json:"packedBytes"`
	IsDir       bool   `json:"isDir"`
	Modified    string `json:"modified"`
	Encrypted         bool   `json:"encrypted"`
	IsSymlink         bool   `json:"-"`
	IsHardLink        bool   `json:"-"`
	IsAlternateStream bool   `json:"-"`
	InvalidSize       bool   `json:"-"`
	LinkTarget        string `json:"-"`
}

type ArchiveListResult struct {
	ArchivePath string         `json:"archivePath"`
	EngineUsed  string         `json:"engineUsed"`
	Entries     []ArchiveEntry `json:"entries"`
	TotalSize   int64          `json:"totalSize"`
	ElapsedMs   int64          `json:"elapsedMs"`
}

type ArchiveExtractRequest struct {
	ArchivePath string `json:"archivePath"`
	OutputDir   string `json:"outputDir,omitempty"`
	Password    string `json:"password,omitempty"`
	Overwrite   bool   `json:"overwrite,omitempty"`
}

type ArchiveCreateRequest struct {
	InputPaths []string `json:"inputPaths"`
	OutputPath string   `json:"outputPath,omitempty"`
	Format     string   `json:"format"` // "7z" | "zip" | "tar"
	Password   string   `json:"password,omitempty"`
	Level      int      `json:"level"` // 0..9
}

type ArchiveActionResult struct {
	OutputPath string `json:"outputPath"`
	EngineUsed string `json:"engineUsed"`
	SizeBytes  int64  `json:"sizeBytes"`
	Detail     string `json:"detail"`
}

// ListArchive 优先调用 7zz l -slt 浏览任意格式归档（7z/zip/rar/tar/iso/gz）；未装 7zz 时对 .zip 回退标准库。
func (r *Runtime) ListArchive(ctx context.Context, archivePath, password string) (ArchiveListResult, error) {
	t0 := time.Now()
	trimmed := strings.TrimSpace(archivePath)
	if trimmed == "" {
		return ArchiveListResult{}, fmt.Errorf("请先选择或输入压缩包路径")
	}
	clean := filepath.Clean(trimmed)
	fi, err := os.Stat(clean)
	if err != nil {
		return ArchiveListResult{}, fmt.Errorf("压缩包不存在: %s", clean)
	}
	if fi.IsDir() {
		return ArchiveListResult{}, fmt.Errorf("所选路径是目录而非压缩包文件: %s", clean)
	}

	if bin, ok := r.lookupBinary("7zz"); ok {
		args := []string{"l", "-slt", "-ba"}
		if password != "" {
			args = append(args, "-p"+password)
		} else {
			args = append(args, "-p-")
		}
		args = append(args, clean)
		out, err := process.RunOneShot(ctx, process.StartOptions{
			Name:       "7zz-list",
			Executable: bin,
			Args:       args,
		})
		entries, total := parse7zSLT(out)
		if err != nil && len(entries) == 0 {
			detail := strings.TrimSpace(out)
			if detail != "" {
				return ArchiveListResult{}, fmt.Errorf("7zz 读取压缩包失败（密码错误或文件损坏）: %s", detail)
			}
			return ArchiveListResult{}, fmt.Errorf("7zz 读取压缩包失败: %w", err)
		}
		return ArchiveListResult{
			ArchivePath: clean,
			EngineUsed:  "7zz",
			Entries:     entries,
			TotalSize:   total,
			ElapsedMs:   time.Since(t0).Milliseconds(),
		}, nil
	}

	if !strings.HasSuffix(strings.ToLower(clean), ".zip") {
		return ArchiveListResult{}, fmt.Errorf("浏览 %s 格式需先前往引擎中心一键拉取 7-Zip (7zz)", filepath.Ext(clean))
	}
	zr, err := zip.OpenReader(clean)
	if err != nil {
		return ArchiveListResult{}, fmt.Errorf("打开 ZIP 失败: %w", err)
	}
	defer zr.Close()
	entries := make([]ArchiveEntry, 0, len(zr.File))
	var total int64
	for _, f := range zr.File {
		entries = append(entries, ArchiveEntry{
			Path:        f.Name,
			SizeBytes:   int64(f.UncompressedSize64),
			PackedBytes: int64(f.CompressedSize64),
			IsDir:       f.FileInfo().IsDir(),
			Modified:    f.Modified.Format("2006-01-02 15:04"),
		})
		total += int64(f.UncompressedSize64)
	}
	return ArchiveListResult{
		ArchivePath: clean,
		EngineUsed:  "builtin-zip",
		Entries:     entries,
		TotalSize:   total,
		ElapsedMs:   time.Since(t0).Milliseconds(),
	}, nil
}

func parse7zSLT(raw string) ([]ArchiveEntry, int64) {
	blocks := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n\n")
	entries := make([]ArchiveEntry, 0, len(blocks))
	var total int64
	for _, blk := range blocks {
		if strings.TrimSpace(blk) == "" {
			continue
		}
		var ent ArchiveEntry
		for _, line := range strings.Split(blk, "\n") {
			k, v, ok := strings.Cut(line, " = ")
			if !ok {
				continue
			}
			switch strings.TrimSpace(k) {
			case "Path":
				ent.Path = strings.TrimSpace(v)
			case "Size":
				szStr := strings.TrimSpace(v)
				if szStr != "" {
					sz, pErr := strconv.ParseInt(szStr, 10, 64)
					if pErr != nil || sz < 0 {
						ent.InvalidSize = true
					} else {
						ent.SizeBytes = sz
					}
				}
			case "Packed Size":
				ent.PackedBytes, _ = strconv.ParseInt(strings.TrimSpace(v), 10, 64)
			case "Folder":
				ent.IsDir = strings.TrimSpace(v) == "+"
			case "Attributes":
				attr := strings.TrimSpace(v)
				if strings.HasPrefix(attr, "D") {
					ent.IsDir = true
				}
				if strings.ContainsRune(attr, 'L') || strings.HasPrefix(attr, "l") {
					ent.IsSymlink = true
				}
			case "Symbolic Link":
				target := strings.TrimSpace(v)
				if target != "" {
					ent.IsSymlink = true
					ent.LinkTarget = target
				}
			case "Hard Link":
				target := strings.TrimSpace(v)
				if target != "" {
					ent.IsHardLink = true
					ent.LinkTarget = target
				}
			case "Alternate Stream":
				val := strings.TrimSpace(v)
				if val != "" && val != "-" && !strings.EqualFold(val, "false") {
					ent.IsAlternateStream = true
				}
			case "Modified":
				ent.Modified = strings.TrimSpace(v)
			case "Encrypted":
				ent.Encrypted = strings.TrimSpace(v) == "+"
			}
		}
		if ent.Path != "" {
			total += ent.SizeBytes
			entries = append(entries, ent)
		}
	}
	return entries, total
}

func (r *Runtime) ExtractArchive(ctx context.Context, req ArchiveExtractRequest) (ArchiveActionResult, error) {
	trimmed := strings.TrimSpace(req.ArchivePath)
	if trimmed == "" {
		return ArchiveActionResult{}, fmt.Errorf("请先选择或输入压缩包路径")
	}
	clean := filepath.Clean(trimmed)
	fi, err := os.Stat(clean)
	if err != nil {
		return ArchiveActionResult{}, fmt.Errorf("压缩包不存在: %s", clean)
	}
	if fi.IsDir() {
		return ArchiveActionResult{}, fmt.Errorf("所选路径是目录而非压缩包文件: %s", clean)
	}
	outDir := strings.TrimSpace(req.OutputDir)
	if outDir == "" {
		stem := strings.TrimSuffix(filepath.Base(clean), filepath.Ext(clean))
		outDir = filepath.Join(filepath.Dir(clean), stem+"_extracted")
	} else {
		outDir = filepath.Clean(outDir)
	}
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return ArchiveActionResult{}, err
	}

	if bin, ok := r.lookupBinary("7zz"); ok {
		listArgs := []string{"l", "-slt", "-ba"}
		if req.Password != "" {
			listArgs = append(listArgs, "-p"+req.Password)
		} else {
			listArgs = append(listArgs, "-p-")
		}
		listArgs = append(listArgs, clean)
		listOut, listErr := process.RunOneShot(ctx, process.StartOptions{
			Name:       "7zz-list",
			Executable: bin,
			Args:       listArgs,
		})
		entries, _ := parse7zSLT(listOut)
		if listErr != nil && len(entries) == 0 {
			return ArchiveActionResult{}, fmt.Errorf("7zz 预检归档清单失败: %w (%s)", listErr, strings.TrimSpace(listOut))
		}
		absOut, absErr := filepath.Abs(outDir)
		if absErr != nil {
			return ArchiveActionResult{}, absErr
		}
		if err := validate7zEntries(entries, absOut, req.Overwrite); err != nil {
			return ArchiveActionResult{}, err
		}
		overwriteFlag := "-aos"
		if req.Overwrite {
			overwriteFlag = "-y"
		}
		args := []string{"x", overwriteFlag, "-o" + outDir}
		if req.Password != "" {
			args = append(args, "-p"+req.Password)
		} else {
			args = append(args, "-p-")
		}
		args = append(args, clean)
		out, err := process.RunOneShot(ctx, process.StartOptions{
			Name:       "7zz-extract",
			Executable: bin,
			Args:       args,
		})
		if err != nil {
			return ArchiveActionResult{}, fmt.Errorf("7zz 解压失败: %w (%s)", err, strings.TrimSpace(out))
		}
		return ArchiveActionResult{OutputPath: outDir, EngineUsed: "7zz", Detail: "已安全解压至目录"}, nil
	}

	if !strings.HasSuffix(strings.ToLower(clean), ".zip") {
		return ArchiveActionResult{}, fmt.Errorf("解压 %s 需先安装 7-Zip (7zz) 引擎", filepath.Ext(clean))
	}
	zr, err := zip.OpenReader(clean)
	if err != nil {
		return ArchiveActionResult{}, err
	}
	defer zr.Close()
	absOut, err := filepath.Abs(outDir)
	if err != nil {
		return ArchiveActionResult{}, err
	}
	const maxSingleEntryBytes = 512 * 1024 * 1024
	if err := extractZipEntries(zr.File, absOut, req.Overwrite, maxSingleEntryBytes, netutil.MaxExtractFiles, netutil.MaxExtractTotalBytes); err != nil {
		return ArchiveActionResult{}, err
	}
	return ArchiveActionResult{OutputPath: outDir, EngineUsed: "builtin-zip", Detail: "已安全解压 ZIP（含路径穿越防护）"}, nil
}

func isWindowsAbsPath(p string) bool {
	return len(p) >= 2 && ((p[0] >= 'a' && p[0] <= 'z') || (p[0] >= 'A' && p[0] <= 'Z')) && p[1] == ':'
}

func escapesBaseDir(absBase, target string) bool {
	rel, err := filepath.Rel(absBase, target)
	return err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) || filepath.IsAbs(rel)
}

func safeArchiveDest(absOut, rawPath string) (string, error) {
	slashPath := strings.ReplaceAll(rawPath, "\\", "/")
	if strings.Contains(rawPath, "\x00") || strings.HasPrefix(slashPath, "/") || filepath.IsAbs(filepath.FromSlash(slashPath)) || isWindowsAbsPath(slashPath) || strings.Contains(slashPath, ":") {
		return "", fmt.Errorf("检测到恶意绝对路径、盘符或 ADS 条目: %s", rawPath)
	}
	for _, seg := range strings.Split(slashPath, "/") {
		if seg == ".." {
			return "", fmt.Errorf("检测到恶意路径穿越条目: %s", rawPath)
		}
	}
	dest := filepath.Join(absOut, filepath.FromSlash(slashPath))
	if escapesBaseDir(absOut, dest) {
		return "", fmt.Errorf("检测到恶意路径穿越条目: %s", rawPath)
	}
	return dest, nil
}

// validate7zEntries 无论是否 Overwrite=true，均强制拦截 ../、绝对路径、盘符/ADS、硬链接、逃逸符号链接与解压炸弹。
func validate7zEntries(entries []ArchiveEntry, absOut string, overwrite bool) error {
	var fileCount int
	var totalBytes int64
	for _, ent := range entries {
		dest, err := safeArchiveDest(absOut, ent.Path)
		if err != nil {
			return err
		}
		if ent.IsHardLink {
			return fmt.Errorf("检测到不安全的硬链接条目: %s", ent.Path)
		}
		if ent.IsAlternateStream {
			return fmt.Errorf("检测到不安全的备用数据流条目: %s", ent.Path)
		}
		if ent.IsSymlink {
			linkSlash := strings.ReplaceAll(ent.LinkTarget, "\\", "/")
			if linkSlash == "" || strings.HasPrefix(linkSlash, "/") || filepath.IsAbs(filepath.FromSlash(linkSlash)) || isWindowsAbsPath(linkSlash) || strings.Contains(linkSlash, ":") {
				return fmt.Errorf("检测到不安全的符号链接条目: %s", ent.Path)
			}
			resolved := filepath.Join(filepath.Dir(dest), filepath.FromSlash(linkSlash))
			if escapesBaseDir(absOut, resolved) {
				return fmt.Errorf("检测到逃逸目标目录的符号链接条目: %s", ent.Path)
			}
		}
		if !ent.IsDir {
			fileCount++
			if fileCount > netutil.MaxExtractFiles {
				return fmt.Errorf("归档文件数超出安全上限 (%d)", netutil.MaxExtractFiles)
			}
			if ent.InvalidSize {
				return fmt.Errorf("归档文件大小非法或溢出: %s", ent.Path)
			}
			if ent.SizeBytes > netutil.MaxExtractSingleFile {
				return fmt.Errorf("归档单文件体积超出安全上限 (%d bytes)", ent.SizeBytes)
			}
			if ent.SizeBytes > netutil.MaxExtractTotalBytes-totalBytes {
				return fmt.Errorf("归档总解压体积超出安全上限 (%d bytes)", netutil.MaxExtractTotalBytes)
			}
			totalBytes += ent.SizeBytes
		}
		if !overwrite && !ent.IsDir {
			if _, statErr := os.Stat(dest); statErr == nil {
				return fmt.Errorf("目标文件已存在，已拒绝覆盖: %s", ent.Path)
			}
		}
	}
	return nil
}

func extractZipEntries(files []*zip.File, absOut string, overwrite bool, maxSingleBytes int64, maxFiles int, maxTotalBytes int64) error {
	var fileCount int
	var totalBytes int64
	for _, f := range files {
		if f.Mode()&os.ModeSymlink != 0 {
			return fmt.Errorf("拒绝解压符号链接条目: %s", f.Name)
		}
		dest, err := safeArchiveDest(absOut, f.Name)
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(absOut, dest)
		if f.FileInfo().IsDir() {
			if mkErr := os.MkdirAll(dest, 0o755); mkErr != nil {
				return mkErr
			}
			continue
		}
		fileCount++
		if maxFiles > 0 && fileCount > maxFiles {
			return fmt.Errorf("归档文件数超出内置安全上限 (%d)", maxFiles)
		}
		limit := maxSingleBytes
		hitTotal := false
		if maxTotalBytes > 0 {
			remaining := maxTotalBytes - totalBytes
			if remaining < 0 {
				return fmt.Errorf("归档总解压体积超出内置安全上限 (%d bytes)", maxTotalBytes)
			}
			if remaining < limit {
				limit = remaining
				hitTotal = true
			}
		}
		if mkErr := os.MkdirAll(filepath.Dir(dest), 0o755); mkErr != nil {
			return mkErr
		}
		openFlags := os.O_CREATE | os.O_WRONLY | os.O_EXCL
		if overwrite {
			openFlags = os.O_CREATE | os.O_WRONLY | os.O_TRUNC
		}
		outFile, createErr := os.OpenFile(dest, openFlags, 0o644)
		if createErr != nil {
			if errors.Is(createErr, os.ErrExist) {
				return fmt.Errorf("目标文件已存在，已拒绝覆盖: %s", rel)
			}
			return createErr
		}
		rc, openErr := f.Open()
		if openErr != nil {
			_ = outFile.Close()
			_ = os.Remove(dest)
			return openErr
		}
		written, copyErr := io.Copy(outFile, io.LimitReader(rc, limit+1))
		_ = rc.Close()
		closeErr := outFile.Close()
		if copyErr != nil {
			_ = os.Remove(dest)
			return copyErr
		}
		if closeErr != nil {
			_ = os.Remove(dest)
			return closeErr
		}
		if written > limit {
			_ = os.Remove(dest)
			if hitTotal {
				return fmt.Errorf("归档总解压体积超出内置安全上限 (%d bytes)", maxTotalBytes)
			}
			return fmt.Errorf("单文件解压体积超过内置限制 (512 MB)，请安装 7-Zip 引擎处理大文件: %s", f.Name)
		}
		totalBytes += written
	}
	return nil
}

func (r *Runtime) CreateArchive(ctx context.Context, req ArchiveCreateRequest) (ArchiveActionResult, error) {
	if len(req.InputPaths) == 0 {
		return ArchiveActionResult{}, fmt.Errorf("请至少选择一个待打包文件或目录")
	}
	cleanInputs := make([]string, 0, len(req.InputPaths))
	for _, raw := range req.InputPaths {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		clean := filepath.Clean(trimmed)
		if _, err := os.Stat(clean); err != nil {
			return ArchiveActionResult{}, fmt.Errorf("待打包路径不存在: %s", clean)
		}
		cleanInputs = append(cleanInputs, clean)
	}
	if len(cleanInputs) == 0 {
		return ArchiveActionResult{}, fmt.Errorf("请至少选择一个有效的待打包文件或目录")
	}
	fmtExt := strings.ToLower(strings.TrimSpace(req.Format))
	if fmtExt != "7z" && fmtExt != "zip" && fmtExt != "tar" {
		fmtExt = "7z"
	}
	if fmtExt == "tar" && req.Password != "" {
		return ArchiveActionResult{}, fmt.Errorf(".tar 归档格式不支持密码加密，请改用 .7z 或 .zip")
	}
	first := cleanInputs[0]
	outPath := strings.TrimSpace(req.OutputPath)
	if outPath == "" {
		stem := strings.TrimSuffix(filepath.Base(first), filepath.Ext(first))
		outPath = filepath.Join(filepath.Dir(first), fmt.Sprintf("%s_boundless.%s", stem, fmtExt))
	} else {
		outPath = filepath.Clean(outPath)
	}
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return ArchiveActionResult{}, fmt.Errorf("创建归档输出目录失败: %w", err)
	}
	outPath = persistence.DeduplicatePath(outPath)

	if bin, ok := r.lookupBinary("7zz"); ok {
		lvl := req.Level
		if lvl < 0 || lvl > 9 {
			lvl = 5
		}
		// 写入同目录临时路径再原子替换，避免 7zz a 追加到旧归档文件。
		tmpOut := outPath + fmt.Sprintf(".boundless-tmp-%d.%s", time.Now().UnixNano(), fmtExt)
		defer func() { _ = os.Remove(tmpOut) }()
		args := []string{"a", "-y", "-t" + fmtExt, fmt.Sprintf("-mx=%d", lvl)}
		if req.Password != "" {
			args = append(args, "-p"+req.Password)
			if fmtExt == "7z" {
				args = append(args, "-mhe=on")
			}
		}
		args = append(args, tmpOut)
		args = append(args, cleanInputs...)
		out, err := process.RunOneShot(ctx, process.StartOptions{
			Name:       "7zz-create",
			Executable: bin,
			Args:       args,
		})
		if err != nil {
			return ArchiveActionResult{}, fmt.Errorf("7zz 压缩打包失败: %w (%s)", err, strings.TrimSpace(out))
		}
		outPath = persistence.DeduplicatePath(outPath)
		if err = persistence.RenameFileAtomic(tmpOut, outPath); err != nil {
			return ArchiveActionResult{}, fmt.Errorf("保存归档文件失败: %w", err)
		}
		fi, _ := os.Stat(outPath)
		var sz int64
		if fi != nil {
			sz = fi.Size()
		}
		detail := fmt.Sprintf("7zz 打包完成 (%s)", strings.ToUpper(fmtExt))
		if req.Password != "" {
			detail += " · AES-256 加密"
		}
		return ArchiveActionResult{OutputPath: outPath, EngineUsed: "7zz", SizeBytes: sz, Detail: detail}, nil
	}

	if fmtExt != "zip" || req.Password != "" {
		return ArchiveActionResult{}, fmt.Errorf("创建 .%s 或加密归档需先前往引擎中心拉取 7-Zip (7zz)", fmtExt)
	}
	absOut, _ := filepath.Abs(outPath)
	tmpFile, err := os.CreateTemp(filepath.Dir(outPath), ".boundless-zip-*.tmp")
	if err != nil {
		return ArchiveActionResult{}, err
	}
	tmpPath := tmpFile.Name()
	absTmp, _ := filepath.Abs(tmpPath)
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	zw := zip.NewWriter(tmpFile)
	for _, clean := range cleanInputs {
		walkErr := filepath.WalkDir(clean, func(curr string, d os.DirEntry, wErr error) error {
			if wErr != nil {
				return wErr
			}
			if d.IsDir() {
				return nil
			}
			if absCurr, aErr := filepath.Abs(curr); aErr == nil && (absCurr == absOut || absCurr == absTmp) {
				return nil
			}
			rel, rErr := filepath.Rel(filepath.Dir(clean), curr)
			if rErr != nil {
				return rErr
			}
			w, cErr := zw.Create(filepath.ToSlash(rel))
			if cErr != nil {
				return cErr
			}
			src, oErr := os.Open(curr)
			if oErr != nil {
				return oErr
			}
			_, cpErr := io.Copy(w, src)
			_ = src.Close()
			return cpErr
		})
		if walkErr != nil {
			_ = zw.Close()
			_ = tmpFile.Close()
			return ArchiveActionResult{}, fmt.Errorf("打包 ZIP 失败: %w", walkErr)
		}
	}
	if err = zw.Close(); err != nil {
		_ = tmpFile.Close()
		return ArchiveActionResult{}, fmt.Errorf("写入 ZIP 目录尾失败: %w", err)
	}
	if err = tmpFile.Close(); err != nil {
		return ArchiveActionResult{}, err
	}
	outPath = persistence.DeduplicatePath(outPath)
	if err = persistence.RenameFileAtomic(tmpPath, outPath); err != nil {
		return ArchiveActionResult{}, err
	}
	cleanup = false
	fi, _ := os.Stat(outPath)
	var sz int64
	if fi != nil {
		sz = fi.Size()
	}
	return ArchiveActionResult{OutputPath: outPath, EngineUsed: "builtin-zip", SizeBytes: sz, Detail: "已打包 ZIP"}, nil
}
