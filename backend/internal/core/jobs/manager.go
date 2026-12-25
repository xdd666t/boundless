package jobs

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"sync"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/persistence"
)

const (
	StatusQueued    = "queued"
	StatusRunning   = "running"
	StatusSucceeded = "succeeded"
	StatusFailed    = "failed"
	StatusCancelled = "cancelled"
)

// JobRecord 表示统一后台异步任务队列中的一条记录。
type JobRecord struct {
	ID           string `json:"id"`
	Kind         string `json:"kind"`
	Title        string `json:"title"`
	Status       string `json:"status"`
	Progress     int    `json:"progress"`
	Stage        string `json:"stage"`
	Detail       string `json:"detail"`
	OutputPath   string `json:"outputPath"`
	ErrorMessage string `json:"errorMessage"`
	CreatedAt    int64  `json:"createdAt"`
	UpdatedAt    int64  `json:"updatedAt"`
}

// Reporter 允许执行中的任务实时回报阶段与进度百分比。
type Reporter func(progress int, stage string, detail string)

// Runner 为后台任务执行函数签名，返回可选产物路径。
type Runner func(ctx context.Context, report Reporter) (outputPath string, err error)

const (
	defaultProgressThrottle    = 200 * time.Millisecond
	defaultProgressDeltaThresh = 5
)

type jobEmitState struct {
	at       time.Time
	progress int
	status   string
	stage    string
	detail   string
}

// Manager 管理有界并发后台任务队列、取消控制与实时事件广播。
type Manager struct {
	mu               sync.Mutex
	store            *persistence.Store
	onBroadcast      func(topic string, payload any)
	records          []JobRecord
	cancels          map[string]context.CancelFunc
	lastEmit         map[string]jobEmitState
	progressThrottle time.Duration
	progressDelta    int
	sem              chan struct{}
	wg               sync.WaitGroup
	rootCtx          context.Context
	rootCancel       context.CancelFunc
}

func NewManager(store *persistence.Store, maxConcurrent int, onBroadcast func(topic string, payload any)) *Manager {
	if maxConcurrent <= 0 {
		maxConcurrent = 3
	}
	rootCtx, rootCancel := context.WithCancel(context.Background())
	m := &Manager{
		store:            store,
		onBroadcast:      onBroadcast,
		cancels:          make(map[string]context.CancelFunc),
		lastEmit:         make(map[string]jobEmitState),
		progressThrottle: defaultProgressThrottle,
		progressDelta:    defaultProgressDeltaThresh,
		sem:              make(chan struct{}, maxConcurrent),
		rootCtx:          rootCtx,
		rootCancel:       rootCancel,
	}
	m.loadHistory()
	return m
}

func (m *Manager) loadHistory() {
	if m.store == nil || m.store.DB() == nil {
		return
	}
	rows, err := m.store.DB().Query(`SELECT id, kind, title, status, progress, stage, detail, output_path, error_message, created_at, updated_at FROM jobs_history ORDER BY created_at DESC LIMIT 100`)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var r JobRecord
		if scanErr := rows.Scan(&r.ID, &r.Kind, &r.Title, &r.Status, &r.Progress, &r.Stage, &r.Detail, &r.OutputPath, &r.ErrorMessage, &r.CreatedAt, &r.UpdatedAt); scanErr == nil {
			if r.Status == StatusQueued || r.Status == StatusRunning {
				r.Status = StatusCancelled
				r.ErrorMessage = "上次运行中断"
			}
			m.records = append(m.records, r)
		}
	}
}

func (m *Manager) Submit(kind, title string, runner Runner) JobRecord {
	now := time.Now().UnixMilli()
	rec := JobRecord{
		ID:        newJobID(),
		Kind:      kind,
		Title:     title,
		Status:    StatusQueued,
		Progress:  0,
		Stage:     "等待队列",
		CreatedAt: now,
		UpdatedAt: now,
	}
	jobCtx, cancel := context.WithCancel(m.rootCtx)

	m.mu.Lock()
	m.records = append([]JobRecord{rec}, m.records...)
	m.trimRecordsLocked(100)
	m.cancels[rec.ID] = cancel
	m.lastEmit[rec.ID] = jobEmitState{
		at:       time.Now(),
		progress: rec.Progress,
		status:   rec.Status,
		stage:    rec.Stage,
		detail:   rec.Detail,
	}
	m.mu.Unlock()

	m.persistRecord(rec)
	m.emitUpdate(rec)

	m.wg.Add(1)
	go func() {
		defer m.wg.Done()
		defer func() {
			m.mu.Lock()
			delete(m.cancels, rec.ID)
			delete(m.lastEmit, rec.ID)
			m.mu.Unlock()
			cancel()
		}()

		select {
		case m.sem <- struct{}{}:
			defer func() { <-m.sem }()
		case <-jobCtx.Done():
			m.finish(rec.ID, StatusCancelled, 0, "已取消", "", "任务已取消")
			return
		}

		m.update(rec.ID, StatusRunning, 5, "执行中", "")
		outPath, err := runner(jobCtx, func(progress int, stage, detail string) {
			if progress < 0 {
				progress = 0
			}
			if progress > 99 {
				progress = 99
			}
			m.update(rec.ID, StatusRunning, progress, stage, detail)
		})
		if err != nil {
			if jobCtx.Err() != nil {
				m.finish(rec.ID, StatusCancelled, 0, "已取消", "", "用户取消任务")
				return
			}
			m.finish(rec.ID, StatusFailed, 0, "失败", "", err.Error())
			return
		}
		m.finish(rec.ID, StatusSucceeded, 100, "已完成", outPath, "")
	}()

	return rec
}

func (m *Manager) Cancel(jobID string) bool {
	m.mu.Lock()
	cancel, ok := m.cancels[jobID]
	m.mu.Unlock()
	if ok && cancel != nil {
		cancel()
		return true
	}
	return false
}

func (m *Manager) ClearCompleted() int {
	m.mu.Lock()
	kept := make([]JobRecord, 0, len(m.records))
	removed := 0
	for _, r := range m.records {
		if r.Status == StatusQueued || r.Status == StatusRunning {
			kept = append(kept, r)
		} else {
			removed++
		}
	}
	m.records = kept
	m.mu.Unlock()

	if m.store != nil && m.store.DB() != nil {
		_, _ = m.store.DB().Exec(`DELETE FROM jobs_history WHERE status NOT IN (?, ?)`, StatusQueued, StatusRunning)
	}
	m.emitSnapshot()
	return removed
}

func (m *Manager) Snapshot() []JobRecord {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]JobRecord, len(m.records))
	copy(out, m.records)
	return out
}

func (m *Manager) ActiveCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	n := 0
	for _, r := range m.records {
		if r.Status == StatusQueued || r.Status == StatusRunning {
			n++
		}
	}
	return n
}

func (m *Manager) Shutdown(ctx context.Context) error {
	m.rootCancel()
	done := make(chan struct{})
	go func() {
		m.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return fmt.Errorf("等待后台任务排空超时: %w", ctx.Err())
	}
}

func (m *Manager) update(id, status string, progress int, stage, detail string) {
	now := time.Now()
	m.mu.Lock()
	var updated JobRecord
	found := false
	shouldEmit := false
	for i := range m.records {
		if m.records[i].ID == id {
			m.records[i].Status = status
			m.records[i].Progress = progress
			if stage != "" {
				m.records[i].Stage = stage
			}
			if detail != "" {
				m.records[i].Detail = detail
			}
			m.records[i].UpdatedAt = now.UnixMilli()
			updated = m.records[i]
			found = true

			prev, hasPrev := m.lastEmit[id]
			sameMeta := hasPrev &&
				prev.status == updated.Status &&
				prev.stage == updated.Stage &&
				prev.detail == updated.Detail
			delta := updated.Progress - prev.progress
			if delta < 0 {
				delta = -delta
			}
			if !sameMeta ||
				updated.Progress >= 100 ||
				now.Sub(prev.at) >= m.progressThrottle ||
				delta >= m.progressDelta {
				m.lastEmit[id] = jobEmitState{
					at:       now,
					progress: updated.Progress,
					status:   updated.Status,
					stage:    updated.Stage,
					detail:   updated.Detail,
				}
				shouldEmit = true
			}
			break
		}
	}
	m.mu.Unlock()
	if found && shouldEmit {
		m.persistRecord(updated)
		m.emitUpdate(updated)
	}
}

func (m *Manager) finish(id, status string, progress int, stage, outputPath, errMsg string) {
	m.mu.Lock()
	var updated JobRecord
	found := false
	for i := range m.records {
		if m.records[i].ID == id {
			m.records[i].Status = status
			if progress > 0 || status == StatusSucceeded {
				m.records[i].Progress = progress
			}
			m.records[i].Stage = stage
			m.records[i].OutputPath = outputPath
			m.records[i].ErrorMessage = errMsg
			m.records[i].UpdatedAt = time.Now().UnixMilli()
			updated = m.records[i]
			delete(m.lastEmit, id)
			found = true
			break
		}
	}
	m.mu.Unlock()
	if found {
		m.persistRecord(updated)
		m.emitUpdate(updated)
	}
}

func (m *Manager) persistRecord(r JobRecord) {
	if m.store == nil || m.store.DB() == nil {
		return
	}
	_, _ = m.store.DB().Exec(
		`INSERT INTO jobs_history(id, kind, title, status, progress, stage, detail, output_path, error_message, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET status=excluded.status, progress=excluded.progress, stage=excluded.stage, detail=excluded.detail, output_path=excluded.output_path, error_message=excluded.error_message, updated_at=excluded.updated_at`,
		r.ID, r.Kind, r.Title, r.Status, r.Progress, r.Stage, r.Detail, r.OutputPath, r.ErrorMessage, r.CreatedAt, r.UpdatedAt,
	)
}

func (m *Manager) trimRecordsLocked(max int) {
	if len(m.records) <= max {
		return
	}
	// records 按创建时间倒序排列（新任务在头部），优先从尾部淘汰已终结记录，保留全部 queued/running 任务。
	overflow := len(m.records) - max
	for i := len(m.records) - 1; i >= 0 && overflow > 0; i-- {
		st := m.records[i].Status
		if st == StatusQueued || st == StatusRunning {
			continue
		}
		m.records = append(m.records[:i], m.records[i+1:]...)
		overflow--
	}
}

func (m *Manager) emitUpdate(r JobRecord) {
	if m.onBroadcast != nil {
		m.onBroadcast("jobs.updated", map[string]any{
			"job":         r,
			"activeCount": m.ActiveCount(),
		})
	}
}

func (m *Manager) emitSnapshot() {
	if m.onBroadcast != nil {
		m.onBroadcast("jobs.snapshot", map[string]any{
			"jobs":        m.Snapshot(),
			"activeCount": m.ActiveCount(),
		})
	}
}

func newJobID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return "job_" + hex.EncodeToString(b[:])
}
