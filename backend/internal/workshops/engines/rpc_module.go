package engines

import (
	"context"
	"encoding/json"

	"github.com/xdd666t/boundless/backend/internal/core/contract"
)

// Contract 返回「开源引擎中心」工坊的自治契约清单。
func Contract() contract.FeatureContract {
	return contract.FeatureContract{
		ID:               "engines",
		RPCPrefixes:      []string{"engines."},
		FrontendPkg:      "workshops/engines",
		TraceConstPrefix: "Engines",
		Trace: &contract.TraceNamespace{
			Prefix: "engines",
			Defaults: map[string]string{
				"engines.active_category": "all",
				"engines.search_keyword":  "",
			},
		},
		EventTopics: []contract.EventTopicEntry{
			{Topic: "engines.updated", PayloadTS: "Record<string, unknown>"},
		},
		RPCSchemas: []contract.RPCSchemaEntry{
			{Method: "engines.snapshot", ReqTS: "Record<string, never>", RespTS: "Record<string, unknown>"},
			{Method: "engines.rescan", ReqTS: "Record<string, never>", RespTS: "Record<string, unknown>"},
			{Method: "engines.install", ReqTS: "{ engineId: string }", RespTS: "Record<string, unknown>"},
			{Method: "engines.uninstall", ReqTS: "{ engineId: string }", RespTS: "Record<string, unknown>"},
			{Method: "engines.bindCustomPath", ReqTS: "{ engineId: string; binaryPath: string }", RespTS: "Record<string, unknown>"},
			{Method: "engines.installModel", ReqTS: "{ modelId: string }", RespTS: "Record<string, unknown>"},
			{Method: "engines.uninstallModel", ReqTS: "{ modelId: string }", RespTS: "Record<string, unknown>"},
		},
	}
}

// RegisterRPC 自治注册引擎中心全部 JSON-RPC 方法。
func (r *Runtime) RegisterRPC(reg contract.RPCRegistrar) {
	bind := reg.Register

	bind("engines.snapshot", func(_ context.Context, _ json.RawMessage) (any, error) {
		return r.Snapshot(), nil
	})
	bind("engines.rescan", func(_ context.Context, _ json.RawMessage) (any, error) {
		return r.Rescan(), nil
	})
	bind("engines.install", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			EngineID string `json:"engineId"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.Install(p.EngineID)
	})
	bind("engines.uninstall", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			EngineID string `json:"engineId"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.Uninstall(p.EngineID)
	})
	bind("engines.bindCustomPath", func(ctx context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			EngineID   string `json:"engineId"`
			BinaryPath string `json:"binaryPath"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.BindCustomPath(ctx, p.EngineID, p.BinaryPath)
	})
	bind("engines.installModel", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			ModelID string `json:"modelId"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.InstallModel(p.ModelID)
	})
	bind("engines.uninstallModel", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := contract.DecodeParams[struct {
			ModelID string `json:"modelId"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return r.UninstallModel(p.ModelID)
	})
}
