import React, { useMemo } from "react";
import "./doc.css";
import { useAppEnvironment } from "@boundless/workshop-sdk";
import { createMotePlatformBridge, PlatformProvider } from "./office/shared/platform";
import { DocWorkspaceHost } from "./host/DocWorkspaceHost";

export const DocPage: React.FC = () => {
  const env = useAppEnvironment();
  const bridge = useMemo(() => createMotePlatformBridge(env), [env]);

  return (
    <PlatformProvider bridge={bridge}>
      <DocWorkspaceHost />
    </PlatformProvider>
  );
};
