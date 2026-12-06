import type { ToolWorkspaceProps } from "../../business";

export type DocEngineConvertWorkspaceProps = ToolWorkspaceProps;

export interface TypstTemplatePreset {
  readonly id: string;
  readonly label: string;
  readonly source: string;
}

export const TYPST_TEMPLATES: readonly TypstTemplatePreset[] = [
  {
    id: "tech-report",
    label: "技术方案报告",
    source: `#set page(paper: "a4", margin: 2.2cm, numbering: "1 / 1")
#set text(font: ("Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC"), size: 10.5pt)
#set heading(numbering: "1.1 ")

= Mote 本地高权限技术方案

*文档状态*：正式评审稿 · *排版引擎*：Typst 离线原生编译

== 架构原则
- **数据零上云**：全部文档渲染、加解密与格式转换 100% 本机闭环。
- **多线程零阻塞**：重型引擎全部隔离在后台 Worker 与原生子进程中。

== 核心性能指标
#table(
  columns: (1fr, 1fr, 1fr),
  inset: 8pt,
  align: horizon,
  [*模块*], [*底层内核*], [*典型耗时*],
  [PDF 无损瘦身], [QPDF WASM], [< 180 ms],
  [高精度识字], [PaddleOCR-json], [< 420 ms],
  [学术矢量排版], [Typst Native], [< 60 ms],
)
`,
  },
  {
    id: "formal-doc",
    label: "标准商务函件",
    source: `#set page(paper: "a4", margin: (x: 2.6cm, y: 2.4cm))
#set text(font: ("SimSun", "Microsoft YaHei"), size: 11pt)
#set par(leading: 0.9em, first-line-indent: 2em)

#align(center)[
  #text(size: 18pt, weight: "bold")[关于推进本地离线办公工具链升级的通知]
]
#v(0.8em)

各业务与研发团队：

为进一步提升合同审阅、财务报销与文档归档的安全合规等级，现全面启用本地离线文档工坊。所有涉密 PDF、Word、Excel 与演示文稿均在本机处理，杜绝任何云端中转风险。

#v(1.2em)
#align(right)[
  技术与效率工具组 \\
  2026 年 12 月
]
`,
  },
  {
    id: "resume",
    label: "极简工程师简历",
    source: `#set page(paper: "a4", margin: 1.8cm)
#set text(font: ("Microsoft YaHei", "Segoe UI"), size: 10pt)

#grid(
  columns: (1fr, auto),
  [
    #text(size: 18pt, weight: "bold")[林致远] \\
    高级桌面端与系统架构工程师 · Go / TypeScript / WebAssembly
  ],
  align(right)[
    Shanghai · Remote \\
    hello\@example.dev
  ]
)
#line(length: 100%, stroke: 0.6pt + luma(190))

== 核心履历
*Mote 本地全能效率工作室* — 核心架构师（2024 – 至今）
- 主导零 CGO Go 本地后台与 React/WebView2 桌面壳融合架构设计。
- 落地 7 大离线 Web Worker 与 15 个文档/视觉/音视频生产级工坊。

== 技术栈
Go · TypeScript · React 19 · WebAssembly (QPDF) · SQLite WAL · FFmpeg
`,
  },
];
