package main

import (
	"bytes"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/xdd666t/boundless/backend/internal/core/foundation"
)

const (
	defaultReleaseOwner = "xdd666t"
	defaultReleaseRepo  = "boundless"
)

type githubReleaseAsset struct {
	ID                 int64  `json:"id"`
	Name               string `json:"name"`
	Size               int64  `json:"size"`
	BrowserDownloadURL string `json:"browser_download_url"`
}

type githubReleaseResponse struct {
	ID        int64                `json:"id"`
	TagName   string               `json:"tag_name"`
	HTMLURL   string               `json:"html_url"`
	UploadURL string               `json:"upload_url"`
	Assets    []githubReleaseAsset `json:"assets"`
}

func resolveGitHubToken(repoRoot string) string {
	for _, k := range []string{"GITHUB_TOKEN", "GH_TOKEN"} {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			return v
		}
	}
	cmd := exec.Command("git", "credential", "fill")
	if repoRoot != "" {
		cmd.Dir = repoRoot
	}
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "GCM_INTERACTIVE=Never")
	cmd.Stdin = strings.NewReader("protocol=https\nhost=github.com\n\n")
	out, err := cmd.Output()
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(strings.ReplaceAll(string(out), "\r\n", "\n"), "\n") {
		if strings.HasPrefix(line, "password=") {
			if tok := strings.TrimSpace(strings.TrimPrefix(line, "password=")); tok != "" {
				return tok
			}
		}
	}
	return ""
}

func publishGitHubRelease(repoRoot string) error {
	if err := buildExtensionPack(repoRoot); err != nil {
		return err
	}
	token := resolveGitHubToken(repoRoot)
	if token == "" {
		return fmt.Errorf("未检测到 GitHub 访问令牌（请配置 GITHUB_TOKEN 或 git credential）")
	}

	version := foundation.AppVersion()
	tag := "v" + strings.TrimPrefix(version, "v")
	zipName := fmt.Sprintf("boundless-pack-%s-%s-%s.zip", version, runtime.GOOS, runtime.GOARCH)
	zipPath := filepath.Join(repoRoot, "dist", zipName)
	shaPath := zipPath + ".sha256"

	shaHex, err := fileSHA256(zipPath)
	if err != nil {
		return err
	}
	shaName := filepath.Base(shaPath)
	sha256OfSha, _ := fileSHA256(shaPath)

	body := fmt.Sprintf(
		"### Boundless (无界) %s\n\n"+
			"独立可扩展非 AI 重型工坊扩展包（内含纯 Go 零 CGO `boundlessd` 本地引擎与前端运行态，支持 Mote 及任意支持 Boundless Protocol v1 的宿主动态挂载与卸载）。\n\n"+
			"### 资产校验\n"+
			"| 文件 | SHA-256 |\n"+
			"| :--- | :--- |\n"+
			"| `%s` | `%s` |\n"+
			"| `%s` | `%s` |\n",
		tag, zipName, shaHex, shaName, sha256OfSha,
	)

	apiClient := &http.Client{Timeout: 60 * time.Second}
	uploadTransport := &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		TLSNextProto:          make(map[string]func(string, *tls.Conn) http.RoundTripper),
		ResponseHeaderTimeout: 300 * time.Second,
		IdleConnTimeout:       90 * time.Second,
	}
	uploadClient := &http.Client{
		Transport: uploadTransport,
		Timeout:   15 * time.Minute,
	}

	rel, err := upsertRelease(apiClient, defaultReleaseOwner, defaultReleaseRepo, token, tag, "Boundless "+tag, body)
	if err != nil {
		return err
	}
	for _, assetPath := range []string{zipPath, shaPath} {
		if err := uploadReleaseAsset(apiClient, uploadClient, defaultReleaseOwner, defaultReleaseRepo, rel.ID, rel.UploadURL, token, assetPath); err != nil {
			return err
		}
	}
	fmt.Printf("[boundless-cli] GitHub Release 已发布: %s\n", rel.HTMLURL)
	return nil
}

func doGitHubJSON(client *http.Client, method, reqURL, token string, payload any, out any) error {
	var bodyReader io.Reader
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		bodyReader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, reqURL, bodyReader)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	respBytes, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(respBytes)))
	}
	if out != nil && len(respBytes) > 0 {
		return json.Unmarshal(respBytes, out)
	}
	return nil
}

func upsertRelease(client *http.Client, owner, repo, token, tag, name, body string) (*githubReleaseResponse, error) {
	byTagURL := fmt.Sprintf("https://api.github.com/repos/%s/%s/releases/tags/%s", owner, repo, url.PathEscape(tag))
	var existing githubReleaseResponse
	payload := map[string]any{
		"tag_name":         tag,
		"target_commitish": "main",
		"name":             name,
		"body":             body,
		"draft":            false,
		"prerelease":       false,
	}
	if err := doGitHubJSON(client, http.MethodGet, byTagURL, token, nil, &existing); err == nil && existing.ID > 0 {
		patchURL := fmt.Sprintf("https://api.github.com/repos/%s/%s/releases/%d", owner, repo, existing.ID)
		var updated githubReleaseResponse
		if err := doGitHubJSON(client, http.MethodPatch, patchURL, token, payload, &updated); err != nil {
			return nil, err
		}
		return &updated, nil
	}
	createURL := fmt.Sprintf("https://api.github.com/repos/%s/%s/releases", owner, repo)
	var created githubReleaseResponse
	if err := doGitHubJSON(client, http.MethodPost, createURL, token, payload, &created); err != nil {
		return nil, err
	}
	return &created, nil
}

func uploadReleaseAsset(
	apiClient, uploadClient *http.Client,
	owner, repo string,
	releaseID int64,
	uploadURLTemplate, token, filePath string,
) error {
	baseUpload := uploadURLTemplate
	if idx := strings.Index(baseUpload, "{"); idx > 0 {
		baseUpload = baseUpload[:idx]
	}
	fileName := filepath.Base(filePath)
	fullURL := fmt.Sprintf("%s?name=%s", baseUpload, url.QueryEscape(fileName))
	stat, err := os.Stat(filePath)
	if err != nil {
		return err
	}

	assetsURL := fmt.Sprintf("https://api.github.com/repos/%s/%s/releases/%d/assets?per_page=100", owner, repo, releaseID)
	var existing []githubReleaseAsset
	if err := doGitHubJSON(apiClient, http.MethodGet, assetsURL, token, nil, &existing); err == nil {
		for _, a := range existing {
			if a.Name == fileName {
				delURL := fmt.Sprintf("https://api.github.com/repos/%s/%s/releases/assets/%d", owner, repo, a.ID)
				_ = doGitHubJSON(apiClient, http.MethodDelete, delURL, token, nil, nil)
				time.Sleep(400 * time.Millisecond)
				break
			}
		}
	}

	for attempt := 1; attempt <= 3; attempt++ {
		f, oErr := os.Open(filePath)
		if oErr != nil {
			return oErr
		}
		req, rErr := http.NewRequest(http.MethodPost, fullURL, f)
		if rErr != nil {
			_ = f.Close()
			return rErr
		}
		req.ContentLength = stat.Size()
		req.Header.Set("Accept", "application/vnd.github+json")
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
		req.Header.Set("Content-Type", "application/octet-stream")

		resp, doErr := uploadClient.Do(req)
		_ = f.Close()
		if doErr == nil {
			respBytes, _ := io.ReadAll(resp.Body)
			_ = resp.Body.Close()
			if resp.StatusCode >= 200 && resp.StatusCode < 300 {
				fmt.Printf("[boundless-cli] 已上传资产: %s (%d bytes)\n", fileName, stat.Size())
				return nil
			}
			doErr = fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(respBytes)))
		}
		if attempt < 3 {
			time.Sleep(time.Duration(attempt*2) * time.Second)
		} else {
			return fmt.Errorf("上传资产 %s 失败: %w", fileName, doErr)
		}
	}
	return nil
}
