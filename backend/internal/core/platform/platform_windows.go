//go:build windows

package platform

import (
	"os"
	"path/filepath"
)

func joinHint(base string, elems ...string) string {
	if base == "" {
		return ""
	}
	parts := append([]string{base}, elems...)
	return filepath.Join(parts...)
}

// EngineInstallHints 返回 Windows 下常见本机已装开源工具的标准安装路径提示，便于零下载自动复用。
func EngineInstallHints(engineID string) []string {
	programFiles := os.Getenv("ProgramFiles")
	programFilesX86 := os.Getenv("ProgramFiles(x86)")
	localAppData := os.Getenv("LOCALAPPDATA")
	home := UserHomeDir()

	switch engineID {
	case "ffmpeg":
		return []string{
			joinHint(home, "scoop", "shims", "ffmpeg.exe"),
			joinHint(programFiles, "ffmpeg", "bin", "ffmpeg.exe"),
			`C:\ffmpeg\bin\ffmpeg.exe`,
		}
	case "yt-dlp":
		return []string{
			joinHint(home, "scoop", "shims", "yt-dlp.exe"),
			joinHint(localAppData, "Microsoft", "WinGet", "Links", "yt-dlp.exe"),
		}
	case "typst":
		return []string{
			joinHint(home, "scoop", "shims", "typst.exe"),
			joinHint(home, ".cargo", "bin", "typst.exe"),
			joinHint(localAppData, "Microsoft", "WinGet", "Links", "typst.exe"),
		}
	case "7zz":
		return []string{
			joinHint(programFiles, "7-Zip", "7z.exe"),
			joinHint(programFilesX86, "7-Zip", "7z.exe"),
			joinHint(home, "scoop", "shims", "7z.exe"),
		}
	case "libreoffice":
		return []string{
			joinHint(programFiles, "LibreOffice", "program", "soffice.exe"),
			joinHint(programFilesX86, "LibreOffice", "program", "soffice.exe"),
		}
	case "pandoc":
		return []string{
			joinHint(localAppData, "Pandoc", "pandoc.exe"),
			joinHint(programFiles, "Pandoc", "pandoc.exe"),
			joinHint(home, "scoop", "shims", "pandoc.exe"),
		}
	case "exiftool":
		return []string{
			joinHint(home, "scoop", "shims", "exiftool.exe"),
			`C:\Tools\exiftool.exe`,
		}
	case "czkawka-cli":
		return []string{
			joinHint(home, "scoop", "shims", "czkawka_cli.exe"),
		}
	case "ripgrep":
		return []string{
			joinHint(home, "scoop", "shims", "rg.exe"),
			joinHint(home, ".cargo", "bin", "rg.exe"),
			joinHint(localAppData, "Microsoft", "WinGet", "Links", "rg.exe"),
		}
	default:
		return nil
	}
}
