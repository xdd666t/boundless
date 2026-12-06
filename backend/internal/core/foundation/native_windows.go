//go:build windows

package foundation

import (
	"fmt"
	"net/url"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

func nativeOpenPath(target string) error {
	clean := filepath.Clean(strings.TrimSpace(target))
	if clean == "" || clean == "." {
		return fmt.Errorf("目标路径不能为空")
	}
	cmd := exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", clean)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	return cmd.Start()
}

func nativeShowItemInFolder(target string) error {
	clean := filepath.Clean(strings.TrimSpace(target))
	if clean == "" || clean == "." {
		return fmt.Errorf("目标路径不能为空")
	}
	cmd := exec.Command("explorer.exe", "/select,"+clean)
	return cmd.Start()
}

func nativeOpenExternalURL(rawURL string) error {
	trimmed := strings.TrimSpace(rawURL)
	u, err := url.Parse(trimmed)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return fmt.Errorf("仅允许打开 http/https 链接")
	}
	cmd := exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", u.String())
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	return cmd.Start()
}
