export type SupportedDocxImageType = 'png' | 'jpg' | 'gif';

export interface DecodedDataUrlImage {
  bytes: Uint8Array;
  type: SupportedDocxImageType;
  width: number;
  height: number;
}

const MAX_WORD_IMAGE_WIDTH_PX = 520;

function decodeBase64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  return width > 0 && height > 0 ? { width, height } : null;
}

function readGifDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 10) return null;
  if (bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  return width > 0 && height > 0 ? { width, height } : null;
}

function readJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset += 1; continue; }
    const marker = bytes[offset + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
      const height = view.getUint16(offset + 5, false);
      const width = view.getUint16(offset + 7, false);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    const segLen = view.getUint16(offset + 2, false);
    if (segLen < 2) break;
    offset += 2 + segLen;
  }
  return null;
}

export function decodeMarkdownDataUrlImage(dataUrl: string): DecodedDataUrlImage | null {
  const match = dataUrl.trim().match(/^data:image\/(png|jpeg|jpg|gif);base64,([\s\S]+)$/i);
  if (!match) return null;
  const rawFormat = match[1].toLowerCase();
  const type: SupportedDocxImageType = rawFormat === 'jpeg' || rawFormat === 'jpg' ? 'jpg' : (rawFormat as SupportedDocxImageType);
  try {
    const bytes = decodeBase64ToBytes(match[2]);
    const dims =
      type === 'png'
        ? readPngDimensions(bytes)
        : type === 'gif'
          ? readGifDimensions(bytes)
          : readJpegDimensions(bytes);
    const rawW = dims?.width ?? 320;
    const rawH = dims?.height ?? 200;
    const scale = rawW > MAX_WORD_IMAGE_WIDTH_PX ? MAX_WORD_IMAGE_WIDTH_PX / rawW : 1;
    return {
      bytes,
      type,
      width: Math.max(16, Math.round(rawW * scale)),
      height: Math.max(16, Math.round(rawH * scale)),
    };
  } catch {
    return null;
  }
}
