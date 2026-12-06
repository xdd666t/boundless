import React, { createContext, useContext, useEffect } from "react";
import type { PlatformBridge } from "./types";
import { resolvePlatformBridge, setActivePlatformBridge } from "./moteBridge";

const PlatformContext = createContext<PlatformBridge | null>(null);

export const PlatformProvider: React.FC<{
  bridge?: PlatformBridge;
  children: React.ReactNode;
}> = ({ bridge, children }) => {
  const value = bridge ?? resolvePlatformBridge();
  useEffect(() => {
    if (bridge) setActivePlatformBridge(bridge);
  }, [bridge]);
  return <PlatformContext.Provider value={value}>{children}</PlatformContext.Provider>;
};

export function usePlatform(): PlatformBridge {
  const ctx = useContext(PlatformContext);
  return ctx ?? resolvePlatformBridge();
}
