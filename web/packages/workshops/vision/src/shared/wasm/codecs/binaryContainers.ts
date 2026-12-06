export interface IcoFrameInput {
  width: number;
  height: number;
  pngBytes: Uint8Array;
}

/**
 * Encodes RGBA pixel data into a standard Windows 32-bit BGRA BMP container.
 */
export function encodeBmpRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const pixelBytes = width * height * 4;
  const fileSize = 54 + pixelBytes;
  const out = new Uint8Array(fileSize);
  const view = new DataView(out.buffer);

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, -height, true); // top-down DIB
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true);
  view.setUint32(34, pixelBytes, true);

  let dst = 54;
  for (let i = 0; i < pixelBytes; i += 4) {
    out[dst] = rgba[i + 2]; // B
    out[dst + 1] = rgba[i + 1]; // G
    out[dst + 2] = rgba[i]; // R
    out[dst + 3] = rgba[i + 3]; // A
    dst += 4;
  }
  return out;
}

/**
 * Packs multiple PNG frames (16–256px) into a standards-compliant multi-resolution .ico binary.
 */
export function buildMultiFrameIco(frames: readonly IcoFrameInput[]): Uint8Array {
  if (frames.length === 0) {
    throw new Error('At least one PNG frame is required to build an ICO file');
  }
  const count = frames.length;
  const headerSize = 6 + count * 16;
  const payloadSize = frames.reduce((sum, f) => sum + f.pngBytes.byteLength, 0);
  const out = new Uint8Array(headerSize + payloadSize);
  const view = new DataView(out.buffer);

  // ICONDIR (6 bytes)
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type = 1 (ICO)
  view.setUint16(4, count, true);

  let dataOffset = headerSize;
  for (let i = 0; i < count; i += 1) {
    const frame = frames[i];
    const entryOffset = 6 + i * 16;
    out[entryOffset] = frame.width >= 256 ? 0 : frame.width & 0xff;
    out[entryOffset + 1] = frame.height >= 256 ? 0 : frame.height & 0xff;
    out[entryOffset + 2] = 0; // color palette count
    out[entryOffset + 3] = 0; // reserved
    view.setUint16(entryOffset + 4, 1, true); // color planes
    view.setUint16(entryOffset + 6, 32, true); // bits per pixel
    view.setUint32(entryOffset + 8, frame.pngBytes.byteLength, true);
    view.setUint32(entryOffset + 12, dataOffset, true);
    out.set(frame.pngBytes, dataOffset);
    dataOffset += frame.pngBytes.byteLength;
  }

  return out;
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  if (bytes.byteLength < offset + length) return '';
  let str = '';
  for (let i = 0; i < length; i += 1) str += String.fromCharCode(bytes[offset + i]);
  return str;
}

function isSvgPayload(bytes: Uint8Array): boolean {
  const sample = new TextDecoder('utf-8', { fatal: false }).decode(
    bytes.subarray(0, Math.min(bytes.byteLength, 2048))
  );
  return /<svg[\s>]/i.test(sample);
}

/**
 * Validates file header magic bytes against supported image formats to reject fake/corrupt files.
 */
export function detectMagicImageFormat(bytes: Uint8Array): string | null {
  if (!bytes || bytes.byteLength < 4) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') return 'webp';
  if (asciiAt(bytes, 0, 4) === 'GIF8') return 'gif';
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'bmp';
  if (bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) return 'ico';
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
  ) {
    return 'tiff';
  }
  if (asciiAt(bytes, 0, 4) === 'qoif') return 'qoi';
  if (
    (bytes[0] === 0xff && bytes[1] === 0x0a) ||
    (bytes.byteLength >= 12 && asciiAt(bytes, 4, 8) === 'JXL \r\n\x87\n')
  ) {
    return 'jxl';
  }
  if (bytes.byteLength >= 12 && asciiAt(bytes, 4, 4) === 'ftyp') {
    const brand = asciiAt(bytes, 8, 4).toLowerCase();
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  if (isSvgPayload(bytes)) return 'svg';
  return null;
}
