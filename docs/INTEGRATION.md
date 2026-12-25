# Boundless 第三方宿主接入指南（5 分钟融合）

无论你的项目是 **React、Vue 3、Svelte、原生 HTML** 还是 **Electron / Tauri / MyGo 桌面壳**，都可以用完全统一的方式接入 Boundless，把无界工坊变成自家侧边栏 / 百宝箱中的节点，且支持随时一键卸载。

> **同站点提示**：本地开发与嵌入式宿主尽量保持同站点主机名（推荐统一使用 `127.0.0.1`），避免 Windows 高 DPI 下 `localhost` ↔ `127.0.0.1` 跨站 iframe 视口异常缩放。

---

## 第一步：引入轻量宿主 SDK

`@boundless/fusion` 零重型依赖，不包含任何工坊业务代码与 WASM 体积。

```bash
# 本地路径 / workspace / npm 引入
pnpm add @boundless/fusion
```

若不想安装 npm 包，也可以直接参考 [`docs/PROTOCOL.md`](./PROTOCOL.md) 用 40 行原生 `fetch + iframe + postMessage` 完成对接。

---

## 第二步：发现节点并渲染到宿主侧边栏 / 百宝箱

### 方案 A：React 宿主（推荐）

```tsx
import { useEffect, useMemo, useState } from "react";
import { BoundlessHostClient } from "@boundless/fusion";
import { BoundlessIcon, BoundlessWorkshopSurface, useBoundlessHost } from "@boundless/fusion/react";

export function MyToolboxShell() {
  const client = useMemo(() => new BoundlessHostClient(), []);
  const boundless = useBoundlessHost(client);
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    // 可连接本地 boundlessd (http://127.0.0.1:18280) 或纯静态 Web 部署地址
    void client.connect({ endpoint: "http://127.0.0.1:18280" });
  }, [client]);

  const activeWorkshop = boundless.activeWorkshops.find((w) => w.id === activeId);

  return (
    <div style={{ display: "flex", height: "100vh" }}>
      <aside style={{ width: 200 }}>
        {boundless.activeWorkshops.map((ws) => (
          <button key={ws.id} onClick={() => setActiveId(ws.id)}>
            <BoundlessIcon iconKey={ws.iconKey} size={16} />
            {ws.shortLabel}
          </button>
        ))}
        {/* 随时一键热卸载无界模块 */}
        <button onClick={() => client.uninstall()}>卸载无界</button>
      </aside>

      <main style={{ flex: 1 }}>
        {activeWorkshop && boundless.endpoint && (
          <BoundlessWorkshopSurface
            endpoint={boundless.endpoint}
            workshop={activeWorkshop}
            sessionToken={boundless.sessionToken}
            nativeBackend={Boolean(boundless.manifest?.capabilities.nativeBackend)}
            theme={{
              themeMode: "dark",
              resolvedDark: true,
              accentColor: "#2563EB",
              fontSize: 14,
              uiScale: 100,
            }}
            callbacks={{
              onNavigateWorkshop: (targetId) => setActiveId(targetId),
              onToast: (msg) => console.log("[Boundless]", msg),
            }}
          />
        )}
      </main>
    </div>
  );
}
```

### 方案 B：Vue 3 / 原生 HTML 宿主（框架无关命令式挂载）

```ts
import { BoundlessHostClient, mountBoundlessWorkshop, renderBoundlessIconSvg } from "@boundless/fusion";

const client = new BoundlessHostClient();
const snap = await client.connect({ endpoint: "http://127.0.0.1:18280" });

// 渲染侧边栏图标与标题（无需宿主安装任何图标库）
for (const ws of snap.activeWorkshops) {
  const btn = document.createElement("button");
  btn.innerHTML = `${renderBoundlessIconSvg(ws.iconKey, 16)} <span>${ws.shortLabel}</span>`;
  btn.onclick = () => mountTarget(ws);
  sidebarEl.appendChild(btn);
}

let activeHandle: ReturnType<typeof mountBoundlessWorkshop> | null = null;

function mountTarget(ws: (typeof snap.activeWorkshops)[number]) {
  activeHandle?.destroy();
  activeHandle = mountBoundlessWorkshop(stageEl, {
    endpoint: snap.endpoint!,
    workshop: ws,
    sessionToken: snap.sessionToken,
    nativeBackend: Boolean(snap.manifest?.capabilities.nativeBackend),
    theme: { themeMode: "light", resolvedDark: false, accentColor: "#2563EB", fontSize: 14, uiScale: 100 },
  });
}

// 彻底卸载：销毁当前画布并清空节点
function uninstallBoundless() {
  activeHandle?.destroy();
  activeHandle = null;
  client.uninstall();
}
```

### 方案 C：桌面壳托管 `boundlessd`（如 Mote / Electron / Tauri）

1. 将 Boundless 扩展包（`boundlessd.exe` + `web-dist/`）解压到宿主私有模块目录（或指向本地开发目录）。
2. 启动子进程时通过环境变量传入随机 256-bit `BOUNDLESS_SESSION_TOKEN`，参数附带 `--addr 127.0.0.1:0 --parent-pid <hostPid>`。
3. 读取 stdout 首行 `BOUNDLESS_READY {"baseUrl":"http://127.0.0.1:xxxxx",...}`，传给前端 `@boundless/fusion` 即可完成安全握手与全功能挂载。
4. 卸载时优雅终止 `boundlessd` 进程树并删除私有模块目录即可。

---

## 第三步：直接复用官方参考 UI 套件

如果你希望宿主里的无界入口直接拥有生产级交互体验（单行精简「无界扩展」控制条、更多安装/管理下拉菜单、按需勾选节点、GitHub Release 检查更新与版本对比弹窗、跳过版本、运行中任务保护提示、暂停/恢复/重连与卸载二次确认弹窗），可以直接拷贝 [`web/apps/demo-shell/src/`](../web/apps/demo-shell/src/) 下的零额外重型依赖组件：

- [`DemoBoundlessBar.tsx`](../web/apps/demo-shell/src/DemoBoundlessBar.tsx)：单行扩展控制条、更多挂载方式下拉菜单与已挂载管理菜单
- [`DemoDialogs.tsx`](../web/apps/demo-shell/src/DemoDialogs.tsx)：自定义端点与访问令牌弹窗、版本发现与重连校验弹窗（含版本对比、更新说明、跳过版本与发行页链接）及危险操作确认弹窗
- [`DemoPopoverMenu.tsx`](../web/apps/demo-shell/src/DemoPopoverMenu.tsx) / [`DemoToastStack.tsx`](../web/apps/demo-shell/src/DemoToastStack.tsx)：轻量零依赖下拉菜单与多色调 Toast 通知栈
- [`DemoShellApp.tsx`](../web/apps/demo-shell/src/DemoShellApp.tsx)：完整的侧边栏固定排序、Keep-Alive 多工坊实例、主题/强调色实时同步、文件拖拽投递与 Bridge `onHostRequest` / `onJobStatus` 接线范例
