package persistence

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"path/filepath"
	"strings"
	"sync"

	_ "modernc.org/sqlite"

	"github.com/xdd666t/boundless/backend/internal/core/contract"
)

// Store 封装纯 Go 嵌入式 SQLite (WAL 模式) 持久化与 OperationTrace 内存投影。
type Store struct {
	mu          sync.RWMutex
	db          *sql.DB
	trace       map[string]string
	allowed     map[string]string
	rawTrace    map[string]string
	nonPortable map[string]struct{}
}

func buildSQLiteDSN(dbPath string) (string, error) {
	raw := strings.TrimSpace(dbPath)
	const pragmas = "_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(ON)"
	if raw == ":memory:" {
		return "file::memory:?" + pragmas, nil
	}
	absPath, err := filepath.Abs(raw)
	if err != nil {
		return "", fmt.Errorf("解析 SQLite 路径失败: %w", err)
	}
	uriPath := filepath.ToSlash(absPath)
	if !strings.HasPrefix(uriPath, "/") {
		uriPath = "/" + uriPath
	}
	u := url.URL{
		Scheme:   "file",
		Path:     uriPath,
		RawQuery: pragmas,
	}
	return u.String(), nil
}

// OpenStore 打开并初始化 Mote SQLite 数据库与全部核心表结构。
func OpenStore(dbPath string) (*Store, error) {
	dsn, err := buildSQLiteDSN(dbPath)
	if err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("打开 SQLite 失败: %w", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	if err = initSchema(db); err != nil {
		_ = db.Close()
		return nil, err
	}

	s := &Store{
		db:          db,
		trace:       make(map[string]string, len(DefaultOperationTraceValues)),
		allowed:     make(map[string]string, len(DefaultOperationTraceValues)),
		rawTrace:    make(map[string]string),
		nonPortable: make(map[string]struct{}, len(CoreNonPortableTraceKeys)),
	}
	for k, v := range DefaultOperationTraceValues {
		s.trace[k] = v
		s.allowed[k] = v
	}
	for _, k := range CoreNonPortableTraceKeys {
		s.nonPortable[k] = struct{}{}
	}
	if err = s.loadTraceSnapshot(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return s, nil
}

func initSchema(db *sql.DB) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS operation_trace (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL,
			updated_at INTEGER NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS kv_documents (
			namespace TEXT NOT NULL,
			key TEXT NOT NULL,
			payload TEXT NOT NULL,
			updated_at INTEGER NOT NULL,
			PRIMARY KEY (namespace, key)
		);`,
		`CREATE TABLE IF NOT EXISTS jobs_history (
			id TEXT PRIMARY KEY,
			kind TEXT NOT NULL,
			title TEXT NOT NULL,
			status TEXT NOT NULL,
			progress INTEGER NOT NULL,
			stage TEXT NOT NULL,
			detail TEXT NOT NULL,
			output_path TEXT NOT NULL,
			error_message TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_jobs_history_created_at ON jobs_history(created_at DESC);`,
	}
	for _, stmt := range stmts {
		if _, err := db.Exec(stmt); err != nil {
			return fmt.Errorf("初始化 SQLite 表结构失败: %w", err)
		}
	}
	return nil
}

// DB 暴露底层连接供同仓领域模块在事务内读写专属表。
func (s *Store) DB() *sql.DB {
	return s.db
}

func (s *Store) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return nil
	}
	err := s.db.Close()
	s.db = nil
	return err
}

func (s *Store) loadTraceSnapshot() error {
	rows, err := s.db.Query(`SELECT key, value FROM operation_trace`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var k, v string
		if scanErr := rows.Scan(&k, &v); scanErr != nil {
			return scanErr
		}
		s.rawTrace[k] = v
		if _, allowed := s.allowed[k]; allowed {
			s.trace[k] = v
		}
	}
	return rows.Err()
}

// RegisterTraceNamespace 允许各业务工坊自注册专属 OperationTrace 命名空间、默认值、
// 非便携键标记以及历史旧键迁移器，彻底解除 core/persistence 对业务模块的硬编码耦合。
func (s *Store) RegisterTraceNamespace(ns contract.TraceNamespace) error {
	prefix := strings.TrimSpace(ns.Prefix)
	if prefix == "" {
		return fmt.Errorf("TraceNamespace 缺少前缀")
	}
	wantPrefix := prefix + "."

	s.mu.Lock()
	defer s.mu.Unlock()

	for k, defVal := range ns.Defaults {
		if !strings.HasPrefix(k, wantPrefix) {
			return fmt.Errorf("OperationTrace 键 %q 不符合命名空间前缀 %q", k, wantPrefix)
		}
		if _, dup := s.allowed[k]; dup {
			return fmt.Errorf("OperationTrace 键重复注册: %s", k)
		}
		s.allowed[k] = defVal
		if rawVal, exists := s.rawTrace[k]; exists {
			s.trace[k] = rawVal
		} else {
			s.trace[k] = defVal
		}
	}
	for _, k := range ns.NonPortableKeys {
		if strings.TrimSpace(k) != "" {
			s.nonPortable[k] = struct{}{}
		}
	}
	if ns.Migrate != nil && len(s.rawTrace) > 0 {
		rawCopy := make(map[string]string, len(s.rawTrace))
		for k, v := range s.rawTrace {
			rawCopy[k] = v
		}
		ns.Migrate(rawCopy, s.trace)
	}
	return nil
}

// IsNonPortableTraceKey 判断轨迹键是否属于本机私有路径/布局状态（不参与跨机同步）。
func (s *Store) IsNonPortableTraceKey(key string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	_, ok := s.nonPortable[key]
	return ok
}

// AllowedTraceDefaults 返回已注册的全部平台与工坊 OperationTrace 键默认值拷贝。
func (s *Store) AllowedTraceDefaults() map[string]string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make(map[string]string, len(s.allowed))
	for k, v := range s.allowed {
		out[k] = v
	}
	return out
}

// TraceSnapshot 返回防御性拷贝后的全量现场记忆快照。
func (s *Store) TraceSnapshot() map[string]string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make(map[string]string, len(s.trace))
	for k, v := range s.trace {
		out[k] = v
	}
	return out
}

// ReadTrace 读取单项操作轨迹。
func (s *Store) ReadTrace(key string) string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.trace[key]
}

// WriteTraceBatch 在单个 SQLite 事务中原子写入多项轨迹，仅在 Commit 成功后更新内存投影。
func (s *Store) WriteTraceBatch(ctx context.Context, updates map[string]string, nowUnixMs int64) (map[string]string, error) {
	if len(updates) == 0 {
		return s.TraceSnapshot(), nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return nil, fmt.Errorf("数据库已关闭")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	stmt, err := tx.PrepareContext(ctx, `INSERT INTO operation_trace(key, value, updated_at) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`)
	if err != nil {
		return nil, err
	}
	defer stmt.Close()

	validUpdates := make(map[string]string, len(updates))
	for k, v := range updates {
		if _, ok := s.allowed[k]; !ok {
			continue
		}
		if _, execErr := stmt.ExecContext(ctx, k, v, nowUnixMs); execErr != nil {
			return nil, execErr
		}
		validUpdates[k] = v
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	for k, v := range validUpdates {
		s.trace[k] = v
		s.rawTrace[k] = v
	}
	out := make(map[string]string, len(s.trace))
	for k, v := range s.trace {
		out[k] = v
	}
	return out, nil
}

// PutDocument 原子写入命名空间 JSON 文档。
func (s *Store) PutDocument(ctx context.Context, namespace, key, payload string, nowUnixMs int64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return fmt.Errorf("数据库已关闭")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	_, err = tx.ExecContext(
		ctx,
		`INSERT INTO kv_documents(namespace, key, payload, updated_at) VALUES(?, ?, ?, ?) ON CONFLICT(namespace, key) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at`,
		namespace, key, payload, nowUnixMs,
	)
	if err != nil {
		return err
	}
	return tx.Commit()
}

// GetDocument 读取命名空间 JSON 文档。
func (s *Store) GetDocument(ctx context.Context, namespace, key string) (string, bool, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.db == nil {
		return "", false, fmt.Errorf("数据库已关闭")
	}
	var payload string
	err := s.db.QueryRowContext(ctx, `SELECT payload FROM kv_documents WHERE namespace = ? AND key = ?`, namespace, key).Scan(&payload)
	if err == sql.ErrNoRows {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	return payload, true, nil
}

// DeleteDocument 原子删除指定命名空间键。
func (s *Store) DeleteDocument(ctx context.Context, namespace, key string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return fmt.Errorf("数据库已关闭")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err = tx.ExecContext(ctx, `DELETE FROM kv_documents WHERE namespace = ? AND key = ?`, namespace, key); err != nil {
		return err
	}
	return tx.Commit()
}

// DocumentEntry 表示 kv_documents 中的单条 JSON 记录。
type DocumentEntry struct {
	Key       string `json:"key"`
	Payload   string `json:"payload"`
	UpdatedAt int64  `json:"updatedAt"`
}

// ListDocuments 按命名空间与可选键前缀列出轻量 JSON 文档。
func (s *Store) ListDocuments(ctx context.Context, namespace, keyPrefix string) ([]DocumentEntry, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.db == nil {
		return nil, fmt.Errorf("数据库已关闭")
	}
	var (
		rows *sql.Rows
		err  error
	)
	if keyPrefix == "" {
		rows, err = s.db.QueryContext(ctx, `SELECT key, payload, updated_at FROM kv_documents WHERE namespace = ? ORDER BY key ASC`, namespace)
	} else {
		rows, err = s.db.QueryContext(ctx, `SELECT key, payload, updated_at FROM kv_documents WHERE namespace = ? AND key LIKE ? ESCAPE '\' ORDER BY key ASC`, namespace, escapeLikePrefix(keyPrefix)+"%")
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]DocumentEntry, 0, 16)
	for rows.Next() {
		var item DocumentEntry
		if scanErr := rows.Scan(&item.Key, &item.Payload, &item.UpdatedAt); scanErr != nil {
			return nil, scanErr
		}
		out = append(out, item)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func escapeLikePrefix(s string) string {
	var b []byte
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c == '%' || c == '_' || c == '\\' {
			b = append(b, '\\')
		}
		b = append(b, c)
	}
	return string(b)
}
