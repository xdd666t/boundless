package netutil

import (
	"archive/tar"
	"archive/zip"
	"compress/bzip2"
	"compress/gzip"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// SafeExtractZip 防 Zip-Slip 与 Zip-Bomb 安全解压 ZIP 归档。
func SafeExtractZip(zipPath, destDir string) error {
	return safeExtractZipWithLimits(zipPath, destDir, MaxExtractSingleFile, MaxExtractTotalBytes)
}

func safeExtractZipWithLimits(zipPath, destDir string, maxSingle, maxTotal int64) error {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return err
	}
	defer zr.Close()

	absDest, err := filepath.Abs(destDir)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(absDest, 0o755); err != nil {
		return err
	}

	var totalBytes int64
	fileCount := 0
	for _, f := range zr.File {
		fileCount++
		if fileCount > MaxExtractFiles {
			return fmt.Errorf("归档文件数超出安全上限 (%d)", MaxExtractFiles)
		}
		if f.Mode()&os.ModeSymlink != 0 {
			return fmt.Errorf("拒绝解压符号链接条目: %s", f.Name)
		}
		target, pathErr := safeJoinDest(absDest, f.Name)
		if pathErr != nil {
			return pathErr
		}
		if f.FileInfo().IsDir() {
			if err = os.MkdirAll(target, 0o755); err != nil {
				return err
			}
			continue
		}
		if err = os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		remaining := maxTotal - totalBytes
		if remaining < 0 {
			return fmt.Errorf("归档总解压体积超出安全上限 (%d bytes)", maxTotal)
		}
		entryLimit := maxSingle
		hitTotalCap := false
		if remaining < entryLimit {
			entryLimit = remaining
			hitTotalCap = true
		}
		n, copyErr := extractZipEntry(f, target, entryLimit, hitTotalCap, maxTotal)
		if copyErr != nil {
			return copyErr
		}
		totalBytes += n
	}
	return nil
}

func extractZipEntry(f *zip.File, target string, maxEntry int64, hitTotalCap bool, maxTotal int64) (int64, error) {
	rc, err := f.Open()
	if err != nil {
		return 0, err
	}
	defer rc.Close()

	mode := f.Mode().Perm()
	if mode == 0 {
		mode = 0o644
	}
	mode |= 0o200 // 确保 owner 可写，避免 Windows 卸载只读文件失败
	out, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
	if err != nil {
		return 0, err
	}
	n, copyErr := io.Copy(out, io.LimitReader(rc, maxEntry+1))
	closeErr := out.Close()
	if copyErr != nil {
		return 0, copyErr
	}
	if closeErr != nil {
		return 0, closeErr
	}
	if n > maxEntry {
		_ = os.Remove(target)
		if hitTotalCap {
			return 0, fmt.Errorf("归档总解压体积超出安全上限 (%d bytes)", maxTotal)
		}
		return 0, fmt.Errorf("单文件解压体积超出安全上限: %s", f.Name)
	}
	return n, nil
}

// SafeExtractTarGz 防 Zip-Slip 与 Zip-Bomb 安全解压 .tar.gz 归档。
func SafeExtractTarGz(tarGzPath, destDir string) error {
	f, err := os.Open(tarGzPath)
	if err != nil {
		return err
	}
	defer f.Close()

	gzr, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	defer gzr.Close()

	return safeExtractTarReader(gzr, destDir)
}

// SafeExtractTarBz2 防 Zip-Slip 与 Zip-Bomb 安全解压 .tar.bz2 归档（如 Sherpa-ONNX 模型包）。
func SafeExtractTarBz2(tarBz2Path, destDir string) error {
	f, err := os.Open(tarBz2Path)
	if err != nil {
		return err
	}
	defer f.Close()

	bzr := bzip2.NewReader(f)
	return safeExtractTarReader(bzr, destDir)
}

func safeExtractTarReader(r io.Reader, destDir string) error {
	return safeExtractTarReaderWithLimits(r, destDir, MaxExtractSingleFile, MaxExtractTotalBytes)
}

func safeExtractTarReaderWithLimits(r io.Reader, destDir string, maxSingle, maxTotal int64) error {
	absDest, err := filepath.Abs(destDir)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(absDest, 0o755); err != nil {
		return err
	}

	tr := tar.NewReader(r)
	var totalBytes int64
	fileCount := 0
	for {
		hdr, nextErr := tr.Next()
		if nextErr == io.EOF {
			break
		}
		if nextErr != nil {
			return nextErr
		}
		fileCount++
		if fileCount > MaxExtractFiles {
			return fmt.Errorf("归档文件数超出安全上限 (%d)", MaxExtractFiles)
		}
		if hdr.Typeflag == tar.TypeSymlink || hdr.Typeflag == tar.TypeLink {
			return fmt.Errorf("拒绝解压链接条目: %s", hdr.Name)
		}
		target, pathErr := safeJoinDest(absDest, hdr.Name)
		if pathErr != nil {
			return pathErr
		}
		switch hdr.Typeflag {
		case tar.TypeDir:
			if err = os.MkdirAll(target, 0o755); err != nil {
				return err
			}
		case tar.TypeReg, tar.TypeRegA:
			if err = os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				return err
			}
			remaining := maxTotal - totalBytes
			if remaining < 0 {
				return fmt.Errorf("归档总解压体积超出安全上限 (%d bytes)", maxTotal)
			}
			entryLimit := maxSingle
			hitTotalCap := false
			if remaining < entryLimit {
				entryLimit = remaining
				hitTotalCap = true
			}
			mode := os.FileMode(hdr.Mode) & os.ModePerm
			if mode == 0 {
				mode = 0o644
			}
			mode |= 0o200 // 确保 owner 可写，避免 Windows 卸载只读文件失败
			out, createErr := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
			if createErr != nil {
				return createErr
			}
			n, copyErr := io.Copy(out, io.LimitReader(tr, entryLimit+1))
			closeErr := out.Close()
			if copyErr != nil {
				return copyErr
			}
			if closeErr != nil {
				return closeErr
			}
			if n > entryLimit {
				_ = os.Remove(target)
				if hitTotalCap {
					return fmt.Errorf("归档总解压体积超出安全上限 (%d bytes)", maxTotal)
				}
				return fmt.Errorf("单文件解压体积超出安全上限: %s", hdr.Name)
			}
			totalBytes += n
		}
	}
	return nil
}

func safeJoinDest(absDest, entryName string) (string, error) {
	// 统一斜杠后再检查，防止跨平台归档中的反斜杠或 Windows 盘符相对路径穿越（如 C:evil.txt / ..\evil）
	normalized := strings.ReplaceAll(strings.TrimSpace(entryName), "\\", "/")
	if normalized == "" {
		return "", fmt.Errorf("拦截空归档路径: %q", entryName)
	}
	if strings.HasPrefix(normalized, "/") || strings.Contains(normalized, "\x00") {
		return "", fmt.Errorf("拦截非法归档绝对路径: %s", entryName)
	}
	for _, seg := range strings.Split(normalized, "/") {
		if seg == ".." {
			return "", fmt.Errorf("拦截非法归档路径穿越: %s", entryName)
		}
	}
	cleaned := filepath.Clean(filepath.FromSlash(normalized))
	if filepath.IsAbs(cleaned) || filepath.VolumeName(cleaned) != "" {
		return "", fmt.Errorf("拦截非法归档盘符或绝对路径: %s", entryName)
	}
	target := filepath.Join(absDest, cleaned)
	rel, err := filepath.Rel(absDest, target)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return "", fmt.Errorf("拦截非法归档逃逸路径: %s", entryName)
	}
	return target, nil
}
