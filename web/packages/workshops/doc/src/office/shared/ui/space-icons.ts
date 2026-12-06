export const SPACE_ICON_KEYS = [
  'layers',
  'file-text',
  'file-spreadsheet',
  'presentation',
  'shield-check',
  'image',
  'scissors',
  'minimize',
  'lock',
  'stamp',
  'grid',
  'repeat',
  'git-compare',
  'briefcase',
  'folder',
  'archive',
  'sparkles',
  'rocket',
  'wrench',
  'zap',
  'star',
  'bookmark',
  'book',
  'database',
  'cpu',
  'code',
  'palette',
  'building',
  'flag',
  'flame',
] as const;

export type SpaceIconKey = (typeof SPACE_ICON_KEYS)[number];

export interface SpaceIconOption {
  key: SpaceIconKey;
  label: string;
  keywords: string;
}

export const SPACE_ICON_OPTIONS: readonly SpaceIconOption[] = [
  { key: 'layers', label: '全部工坊', keywords: '图层 堆叠 全部 综合 工作台' },
  { key: 'file-text', label: '文档工坊', keywords: '文件 文档 合同 Word PDF 文本 纸张' },
  { key: 'file-spreadsheet', label: '表格工坊', keywords: '表格 电子表格 Excel CSV 财务 报表' },
  { key: 'presentation', label: '演示工坊', keywords: '幻灯片 放映 PPT 汇报 投影 屏幕' },
  { key: 'shield-check', label: '安全脱敏', keywords: '盾牌 护盾 安全 防护 隐私 体检 合规' },
  { key: 'image', label: '图像转换', keywords: '图片 照片 图像 相册 截图 画框' },
  { key: 'scissors', label: '拆合重排', keywords: '剪刀 裁剪 拆分 合并 剪切 页面' },
  { key: 'minimize', label: '极速压缩', keywords: '缩小 压缩 瘦身 体积 箭头' },
  { key: 'lock', label: '加密保护', keywords: '锁 密码 加密 安全锁 权限 解锁' },
  { key: 'stamp', label: '水印签章', keywords: '印章 盖章 图章 公章 骑缝章 水印' },
  { key: 'grid', label: '拼版打印', keywords: '网格 格子 拼版 发票 多合一 打印' },
  { key: 'repeat', label: '格式互转', keywords: '循环 转换 互转 导出 同步 箭头' },
  { key: 'git-compare', label: '差异比对', keywords: '对比 差异 比较 版本 分支 审核' },
  { key: 'briefcase', label: '日常办公', keywords: '公文包 提包 办公 商务 行政 工作' },
  { key: 'folder', label: '项目归档', keywords: '文件夹 目录 归档 分类 项目 资料' },
  { key: 'archive', label: '打包整理', keywords: '归档箱 盒子 压缩包 ZIP 打包 整理' },
  { key: 'sparkles', label: '高频精选', keywords: '闪耀 星星 魔法 精选 推荐 智能' },
  { key: 'rocket', label: '效率加速', keywords: '火箭 发射 起飞 加速 效率 飞船' },
  { key: 'wrench', label: '实用工具', keywords: '扳手 维修 工具 工具箱 修理' },
  { key: 'zap', label: '一键直达', keywords: '闪电 雷电 极速 快速 速度 能量' },
  { key: 'star', label: '收藏合集', keywords: '星星 五角星 收藏 标星 重点 精选' },
  { key: 'bookmark', label: '常用流程', keywords: '书签 标记 常用 标签 流程 清单' },
  { key: 'book', label: '阅读资料', keywords: '书本 书籍 图书 手册 阅读 教材 Word' },
  { key: 'database', label: '数据批处理', keywords: '数据库 圆柱 批量 数据 存储 统计' },
  { key: 'cpu', label: '本地引擎', keywords: '芯片 处理器 电脑 算力 引擎 硬件' },
  { key: 'code', label: '文本代码', keywords: '代码 尖括号 编程 Markdown 脚本 开发' },
  { key: 'palette', label: '视觉排版', keywords: '调色盘 画板 颜色 设计 排版 美化' },
  { key: 'building', label: '企业财务', keywords: '大楼 建筑 公司 企业 财务 报销 行政' },
  { key: 'flag', label: '汇报交付', keywords: '旗帜 小旗 红旗 目标 里程碑 汇报 交付' },
  { key: 'flame', label: '热门王炸', keywords: '火焰 火 火苗 热门 常用 高频' },
] as const;

const ICON_SET = new Set<string>(SPACE_ICON_KEYS);

export function normalizeSpaceIcon(icon?: string | null, fallback: SpaceIconKey = 'layers'): SpaceIconKey {
  if (icon && ICON_SET.has(icon)) {
    return icon as SpaceIconKey;
  }
  return fallback;
}

export function reorderIdList(
  ids: string[],
  draggedId: string,
  targetId: string,
  position: 'before' | 'after'
): string[] {
  const withoutDragged = ids.filter((id) => id !== draggedId);
  const targetIdx = withoutDragged.indexOf(targetId);
  if (targetIdx === -1) return ids;
  const insertIdx = position === 'after' ? targetIdx + 1 : targetIdx;
  withoutDragged.splice(insertIdx, 0, draggedId);
  return withoutDragged;
}
