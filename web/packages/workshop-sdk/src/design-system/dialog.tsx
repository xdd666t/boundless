/**
 * 全仓统一弹层与反馈体系出口：
 * 底层由 @radix-ui/react-dialog（声明式与命令式同源渲染）与 Sonner（全局轻提示）驱动，
 * 上层所有壳层与业务工坊统一经由本模块消费，禁止直接耦合底层库。
 */
export * from "./overlay";
