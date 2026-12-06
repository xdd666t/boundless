import React, { Suspense, lazy } from 'react';
import { Loader2 } from 'lucide-react';

const LazyVisionWorkspaceRoot = lazy(() =>
  import('./VisionWorkspaceRoot').then((m) => ({ default: m.VisionWorkspaceRoot }))
);

export const VisionPage: React.FC = () => (
  <Suspense
    fallback={
      <div className="flex h-full w-full items-center justify-center gap-2 bg-canvas text-xs text-ink-muted">
        <Loader2 className="h-4 w-4 animate-spin text-accent-ink" />
        <span>正在唤醒视觉 AI 工坊与 WASM 编解码引擎...</span>
      </div>
    }
  >
    <LazyVisionWorkspaceRoot />
  </Suspense>
);
