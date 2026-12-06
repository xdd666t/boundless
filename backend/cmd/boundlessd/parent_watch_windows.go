//go:build windows

package main

import (
	"context"
	"time"

	"golang.org/x/sys/windows"
)

func watchParentProcess(ctx context.Context, pid int, done chan<- struct{}) {
	handle, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
	if err != nil {
		close(done)
		return
	}
	defer windows.CloseHandle(handle)

	waitDone := make(chan struct{})
	go func() {
		defer close(waitDone)
		for {
			event, waitErr := windows.WaitForSingleObject(handle, 500)
			if waitErr != nil || event == windows.WAIT_OBJECT_0 {
				return
			}
			select {
			case <-ctx.Done():
				return
			default:
			}
		}
	}()

	select {
	case <-ctx.Done():
	case <-waitDone:
		select {
		case <-ctx.Done():
		case <-time.After(10 * time.Millisecond):
			close(done)
		}
	}
}
