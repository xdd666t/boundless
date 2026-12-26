import type { CoreBackendEventTopicMap, CoreRpcMethodMap } from "./CoreRpcContractMap";

export interface RpcMethodMap extends CoreRpcMethodMap {
  "engines.snapshot": { req: Record<string, never>; resp: Record<string, unknown> };
  "engines.rescan": { req: Record<string, never>; resp: Record<string, unknown> };
  "engines.install": { req: { engineId: string }; resp: Record<string, unknown> };
  "engines.uninstall": { req: { engineId: string }; resp: Record<string, unknown> };
  "engines.bindCustomPath": { req: { engineId: string; binaryPath: string }; resp: Record<string, unknown> };
  "engines.installModel": { req: { modelId: string }; resp: Record<string, unknown> };
  "engines.uninstallModel": { req: { modelId: string }; resp: Record<string, unknown> };
}

export interface BackendEventTopicMap extends CoreBackendEventTopicMap {
  "engines.updated": Record<string, unknown>;
}

export type KnownRpcMethod = keyof RpcMethodMap;
export type KnownBackendEventTopic = keyof BackendEventTopicMap;

export type { CoreBackendEventTopicMap, CoreRpcMethodMap };
export {
  BackendClient,
  BackendRpcError,
  type EventStreamOpenInfo,
  type EventStreamState,
  type HostActionDelegate,
} from "./BackendClient";
export { AppEnvironmentProvider, useAppEnvironment, type AppEnvironment } from "./AppEnvironmentProvider";
export {
  bindCoreBackendQueryInvalidations,
  createMoteQueryClient,
  MoteQueryKeys,
} from "./queryClient";
export {
  keepPreviousData,
  QueryClient,
  QueryClientProvider,
  useAvailabilityQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  useRpcQuery,
  type QueryKey,
  type RpcQueryOptions,
  type UseQueryOptions,
  type UseQueryResult,
} from "./useRpcQuery";
export {
  useTraceBool,
  useTraceNumber,
  useTraceState,
  useTraceString,
} from "./useTraceState";
