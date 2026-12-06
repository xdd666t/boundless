package foundation

import (
	"errors"
	"sync"
)

// FileFilter 定义原生文件选择/保存对话框扩展名过滤条件。
type FileFilter struct {
	Name       string   `json:"name"`
	Extensions []string `json:"extensions"`
}

// NativeDesktopBridge 允许宿主在嵌入 Boundless Go 运行时时注入自定义系统对话框与剪贴板桥接。
// 当独立运行 boundlessd 时，OpenPath / ShowItemInFolder / OpenExternalURL 会自动走零 CGO 原生系统回退。
type NativeDesktopBridge interface {
	IsReady() bool
	PickDirectories(title string, defaultDir string, multiple bool) ([]string, error)
	PickFiles(title string, defaultDir string, multiple bool, filters []FileFilter) ([]string, error)
	SaveFileDialog(title string, defaultPath string, filters []FileFilter) (string, error)
	OpenPath(path string) error
	ShowItemInFolder(path string)
	OpenExternal(rawURL string) error
	WriteClipboardText(text string)
	ReadClipboardText() string
}

var (
	bridgeMu     sync.RWMutex
	nativeBridge NativeDesktopBridge
	errNoBridge  = errors.New("当前独立守护模式未接入桌面对话框桥接，请由宿主或浏览器完成文件选取")
)

func RegisterNativeDesktopBridge(b NativeDesktopBridge) {
	bridgeMu.Lock()
	nativeBridge = b
	bridgeMu.Unlock()
}

func currentBridge() NativeDesktopBridge {
	bridgeMu.RLock()
	b := nativeBridge
	bridgeMu.RUnlock()
	return b
}

func IsDesktopNativeReady() bool {
	b := currentBridge()
	return b != nil && b.IsReady()
}

func PickDirectories(title, defaultDir string, multiple bool) ([]string, error) {
	if b := currentBridge(); b != nil && b.IsReady() {
		return b.PickDirectories(title, defaultDir, multiple)
	}
	return nil, errNoBridge
}

func PickFiles(title, defaultDir string, multiple bool, filters []FileFilter) ([]string, error) {
	if b := currentBridge(); b != nil && b.IsReady() {
		return b.PickFiles(title, defaultDir, multiple, filters)
	}
	return nil, errNoBridge
}

func SaveFileDialog(title, defaultPath string, filters []FileFilter) (string, error) {
	if b := currentBridge(); b != nil && b.IsReady() {
		return b.SaveFileDialog(title, defaultPath, filters)
	}
	return "", errNoBridge
}

func OpenPath(path string) error {
	if b := currentBridge(); b != nil && b.IsReady() {
		return b.OpenPath(path)
	}
	return nativeOpenPath(path)
}

func ShowItemInFolder(path string) error {
	if b := currentBridge(); b != nil && b.IsReady() {
		b.ShowItemInFolder(path)
		return nil
	}
	return nativeShowItemInFolder(path)
}

func OpenExternalURL(rawURL string) error {
	if b := currentBridge(); b != nil && b.IsReady() {
		return b.OpenExternal(rawURL)
	}
	return nativeOpenExternalURL(rawURL)
}

func WriteClipboardText(text string) error {
	if b := currentBridge(); b != nil && b.IsReady() {
		b.WriteClipboardText(text)
		return nil
	}
	return errNoBridge
}

func ReadClipboardText() string {
	if b := currentBridge(); b != nil && b.IsReady() {
		return b.ReadClipboardText()
	}
	return ""
}
