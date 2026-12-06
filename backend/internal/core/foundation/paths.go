package foundation

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
)

const defaultVersion = "0.1.0"

// BuildVersion 可在编译期通过 -ldflags 注入。
var BuildVersion = ""

var (
	versionMu      sync.RWMutex
	overrideVer    string
	cachedVersion  string
	versionResolve sync.Once
)

func SetBuildVersion(v string) {
	versionMu.Lock()
	overrideVer = strings.TrimSpace(v)
	versionMu.Unlock()
}

func AppVersion() string {
	versionMu.RLock()
	if overrideVer != "" {
		v := overrideVer
		versionMu.RUnlock()
		return v
	}
	versionMu.RUnlock()

	if injected := strings.TrimSpace(BuildVersion); injected != "" {
		return strings.TrimPrefix(injected, "v")
	}

	versionResolve.Do(func() {
		cachedVersion = readVersionProperties()
	})
	if cachedVersion != "" {
		return cachedVersion
	}
	return defaultVersion
}

func readVersionProperties() string {
	candidates := []string{
		"version.properties",
		filepath.Join("..", "version.properties"),
		filepath.Join("..", "..", "version.properties"),
	}
	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		candidates = append(candidates,
			filepath.Join(exeDir, "version.properties"),
			filepath.Join(exeDir, "..", "version.properties"),
		)
	}
	for _, p := range candidates {
		raw, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		for _, line := range strings.Split(string(raw), "\n") {
			trimmed := strings.TrimSpace(line)
			if strings.HasPrefix(trimmed, "version=") {
				if val := strings.TrimSpace(strings.TrimPrefix(trimmed, "version=")); val != "" {
					return strings.TrimPrefix(val, "v")
				}
			}
		}
	}
	return defaultVersion
}

// AppPaths 描述 Boundless 本地持久化和受管引擎目录布局。
type AppPaths struct {
	DataDir    string `json:"dataDir"`
	RuntimeDir string `json:"runtimeDir"`
	EnginesDir string `json:"enginesDir"`
	LogsDir    string `json:"logsDir"`
	TempDir    string `json:"tempDir"`
	DBPath     string `json:"dbPath"`
}

// ResolveAppPaths 解析并确保 Boundless 本地数据根目录就绪。
// 可通过 customEnginesDir 复用外部宿主（如 Mote）已下载的开源引擎目录。
func ResolveAppPaths(customRoot string, customEnginesDir ...string) (AppPaths, error) {
	root := strings.TrimSpace(customRoot)
	if root == "" {
		cfgDir, err := os.UserConfigDir()
		if err != nil || strings.TrimSpace(cfgDir) == "" {
			home, homeErr := os.UserHomeDir()
			if homeErr != nil {
				return AppPaths{}, homeErr
			}
			cfgDir = filepath.Join(home, ".config")
		}
		if runtime.GOOS == "windows" {
			if localAppData := strings.TrimSpace(os.Getenv("LOCALAPPDATA")); localAppData != "" {
				cfgDir = localAppData
			}
		}
		root = filepath.Join(cfgDir, "Boundless")
	}

	absRoot, err := filepath.Abs(root)
	if err != nil {
		return AppPaths{}, err
	}

	enginesDir := filepath.Join(absRoot, "engines")
	if len(customEnginesDir) > 0 && strings.TrimSpace(customEnginesDir[0]) != "" {
		if absEng, absErr := filepath.Abs(strings.TrimSpace(customEnginesDir[0])); absErr == nil {
			enginesDir = absEng
		}
	}

	paths := AppPaths{
		DataDir:    absRoot,
		RuntimeDir: filepath.Join(absRoot, "runtime"),
		EnginesDir: enginesDir,
		LogsDir:    filepath.Join(absRoot, "logs"),
		TempDir:    filepath.Join(absRoot, "tmp"),
		DBPath:     filepath.Join(absRoot, "boundless.db"),
	}

	for _, dir := range []string{
		paths.DataDir,
		paths.RuntimeDir,
		paths.EnginesDir,
		paths.LogsDir,
		paths.TempDir,
	} {
		if mkErr := os.MkdirAll(dir, 0o755); mkErr != nil {
			return AppPaths{}, mkErr
		}
	}
	return paths, nil
}
