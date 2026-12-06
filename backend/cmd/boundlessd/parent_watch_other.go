//go:build !windows

package main

import (
	"context"
	"os"
	"syscall"
	"time"
)

func watchParentProcess(ctx context.Context, pid int, done chan<- struct{}) {
	ticker := time.NewTicker(1 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if os.Getppid() == 1 {
				close(done)
				return
			}
			if err := syscall.Kill(pid, 0); err != nil {
				close(done)
				return
			}
		}
	}
}
