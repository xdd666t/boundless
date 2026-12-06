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

## 2. 安全内存握手（禁止 URL 传 Token）

1. 宿主生成随机 `channel` 标识，挂载 iframe：`<endpoint><entryPath>&embedded=1&channel=<channel>`。
2. 画布就绪后向父窗口发送 `{ type: "boundless:ready", channel, workshopId }`。
3. 宿主验证 `event.source === iframe.contentWindow && event.origin === expectedOrigin && data.channel === channel`，随后通过 `postMessage` 回传 `boundless:init`（含 `sessionToken`、`apiBaseUrl`、`nativeBackend`、`theme`、`hostCapabilities`）。
4. 后续所有后端 HTTP/RPC 请求使用 `X-Boundless-Token` 请求头鉴权。

## 3. 双向事件集

- **Host → Workshop**：`boundless:init`、`boundless:theme`、`boundless:visibility`、`boundless:relay`、`boundless:navigate-subtab`、`boundless:host-response`
- **Workshop → Host**：`boundless:ready`、`boundless:navigate-workshop`、`boundless:relay-files`、`boundless:add-to-file-tray`、`boundless:toast`、`boundless:open-command-palette`、`boundless:open-settings`、`boundless:job-status`、`boundless:host-request`
