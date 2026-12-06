export function formatRejectedFilesNotice(
  acceptedLabel: string,
  rejectedNames: readonly string[]
): string {
  if (rejectedNames.length === 0) return '';
  if (rejectedNames.length === 1) {
    return `仅支持 ${acceptedLabel}，已忽略不支持的文件「${rejectedNames[0]}」`;
  }
  return `仅支持 ${acceptedLabel}，已忽略「${rejectedNames[0]}」等 ${rejectedNames.length} 个不支持的文件`;
}
