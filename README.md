# Boundless · 无界工坊融合框架

**无界（Boundless）** 是一套可独立运行、亦可 5 分钟无缝融合进任意前端或桌面工具箱的本地专业工坊平台。

通过极轻、零重依赖的跨框架宿主 SDK（`@boundless/fusion`）与可选纯 Go 零 CGO 本地引擎守护进程（`boundlessd`），任何前端项目（React / Vue / Svelte / 原生 HTML / Electron / Tauri / MyGo）都可以：

- **动态发现与挂载**：读取 `/boundless/manifest.json`，把 Boundless 内置的 5 大专业工坊挂载为宿主自己的百宝箱节点与侧边栏入口；
- **零冲突视觉融合**：画布完全隔离（零 Tailwind/CSS/React/WASM/Worker 污染），同时通过 `Bridge v1` 实时同步宿主明暗主题、强调色、缩放、快捷键与跨工坊文件投递；
- **真·运行期随时卸载**：一键停止本地引擎、注销全部侧栏与百宝箱节点，不留残留；
- **纯 Web + 本地引擎双模式**：纯静态托管即可使用浏览器 WASM / WebGL2 / Office / CodeMirror 能力；挂载 `boundlessd` 自动解锁 GPU 超分、离线 OCR、Pandoc/Typst、FFmpeg/yt-dlp/Sherpa-ONNX、7-Zip/Ripgrep/Czkawka/age 与开源引擎中心。

## 内置 5 大专业工坊

| 工坊节点 | 纯 Web 浏览器能力 | 连接 `boundlessd` 后解锁的本地原生能力 |
| :--- | :--- | :--- |
| **视觉工坊 (`vision`)** | WASM 压缩竞技、全能格式工厂、WebGL2 调色、Konva 标注套壳、裁剪、拼图、水印、流水线 | Vulkan GPU `Real-ESRGAN / Upscayl` 2×/4× 超分、`ExifTool` 批量抹除、全网/以图搜图 |
| **文档与 Office (`doc`)** | 13 大离线工坊：PDF 页面编排/转图/图转 PDF/水印骑缝章/QPDF 压缩/加密/发票拼版/转 Word·PPT、Word/Excel/PPT、合同比对、隐私抹除 | `PaddleOCR-json` 离线识字、`Pandoc / LibreOffice` 批转、`Typst` 实时排版 |
| **音视频转写 (`media`)** | —（标注需本地引擎） | `FFmpeg` 可视快剪/硬件压制/调色板 GIF、`yt-dlp` 下载、`Sherpa-ONNX` 离线语音转文字 |
| **极客开发台 (`sysgeek`)** | CodeMirror 6 全能开发台（JSON/YAML/TOML/SQL/JWT/Regex/Cron/国密/Hash/Diff 流水线） | `7-Zip` 归档浏览加密、`Ripgrep` 全文搜索、`Czkawka` 磁盘清理、`age` 流式加密、局域网 PIN 快传 |
| **引擎中心 (`engines`)** | —（标注需本地引擎） | 12 大开源引擎与离线模型按需 SHA-256 校验拉取、复用本机 PATH 或自定义路径绑定 |

## 快速体验（自带 Demo 参考壳）

Demo 壳位于 [`web/apps/demo-shell`](./web/apps/demo-shell)，它本身就是一个薄壳，**100% 通过 `@boundless/fusion` 挂载上述全部工坊**。

```powershell
# 1. 安装前端依赖并构建运行态与扩展包
pnpm --dir web install
go -C backend run ./cmd/boundless-cli build-pack

# 2. 启动本地无界引擎守护进程（托管运行态前端 + 全部本地引擎 RPC）
.\dist\pack\boundlessd.exe --addr 127.0.0.1:18280 --dev-no-token

# 3. 启动官方 Demo 参考壳（http://localhost:5195），在界面体验挂载、固定侧栏、主题同步与一键卸载
pnpm --dir web dev:demo
```

纯 Web 无后端体验（无需启动 Go 进程）：

```powershell
pnpm --dir web dev:runtime   # 启动工坊运行态 http://127.0.0.1:5190
pnpm --dir web dev:demo      # 启动 Demo 壳 http://127.0.0.1:5195，点击「纯 Web 开发态 (:5190)」
```

> 提示：本地开发与嵌入调试请统一使用同站点主机名（推荐 `127.0.0.1`），避免 Windows 高 DPI 下 `localhost` ↔ `127.0.0.1` 跨站 iframe 出现视口缩放异常。

## 其他项目如何接入？

- **5 分钟接入指南（React / Vue 3 / 原生 HTML / 桌面壳）**：阅读 [`docs/INTEGRATION.md`](./docs/INTEGRATION.md)
- **Manifest v1 与 Bridge v1 通信协议规范**：阅读 [`docs/PROTOCOL.md`](./docs/PROTOCOL.md)
- **参考壳源码**：直接参考 [`web/apps/demo-shell/src/DemoShellApp.tsx`](./web/apps/demo-shell/src/DemoShellApp.tsx) 与生产级单行控制条 [`DemoBoundlessBar.tsx`](./web/apps/demo-shell/src/DemoBoundlessBar.tsx) / 弹窗套件 [`DemoDialogs.tsx`](./web/apps/demo-shell/src/DemoDialogs.tsx)（零额外重型 UI 依赖，完整示范挂载/更多方式菜单/按需勾选节点/检查更新弹窗/跳过版本/暂停与恢复/二次确认卸载/主题同步）

## 常用开发与验证命令

```powershell
go -C backend run ./cmd/boundless-cli arch gen-contracts
go -C backend run ./cmd/boundless-cli arch check
go -C backend test -race -count=1 ./...
pnpm --dir web typecheck
pnpm --dir web test
pnpm --dir web build
go -C backend run ./cmd/boundless-cli build-pack
```
