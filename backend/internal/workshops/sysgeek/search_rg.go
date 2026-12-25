package sysgeek

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/process"
)

type RipgrepSearchRequest struct {
	RootDir       string `json:"rootDir"`
	Pattern       string `json:"pattern"`
	IsRegex       bool   `json:"isRegex"`
	CaseSensitive bool   `json:"caseSensitive"`
	GlobFilter    string `json:"globFilter,omitempty"`
	MaxResults    int    `json:"maxResults,omitempty"`
}

type RipgrepMatch struct {
	FilePath   string `json:"filePath"`
	LineNumber int    `json:"lineNumber"`
	Column     int    `json:"column"`
	LineText   string `json:"lineText"`
	MatchText  string `json:"matchText"`
}

type RipgrepSearchResult struct {
	RootDir    string         `json:"rootDir"`
	EngineUsed string         `json:"engineUsed"`
	Matches    []RipgrepMatch `json:"matches"`
	Truncated  bool           `json:"truncated"`
	ElapsedMs  int64          `json:"elapsedMs"`
}

// RipgrepSearch 优先调用原生 ripgrep (rg --json) 极速检索代码与文档；未安装时自动回退纯 Go 流式搜索。
func (r *Runtime) RipgrepSearch(ctx context.Context, req RipgrepSearchRequest) (RipgrepSearchResult, error) {
	t0 := time.Now()
	root := filepath.Clean(strings.TrimSpace(req.RootDir))
	info, err := os.Stat(root)
	if err != nil || !info.IsDir() {
		return RipgrepSearchResult{}, fmt.Errorf("搜索目录不存在: %s", root)
	}
	pattern := strings.TrimSpace(req.Pattern)
	if pattern == "" {
		return RipgrepSearchResult{}, fmt.Errorf("请输入搜索关键词或正则表达式")
	}
	limit := req.MaxResults
	if limit <= 0 || limit > 1000 {
		limit = 300
	}

	if bin, ok := r.lookupBinary("ripgrep"); ok {
		args := []string{"--json", "--max-count", "50", "--max-filesize", "8M"}
		if !req.IsRegex {
			args = append(args, "--fixed-strings")
		}
		if !req.CaseSensitive {
			args = append(args, "--ignore-case")
		}
		for _, g := range splitGlobPatterns(req.GlobFilter) {
			args = append(args, "--glob", g)
		}
		args = append(args, "--", pattern, root)

		c, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()

		var mu sync.Mutex
		matches := make([]RipgrepMatch, 0, 64)
		truncated := false
		hitLimit := false
		out, runErr := process.RunOneShot(c, process.StartOptions{
			Name:       "ripgrep",
			Executable: bin,
			Args:       args,
			OnLine: func(line string) {
				mu.Lock()
				if len(matches) >= limit {
					truncated = true
					shouldCancel := !hitLimit
					hitLimit = true
					mu.Unlock()
					if shouldCancel {
						cancel()
					}
					return
				}
				mu.Unlock()

				m, ok := parseRipgrepJSONLine(line)
				if !ok {
					return
				}

				shouldCancel := false
				mu.Lock()
				if len(matches) >= limit {
					truncated = true
					if !hitLimit {
						hitLimit = true
						shouldCancel = true
					}
				} else {
					matches = append(matches, m)
				}
				mu.Unlock()
				if shouldCancel {
					cancel()
				}
			},
		})
		mu.Lock()
		finalMatches := matches
		finalTruncated := truncated
		wasHitLimit := hitLimit
		mu.Unlock()

		if runErr != nil && !wasHitLimit {
			if ctx.Err() != nil {
				return RipgrepSearchResult{}, ctx.Err()
			}
			if len(finalMatches) == 0 {
				trimmedOut := strings.TrimSpace(out)
				// ripgrep 无命中时退出码为 1 且无错误输出；退出码 2（如非法正则）会输出诊断信息。
				if trimmedOut != "" && !strings.HasPrefix(trimmedOut, "{") {
					return RipgrepSearchResult{}, fmt.Errorf("ripgrep 检索出错: %s", truncateRunes(trimmedOut, 240))
				}
			}
		}
		return RipgrepSearchResult{
			RootDir:    root,
			EngineUsed: "ripgrep",
			Matches:    finalMatches,
			Truncated:  finalTruncated,
			ElapsedMs:  time.Since(t0).Milliseconds(),
		}, nil
	}

	req.Pattern = pattern
	return builtinGoSearch(ctx, root, req, limit, t0)
}

func parseRipgrepJSONLine(line string) (RipgrepMatch, bool) {
	if !strings.Contains(line, `"type":"match"`) {
		return RipgrepMatch{}, false
	}
	var env struct {
		Type string `json:"type"`
		Data struct {
			Path       struct{ Text string `json:"text"` } `json:"path"`
			Lines      struct{ Text string `json:"text"` } `json:"lines"`
			LineNumber int                                  `json:"line_number"`
			Submatches []struct {
				Match struct{ Text string `json:"text"` } `json:"match"`
				Start int                                  `json:"start"`
			} `json:"submatches"`
		} `json:"data"`
	}
	if json.Unmarshal([]byte(line), &env) != nil || env.Type != "match" {
		return RipgrepMatch{}, false
	}
	col := 1
	matchText := ""
	if len(env.Data.Submatches) > 0 {
		col = env.Data.Submatches[0].Start + 1
		matchText = env.Data.Submatches[0].Match.Text
	}
	text := truncateRunes(strings.TrimRight(env.Data.Lines.Text, "\r\n"), 260)
	return RipgrepMatch{
		FilePath:   env.Data.Path.Text,
		LineNumber: env.Data.LineNumber,
		Column:     col,
		LineText:   text,
		MatchText:  matchText,
	}, true
}

func truncateRunes(s string, maxRunes int) string {
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return s
	}
	return string(runes[:maxRunes]) + "…"
}

func splitGlobPatterns(raw string) []string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	parts := make([]string, 0, 4)
	depth := 0
	start := 0
	for i, r := range raw {
		switch r {
		case '{':
			depth++
		case '}':
			if depth > 0 {
				depth--
			}
		case ',', ';':
			if depth == 0 {
				if p := strings.TrimSpace(raw[start:i]); p != "" {
					parts = append(parts, p)
				}
				start = i + 1
			}
		}
	}
	if p := strings.TrimSpace(raw[start:]); p != "" {
		parts = append(parts, p)
	}
	return parts
}

func expandBraceGlob(pat string) []string {
	l := strings.IndexByte(pat, '{')
	r := strings.IndexByte(pat, '}')
	if l < 0 || r <= l {
		return []string{pat}
	}
	prefix := pat[:l]
	suffix := pat[r+1:]
	alts := strings.Split(pat[l+1:r], ",")
	out := make([]string, 0, len(alts))
	for _, a := range alts {
		out = append(out, prefix+strings.TrimSpace(a)+suffix)
	}
	return out
}

func matchSingleGlob(relSlash, baseName, pat string) bool {
	pat = strings.TrimPrefix(filepath.ToSlash(strings.TrimSpace(pat)), "**/")
	for _, expanded := range expandBraceGlob(pat) {
		if strings.Contains(expanded, "/") {
			if ok, _ := filepath.Match(expanded, relSlash); ok {
				return true
			}
		} else {
			if ok, _ := filepath.Match(expanded, baseName); ok {
				return true
			}
		}
	}
	return false
}

func matchGlobFilter(root, fullPath, baseName, globFilter string) bool {
	pats := splitGlobPatterns(globFilter)
	if len(pats) == 0 {
		return true
	}
	rel, err := filepath.Rel(root, fullPath)
	if err != nil {
		rel = baseName
	}
	relSlash := filepath.ToSlash(rel)
	hasInclude := false
	matchedInclude := false
	for _, p := range pats {
		if strings.HasPrefix(p, "!") {
			if matchSingleGlob(relSlash, baseName, strings.TrimPrefix(p, "!")) {
				return false
			}
		} else {
			hasInclude = true
			if matchSingleGlob(relSlash, baseName, p) {
				matchedInclude = true
			}
		}
	}
	if hasInclude {
		return matchedInclude
	}
	return true
}

func builtinGoSearch(ctx context.Context, root string, req RipgrepSearchRequest, limit int, t0 time.Time) (RipgrepSearchResult, error) {
	var re *regexp.Regexp
	if req.IsRegex {
		pat := req.Pattern
		if !req.CaseSensitive {
			pat = "(?i)" + pat
		}
		var err error
		re, err = regexp.Compile(pat)
		if err != nil {
			return RipgrepSearchResult{}, fmt.Errorf("正则表达式无效: %w", err)
		}
	} else if !req.CaseSensitive {
		// 使用 QuoteMeta + (?i) 避免 Unicode 大小写折叠改变字节长度导致切片越界。
		re = regexp.MustCompile("(?i)" + regexp.QuoteMeta(req.Pattern))
	}
	glob := strings.TrimSpace(req.GlobFilter)
	matches := make([]RipgrepMatch, 0, 64)
	truncated := false

	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, wErr error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if wErr != nil {
			return nil
		}
		if d.IsDir() {
			n := d.Name()
			if n == ".git" || n == "node_modules" || n == "dist" || n == "build" || n == "$RECYCLE.BIN" {
				return filepath.SkipDir
			}
			return nil
		}
		if len(matches) >= limit {
			truncated = true
			return fs.SkipAll
		}
		if glob != "" && !matchGlobFilter(root, p, d.Name(), glob) {
			return nil
		}
		fi, statErr := d.Info()
		if statErr != nil || fi.Size() > 4*1024*1024 || fi.Size() == 0 {
			return nil
		}
		f, openErr := os.Open(p)
		if openErr != nil {
			return nil
		}
		defer f.Close()

		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 32*1024), 512*1024)
		lineNo := 0
		for sc.Scan() {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			lineNo++
			line := sc.Text()
			if strings.ContainsRune(line, 0) {
				break // binary file
			}
			col := -1
			mText := ""
			if re != nil {
				if loc := re.FindStringIndex(line); loc != nil {
					col = loc[0] + 1
					mText = line[loc[0]:loc[1]]
				}
			} else if idx := strings.Index(line, req.Pattern); idx >= 0 {
				col = idx + 1
				mText = line[idx : idx+len(req.Pattern)]
			}
			if col > 0 {
				matches = append(matches, RipgrepMatch{
					FilePath:   p,
					LineNumber: lineNo,
					Column:     col,
					LineText:   truncateRunes(line, 260),
					MatchText:  mText,
				})
				if len(matches) >= limit {
					truncated = true
					return fs.SkipAll
				}
			}
		}
		return nil
	})

	return RipgrepSearchResult{
		RootDir:    root,
		EngineUsed: "builtin-go",
		Matches:    matches,
		Truncated:  truncated,
		ElapsedMs:  time.Since(t0).Milliseconds(),
	}, nil
}
