package engines

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	netutil "github.com/xdd666t/boundless/backend/internal/core/http"
	"github.com/xdd666t/boundless/backend/internal/core/jobs"
	"github.com/xdd666t/boundless/backend/internal/core/platform"
	"github.com/xdd666t/boundless/backend/internal/core/process"
)

const (
	defaultGitHubAPIBase    = "https://api.github.com"
	defaultExifToolVerURL   = "https://exiftool.org/ver.txt"
	defaultExifToolURLTpl   = "https://sourceforge.net/projects/exiftool/files/exiftool-%s_64.zip/download"
	installPendingMarker    = "__pending__"
	maxConcurrentEngineScan = 6
)

var nonPackageAssetSuffixes = []string{
	".sha256", ".sha256sum", ".sha512", ".sha512sum", ".md5",
	".sig", ".asc", ".minisig", ".pem", ".pub",
	".txt", ".json", ".sbom", ".spdx", ".cdx",
	".msi", ".deb", ".rpm", ".pkg", ".dmg", ".appimage",
}

var unsupportedArchiveSuffixes = []string{
	".tar.xz", ".txz", ".rar", ".tar.zst", ".zst", ".lz4",
}

// Install 异步提交受管引擎一键拉取、SHA-256 校验（如上游提供摘要）、防爆解压与健康探针任务。
func (r *Runtime) Install(engineID string) (jobs.JobRecord, error) {
	spec, found := findSpec(engineID)
	if !found {
		return jobs.JobRecord{}, fmt.Errorf("未知引擎标识: %s", engineID)
	}
	if spec.Tier == "builtin" {
		return jobs.JobRecord{}, fmt.Errorf("%s 已内置，无需额外安装", spec.Name)
	}
	platKey := platform.PlatformKey()
	pattern := strings.TrimSpace(spec.AssetPatterns[platKey])
	directURL := strings.TrimSpace(spec.DirectURLs[platKey])
	if (spec.GitHubRepo == "" || pattern == "") && directURL == "" {
		return jobs.JobRecord{}, fmt.Errorf("%s 暂未配置 %s 平台自动拉取源，请绑定本机已安装路径", spec.Name, platKey)
	}

	r.pruneFinishedInstalls()
	r.mu.Lock()
	if existingJob := r.installing[spec.ID]; existingJob != "" {
		r.mu.Unlock()
		return jobs.JobRecord{}, fmt.Errorf("%s 正在安装中", spec.Name)
	}
	r.installing[spec.ID] = installPendingMarker
	r.mu.Unlock()

	var finished atomic.Bool
	jobRec := r.jobManager.Submit("engine.install", "安装引擎 · "+spec.Name, func(ctx context.Context, report jobs.Reporter) (string, error) {
		defer func() {
			finished.Store(true)
			r.mu.Lock()
			delete(r.installing, spec.ID)
			r.mu.Unlock()
			r.Rescan()
		}()

		assetURL, assetName, expectedSHA, err := r.resolveInstallSource(ctx, spec, platKey, pattern, directURL, report)
		if err != nil {
			return "", r.handleInstallErr(spec.ID, ctx, err)
		}
		if strings.HasSuffix(strings.ToLower(strings.TrimSpace(assetName)), ".7z") && r.findSevenZipBinary() == "" {
			err = errors.New("该发行包为 .7z 格式，请先在引擎中心一键安装 7-Zip (7zz) 引擎（~3 MB）后再重试")
			return "", r.handleInstallErr(spec.ID, ctx, err)
		}

		urls := buildCandidateURLs(assetURL, r.mirrorPrefix())
		tmpArchive := filepath.Join(r.paths.TempDir, fmt.Sprintf("%s-%d-%s", spec.ID, time.Now().UnixNano(), sanitizeArchiveFileName(assetName)))
		defer func() { _ = os.Remove(tmpArchive) }()

		report(15, "下载安装包", assetName)
		actualSHA, err := r.httpClient.DownloadFile(ctx, netutil.DownloadOptions{
			URLs:           urls,
			DestPath:       tmpArchive,
			ExpectedSHA256: expectedSHA,
			OnProgress: func(downloaded, total int64) {
				mb := float64(downloaded) / (1024 * 1024)
				if total > 0 {
					pct := 15 + int(float64(downloaded)/float64(total)*65.0)
					report(pct, "下载中", fmt.Sprintf("%.1f / %.1f MB", mb, float64(total)/(1024*1024)))
					return
				}
				report(15, "下载中", fmt.Sprintf("已下载 %.1f MB", mb))
			},
		})
		if err != nil {
			return "", r.handleInstallErr(spec.ID, ctx, err)
		}
		if r.logger != nil {
			r.logger.Info("engines", "引擎 %s 下载完成 (SHA-256=%s)", spec.Name, shortDigest(actualSHA))
		}

		report(84, "安全解压与落盘", "校验路径穿越与解压体积上限")
		stageDir := filepath.Join(r.paths.EnginesDir, spec.ID+".staging")
		_ = os.RemoveAll(stageDir)
		if mkErr := os.MkdirAll(stageDir, 0o755); mkErr != nil {
			return "", r.handleInstallErr(spec.ID, ctx, mkErr)
		}
		defer func() { _ = os.RemoveAll(stageDir) }()

		if err = r.extractOrStageFile(ctx, tmpArchive, assetName, stageDir, 0o755); err != nil {
			return "", r.handleInstallErr(spec.ID, ctx, err)
		}

		binPath := findBinaryInDir(stageDir, spec.BinaryNames)
		if binPath == "" {
			err = fmt.Errorf("安装包中未找到预期可执行文件 (%v)", spec.BinaryNames)
			return "", r.handleInstallErr(spec.ID, ctx, err)
		}
		if strings.EqualFold(filepath.Base(binPath), "exiftool(-k).exe") {
			normalized := filepath.Join(filepath.Dir(binPath), "exiftool.exe")
			_ = os.Rename(binPath, normalized)
		}

		report(94, "原子切换目录", spec.ID)
		finalDir := filepath.Join(r.paths.EnginesDir, spec.ID)
		if err = swapDirAtomically(stageDir, finalDir); err != nil {
			return "", r.handleInstallErr(spec.ID, ctx, err)
		}
		finalBin := findBinaryInDir(finalDir, spec.BinaryNames)
		r.setLastError(spec.ID, "")
		return finalBin, nil
	})

	r.mu.Lock()
	if !finished.Load() && r.installing[spec.ID] == installPendingMarker {
		r.installing[spec.ID] = jobRec.ID
	}
	r.mu.Unlock()
	r.Rescan()
	return jobRec, nil
}

func (r *Runtime) resolveInstallSource(
	ctx context.Context,
	spec EngineSpec,
	platKey, pattern, directURL string,
	report jobs.Reporter,
) (assetURL, assetName, expectedSHA string, err error) {
	if spec.ID == "exiftool" && platKey == "windows/amd64" {
		report(10, "查询 ExifTool 最新版本", "exiftool.org")
		if dynURL, dynName, dynErr := r.resolveLatestExifToolWindows(ctx); dynErr == nil && dynURL != "" {
			return dynURL, dynName, "", nil
		}
	}
	if directURL != "" {
		name := resolveAssetNameFromURL(directURL, spec.ID)
		report(12, "准备官方直链安装源", name)
		return directURL, name, "", nil
	}
	report(8, "解析官方最新版本", spec.GitHubRepo)
	return r.resolveLatestGitHubAsset(ctx, spec.GitHubRepo, pattern)
}

func (r *Runtime) resolveLatestExifToolWindows(ctx context.Context) (string, string, error) {
	verURL := strings.TrimSpace(r.exiftoolVerURL)
	if verURL == "" {
		verURL = defaultExifToolVerURL
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, verURL, nil)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("User-Agent", "Boundless-EngineHub/0.1")
	resp, err := r.httpClient.HTTPClient().Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1024))
		return "", "", fmt.Errorf("ExifTool 版本接口 HTTP %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 128))
	if err != nil {
		return "", "", err
	}
	ver := strings.TrimSpace(string(raw))
	if !isSafeVersionToken(ver) {
		return "", "", fmt.Errorf("ExifTool 版本号格式异常: %q", ver)
	}
	tpl := strings.TrimSpace(r.exiftoolURLTpl)
	if tpl == "" {
		tpl = defaultExifToolURLTpl
	}
	return fmt.Sprintf(tpl, ver), fmt.Sprintf("exiftool-%s_64.zip", ver), nil
}

func isSafeVersionToken(v string) bool {
	if v == "" || len(v) > 24 {
		return false
	}
	hasDigit := false
	for _, ch := range v {
		if ch >= '0' && ch <= '9' {
			hasDigit = true
			continue
		}
		if ch == '.' || ch == '-' || ch == '_' {
			continue
		}
		return false
	}
	return hasDigit
}

func (r *Runtime) extractOrStageFile(ctx context.Context, srcPath, assetName, stageDir string, fileMode os.FileMode) error {
	lowerName := strings.ToLower(strings.TrimSpace(assetName))
	switch {
	case strings.HasSuffix(lowerName, ".zip"):
		return netutil.SafeExtractZip(srcPath, stageDir)
	case strings.HasSuffix(lowerName, ".tar.gz") || strings.HasSuffix(lowerName, ".tgz"):
		return netutil.SafeExtractTarGz(srcPath, stageDir)
	case strings.HasSuffix(lowerName, ".tar.bz2") || strings.HasSuffix(lowerName, ".tbz2"):
		return netutil.SafeExtractTarBz2(srcPath, stageDir)
	case strings.HasSuffix(lowerName, ".7z"):
		return r.safeExtract7z(ctx, srcPath, stageDir)
	default:
		for _, badExt := range unsupportedArchiveSuffixes {
			if strings.HasSuffix(lowerName, badExt) {
				return fmt.Errorf("当前平台暂不支持自动解压 %s 归档（%s），请手动解压后使用“绑定本机路径”", badExt, assetName)
			}
		}
		destFile := filepath.Join(stageDir, sanitizeArchiveFileName(assetName))
		return copyFileStream(srcPath, destFile, fileMode)
	}
}

func (r *Runtime) handleInstallErr(lockKey string, ctx context.Context, err error) error {
	if errors.Is(ctx.Err(), context.Canceled) || errors.Is(err, context.Canceled) {
		r.setLastError(lockKey, "")
		if errors.Is(ctx.Err(), context.Canceled) {
			return ctx.Err()
		}
		return context.Canceled
	}
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(ctx.Err(), context.DeadlineExceeded) {
		if !strings.Contains(err.Error(), "超时") {
			if errors.Is(err, context.DeadlineExceeded) {
				err = fmt.Errorf("操作超时: %w", err)
			} else {
				err = fmt.Errorf("操作超时 (%s): %w", err.Error(), ctx.Err())
			}
		}
		r.setLastError(lockKey, err.Error())
		return err
	}
	r.setLastError(lockKey, err.Error())
	return err
}

func (r *Runtime) findSevenZipBinary() string {
	if r.sevenZipFinder != nil {
		return r.sevenZipFinder()
	}
	if sevenZipBin, ok := r.ResolveBinary("7zz"); ok && sevenZipBin != "" {
		return sevenZipBin
	}
	return platform.FindExecutable(
		[]string{"7zz.exe", "7z.exe", "7za.exe", "7zr.exe", "7zz", "7z"},
		platform.EngineInstallHints("7zz"),
	)
}

func (r *Runtime) safeExtract7z(ctx context.Context, archivePath, destDir string) error {
	sevenZipBin := r.findSevenZipBinary()
	if sevenZipBin == "" {
		return errors.New("该发行包为 .7z 格式，请先在引擎中心一键安装 7-Zip (7zz) 引擎（~3 MB）后再重试")
	}

	// 第一步：先列出条目做防 Zip-Slip 与解压体积上限校验（-p- 防止加密归档阻塞等待 stdin 口令）
	listRes, err := process.RunCaptured(ctx, process.CaptureOptions{
		Name:           "7z-list",
		Executable:     sevenZipBin,
		Args:           []string{"l", "-slt", "-ba", "-p-", archivePath},
		MaxOutputBytes: 8 * 1024 * 1024,
	})
	if err != nil {
		return fmt.Errorf("校验 .7z 归档清单失败: %w", err)
	}
	if err = validate7zListing(string(listRes.Stdout)); err != nil {
		return err
	}

	// 第二步：安全解压到隔离暂存目录（-p- 防止加密归档挂起）
	extRes, err := process.RunCaptured(ctx, process.CaptureOptions{
		Name:           "7z-extract",
		Executable:     sevenZipBin,
		Args:           []string{"x", "-y", "-bd", "-p-", "-o" + destDir, archivePath},
		MaxOutputBytes: 2 * 1024 * 1024,
	})
	if err != nil {
		msg := strings.TrimSpace(string(extRes.Stderr))
		if msg == "" {
			msg = strings.TrimSpace(string(extRes.Stdout))
		}
		if msg != "" {
			return fmt.Errorf("解压 .7z 归档失败: %s", truncateRunes(msg, 180))
		}
		return fmt.Errorf("解压 .7z 归档失败: %w", err)
	}
	return nil
}

func validate7zListing(output string) error {
	var fileCount int
	var totalBytes int64
	for _, rawLine := range strings.Split(output, "\n") {
		line := strings.TrimSpace(rawLine)
		if strings.HasPrefix(line, "Path = ") {
			entry := strings.TrimPrefix(line, "Path = ")
			fileCount++
			if fileCount > netutil.MaxExtractFiles {
				return fmt.Errorf("归档文件数超出安全上限 (%d)", netutil.MaxExtractFiles)
			}
			if err := validateArchiveEntryPath(entry); err != nil {
				return err
			}
		} else if strings.HasPrefix(line, "Size = ") {
			val := strings.TrimSpace(strings.TrimPrefix(line, "Size = "))
			if val == "" {
				continue
			}
			sz, err := strconv.ParseInt(val, 10, 64)
			if err != nil {
				return fmt.Errorf("解析 .7z 归档文件大小失败 (%q): %w", val, err)
			}
			if sz < 0 {
				return fmt.Errorf("解析 .7z 归档文件大小非法: %d", sz)
			}
			if sz > netutil.MaxExtractSingleFile {
				return fmt.Errorf("归档单文件体积超出安全上限 (%d bytes)", sz)
			}
			if sz > netutil.MaxExtractTotalBytes-totalBytes {
				return fmt.Errorf("归档总解压体积超出安全上限 (%d bytes)", netutil.MaxExtractTotalBytes)
			}
			totalBytes += sz
		} else if strings.HasPrefix(line, "Symbolic Link = ") {
			if strings.TrimSpace(strings.TrimPrefix(line, "Symbolic Link = ")) != "" {
				return errors.New("拒绝解压包含符号链接的 .7z 归档")
			}
		} else if strings.HasPrefix(line, "Hard Link = ") {
			if strings.TrimSpace(strings.TrimPrefix(line, "Hard Link = ")) != "" {
				return errors.New("拒绝解压包含硬链接的 .7z 归档")
			}
		} else if strings.HasPrefix(line, "Alternate Stream = ") {
			val := strings.TrimSpace(strings.TrimPrefix(line, "Alternate Stream = "))
			if val != "" && val != "-" && !strings.EqualFold(val, "false") {
				return errors.New("拒绝解压包含备用数据流的 .7z 归档")
			}
		}
	}
	return nil
}

func validateArchiveEntryPath(entry string) error {
	norm := strings.ReplaceAll(strings.TrimSpace(entry), "\\", "/")
	if norm == "" {
		return nil
	}
	if strings.HasPrefix(norm, "/") || strings.Contains(norm, "\x00") {
		return fmt.Errorf("拦截非法归档绝对路径: %s", entry)
	}
	for _, seg := range strings.Split(norm, "/") {
		if seg == ".." {
			return fmt.Errorf("拦截非法归档路径穿越: %s", entry)
		}
	}
	if filepath.VolumeName(filepath.FromSlash(norm)) != "" {
		return fmt.Errorf("拦截非法归档盘符路径: %s", entry)
	}
	return nil
}

func copyFileStream(src, dst string, mode os.FileMode) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	if err = os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode|0o200)
	if err != nil {
		return err
	}
	if _, err = io.Copy(out, in); err != nil {
		_ = out.Close()
		_ = os.Remove(dst)
		return err
	}
	if err = out.Sync(); err != nil {
		_ = out.Close()
		_ = os.Remove(dst)
		return err
	}
	return out.Close()
}

// swapDirAtomically 以备份+回滚的方式安全替换目录，避免旧目录被破坏且新目录落盘失败。
func swapDirAtomically(stageDir, finalDir string) error {
	if err := os.MkdirAll(filepath.Dir(finalDir), 0o755); err != nil {
		return err
	}
	backupDir := fmt.Sprintf("%s.backup-%d", finalDir, time.Now().UnixNano())
	hasBackup := false
	if _, statErr := os.Stat(finalDir); statErr == nil {
		if err := os.Rename(finalDir, backupDir); err != nil {
			return fmt.Errorf("旧引擎目录可能正被占用，无法安全替换: %w", err)
		}
		hasBackup = true
	}
	if err := os.Rename(stageDir, finalDir); err != nil {
		if hasBackup {
			_ = os.Rename(backupDir, finalDir)
		}
		return fmt.Errorf("切换新引擎目录失败: %w", err)
	}
	if hasBackup {
		_ = os.RemoveAll(backupDir)
	}
	return nil
}

func resolveAssetNameFromURL(rawURL, fallback string) string {
	parsed, err := url.Parse(strings.TrimSpace(rawURL))
	if err == nil {
		cleanPath := strings.TrimRight(parsed.Path, "/")
		base := path.Base(cleanPath)
		// 兼容 SourceForge 的 ".../exiftool-13.65_64.zip/download" 链接
		if strings.EqualFold(base, "download") {
			parentBase := path.Base(path.Dir(cleanPath))
			if parentBase != "" && parentBase != "." && parentBase != "/" {
				base = parentBase
			}
		}
		if base != "" && base != "." && base != "/" {
			return sanitizeArchiveFileName(base)
		}
	}
	return sanitizeArchiveFileName(fallback)
}

func sanitizeArchiveFileName(name string) string {
	trimmed := strings.TrimSpace(name)
	trimmed = strings.ReplaceAll(trimmed, "\\", "_")
	trimmed = strings.ReplaceAll(trimmed, "/", "_")
	for _, ch := range []string{":", "*", "?", "\"", "<", ">", "|"} {
		trimmed = strings.ReplaceAll(trimmed, ch, "_")
	}
	if trimmed == "" || trimmed == "." || trimmed == ".." {
		return "engine-asset.bin"
	}
	return trimmed
}

func shortDigest(sha string) string {
	if len(sha) > 16 {
		return sha[:16] + "..."
	}
	return sha
}

type ghReleaseAsset struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
	Digest             string `json:"digest"`
}

type ghReleaseResp struct {
	TagName string           `json:"tag_name"`
	Assets  []ghReleaseAsset `json:"assets"`
}

func (r *Runtime) resolveLatestGitHubAsset(ctx context.Context, repo, pattern string) (downloadURL, assetName, sha256Hex string, err error) {
	base := strings.TrimRight(strings.TrimSpace(r.githubAPIBase), "/")
	if base == "" {
		base = defaultGitHubAPIBase
	}
	apiURL := fmt.Sprintf("%s/repos/%s/releases/latest", base, repo)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, apiURL, nil)
	if err != nil {
		return "", "", "", err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "Boundless-EngineHub/0.1")

	resp, err := r.httpClient.HTTPClient().Do(req)
	if err != nil {
		return "", "", "", fmt.Errorf("查询上游发布信息失败: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusTooManyRequests {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return "", "", "", fmt.Errorf("GitHub API 触发速率限制 (HTTP %d)，请稍后重试或绑定本机路径", resp.StatusCode)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return "", "", "", fmt.Errorf("GitHub API 返回 HTTP %d (%s)", resp.StatusCode, repo)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return "", "", "", err
	}
	var release ghReleaseResp
	if err = json.Unmarshal(body, &release); err != nil {
		return "", "", "", err
	}

	asset, ok := matchReleaseAsset(release.Assets, pattern)
	if !ok {
		return "", "", "", errors.New("未在官方最新版本中找到匹配当前平台的二进制包")
	}
	digest := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(asset.Digest)), "sha256:")
	return asset.BrowserDownloadURL, asset.Name, digest, nil
}

func matchReleaseAsset(assets []ghReleaseAsset, pattern string) (ghReleaseAsset, bool) {
	needle := strings.ToLower(strings.TrimSpace(pattern))
	if needle == "" {
		return ghReleaseAsset{}, false
	}
	// 先找精确结尾匹配（例如 yt-dlp.exe / xxx-windows-x86_64.zip），排除 .sha256 / .sig / .asc 等伴生校验文件
	var fallback *ghReleaseAsset
	for i := range assets {
		asset := assets[i]
		lowerName := strings.ToLower(strings.TrimSpace(asset.Name))
		if lowerName == "" || isIgnoredReleaseSidecar(lowerName) {
			continue
		}
		if lowerName == needle || strings.HasSuffix(lowerName, needle) {
			return asset, true
		}
		if fallback == nil && strings.Contains(lowerName, needle) {
			a := asset
			fallback = &a
		}
	}
	if fallback != nil {
		return *fallback, true
	}
	return ghReleaseAsset{}, false
}

func isIgnoredReleaseSidecar(lowerName string) bool {
	for _, suf := range nonPackageAssetSuffixes {
		if strings.HasSuffix(lowerName, suf) {
			return true
		}
	}
	return false
}
