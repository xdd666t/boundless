//go:build !windows

package foundation

import (
	"fmt"
	"net/url"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

func nativeOpenPath(target string) error {
	clean := filepath.Clean(strings.TrimSpace(target))
	if clean == "" || clean == "." {
		return fmt.Errorf("目标路径不能为空")
	}
	opener := "xdg-open"
	if runtime.GOOS == "darwin" {
		opener = "open"
	}
	return exec.Command(opener, clean).Start()
}

func nativeShowItemInFolder(target string) error {
	clean := filepath.Clean(strings.TrimSpace(target))
	if clean == "" || clean == "." {
		return fmt.Errorf("目标路径不能为空")
	}
	if runtime.GOOS == "darwin" {
		return exec.Command("open", "-R", clean).Start()
	}
	return exec.Command("xdg-open", filepath.Dir(clean)).Start()
}

func nativeOpenExternalURL(rawURL string) error {
	trimmed := strings.TrimSpace(rawURL)
	u, err := url.Parse(trimmed)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return fmt.Errorf("仅允许打开 http/https 链接")
	}
	opener := "xdg-open"
	if runtime.GOOS == "darwin" {
		opener = "open"
	}
	return exec.Command(opener, u.String()).Start()
}
