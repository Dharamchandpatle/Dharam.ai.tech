import type { MEDIA_TYPES } from '@jobsetu/shared';

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const JPEG_FRAMES = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

export function detectedImage(data: Buffer): { type: (typeof MEDIA_TYPES)[number]; width: number; height: number } | null {
  if (data.length >= 33 && data.subarray(0, 8).equals(pngSignature) &&
      data.readUInt32BE(8) === 13 && data.toString('ascii', 12, 16) === 'IHDR' &&
      data.toString('ascii', data.length - 8, data.length - 4) === 'IEND') return { type: 'image/png', width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (data.length >= 5 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff &&
      data.readUInt16BE(data.length - 2) === 0xffd9) {
    for (let cursor = 2; cursor + 4 < data.length && data[cursor] === 0xff;) {
      while (data[cursor] === 0xff) cursor++;
      const marker = data[cursor++]!;
      if (marker === 0xda || marker === 0xd9 || cursor + 2 > data.length) break;
      const size = data.readUInt16BE(cursor);
      if (size < 2 || cursor + size > data.length) break;
      if (size >= 8 && JPEG_FRAMES.has(marker)) return { type: 'image/jpeg', width: data.readUInt16BE(cursor + 5), height: data.readUInt16BE(cursor + 3) };
      cursor += size;
    }
  }
  if (data.length >= 20 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' &&
      data.readUInt32LE(4) === data.length - 8) {
    const type = 'image/webp';
    const chunk = data.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && data.length >= 30) return { type, width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
    if (chunk === 'VP8L' && data.length >= 25 && data[20] === 0x2f) {
      const packed = data.readUInt32LE(21);
      return { type, width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8 ' && data.length >= 30 && data.toString('hex', 23, 26) === '9d012a') {
      return { type, width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
    }
  }
  return null;
}
