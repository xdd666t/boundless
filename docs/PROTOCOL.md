# Boundless Fusion Protocol v1 规范

## 1. 清单发现（Manifest v1）

- 端点：`GET <endpoint>/boundless/manifest.json`
- 响应：`application/json`
- 字段：
  - `protocolVersion`：当前为 `"1.0"`
  - `moduleId`：`"boundless"`
  - `version`：语义化版本号
  - `capabilities`：`{ nativeBackend, fileStream, engineHub }`
  - `workshops[]`：每个工坊节点的 `id`、`label`、`shortLabel`、`description`、`iconKey`、`order`、`requiresNativeBackend`、`entryPath`、`commandEntries`、`dropRules`、`fileTrayRules`、`smartSniffPresets`

## 2. 安全内存握手与入口 URL 合并

1. 宿主规范化端点时去除 `?query`、`#hash`、重复斜杠及误粘贴的 `/boundless/manifest.json` 尾路径；使用 `new URL(entryPath.startsWith("/") ? base + entryPath : entryPath, base + "/")` 并通过 `url.searchParams.set("embedded", "1")` 与 `url.searchParams.set("channel", channel)` 合并参数，严禁直接拼接 `&`（避免 `entryPath` 不含 `?` 时 URL 畸形）。
2. 当 `manifest.capabilities.nativeBackend === true` 时，宿主默认发起一次轻量只读鉴权预校验：`POST <endpoint>/api/rpc`，请求头携带 `X-Boundless-Token`（若有），请求体 `{"requestId":"boundless-auth-check","method":"host.status","params":{}}`。若返回 `401`/`403`（或 `UNAUTHORIZED`），拒绝将连接状态置为 `mounted`。
3. 画布就绪后向父窗口发送 `{ type: "boundless:ready", channel, workshopId }`。
4. 宿主验证 `event.source === iframe.contentWindow && event.origin === expectedOrigin && data.channel === channel`，随后通过 `postMessage` 回传 `boundless:init`（完整字段如下）：
   - `type`: `"boundless:init"`
   - `protocolVersion`: `"1.0"`
   - `channel`: 随机握手频道 ID
   - `apiBaseUrl?`: 规范化后的服务端点
   - `sessionToken?`: 本地会话令牌（仅经 `postMessage` 内存传递，禁止出现在 iframe URL）
   - `nativeBackend`: 布尔值，标识是否连接 `boundlessd` 本地原生引擎
   - `theme`: `{ themeMode, resolvedDark, accentColor, fontSize, uiScale }`
   - `active`: 布尔值，当前画布是否处于激活可见态
   - `hostCapabilities`: `{ nativeDialogs?, commandPalette?, fileTray?, settingsRoute?, hostToast? }`
   - `initialRelay?`: 可选初始跨工坊文件接力载荷（含 Transferable `ArrayBuffer` 或流式暂存句柄）
   - `initialSubTab?`: 可选初始子工具标签页标识（首次握手仅通过 `boundless:init` 携带，不再冗余补发 `boundless:navigate-subtab`；后续动态切页仍通过 `boundless:navigate-subtab` 下发）
   - `highlightEngineId?`: 可选需在引擎中心高亮的引擎 ID
5. 后续所有后端 HTTP/RPC 请求（`POST /api/rpc`、`POST /api/stage-file` 等）严格仅接受 `X-Boundless-Token` 请求头鉴权（拒绝 `?token=` 查询参数）。`/api/health` 会返回 `"requireToken": boolean`（不含令牌值），供独立打开的画布判定是否需宿主注入令牌；CSP `frame-ancestors` 覆盖本地回环与 `mygo://* tauri://* app://*`。
6. `GET /api/local-file/<token>` 基于 192-bit 不透明随机令牌提供媒体流 Range 访问，不校验会话令牌（保证 `<img>/<video>` 直链预览）。

### 浏览器 SSE 鉴权限制说明

标准浏览器 `EventSource` API 不支持自定义 HTTP 请求头（无法附带 `X-Boundless-Token`），因此 `workshop-sdk` 的 `BackendClient` 订阅 `/api/events` 时通过查询参数 `?token=<sessionToken>` 传递本地会话令牌。该机制仅面向本机回环（`127.0.0.1`）且依赖服务端 `RequireToken` 常量时间比对；若需在非回环网络或更高隔离场景使用，宿主应改用带请求头鉴权的自定义 `fetch` 流代理。

## 3. 双向事件集

- **Host → Workshop**：`boundless:init`、`boundless:theme`、`boundless:visibility`、`boundless:relay`、`boundless:navigate-subtab`、`boundless:open-job-drawer`、`boundless:close-job-drawer`、`boundless:reconnect`、`boundless:host-response`
- **Workshop → Host**：`boundless:ready`、`boundless:navigate-workshop`、`boundless:relay-files`、`boundless:add-to-file-tray`、`boundless:toast`、`boundless:open-command-palette`、`boundless:open-settings`、`boundless:job-status`、`boundless:host-request`
