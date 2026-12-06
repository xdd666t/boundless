export const ONLINE_IMAGE_DND_MIME = 'application/x-upm-online-image';

export interface OnlineImageDragPayload {
  id: string;
  title: string;
  assetToken: string;
  origUrl: string;
  thumbUrl: string;
  provider: string;
  format: string;
  width: number;
  height: number;
}

export function serializeOnlineImageDragPayload(payload: OnlineImageDragPayload): string {
  return JSON.stringify(payload);
}

export function parseOnlineImageDragPayload(raw: string | null | undefined): OnlineImageDragPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<OnlineImageDragPayload>;
    if (typeof parsed.assetToken !== 'string' || !parsed.assetToken.trim()) return null;
    if (typeof parsed.id !== 'string' || !parsed.id.trim()) return null;
    return {
      id: parsed.id,
      title: typeof parsed.title === 'string' ? parsed.title : '',
      assetToken: parsed.assetToken,
      origUrl: typeof parsed.origUrl === 'string' ? parsed.origUrl : '',
      thumbUrl: typeof parsed.thumbUrl === 'string' ? parsed.thumbUrl : '',
      provider: typeof parsed.provider === 'string' ? parsed.provider : '',
      format: typeof parsed.format === 'string' ? parsed.format : 'png',
      width: Number(parsed.width) || 0,
      height: Number(parsed.height) || 0,
    };
  } catch {
    return null;
  }
}
