package persistence

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// IsSameFilePath 判定两个路径是否指向同一文件（Windows 忽略大小写）。
func IsSameFilePath(a, b string) bool {
	absA, errA := filepath.Abs(strings.TrimSpace(a))
	absB, errB := filepath.Abs(strings.TrimSpace(b))
	if errA != nil || errB != nil {
		absA = filepath.Clean(strings.TrimSpace(a))
		absB = filepath.Clean(strings.TrimSpace(b))
	}
	if runtime.GOOS == "windows" {
		return strings.EqualFold(absA, absB)
	}
	return absA == absB
}

// DeduplicatePath 在目标文件已存在时附加 _1.._999（超限后回退纳秒时间戳），避免静默覆盖。
func DeduplicatePath(candidate string) string {
	if _, err := os.Stat(candidate); os.IsNotExist(err) {
		return candidate
	}
	ext := filepath.Ext(candidate)
	stem := strings.TrimSuffix(candidate, ext)
	for i := 1; i <= 999; i++ {
		next := fmt.Sprintf("%s_%d%s", stem, i, ext)
		if _, err := os.Stat(next); os.IsNotExist(err) {
			return next
		}
	}
	return fmt.Sprintf("%s_%d%s", stem, time.Now().UnixNano(), ext)
}

// RenameFileAtomic 执行跨平台原子重命名（Windows 下带短暂句柄占用退避重试）。
func RenameFileAtomic(srcPath, dstPath string) error {
	cleanSrc := filepath.Clean(srcPath)
	cleanDst := filepath.Clean(dstPath)
	var renameErr error
	attempts := 1
	if runtime.GOOS == "windows" {
		attempts = 5
	}
	for i := 0; i < attempts; i++ {
		renameErr = os.Rename(cleanSrc, cleanDst)
		if renameErr == nil {
			return nil
		}
		if i+1 < attempts {
			time.Sleep(time.Duration(15*(i+1)) * time.Millisecond)
		}
	}
	return renameErr
}

// AtomicWriteFile 执行跨平台原子落盘：
// 同目录创建唯一临时文件 -> 写入 -> Sync -> 显式 Close（Windows 必先关句柄）-> Rename 替换（含 Windows 短暂占用退避重试）。
func AtomicWriteFile(targetPath string, data []byte, perm os.FileMode) error {
	cleanPath := filepath.Clean(targetPath)
	dir := filepath.Dir(cleanPath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("创建目标目录失败 (%s): %w", dir, err)
	}

	tmp, err := os.CreateTemp(dir, ".mote-atomic-*.tmp")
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

	if perm != 0 && runtime.GOOS != "windows" {
		if chmodErr := tmp.Chmod(perm); chmodErr != nil {
			_ = tmp.Close()
			return fmt.Errorf("设置临时文件权限失败: %w", chmodErr)
		}
	}

	if _, writeErr := tmp.Write(data); writeErr != nil {
		_ = tmp.Close()
		return fmt.Errorf("写入临时文件失败: %w", writeErr)
	}
	if syncErr := tmp.Sync(); syncErr != nil {
		_ = tmp.Close()
		return fmt.Errorf("刷盘临时文件失败: %w", syncErr)
	}
	if closeErr := tmp.Close(); closeErr != nil {
		return fmt.Errorf("关闭临时文件句柄失败: %w", closeErr)
	}

	if renameErr := RenameFileAtomic(tmpPath, cleanPath); renameErr != nil {
		return fmt.Errorf("原子替换文件失败 (%s): %w", cleanPath, renameErr)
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
