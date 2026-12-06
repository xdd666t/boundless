package jobs

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/persistence"
)

func TestJobManagerLifecycleAndCancel(t *testing.T) {
	store, err := persistence.OpenStore(filepath.Join(t.TempDir(), "jobs.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	mgr := NewManager(store, 2, nil)
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = mgr.Shutdown(ctx)
	}()

	doneCh := make(chan struct{})
	rec := mgr.Submit("test.ok", "快速成功任务", func(ctx context.Context, report Reporter) (string, error) {
		report(50, "处理中", "半程")
		close(doneCh)
		return "/tmp/out.bin", nil
	})
	<-doneCh
	time.Sleep(80 * time.Millisecond)

	var found *JobRecord
	for _, j := range mgr.Snapshot() {
		if j.ID == rec.ID {
			cp := j
			found = &cp
		}
	}
	if found == nil || found.Status != StatusSucceeded || found.Progress != 100 {
		t.Fatalf("expected succeeded job, got %#v", found)
	}

	// 验证取消正在阻塞的任务
	started := make(chan struct{})
	cancelRec := mgr.Submit("test.cancel", "可取消任务", func(ctx context.Context, report Reporter) (string, error) {
		close(started)
		<-ctx.Done()
		return "", ctx.Err()
	})
	<-started
	if !mgr.Cancel(cancelRec.ID) {
		t.Fatal("expected Cancel to return true")
	}
	time.Sleep(100 * time.Millisecond)
	for _, j := range mgr.Snapshot() {
		if j.ID == cancelRec.ID && j.Status != StatusCancelled {
			t.Fatalf("expected cancelled status, got %s", j.Status)
		}
	}
}
