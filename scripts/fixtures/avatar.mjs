import { deflateSync } from 'node:zlib';

function checksum(buffer) {
  let result = 0xffffffff;
  for (const byte of buffer) {
    result ^= byte;
    for (let bit = 0; bit < 8; bit++) result = result & 1 ? (result >>> 1) ^ 0xedb88320 : result >>> 1;
  }
  return (result ^ 0xffffffff) >>> 0;
}
function chunk(type, payload) {
  const data = Buffer.concat([Buffer.from(type), payload]);
  const length = Buffer.alloc(4); length.writeUInt32BE(payload.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(checksum(data));
  return Buffer.concat([length, data, crc]);
}
export function pngAvatar({ width = 160, height = 160, raw } = {}) {
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  const pixels = raw ?? Buffer.alloc((width * 4 + 1) * height);
  if (!raw) for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const offset = row * (width * 4 + 1) + 1 + col * 4;
    pixels.set([121, 102, 206, 255], offset);
  }
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}
