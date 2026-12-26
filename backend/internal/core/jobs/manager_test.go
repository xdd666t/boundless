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

func TestRound2FinishClearsDetailNoZombieAndConsistentSnapshot(t *testing.T) {
	store, err := persistence.OpenStore(filepath.Join(t.TempDir(), "r2-jobs.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	var snapMu sync.Mutex
	var snapMismatches int
	mgr := NewManager(store, 4, func(topic string, payload any) {
		if topic != "jobs.snapshot" {
			return
		}
		m := payload.(map[string]any)
		list := m["jobs"].([]JobRecord)
		gotActive := m["activeCount"].(int)
		wantActive := 0
		for _, j := range list {
			if j.Status == StatusQueued || j.Status == StatusRunning {
				wantActive++
			}
		}
		if gotActive != wantActive {
			snapMu.Lock()
			snapMismatches++
			snapMu.Unlock()
		}
	})
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = mgr.Shutdown(ctx)
	}()

	// 1. 失败终结清空 Detail（保留 ErrorMessage）
	failDone := make(chan struct{})
	failRec := mgr.Submit("test.fail", "失败任务", func(ctx context.Context, report Reporter) (string, error) {
		report(40, "下载中", "12 / 30 MB")
		close(failDone)
		return "", context.DeadlineExceeded
	})
	<-failDone
	deadline := time.Now().Add(2 * time.Second)
	var finalFail *JobRecord
	for time.Now().Before(deadline) {
		for _, j := range mgr.Snapshot() {
			if j.ID == failRec.ID && j.Status == StatusFailed {
				cp := j
				finalFail = &cp
			}
		}
		if finalFail != nil {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if finalFail == nil || finalFail.Detail != "" || finalFail.ErrorMessage == "" {
		t.Fatalf("expected failed job to clear Detail and keep ErrorMessage, got %+v", finalFail)
	}

	// 2. ClearCompleted 后迟到的旧 persistRecord（clearGen 过期）不得在 SQLite 中“诈尸”
	oldGen := uint64(0)
	mgr.ClearCompleted()
	staleRec := failRec
	staleRec.ID = "job_stale_zombie"
	staleRec.Status = StatusSucceeded
	mgr.persistRecord(staleRec, oldGen, 999)

	// 3. 乱序旧 opSeq 不得把已终结记录回写为 running
	freshRec := mgr.Submit("test.seq", "乱序守卫", func(ctx context.Context, report Reporter) (string, error) {
		return "/tmp/final.bin", nil
	})
	deadline = time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		done := false
		for _, j := range mgr.Snapshot() {
			if j.ID == freshRec.ID && j.Status == StatusSucceeded {
				done = true
			}
		}
		if done {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	mgr.mu.Lock()
	curGen := mgr.clearGen
	mgr.mu.Unlock()
	regressed := freshRec
	regressed.Status = StatusRunning
	regressed.Progress = 10
	mgr.persistRecord(regressed, curGen, 0)

	var zombieCount int
	if err = store.DB().QueryRow(`SELECT COUNT(*) FROM jobs_history WHERE id = ?`, "job_stale_zombie").Scan(&zombieCount); err != nil {
		t.Fatal(err)
	}
	if zombieCount != 0 {
		t.Fatalf("expected zombie row skipped after ClearCompleted, found %d", zombieCount)
	}
	var gotStatus string
	if err = store.DB().QueryRow(`SELECT status FROM jobs_history WHERE id = ?`, freshRec.ID).Scan(&gotStatus); err != nil {
		t.Fatal(err)
	}
	if gotStatus != StatusSucceeded {
		t.Fatalf("expected stale opSeq not to regress status, got %q", gotStatus)
	}

	// 4. 并发 Submit + ClearCompleted 验证 emitSnapshot 内 jobs 与 activeCount 始终一致
	var wg sync.WaitGroup
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < 10; j++ {
				mgr.Submit("test.race", "并发任务", func(ctx context.Context, report Reporter) (string, error) {
					report(50, "处理中", "半程")
					return "", nil
				})
				mgr.ClearCompleted()
			}
		}()
	}
	wg.Wait()
	snapMu.Lock()
	if snapMismatches != 0 {
		t.Fatalf("detected %d inconsistent jobs.snapshot broadcasts", snapMismatches)
	}
	snapMu.Unlock()
}

func TestRound2ReworkPrunedWatermarkAndTargetedClear(t *testing.T) {
	store, err := persistence.OpenStore(filepath.Join(t.TempDir(), "r2-rework.db"))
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

	// 1. P2-1: trim/prune 淘汰后记录 dbPrunedMaxSeq，旧 opSeq 不得回退或诈尸写入 SQLite
	now := time.Now().UnixMilli()
	evictedRec := JobRecord{
		ID:        "job_evict_1",
		Kind:      "test.evict",
		Title:     "被淘汰任务",
		Status:    StatusSucceeded,
		Progress:  100,
		Stage:     "已完成",
		CreatedAt: now,
		UpdatedAt: now,
	}
	mgr.persistRecord(evictedRec, 0, 10)
	mgr.pruneDBOpSeq([]string{"job_evict_1"}, 0)

	staleUpdate := evictedRec
	staleUpdate.Status = StatusRunning
	staleUpdate.Progress = 25
	mgr.persistRecord(staleUpdate, 0, 10)

	var gotStatus string
	if err = store.DB().QueryRow(`SELECT status FROM jobs_history WHERE id = ?`, "job_evict_1").Scan(&gotStatus); err != nil {
		t.Fatal(err)
	}
	if gotStatus != StatusSucceeded {
		t.Fatalf("expected pruned watermark to block stale opSeq=10 regression, got %q", gotStatus)
	}

	staleNewID := evictedRec
	staleNewID.ID = "job_evict_ghost"
	staleNewID.Status = StatusRunning
	mgr.persistRecord(staleNewID, 0, 9)
	var ghostCount int
	if err = store.DB().QueryRow(`SELECT COUNT(*) FROM jobs_history WHERE id = ?`, "job_evict_ghost").Scan(&ghostCount); err != nil {
		t.Fatal(err)
	}
	if ghostCount != 0 {
		t.Fatalf("expected pruned watermark to block ghost opSeq=9 insert, got %d", ghostCount)
	}

	// 2. P2-2: ClearCompleted 按 removedIDs 精准删除，绝不误删间隙内完成的新任务
	oldDone := JobRecord{
		ID:        "job_old_done",
		Kind:      "test.clear",
		Title:     "待清理旧任务",
		Status:    StatusSucceeded,
		Progress:  100,
		Stage:     "已完成",
		CreatedAt: now,
		UpdatedAt: now,
	}
	gapDone := JobRecord{
		ID:        "job_gap_new_done",
		Kind:      "test.clear",
		Title:     "间隙新完成任务",
		Status:    StatusSucceeded,
		Progress:  100,
		Stage:     "已完成",
		CreatedAt: now + 1,
		UpdatedAt: now + 1,
	}
	mgr.mu.Lock()
	mgr.records = []JobRecord{oldDone}
	mgr.lastOpSeq[oldDone.ID] = 20
	mgr.mu.Unlock()
	mgr.persistRecord(oldDone, 0, 20)
	// 模拟间隙内已经落盘的新完成任务（不在 removedIDs 中）
	mgr.persistRecord(gapDone, 1, 21)

	removed := mgr.ClearCompleted()
	if removed != 1 {
		t.Fatalf("expected 1 removed job, got %d", removed)
	}
	var oldCnt, gapCnt int
	if err = store.DB().QueryRow(`SELECT COUNT(*) FROM jobs_history WHERE id = ?`, oldDone.ID).Scan(&oldCnt); err != nil {
		t.Fatal(err)
	}
	if err = store.DB().QueryRow(`SELECT COUNT(*) FROM jobs_history WHERE id = ?`, gapDone.ID).Scan(&gapCnt); err != nil {
		t.Fatal(err)
	}
	if oldCnt != 0 || gapCnt != 1 {
		t.Fatalf("expected oldDone deleted (0) and gapDone preserved (1), got old=%d gap=%d", oldCnt, gapCnt)
	}
}
