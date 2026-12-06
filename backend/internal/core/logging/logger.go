package logging

import (
	"fmt"
	"regexp"
	"strings"
	"sync"
	"time"
)

const defaultMaxEntries = 800

// LogEntry 表示单条已脱敏的结构化本地诊断日志。
type LogEntry struct {
	ID        int64  `json:"id"`
	Timestamp int64  `json:"timestamp"`
	Level     string `json:"level"`
	Scope     string `json:"scope"`
	Message   string `json:"message"`
}

var secretPatterns = []*regexp.Regexp{
	regexp.MustCompile(`(?i)(bearer\s+)[a-z0-9._\-]{8,}`),
	regexp.MustCompile(`(?i)(sk-(?:ant-)?[a-z0-9_\-]{6})[a-z0-9_\-]{6,}`),
	regexp.MustCompile(`(?i)(AIza[0-9A-Za-z\-_]{4})[0-9A-Za-z\-_]{10,}`),
	regexp.MustCompile(`(?i)("?(?:api[_-]?key|token|password|secret|authorization)"?\s*[:=]\s*"?)([^"\s,}]{4,})`),
}

// RedactSecrets 对日志中可能出现的 API Key、Bearer Token 与密码做强脱敏。
func RedactSecrets(input string) string {
	out := input
	for i, re := range secretPatterns {
		if i == 0 {
			out = re.ReplaceAllString(out, "${1}[REDACTED]")
		} else if i == 3 {
			out = re.ReplaceAllString(out, "${1}[REDACTED]")
		} else {
			out = re.ReplaceAllString(out, "${1}***")
		}
	}
	return out
}

// Logger 提供线程安全的有界环形日志存储。
type Logger struct {
	mu      sync.RWMutex
	maxSize int
	seq     int64
	entries []LogEntry
}

func NewLogger(maxEntries int) *Logger {
	if maxEntries <= 0 {
		maxEntries = defaultMaxEntries
	}
	return &Logger{
		maxSize: maxEntries,
		entries: make([]LogEntry, 0, maxEntries),
	}
}

func (l *Logger) Log(level, scope, format string, args ...any) {
	msg := format
	if len(args) > 0 {
		msg = fmt.Sprintf(format, args...)
	}
	entry := LogEntry{
		Timestamp: time.Now().UnixMilli(),
		Level:     strings.ToUpper(strings.TrimSpace(level)),
		Scope:     strings.TrimSpace(scope),
		Message:   RedactSecrets(msg),
	}
	if entry.Level == "" {
		entry.Level = "INFO"
	}
	if entry.Scope == "" {
		entry.Scope = "core"
	}

	l.mu.Lock()
	l.seq++
	entry.ID = l.seq
	if len(l.entries) >= l.maxSize {
		copy(l.entries, l.entries[1:])
		l.entries[len(l.entries)-1] = entry
	} else {
		l.entries = append(l.entries, entry)
	}
	l.mu.Unlock()
}

func (l *Logger) Info(scope, format string, args ...any)  { l.Log("INFO", scope, format, args...) }
func (l *Logger) Warn(scope, format string, args ...any)  { l.Log("WARN", scope, format, args...) }
func (l *Logger) Error(scope, format string, args ...any) { l.Log("ERROR", scope, format, args...) }

// Query 返回按过滤条件筛选后的最新日志快照（最新在后）。
func (l *Logger) Query(level, scope, keyword string, limit int) []LogEntry {
	l.mu.RLock()
	defer l.mu.RUnlock()

	level = strings.ToUpper(strings.TrimSpace(level))
	scope = strings.ToLower(strings.TrimSpace(scope))
	keyword = strings.ToLower(strings.TrimSpace(keyword))
	if limit <= 0 || limit > l.maxSize {
		limit = 200
	}

	matched := make([]LogEntry, 0, len(l.entries))
	for _, e := range l.entries {
		if level != "" && level != "ALL" && e.Level != level {
			continue
		}
		if scope != "" && !strings.Contains(strings.ToLower(e.Scope), scope) {
			continue
		}
		if keyword != "" && !strings.Contains(strings.ToLower(e.Message), keyword) {
			continue
		}
		matched = append(matched, e)
	}
	if len(matched) > limit {
		matched = matched[len(matched)-limit:]
	}
	out := make([]LogEntry, len(matched))
	copy(out, matched)
	return out
}

func (l *Logger) Clear() {
	l.mu.Lock()
	l.entries = l.entries[:0]
	l.mu.Unlock()
}
