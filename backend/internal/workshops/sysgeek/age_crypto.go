package sysgeek

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"filippo.io/age"
	"github.com/xdd666t/boundless/backend/internal/core/persistence"
)

type AgeCryptoResult struct {
	InputPath  string `json:"inputPath"`
	OutputPath string `json:"outputPath"`
	Mode       string `json:"mode"` // "encrypt" | "decrypt"
	AfterBytes int64  `json:"afterBytes"`
}

// EncryptFileAge 使用权威开源库 filippo.io/age (Scrypt 口令流式加密) 加密任意本地文件。
func EncryptFileAge(inputPath, outputPath, passphrase string) (AgeCryptoResult, error) {
	trimmedIn := strings.TrimSpace(inputPath)
	if trimmedIn == "" {
		return AgeCryptoResult{}, fmt.Errorf("请先选择待加密的源文件")
	}
	cleanIn := filepath.Clean(trimmedIn)
	if strings.TrimSpace(passphrase) == "" {
		return AgeCryptoResult{}, fmt.Errorf("加密口令不能为空")
	}
	inInfo, err := os.Stat(cleanIn)
	if err != nil {
		return AgeCryptoResult{}, fmt.Errorf("无法打开源文件: %w", err)
	}
	if inInfo.IsDir() {
		return AgeCryptoResult{}, fmt.Errorf("age 仅支持加密单个文件，请先打包目录后再加密")
	}
	inFile, err := os.Open(cleanIn)
	if err != nil {
		return AgeCryptoResult{}, fmt.Errorf("无法打开源文件: %w", err)
	}
	inClosed := false
	defer func() {
		if !inClosed {
			_ = inFile.Close()
		}
	}()

	outPath := strings.TrimSpace(outputPath)
	if outPath == "" {
		outPath = cleanIn + ".age"
	} else {
		outPath = filepath.Clean(outPath)
	}
	if persistence.IsSameFilePath(cleanIn, outPath) {
		return AgeCryptoResult{}, fmt.Errorf("输出路径不能与源文件相同，已拒绝覆写源文件")
	}
	outPath = persistence.DeduplicatePath(outPath)
	if err = os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return AgeCryptoResult{}, fmt.Errorf("创建输出目录失败: %w", err)
	}
	recipient, err := age.NewScryptRecipient(passphrase)
	if err != nil {
		return AgeCryptoResult{}, err
	}

	tmpOut, err := os.CreateTemp(filepath.Dir(outPath), ".mote-age-*.tmp")
	if err != nil {
		return AgeCryptoResult{}, err
	}
	tmpPath := tmpOut.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	ageWriter, err := age.Encrypt(tmpOut, recipient)
	if err != nil {
		_ = tmpOut.Close()
		return AgeCryptoResult{}, err
	}
	if _, err = io.Copy(ageWriter, inFile); err != nil {
		_ = ageWriter.Close()
		_ = tmpOut.Close()
		return AgeCryptoResult{}, err
	}
	if err = ageWriter.Close(); err != nil {
		_ = tmpOut.Close()
		return AgeCryptoResult{}, err
	}
	if err = tmpOut.Sync(); err != nil {
		_ = tmpOut.Close()
		return AgeCryptoResult{}, err
	}
	if err = tmpOut.Close(); err != nil {
		return AgeCryptoResult{}, err
	}
	_ = inFile.Close()
	inClosed = true
	outPath = persistence.DeduplicatePath(outPath)
	if err = persistence.RenameFileAtomic(tmpPath, outPath); err != nil {
		return AgeCryptoResult{}, err
	}
	cleanup = false

	info, _ := os.Stat(outPath)
	var sz int64
	if info != nil {
		sz = info.Size()
	}
	return AgeCryptoResult{
		InputPath:  cleanIn,
		OutputPath: outPath,
		Mode:       "encrypt",
		AfterBytes: sz,
	}, nil
}

// DecryptFileAge 使用 filippo.io/age 流式解密 .age 密文文件。
func DecryptFileAge(inputPath, outputPath, passphrase string) (AgeCryptoResult, error) {
	trimmedIn := strings.TrimSpace(inputPath)
	if trimmedIn == "" {
		return AgeCryptoResult{}, fmt.Errorf("请先选择待解密的 .age 文件")
	}
	cleanIn := filepath.Clean(trimmedIn)
	if strings.TrimSpace(passphrase) == "" {
		return AgeCryptoResult{}, fmt.Errorf("解密口令不能为空")
	}
	inInfo, err := os.Stat(cleanIn)
	if err != nil {
		return AgeCryptoResult{}, fmt.Errorf("无法打开密文文件: %w", err)
	}
	if inInfo.IsDir() {
		return AgeCryptoResult{}, fmt.Errorf("请选择 .age 密文文件而非目录")
	}
	inFile, err := os.Open(cleanIn)
	if err != nil {
		return AgeCryptoResult{}, fmt.Errorf("无法打开密文文件: %w", err)
	}
	inClosed := false
	defer func() {
		if !inClosed {
			_ = inFile.Close()
		}
	}()

	identity, err := age.NewScryptIdentity(passphrase)
	if err != nil {
		return AgeCryptoResult{}, err
	}
	ageReader, err := age.Decrypt(inFile, identity)
	if err != nil {
		return AgeCryptoResult{}, fmt.Errorf("解密失败（口令错误或文件损坏）: %w", err)
	}

	outPath := strings.TrimSpace(outputPath)
	if outPath == "" {
		if strings.HasSuffix(strings.ToLower(cleanIn), ".age") {
			outPath = cleanIn[:len(cleanIn)-4]
		} else {
			outPath = cleanIn + ".decrypted"
		}
	} else {
		outPath = filepath.Clean(outPath)
	}
	if persistence.IsSameFilePath(cleanIn, outPath) {
		return AgeCryptoResult{}, fmt.Errorf("输出路径不能与密文文件相同，已拒绝覆写源文件")
	}
	outPath = persistence.DeduplicatePath(outPath)
	if err = os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return AgeCryptoResult{}, fmt.Errorf("创建输出目录失败: %w", err)
	}

	tmpOut, err := os.CreateTemp(filepath.Dir(outPath), ".mote-age-dec-*.tmp")
	if err != nil {
		return AgeCryptoResult{}, err
	}
	tmpPath := tmpOut.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	if _, err = io.Copy(tmpOut, ageReader); err != nil {
		_ = tmpOut.Close()
		return AgeCryptoResult{}, fmt.Errorf("读取解密流失败（口令错误或文件损坏）: %w", err)
	}
	if err = tmpOut.Sync(); err != nil {
		_ = tmpOut.Close()
		return AgeCryptoResult{}, err
	}
	if err = tmpOut.Close(); err != nil {
		return AgeCryptoResult{}, err
	}
	_ = inFile.Close()
	inClosed = true
	outPath = persistence.DeduplicatePath(outPath)
	if err = persistence.RenameFileAtomic(tmpPath, outPath); err != nil {
		return AgeCryptoResult{}, err
	}
	cleanup = false

	info, _ := os.Stat(outPath)
	var sz int64
	if info != nil {
		sz = info.Size()
	}
	return AgeCryptoResult{
		InputPath:  cleanIn,
		OutputPath: outPath,
		Mode:       "decrypt",
		AfterBytes: sz,
	}, nil
}
