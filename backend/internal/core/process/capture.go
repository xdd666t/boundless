package process

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
)

const defaultMaxCaptureBytes = 256 * 1024

// CaptureOptions 描述短时 CLI 子进程的隔离运行与输出捕获参数。
type CaptureOptions struct {
	Name           string
	Executable     string
	Args           []string
	WorkDir        string
	ExtraEnv       []string
	RemoveEnvKeys  []string
	MaxOutputBytes int64
}

// CaptureResult 记录分离后的 stdout/stderr 字节流与退出码。
type CaptureResult struct {
	Stdout   []byte
	Stderr   []byte
	ExitCode int
}

// RunCaptured 以隐藏窗口 + 进程树隔离（JobObject/PGID）运行一次性 CLI，独立捕获有界 stdout/stderr。
func RunCaptured(ctx context.Context, opts CaptureOptions) (CaptureResult, error) {
	if strings.TrimSpace(opts.Executable) == "" {
		return CaptureResult{}, fmt.Errorf("子进程可执行文件路径为空 (%s)", opts.Name)
	}
	limit := opts.MaxOutputBytes
	if limit <= 0 {
		limit = defaultMaxCaptureBytes
	}

	cmd := exec.Command(opts.Executable, opts.Args...)
	configurePlatformCommand(cmd)
	if strings.TrimSpace(opts.WorkDir) != "" {
		cmd.Dir = opts.WorkDir
	}
	cmd.Env = buildFilteredEnv(os.Environ(), opts.RemoveEnvKeys, opts.ExtraEnv)

	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		return CaptureResult{}, err
	}
	stderrPipe, err := cmd.StderrPipe()
	if err != nil {
		return CaptureResult{}, err
	}

	if err = cmd.Start(); err != nil {
		return CaptureResult{}, fmt.Errorf("启动子进程 %s 失败: %w", opts.Name, err)
	}

	jobHandle := attachProcessTreeGuard(cmd.Process)
	defer releaseProcessTreeGuard(jobHandle)

	var stdoutBuf, stderrBuf bytes.Buffer
	var readErrMu sync.Mutex
	var overflowErr error
	var pipeWG sync.WaitGroup
	pipeWG.Add(2)

	readBounded := func(r io.Reader, dst *bytes.Buffer) {
		defer pipeWG.Done()
		limited := io.LimitReader(r, limit+1)
		n, _ := io.Copy(dst, limited)
		if n > limit {
			readErrMu.Lock()
			if overflowErr == nil {
				overflowErr = fmt.Errorf("子进程 %s 输出超过上限 %d 字节", opts.Name, limit)
			}
			readErrMu.Unlock()
			// 排空管道剩余输出，防止子进程写满 OS 管道缓冲后永久死锁
			_, _ = io.Copy(io.Discard, r)
		}
	}
	go readBounded(stdoutPipe, &stdoutBuf)
	go readBounded(stderrPipe, &stderrBuf)

	waitCh := make(chan error, 1)
	go func() {
		pipeWG.Wait()
		waitCh <- cmd.Wait()
	}()

	var waitErr error
	select {
	case waitErr = <-waitCh:
	case <-ctx.Done():
		_ = terminateProcessTree(cmd.Process, jobHandle)
		<-waitCh
		return CaptureResult{
			Stdout:   stdoutBuf.Bytes(),
			Stderr:   stderrBuf.Bytes(),
			ExitCode: -1,
		}, ctx.Err()
	}

	res := CaptureResult{
		Stdout:   stdoutBuf.Bytes(),
		Stderr:   stderrBuf.Bytes(),
		ExitCode: 0,
	}
	if waitErr != nil {
		var exitErr *exec.ExitError
		if errors.As(waitErr, &exitErr) {
			res.ExitCode = exitErr.ExitCode()
		} else {
			res.ExitCode = -1
		}
	}
	if overflowErr != nil {
		return res, overflowErr
	}
	return res, waitErr
}

func buildFilteredEnv(base, removeKeys, extra []string) []string {
	removeSet := make(map[string]struct{}, len(removeKeys)+len(extra))
	for _, k := range removeKeys {
		if t := strings.ToUpper(strings.TrimSpace(k)); t != "" {
			removeSet[t] = struct{}{}
		}
	}
	for _, kv := range extra {
		if eq := strings.IndexByte(kv, '='); eq > 0 {
			removeSet[strings.ToUpper(strings.TrimSpace(kv[:eq]))] = struct{}{}
		}
	}
	out := make([]string, 0, len(base)+len(extra))
	for _, entry := range base {
		eq := strings.IndexByte(entry, '=')
		if eq > 0 {
			key := strings.ToUpper(strings.TrimSpace(entry[:eq]))
			if _, drop := removeSet[key]; drop {
				continue
			}
		}
		out = append(out, entry)
	}
	out = append(out, extra...)
	return out
}
