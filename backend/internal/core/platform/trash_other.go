//go:build !windows

package platform

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// MoveToTrash 在非 Windows 平台将文件安全移至用户回收目录（不执行不可逆删除）。
func MoveToTrash(paths []string) error {
	home := UserHomeDir()
	if home == "" {
		return fmt.Errorf("无法定位用户目录以执行回收站移动")
	}
	trashDir := filepath.Join(home, ".local", "share", "Trash", "files")
	if err := os.MkdirAll(trashDir, 0o755); err != nil {
		return err
	}
	for _, raw := range paths {
		clean := filepath.Clean(strings.TrimSpace(raw))
		if clean == "" || clean == "." {
			continue
		}
		if _, err := os.Stat(clean); err != nil {
			if os.IsNotExist(err) {
				continue
			}
			return err
		}
		dest := filepath.Join(trashDir, fmt.Sprintf("%d_%s", time.Now().UnixNano(), filepath.Base(clean)))
		if err := os.Rename(clean, dest); err != nil {
			return fmt.Errorf("移入回收站失败 (%s): %w", filepath.Base(clean), err)
		}
	}
	return nil
}

// BroadcastEnvironmentChange 在非 Windows 平台为空操作。
func BroadcastEnvironmentChange() {}
