import { useCallback, useSyncExternalStore } from "react";
import {
  keepPreviousData,
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryKey,
  type UseQueryOptions,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useAppEnvironment } from "./AppEnvironmentProvider";
import type { KnownRpcMethod, RpcMethodMap } from "./index";
import { MoteQueryKeys } from "./queryClient";

export {
  keepPreviousData,
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
};
export type { QueryKey, UseQueryOptions, UseQueryResult };

export type RpcQueryOptions<TResp, TData = TResp> = Omit<
  UseQueryOptions<TResp, Error, TData, QueryKey>,
  "queryKey" | "queryFn"
> & {
  readonly queryKey?: QueryKey;
};

export function useRpcQuery<
  M extends KnownRpcMethod,
  TData = RpcMethodMap[M]["resp"],
>(
  method: M,
  params?: RpcMethodMap[M]["req"],
  options?: RpcQueryOptions<RpcMethodMap[M]["resp"], TData>,
): UseQueryResult<TData, Error> {
  const env = useAppEnvironment();
  const { queryKey, ...rest } = options ?? {};
  return useQuery<RpcMethodMap[M]["resp"], Error, TData, QueryKey>({
    queryKey: queryKey ?? MoteQueryKeys.rpc(method, params),
    queryFn: () => env.backend.call(method, params),
    ...rest,
  });
}

export function useAvailabilityQuery<
  M extends KnownRpcMethod,
  TData = RpcMethodMap[M]["resp"],
>(
  method: M,
  options?: RpcQueryOptions<RpcMethodMap[M]["resp"], TData>,
): UseQueryResult<TData, Error> {
  const env = useAppEnvironment();
  const { queryKey, staleTime = 60_000, enabled, ...rest } = options ?? {};
  const subscribe = useCallback(
    (listener: () => void) =>
      typeof env.backend.subscribeNativeState === "function"
        ? env.backend.subscribeNativeState(listener)
        : () => {},
    [env.backend],
  );
  const getSnapshot = useCallback(
    () =>
      typeof env.backend.isNativeBackendAvailable === "function"
        ? env.backend.isNativeBackendAvailable()
        : true,
    [env.backend],
  );
  const nativeReady = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useRpcQuery(method, {} as RpcMethodMap[M]["req"], {
    queryKey: queryKey ?? MoteQueryKeys.availability(method),
    staleTime,
    enabled: enabled !== undefined ? enabled && nativeReady : nativeReady,
    ...rest,
  });
}
