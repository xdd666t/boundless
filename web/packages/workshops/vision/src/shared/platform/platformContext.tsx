import React, { createContext, useContext, useEffect, useMemo } from 'react';
import type { MoteVisionExtras } from './moteExtras';
import type { PlatformBridge } from './types';
import { createWebPlatformBridge } from './webBridge';

let activeBridge: PlatformBridge | null = null;

export function getPlatformBridge(): PlatformBridge {
  if (!activeBridge) {
    activeBridge = createWebPlatformBridge();
  }
  return activeBridge;
}

export function setActivePlatformBridge(bridge: PlatformBridge | null): void {
  activeBridge = bridge;
}

export function setPlatformBridgeForTest(bridge: PlatformBridge | null): void {
  activeBridge = bridge;
}

const PlatformContext = createContext<PlatformBridge | null>(null);
const MoteExtrasContext = createContext<MoteVisionExtras | null>(null);

export const PlatformProvider: React.FC<{
  bridge?: PlatformBridge;
  extras?: MoteVisionExtras | null;
  children: React.ReactNode;
}> = ({ bridge, extras = null, children }) => {
  const value = useMemo(() => bridge ?? getPlatformBridge(), [bridge]);

  useEffect(() => {
    if (bridge) {
      activeBridge = bridge;
    }
  }, [bridge]);

  return (
    <PlatformContext.Provider value={value}>
      <MoteExtrasContext.Provider value={extras}>{children}</MoteExtrasContext.Provider>
    </PlatformContext.Provider>
  );
};

export function usePlatform(): PlatformBridge {
  const ctx = useContext(PlatformContext);
  return ctx ?? getPlatformBridge();
}

export function useMoteVisionExtras(): MoteVisionExtras | null {
  return useContext(MoteExtrasContext);
}
