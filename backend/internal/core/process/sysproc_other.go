//go:build !windows

package process

import (
	"os"
	"os/exec"
	"syscall"
)

type platformJobHandle struct{}

func zeroJobHandle() platformJobHandle { return platformJobHandle{} }

func configurePlatformCommand(cmd *exec.Cmd) {
	if cmd == nil {
		return
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Setpgid: true,
	}
}

func attachProcessTreeGuard(_ *os.Process) platformJobHandle { return platformJobHandle{} }
func releaseProcessTreeGuard(_ platformJobHandle)            {}

func sendGracefulStopSignal(proc *os.Process) bool {
	if proc == nil || proc.Pid <= 0 {
		return false
	}
	return syscall.Kill(-proc.Pid, syscall.SIGTERM) == nil
}

func terminateProcessTree(proc *os.Process, _ platformJobHandle) error {
	if proc == nil || proc.Pid <= 0 {
		return nil
	}
	if err := syscall.Kill(-proc.Pid, syscall.SIGKILL); err == nil {
		return nil
	}
	return proc.Kill()
}
