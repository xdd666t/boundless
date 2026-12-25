package sysgeek

import (
	"context"
	"encoding/json"

	"github.com/xdd666t/boundless/backend/internal/core/contract"
)

// Contract 返回系统高权限、隐私安全与极客工具工坊的自治契约清单。
func Contract() contract.FeatureContract {
	return contract.FeatureContract{
		ID:               "sysgeek",
		RPCPrefixes:      []string{"sys."},
		FrontendPkg:      "workshops/sysgeek",
		TraceConstPrefix: "SysGeek",
		Trace: &contract.TraceNamespace{
			Prefix: "sysgeek",
			Defaults: map[string]string{
				"sysgeek.active_tool":      "dev-json",
				"sysgeek.files_subtab":     "lan",
				"sysgeek.lan_dir":            "",
				"sysgeek.lan_port":           "18330",
				"sysgeek.lan_allow_up":       "true",
				"sysgeek.rename_dir":         "",
				"sysgeek.rename_regex":       "false",
				"sysgeek.rename_seq":         "false",
				"sysgeek.rename_case":        "keep",
				"sysgeek.dedup_dir":          "",
				"sysgeek.dedup_min_kb":       "4",
				"sysgeek.archive_fmt":        "7z",
				"sysgeek.archive_level":      "5",
				"sysgeek.ripgrep_dir":        "",
				"sysgeek.ripgrep_pattern":    "",
				"sysgeek.ripgrep_glob":       "",
				"sysgeek.ripgrep_regex":      "false",
				"sysgeek.ripgrep_case":       "false",
				"sysgeek.cleanup_mode":       "duplicates",
				"sysgeek.cleanup_dir":        "",
				"sysgeek.dev_json_mode":      "jsonpath",
				"sysgeek.dev_json_expr":      "$.engines[*].id",
				"sysgeek.dev_convert_mode":   "convert",
				"sysgeek.dev_convert_src":    "json",
				"sysgeek.dev_convert_dst":    "yaml",
				"sysgeek.dev_sql_dialect":    "postgresql",
				"sysgeek.dev_jwt_sub":        "jwt",
				"sysgeek.dev_jwt_alg":        "HS256",
				"sysgeek.dev_regex_flags":    "g",
				"sysgeek.dev_cron_expr":      "0 9 * * 1-5",
				"sysgeek.dev_crypto_sub":     "hash",
				"sysgeek.dev_sm_algo":        "sm4",
				"sysgeek.dev_diff_sub":       "diff",
			},
			NonPortableKeys: []string{
				"sysgeek.lan_dir",
				"sysgeek.rename_dir",
				"sysgeek.dedup_dir",
				"sysgeek.ripgrep_dir",
				"sysgeek.cleanup_dir",
			},
		},
		RPCSchemas: []contract.RPCSchemaEntry{
			{Method: "sys.availability", ReqTS: "Record<string, never>", RespTS: "{ sevenZipReady: boolean; ripgrepReady: boolean; czkawkaReady: boolean }"},
			{Method: "sys.archiveList", ReqTS: "{ archivePath: string; password?: string }", RespTS: "Record<string, unknown>"},
			{Method: "sys.archiveExtract", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "sys.archiveCreate", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "sys.ripgrepSearch", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "sys.scanDiskCleanup", ReqTS: "Record<string, unknown>", RespTS: "Record<string, unknown>"},
			{Method: "sys.trashCleanupFiles", ReqTS: "{ paths: string[] }", RespTS: "{ trashed: number }"},
			{Method: "sys.ageEncrypt", ReqTS: "{ inputPath: string; outputPath?: string; passphrase: string }", RespTS: "Record<string, unknown>"},
			{Method: "sys.ageDecrypt", ReqTS: "{ inputPath: string; outputPath?: string; passphrase: string }", RespTS: "Record<string, unknown>"},
			{Method: "sys.previewRename", ReqTS: "Record<string, unknown>", RespTS: "{ items: unknown[] }"},
			{Method: "sys.executeRename", ReqTS: "Record<string, unknown>", RespTS: "{ renamed: number }"},
			{Method: "sys.undoRename", ReqTS: "Record<string, never>", RespTS: "{ restored: number }"},
			{Method: "sys.scanDuplicates", ReqTS: "{ rootDir: string; minSizeBytes?: number }", RespTS: "Record<string, unknown>"},
			{Method: "sys.lanShareStatus", ReqTS: "Record<string, never>", RespTS: "Record<string, unknown>"},
			{Method: "sys.lanShareStart", ReqTS: "{ shareDir: string; port?: number; allowUpload?: boolean }", RespTS: "Record<string, unknown>"},
			{Method: "sys.lanShareStop", ReqTS: "Record<string, never>", RespTS: "Record<string, unknown>"},
			{Method: "sys.lanShareSetText", ReqTS: "{ text: string }", RespTS: "Record<string, unknown>"},
		},
	}
}

// RegisterRPC 自治注册系统极客工坊全部 RPC 方法。
func (r *Runtime) RegisterRPC(reg contract.RPCRegistrar) {
	bind := reg.Register

	bind("sys.availability", func(_ context.Context, _ json.RawMessage) (any, error) {
		return r.Availability(), nil
	})
	bind("sys.archiveList", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			ArchivePath string `json:"archivePath"`
			Password    string `json:"password"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.ListArchive(ctx, p.ArchivePath, p.Password)
	})
	bind("sys.archiveExtract", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[ArchiveExtractRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.ExtractArchive(ctx, p)
	})
	bind("sys.archiveCreate", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[ArchiveCreateRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.CreateArchive(ctx, p)
	})
	bind("sys.ripgrepSearch", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[RipgrepSearchRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.RipgrepSearch(ctx, p)
	})
	bind("sys.scanDiskCleanup", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[CleanupScanRequest](raw)
		if err != nil {
			return nil, err
		}
		return r.ScanDiskCleanup(ctx, p)
	})
	bind("sys.trashCleanupFiles", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Paths []string `json:"paths"` }](raw)
		if err != nil {
			return nil, err
		}
		n, err := r.TrashCleanupFiles(p.Paths)
		return map[string]any{"trashed": n}, err
	})
	bind("sys.ageEncrypt", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPath  string `json:"inputPath"`
			OutputPath string `json:"outputPath"`
			Passphrase string `json:"passphrase"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return EncryptFileAge(p.InputPath, p.OutputPath, p.Passphrase)
	})
	bind("sys.ageDecrypt", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			InputPath  string `json:"inputPath"`
			OutputPath string `json:"outputPath"`
			Passphrase string `json:"passphrase"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return DecryptFileAge(p.InputPath, p.OutputPath, p.Passphrase)
	})
	bind("sys.previewRename", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[RenamePlanRequest](raw)
		if err != nil {
			return nil, err
		}
		items, err := PreviewBatchRename(p)
		if items == nil {
			items = []RenamePreviewItem{}
		}
		return map[string]any{"items": items}, err
	})
	bind("sys.executeRename", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[RenamePlanRequest](raw)
		if err != nil {
			return nil, err
		}
		n, err := r.ExecuteBatchRename(p)
		return map[string]any{"renamed": n}, err
	})
	bind("sys.undoRename", func(_ context.Context, _ json.RawMessage) (any, error) {
		n, err := r.UndoLastRename()
		return map[string]any{"restored": n}, err
	})
	bind("sys.scanDuplicates", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			RootDir      string `json:"rootDir"`
			MinSizeBytes int64  `json:"minSizeBytes"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return ScanDuplicates(ctx, p.RootDir, p.MinSizeBytes)
	})
	bind("sys.lanShareStatus", func(_ context.Context, _ json.RawMessage) (any, error) {
		return r.LANShareStatus(), nil
	})
	bind("sys.lanShareStart", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			ShareDir    string `json:"shareDir"`
			Port        int    `json:"port"`
			AllowUpload bool   `json:"allowUpload"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.StartLANShare(p.ShareDir, p.Port, p.AllowUpload)
	})
	bind("sys.lanShareStop", func(ctx context.Context, _ json.RawMessage) (any, error) {
		return r.StopLANShare(ctx), nil
	})
	bind("sys.lanShareSetText", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct{ Text string `json:"text"` }](raw)
		if err != nil {
			return nil, err
		}
		return r.SetLANSharedText(p.Text), nil
	})
}
