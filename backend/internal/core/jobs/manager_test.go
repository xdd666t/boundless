package jobs

import (
	"context"
	"path/filepath"
	"sync"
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

func TestJobManagerTrimPreservesActiveJobs(t *testing.T) {
	mgr := NewManager(nil, 4, nil)
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = mgr.Shutdown(ctx)
	}()

	started := make(chan struct{})
	release := make(chan struct{})
	activeRec := mgr.Submit("test.active", "常驻活跃任务", func(ctx context.Context, report Reporter) (string, error) {
		close(started)
		<-release
		report(90, "收尾中", "即将完成")
		return "/tmp/done.bin", nil
	})
	<-started

	// 追加 105 个已完成任务，验证裁剪不会误删仍在 running 的 activeRec。
	doneCount := 0
	for i := 0; i < 105; i++ {
		doneCh := make(chan struct{})
		mgr.Submit("test.fast", "已完成任务", func(ctx context.Context, report Reporter) (string, error) {
			close(doneCh)
			return "", nil
		})
		<-doneCh
		doneCount++
	}
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if mgr.ActiveCount() == 1 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if got := mgr.ActiveCount(); got != 1 {
		t.Fatalf("expected ActiveCount()==1 after adding %d completed jobs, got %d", doneCount, got)
	}

	close(release)
	deadline = time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		for _, rec := range mgr.Snapshot() {
			if rec.ID == activeRec.ID && rec.Status == StatusSucceeded {
				return
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("expected active job %s to still transition to succeeded after trimming", activeRec.ID)
}

func TestJobManagerProgressThrottle(t *testing.T) {
	store, err := persistence.OpenStore(filepath.Join(t.TempDir(), "throttle.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	var mu sync.Mutex
	var events []JobRecord
	mgr := NewManager(store, 1, func(topic string, payload any) {
		if topic != "jobs.updated" {
			return
		}
		m, ok := payload.(map[string]any)
		if !ok {
			return
		}
		if rec, ok := m["job"].(JobRecord); ok {
			mu.Lock()
			events = append(events, rec)
			mu.Unlock()
		}
	})
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = mgr.Shutdown(ctx)
	}()

	doneCh := make(chan struct{})
	mgr.Submit("test.throttle", "高频进度合并测试", func(ctx context.Context, report Reporter) (string, error) {
		// 连续 80 次同阶段/同详情、进度差 < 5 的更新应当被合并，只透传少量快照
		for i := 0; i < 80; i++ {
			report(10+(i%4), "下载中", "downloading")
		}
		// 阶段变化立即刷新
		report(14, "校验中", "verifying")
		close(doneCh)
		return "/tmp/ok.bin", nil
	})
	<-doneCh

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		finished := len(events) > 0 && events[len(events)-1].Status == StatusSucceeded
		mu.Unlock()
		if finished {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}

	mu.Lock()
	defer mu.Unlock()
	downloadCount := 0
	verifySeen := false
	for _, ev := range events {
		if ev.Stage == "下载中" {
			downloadCount++
		}
		if ev.Stage == "校验中" {
			verifySeen = true
		}
	}
	if downloadCount != 1 {
		t.Fatalf("expected 80 rapid same-stage small-delta updates to coalesce into 1 broadcast, got %d (total=%d)", downloadCount, len(events))
	}
	if !verifySeen {
		t.Fatalf("expected stage transition '校验中' to flush immediately, got events=%+v", events)
	}
}
