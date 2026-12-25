package process

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestRunOneShotContinuesAfterOversizedLine(t *testing.T) {
	dir := t.TempDir()
	// Prepare a payload file containing a 400KB single line followed by TAIL_MARKER.
	payloadPath := filepath.Join(dir, "output.txt")
	bigLine := strings.Repeat("A", 400*1024)
	content := bigLine + "\nTAIL_MARKER\n"
	if err := os.WriteFile(payloadPath, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}

	var exe string
	var args []string
	if runtime.GOOS == "windows" {
		exe = "cmd.exe"
		args = []string{"/c", "type", payloadPath}
	} else {
		exe = "cat"
		args = []string{payloadPath}
	}

	var mu sync.Mutex
	var lines []string
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	_, err := RunOneShot(ctx, StartOptions{
		Name:       "long-line-test",
		Executable: exe,
		Args:       args,
		OnLine: func(line string) {
			mu.Lock()
			lines = append(lines, line)
			mu.Unlock()
		},
	})
	if err != nil {
		t.Fatalf("RunOneShot failed: %v", err)
	}

	mu.Lock()
	defer mu.Unlock()
	sawTruncated := false
	sawTail := false
	for _, l := range lines {
		if strings.Contains(l, "[truncated]") {
			sawTruncated = true
		}
		if strings.TrimSpace(l) == "TAIL_MARKER" {
			sawTail = true
		}
	}
	if !sawTruncated {
		t.Fatalf("expected oversized 400KB line to be marked truncated, got %d lines", len(lines))
	}
	if !sawTail {
		t.Fatalf("expected OnLine to receive TAIL_MARKER after 400KB line, got %d lines", len(lines))
	}
}
