import { loadWordPptWorkerClient } from '../../../shared/office-engines';
import type { WordStylePreset } from '../types';

export async function buildDocxFromMarkdown(
  markdown: string,
  preset: WordStylePreset,
  title = 'OfficeMaster文档'
): Promise<Uint8Array> {
  const { wordPptWorkerClient } = await loadWordPptWorkerClient();
  return wordPptWorkerClient.call('buildDocxFromMarkdown', { markdown, preset, title });
}
