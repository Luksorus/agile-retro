import { inflateSync } from 'node:zlib';

const prefix = 'data:image/png;base64,';
const maxBytes = 128 * 1024;
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const crcTable = Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function crc32(bytes: Buffer) {
  let value = 0xffffffff;
  for (const byte of bytes) value = crcTable[(value ^ byte) & 255]! ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}
/** Avatars are small, non-interlaced raster PNGs produced by the browser canvas. */
export function validAvatar(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > Math.ceil(maxBytes / 3) * 4 + prefix.length || !value.startsWith(prefix)) return false;
  const encoded = value.slice(prefix.length);
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) return false;
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length < 57 || bytes.length > maxBytes || !bytes.subarray(0, 8).equals(signature)) return false;
  let offset = 8; let width = 0; let height = 0; let channels = 0; let ended = false;
  const data: Buffer[] = [];
  try {
    while (offset + 12 <= bytes.length) {
      const length = bytes.readUInt32BE(offset); const end = offset + 12 + length;
      if (end > bytes.length) return false;
      const type = bytes.toString('ascii', offset + 4, offset + 8);
      if (crc32(bytes.subarray(offset + 4, offset + 8 + length)) !== bytes.readUInt32BE(offset + 8 + length)) return false;
      if (!width && type !== 'IHDR') return false;
      if (type === 'IHDR') {
        if (width || length !== 13) return false;
        width = bytes.readUInt32BE(offset + 8); height = bytes.readUInt32BE(offset + 12);
        const depth = bytes[offset + 16]; const color = bytes[offset + 17];
        if (!width || !height || width > 256 || height > 256 || depth !== 8 || (color !== 2 && color !== 6)
          || bytes[offset + 18] || bytes[offset + 19] || bytes[offset + 20]) return false;
        channels = color === 6 ? 4 : 3;
      } else if (type === 'IDAT') data.push(bytes.subarray(offset + 8, offset + 8 + length));
      else if (type === 'IEND') { if (length || end !== bytes.length) return false; ended = true; break; }
      offset = end;
    }
    if (!ended || !data.length) return false;
    const rowSize = width * channels + 1;
    const raw = inflateSync(Buffer.concat(data), { maxOutputLength: rowSize * height });
    if (raw.length !== rowSize * height) return false;
    for (let row = 0; row < height; row++) if (raw[row * rowSize]! > 4) return false;
    return true;
  } catch { return false; }
}
