//go:build !windows

package platform

import "path/filepath"

// EngineInstallHints 返回 macOS / Linux 下常见本机已装开源工具的标准安装路径提示。
func EngineInstallHints(engineID string) []string {
	home := UserHomeDir()
	switch engineID {
	case "ffmpeg":
		return []string{"/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"}
	case "7zz":
		return []string{"/opt/homebrew/bin/7zz", "/usr/local/bin/7zz", "/usr/bin/7z"}
	case "libreoffice":
		return []string{
			"/Applications/LibreOffice.app/Contents/MacOS/soffice",
			"/usr/bin/soffice",
			"/usr/bin/libreoffice",
		}
	case "pandoc":
		return []string{"/opt/homebrew/bin/pandoc", "/usr/local/bin/pandoc", "/usr/bin/pandoc"}
	case "ghostscript":
		return []string{"/opt/homebrew/bin/gs", "/usr/local/bin/gs", "/usr/bin/gs"}
	case "exiftool":
		return []string{"/opt/homebrew/bin/exiftool", "/usr/local/bin/exiftool", "/usr/bin/exiftool"}
	case "ripgrep":
		return []string{"/opt/homebrew/bin/rg", filepath.Join(home, ".cargo", "bin", "rg"), "/usr/bin/rg"}
	default:
		return nil
	}
}
