import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const webRoot = path.resolve(__dirname, "../..");

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@boundless/fusion/react": path.resolve(webRoot, "packages/fusion/src/react/index.tsx"),
      "@boundless/fusion": path.resolve(webRoot, "packages/fusion/src/index.ts"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5195,
    strictPort: true,
  },
});
