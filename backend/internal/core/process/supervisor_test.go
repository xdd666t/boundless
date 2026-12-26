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

func TestRunCapturedDrainsOversizedOutputWithoutDeadlock(t *testing.T) {
	dir := t.TempDir()
	payloadPath := filepath.Join(dir, "big.txt")
	// Write 256KB (> typical OS pipe buffer 64KB) while capturing max 4KB
	if err := os.WriteFile(payloadPath, []byte(strings.Repeat("X", 256*1024)), 0o600); err != nil {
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

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := RunCaptured(ctx, CaptureOptions{
		Name:           "overflow-drain-test",
		Executable:     exe,
		Args:           args,
		MaxOutputBytes: 4096,
	})
	if err == nil || !strings.Contains(err.Error(), "超过上限") {
		t.Fatalf("expected overflow error without hanging, got %v", err)
	}
}

func TestManagedProcessConcurrentStopNoRace(t *testing.T) {
	var exe string
	var args []string
	if runtime.GOOS == "windows" {
		exe = "cmd.exe"
		args = []string{"/c", "ping -n 10 127.0.0.1 >nul"}
	} else {
		exe = "sh"
		args = []string{"-c", "sleep 5"}
	}

	for i := 0; i < 6; i++ {
		mp, err := StartProcess(StartOptions{
			Name:       "concurrent-stop-test",
			Executable: exe,
			Args:       args,
		})
		if err != nil {
			t.Fatalf("StartProcess failed on iter %d: %v", i, err)
		}
		var wg sync.WaitGroup
		for j := 0; j < 4; j++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				_ = mp.Stop(20 * time.Millisecond)
			}()
		}
		wg.Wait()
		select {
		case <-mp.Done():
		case <-time.After(3 * time.Second):
			t.Fatalf("process did not finish cleanly on iter %d", i)
		}
	}
}
