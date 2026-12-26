package jobs

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strings"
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
	dbMu             sync.Mutex
	store            *persistence.Store
	onBroadcast      func(topic string, payload any)
	records          []JobRecord
	cancels          map[string]context.CancelFunc
	lastEmit         map[string]jobEmitState
	clearGen         uint64
	opSeq            uint64
	lastOpSeq        map[string]uint64
	dbClearedGen     uint64
	dbPrunedMaxSeq   uint64
	dbOpSeq          map[string]uint64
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
		lastOpSeq:        make(map[string]uint64),
		dbOpSeq:          make(map[string]uint64),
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
				r.Detail = ""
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
	m.opSeq++
	opSeq := m.opSeq
	m.lastOpSeq[rec.ID] = opSeq
	clearGen := m.clearGen
	evictedIDs, evictedMaxSeq := m.trimRecordsLocked(100)
	m.cancels[rec.ID] = cancel
	m.lastEmit[rec.ID] = jobEmitState{
		at:       time.Now(),
		progress: rec.Progress,
		status:   rec.Status,
		stage:    rec.Stage,
		detail:   rec.Detail,
	}
	active := m.activeCountLocked()
	m.mu.Unlock()

	if len(evictedIDs) > 0 {
		m.pruneDBOpSeq(evictedIDs, evictedMaxSeq)
	}
	m.persistRecord(rec, clearGen, opSeq)
	m.emitUpdate(rec, active)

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
	var removedIDs []string
	var removedMaxSeq uint64
	for _, r := range m.records {
		if r.Status == StatusQueued || r.Status == StatusRunning {
			kept = append(kept, r)
		} else {
			removedIDs = append(removedIDs, r.ID)
			if seq, ok := m.lastOpSeq[r.ID]; ok {
				if seq > removedMaxSeq {
					removedMaxSeq = seq
				}
				delete(m.lastOpSeq, r.ID)
			}
		}
	}
	m.records = kept
	var clearGen uint64
	removed := len(removedIDs)
	if removed > 0 {
		m.clearGen++
		clearGen = m.clearGen
	}
	m.mu.Unlock()

	if removed > 0 {
		m.dbMu.Lock()
		if clearGen > m.dbClearedGen {
			m.dbClearedGen = clearGen
		}
		m.pruneDBOpSeqLocked(removedIDs, removedMaxSeq)
		if m.store != nil && m.store.DB() != nil {
			m.deleteCompletedIDsLocked(removedIDs)
		}
		m.dbMu.Unlock()
	}

	m.emitSnapshot()
	return removed
}

func (m *Manager) deleteCompletedIDsLocked(ids []string) {
	const batchSize = 500
	db := m.store.DB()
	tx, err := db.Begin()
	if err != nil {
		return
	}
	defer func() { _ = tx.Rollback() }()
	for start := 0; start < len(ids); start += batchSize {
		end := start + batchSize
		if end > len(ids) {
			end = len(ids)
		}
		chunk := ids[start:end]
		placeholders := strings.Repeat("?,", len(chunk)-1) + "?"
		args := make([]any, len(chunk))
		for i, id := range chunk {
			args[i] = id
		}
		if _, execErr := tx.Exec(`DELETE FROM jobs_history WHERE id IN (`+placeholders+`)`, args...); execErr != nil {
			return
		}
	}
	_ = tx.Commit()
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
	return m.activeCountLocked()
}

func (m *Manager) activeCountLocked() int {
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
	var clearGen, opSeq uint64
	var active int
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
				m.opSeq++
				opSeq = m.opSeq
				m.lastOpSeq[id] = opSeq
				clearGen = m.clearGen
				active = m.activeCountLocked()
				shouldEmit = true
			}
			break
		}
	}
	m.mu.Unlock()
	if found && shouldEmit {
		m.persistRecord(updated, clearGen, opSeq)
		m.emitUpdate(updated, active)
	}
}

func (m *Manager) finish(id, status string, progress int, stage, outputPath, errMsg string) {
	m.mu.Lock()
	var updated JobRecord
	var clearGen, opSeq uint64
	var active int
	found := false
	for i := range m.records {
		if m.records[i].ID == id {
			m.records[i].Status = status
			if progress > 0 || status == StatusSucceeded {
				m.records[i].Progress = progress
			}
			m.records[i].Stage = stage
			if status == StatusFailed || status == StatusCancelled {
				m.records[i].Detail = ""
			}
			m.records[i].OutputPath = outputPath
			m.records[i].ErrorMessage = errMsg
			m.records[i].UpdatedAt = time.Now().UnixMilli()
			updated = m.records[i]
			delete(m.lastEmit, id)
			m.opSeq++
			opSeq = m.opSeq
			m.lastOpSeq[id] = opSeq
			clearGen = m.clearGen
			active = m.activeCountLocked()
			found = true
			break
		}
	}
	m.mu.Unlock()
	if found {
		m.persistRecord(updated, clearGen, opSeq)
		m.emitUpdate(updated, active)
	}
}

func (m *Manager) pruneDBOpSeqLocked(ids []string, evictedMaxSeq uint64) {
	if evictedMaxSeq > m.dbPrunedMaxSeq {
		m.dbPrunedMaxSeq = evictedMaxSeq
	}
	for _, id := range ids {
		if seq, ok := m.dbOpSeq[id]; ok {
			if seq > m.dbPrunedMaxSeq {
				m.dbPrunedMaxSeq = seq
			}
			delete(m.dbOpSeq, id)
		}
	}
}

func (m *Manager) pruneDBOpSeq(ids []string, evictedMaxSeq uint64) {
	m.dbMu.Lock()
	m.pruneDBOpSeqLocked(ids, evictedMaxSeq)
	m.dbMu.Unlock()
}

func (m *Manager) persistRecord(r JobRecord, clearGen, opSeq uint64) {
	m.dbMu.Lock()
	defer m.dbMu.Unlock()
	if clearGen < m.dbClearedGen {
		return
	}
	if prevSeq, ok := m.dbOpSeq[r.ID]; ok {
		if opSeq < prevSeq {
			return
		}
	} else if opSeq <= m.dbPrunedMaxSeq {
		return
	}
	m.dbOpSeq[r.ID] = opSeq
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

func (m *Manager) trimRecordsLocked(max int) ([]string, uint64) {
	if len(m.records) <= max {
		return nil, 0
	}
	// records 按创建时间倒序排列（新任务在头部），优先从尾部淘汰已终结记录，保留全部 queued/running 任务。
	var evicted []string
	var maxEvictedSeq uint64
	overflow := len(m.records) - max
	for i := len(m.records) - 1; i >= 0 && overflow > 0; i-- {
		st := m.records[i].Status
		if st == StatusQueued || st == StatusRunning {
			continue
		}
		evID := m.records[i].ID
		evicted = append(evicted, evID)
		if seq, ok := m.lastOpSeq[evID]; ok {
			if seq > maxEvictedSeq {
				maxEvictedSeq = seq
			}
			delete(m.lastOpSeq, evID)
		}
		m.records = append(m.records[:i], m.records[i+1:]...)
		overflow--
	}
	return evicted, maxEvictedSeq
}

func (m *Manager) emitUpdate(r JobRecord, activeCount int) {
	if m.onBroadcast != nil {
		m.onBroadcast("jobs.updated", map[string]any{
			"job":         r,
			"activeCount": activeCount,
		})
	}
}

func (m *Manager) emitSnapshot() {
	if m.onBroadcast == nil {
		return
	}
	m.mu.Lock()
	jobs := make([]JobRecord, len(m.records))
	copy(jobs, m.records)
	active := m.activeCountLocked()
	m.mu.Unlock()
	m.onBroadcast("jobs.snapshot", map[string]any{
		"jobs":        jobs,
		"activeCount": active,
	})
}

func newJobID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return "job_" + hex.EncodeToString(b[:])
}
