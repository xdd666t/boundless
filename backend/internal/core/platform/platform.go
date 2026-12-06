package platform

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

// PlatformKey 返回标准 "os/arch" 标识（例如 "windows/amd64"、"darwin/arm64"）。
func PlatformKey() string {
	return runtime.GOOS + "/" + runtime.GOARCH
}

// FindExecutable 在系统 PATH 与平台常见安装路径中探测已有工具二进制，不执行程序本体。
func FindExecutable(binaryNames []string, extraHints []string) string {
	for _, name := range binaryNames {
		trimmed := strings.TrimSpace(name)
		if trimmed == "" {
			continue
		}
		if resolved, err := exec.LookPath(trimmed); err == nil && resolved != "" {
			return resolved
		}
	}
	for _, hint := range extraHints {
		expanded := os.ExpandEnv(strings.TrimSpace(hint))
		if expanded == "" {
			continue
		}
		if info, err := os.Stat(expanded); err == nil && !info.IsDir() {
			return expanded
		}
	}
	return ""
}

// UserHomeDir 安全返回当前用户主目录。
func UserHomeDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return home
}

// NormalizeSlashPath 将路径转为跨平台可比较的 slash 形式。
func NormalizeSlashPath(p string) string {
	return filepath.ToSlash(filepath.Clean(strings.TrimSpace(p)))
}
