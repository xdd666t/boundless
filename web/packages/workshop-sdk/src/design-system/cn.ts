import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * 全仓唯一 Tailwind 类名合并工具（clsx + tailwind-merge v2，对齐 Tailwind CSS v3.4）。
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
