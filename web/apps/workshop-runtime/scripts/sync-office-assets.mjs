import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, "..");
const WEB_ROOT = path.resolve(APP_ROOT, "../..");

function resolvePdfjsDistDir() {
  const candidates = [
    path.join(WEB_ROOT, "packages", "workshops", "doc", "package.json"),
    path.join(APP_ROOT, "package.json"),
    path.join(WEB_ROOT, "package.json"),
  ];
  for (const pkgJson of candidates) {
    try {
      const req = createRequire(pkgJson);
      return path.dirname(req.resolve("pdfjs-dist/package.json"));
    } catch {
      // continue
    }
  }
  return path.join(WEB_ROOT, "node_modules", "pdfjs-dist");
}

const CJK_CMAP_FILES = [
  "Adobe-GB1-UCS2.bcmap",
  "UniGB-UTF16-H.bcmap",
  "UniGB-UTF16-V.bcmap",
  "UniGB-UCS2-H.bcmap",
  "UniGB-UCS2-V.bcmap",
  "GBK-EUC-H.bcmap",
  "GBK-EUC-V.bcmap",
  "GB-EUC-H.bcmap",
  "GB-EUC-V.bcmap",
  "Adobe-CNS1-UCS2.bcmap",
  "UniCNS-UTF16-H.bcmap",
  "UniCNS-UCS2-H.bcmap",
];

function walkFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkFiles(fullPath));
    else if (entry.isFile()) results.push(fullPath);
  }
  return results;
}

function copyFileIfChanged(srcPath, destPath) {
  const srcStat = fs.statSync(srcPath);
  if (fs.existsSync(destPath)) {
    const destStat = fs.statSync(destPath);
    if (destStat.size === srcStat.size && Math.abs(destStat.mtimeMs - srcStat.mtimeMs) < 1) {
      return false;
    }
  }
  fs.copyFileSync(srcPath, destPath);
  fs.utimesSync(destPath, srcStat.atime, srcStat.mtime);
  return true;
}

function syncCjkCmaps() {
  const srcDir = path.join(resolvePdfjsDistDir(), "cmaps");
  const destDir = path.join(APP_ROOT, "public", "cmaps");
  if (!fs.existsSync(srcDir)) throw new Error(`Missing pdfjs-dist cmaps directory: ${srcDir}`);
  fs.mkdirSync(destDir, { recursive: true });
  let copied = 0;
  for (const fileName of CJK_CMAP_FILES) {
    const srcPath = path.join(srcDir, fileName);
    if (!fs.existsSync(srcPath)) throw new Error(`Missing CJK CMap: ${srcPath}`);
    if (copyFileIfChanged(srcPath, path.join(destDir, fileName))) copied += 1;
  }
  console.log(`[boundless-assets] Checked ${CJK_CMAP_FILES.length} CJK CMap files (${copied} updated).`);
}

function syncStandardFonts() {
  const srcDir = path.join(resolvePdfjsDistDir(), "standard_fonts");
  const destDir = path.join(APP_ROOT, "public", "standard_fonts");
  if (!fs.existsSync(srcDir)) throw new Error(`Missing standard_fonts directory: ${srcDir}`);
  fs.mkdirSync(destDir, { recursive: true });
  let total = 0;
  let copied = 0;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.(pfb|ttf)$/i.test(entry.name)) continue;
    total += 1;
    if (copyFileIfChanged(path.join(srcDir, entry.name), path.join(destDir, entry.name))) copied += 1;
  }
  if (total === 0) throw new Error(`No standard font files found in ${srcDir}`);
  console.log(`[boundless-assets] Checked ${total} standard font files (${copied} updated).`);
}

function verifyDistAssets() {
  const distDir = path.join(APP_ROOT, "dist");
  const indexHtmlPath = path.join(distDir, "index.html");
  if (!fs.existsSync(indexHtmlPath)) throw new Error(`Missing built index.html: ${indexHtmlPath}`);
  const html = fs.readFileSync(indexHtmlPath, "utf8");
  for (const heavy of ["vendor-pdfjs", "vendor-pdf-lib", "vendor-qpdf", "vendor-word", "vendor-excel", "vendor-ppt", "vendor-archive"]) {
    if (html.includes(heavy)) throw new Error(`Initial index.html must not eagerly preload heavy chunk: ${heavy}`);
  }
  const files = walkFiles(distDir).map((f) => path.basename(f).toLowerCase());
  const requiredWorkers = ["qpdf.worker", "archive.worker", "pdflib.worker", "excel.worker", "wordppt.worker", "pdfrender.worker", "docdiff.worker"];
  const missingWorkers = requiredWorkers.filter((prefix) => !files.some((name) => name.includes(prefix) && name.endsWith(".js")));
  if (!files.some((n) => n.includes("pdf.worker") && n.endsWith(".mjs"))) throw new Error("Missing pdf.worker*.mjs");
  if (!files.some((n) => n.includes("qpdf") && n.endsWith(".wasm"))) throw new Error("Missing qpdf*.wasm");
  if (!files.some((n) => n === "adobe-gb1-ucs2.bcmap")) throw new Error("Missing CJK CMap assets");
  if (!files.some((n) => n === "liberationsans-bold.ttf")) throw new Error("Missing standard fonts");
  if (!files.some((n) => n === "manifest.json")) throw new Error("Missing public/boundless/manifest.json");
  if (missingWorkers.length > 0) throw new Error(`Missing workers: ${missingWorkers.join(", ")}`);
  console.log(`[boundless-assets] Verified dist assets (${requiredWorkers.length} workers, WASM, CMap, fonts, static manifest).`);
}

if (process.argv.includes("--verify-dist")) {
  verifyDistAssets();
} else {
  syncCjkCmaps();
  syncStandardFonts();
}
