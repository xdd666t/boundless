import path from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const rootDir = __dirname;

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@boundless/fusion/react": path.resolve(rootDir, "packages/fusion/src/react/index.tsx"),
      "@boundless/fusion": path.resolve(rootDir, "packages/fusion/src/index.ts"),
      "@boundless/workshop-sdk": path.resolve(rootDir, "packages/workshop-sdk/src/index.ts"),
      "@boundless/workshop-vision": path.resolve(rootDir, "packages/workshops/vision/src/index.ts"),
      "@boundless/workshop-doc": path.resolve(rootDir, "packages/workshops/doc/src/index.ts"),
      "@boundless/workshop-media": path.resolve(rootDir, "packages/workshops/media/src/index.ts"),
      "@boundless/workshop-sysgeek": path.resolve(rootDir, "packages/workshops/sysgeek/src/index.ts"),
      "@boundless/workshop-engines": path.resolve(rootDir, "packages/workshops/engines/src/index.ts"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["packages/**/__tests__/**/*.test.{ts,tsx}", "apps/**/__tests__/**/*.test.{ts,tsx}"],
  },
});
