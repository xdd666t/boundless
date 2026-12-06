import { QueryClient } from "@tanstack/react-query";
import type { BackendClient } from "./BackendClient";

export function createMoteQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        gcTime: 5 * 60_000,
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

export const MoteQueryKeys = {
  rpcRoot: ["boundless", "rpc"] as const,
  rpc: (method: string, params?: unknown) =>
    params === undefined
      ? (["boundless", "rpc", method] as const)
      : (["boundless", "rpc", method, params] as const),
  availabilityPrefix: ["boundless", "availability"] as const,
  availability: (method: string) => ["boundless", "availability", method] as const,
} as const;

export function bindCoreBackendQueryInvalidations(
  backend: Pick<BackendClient, "subscribe">,
  queryClient: QueryClient,
): () => void {
  if (typeof backend?.subscribe !== "function") {
    return () => {};
  }
  const unsubEngines = backend.subscribe("engines.updated", () => {
    void queryClient.invalidateQueries({ queryKey: MoteQueryKeys.availabilityPrefix });
  });
  return () => {
    unsubEngines();
  };
}
