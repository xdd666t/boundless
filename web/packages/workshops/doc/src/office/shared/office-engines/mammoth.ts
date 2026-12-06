import { wordPptWorkerClient } from './workers/wordPptClient';

export async function convertDocxToHtml(bytes: Uint8Array, signal?: AbortSignal): Promise<string> {
  const res = await wordPptWorkerClient.call(
    'convertDocxWithMammoth',
    { bytes, needHtml: true, needText: false },
    { signal }
  );
  return res.html;
}

export async function extractDocxRawText(bytes: Uint8Array, signal?: AbortSignal): Promise<string> {
  const res = await wordPptWorkerClient.call(
    'convertDocxWithMammoth',
    { bytes, needHtml: false, needText: true },
    { signal }
  );
  return res.text;
}

export async function convertDocxToHtmlAndText(
  bytes: Uint8Array,
  signal?: AbortSignal
): Promise<{ html: string; text: string }> {
  return wordPptWorkerClient.call(
    'convertDocxWithMammoth',
    { bytes, needHtml: true, needText: true },
    { signal }
  );
}
