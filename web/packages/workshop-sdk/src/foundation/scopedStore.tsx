import React, { createContext, useContext, useEffect, useRef } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { createStore, type StateCreator, type StoreApi } from "zustand/vanilla";

export { createStore, useStore, useShallow };
export type { StateCreator, StoreApi };

export interface DisposableStoreApi<T> extends StoreApi<T> {
  readonly dispose?: () => void;
}

/**
 * 挂载与组件生命周期绑定的 Zustand Vanilla Store 实例：
 * - 单测与多窗口（主窗 / 悬浮卡 / 任务栏弹窗）天然隔离，绝不共享全局可变单例
 * - 卸载时自动调用可选 dispose() 释放事件订阅与定时器
 */
export function useScopedStore<TStore extends object>(
  factory: () => TStore,
): TStore {
  const ref = useRef<TStore | null>(null);
  if (ref.current === null) {
    ref.current = factory();
  }
  useEffect(() => {
    const store = ref.current as ({ readonly dispose?: () => void } & TStore) | null;
    return () => {
      store?.dispose?.();
    };
  }, []);
  return ref.current;
}

export interface ScopedStoreContextBundle<TState, TStore extends StoreApi<TState> = StoreApi<TState>> {
  readonly Provider: React.FC<{
    readonly store: TStore;
    readonly children: React.ReactNode;
  }>;
  readonly useStoreApi: () => TStore;
  readonly useSelector: <U>(selector: (state: TState) => U) => U;
  readonly useShallowSelector: <U>(selector: (state: TState) => U) => U;
}

/**
 * 为自治业务工坊生成类型安全的 Store Context 与细粒度订阅 Hook：
 * Context 仅持有永不变更的 StoreApi 引用，绝不因状态变更触发整棵子树重渲染。
 */
export function createScopedStoreContext<
  TState,
  TStore extends StoreApi<TState> = StoreApi<TState>,
>(displayName: string): ScopedStoreContextBundle<TState, TStore> {
  const StoreContext = createContext<TStore | null>(null);
  StoreContext.displayName = displayName;

  const Provider: React.FC<{
    readonly store: TStore;
    readonly children: React.ReactNode;
  }> = ({ store, children }) => (
    <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
  );

  function useStoreApi(): TStore {
    const store = useContext(StoreContext);
    if (!store) {
      throw new Error(`${displayName} must be used inside its Provider`);
    }
    return store;
  }

  function useSelector<U>(selector: (state: TState) => U): U {
    return useStore(useStoreApi(), selector);
  }

  function useShallowSelector<U>(selector: (state: TState) => U): U {
    return useStore(useStoreApi(), useShallow(selector));
  }

  return {
    Provider,
    useStoreApi,
    useSelector,
    useShallowSelector,
  };
}
