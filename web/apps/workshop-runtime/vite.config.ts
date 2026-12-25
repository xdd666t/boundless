import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const appDir = __dirname;
const webRoot = path.resolve(appDir, "../..");

const WASM_EXCLUDE_DEPS = [
  "@jsquash/jpeg",
  "@jsquash/webp",
  "@jsquash/avif",
  "@jsquash/oxipng",
  "@jsquash/png",
  "@jsquash/resize",
  "@jsquash/jxl",
  "@jsquash/qoi",
  "libimagequant-wasm",
  "libheif-js",
  "@neslinesli93/qpdf-wasm",
];

export default defineConfig({
  plugins: [react()],
  assetsInclude: ["**/*.wasm", "**/*.bcmap"],
  worker: {
    format: "iife",
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
  optimizeDeps: {
    exclude: WASM_EXCLUDE_DEPS,
  },
  resolve: {
    alias: {
      "@boundless/fusion/react": path.resolve(webRoot, "packages/fusion/src/react/index.tsx"),
      "@boundless/fusion": path.resolve(webRoot, "packages/fusion/src/index.ts"),
      "@boundless/workshop-sdk": path.resolve(webRoot, "packages/workshop-sdk/src/index.ts"),
      "@boundless/workshop-vision": path.resolve(webRoot, "packages/workshops/vision/src/index.ts"),
      "@boundless/workshop-doc": path.resolve(webRoot, "packages/workshops/doc/src/index.ts"),
      "@boundless/workshop-media": path.resolve(webRoot, "packages/workshops/media/src/index.ts"),
      "@boundless/workshop-sysgeek": path.resolve(webRoot, "packages/workshops/sysgeek/src/index.ts"),
      "@boundless/workshop-engines": path.resolve(webRoot, "packages/workshops/engines/src/index.ts"),
    },
  },
  build: {
    reportCompressedSize: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react") || id.includes("node_modules/scheduler")) return "vendor-react";
          if (id.includes("node_modules/lucide-react") || id.includes("node_modules/@dnd-kit")) return "vendor-ui";
          if (id.includes("node_modules/pdfjs-dist")) return "vendor-pdfjs";
          if (id.includes("node_modules/@cantoo/pdf-lib")) return "vendor-pdf-lib";
          if (id.includes("node_modules/@neslinesli93/qpdf-wasm")) return "vendor-qpdf";
          if (id.includes("node_modules/exceljs") || id.includes("node_modules/papaparse")) return "vendor-excel";
          if (id.includes("node_modules/marked") || id.includes("node_modules/dompurify")) return "vendor-markdown";
          if (
            id.includes("node_modules/docx-preview") ||
            id.includes("node_modules/docx/") ||
            id.includes("node_modules/mammoth") ||
            id.includes("node_modules/turndown")
          ) {
            return "vendor-word";
          }
          if (id.includes("node_modules/pptxgenjs")) return "vendor-ppt";
          if (id.includes("node_modules/fflate")) return "vendor-archive";
          return undefined;
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5190,
    strictPort: true,
    cors: true,
    proxy:
      process.env.BOUNDLESS_DEV_PROXY === "1"
        ? {
            "/api": {
              target: "http://127.0.0.1:18280",
              changeOrigin: true,
            },
            "/boundless": {
              target: "http://127.0.0.1:18280",
              changeOrigin: true,
            },
          }
        : undefined,
  },
});
