// Generates ModHeader icons as PNG files without external dependencies.
// Original visual identity: indigo rounded square with header "bars" motif.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, pixels) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // no filter
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const BG = [0x3f, 0x51, 0xc1]; // indigo
const BAR = [0xff, 0xff, 0xff]; // white bars
const ACCENT = [0x7d, 0xe8, 0xb8]; // mint accent

function drawIcon(size) {
  const px = Buffer.alloc(size * size * 4);
  const radius = Math.max(2, Math.round(size * 0.19));
  const put = (x, y, [r, g, b], a = 255) => {
    const i = (y * size + x) * 4;
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
    px[i + 3] = a;
  };
  const insideRounded = (x, y) => {
    const cx = Math.min(Math.max(x, radius), size - 1 - radius);
    const cy = Math.min(Math.max(y, radius), size - 1 - radius);
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= radius * radius;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (insideRounded(x, y)) put(x, y, BG);
      else put(x, y, BG, 0);
    }
  }
  // Header bars: two white "key" bars with shorter "value" accent bar between.
  const barH = Math.max(1, Math.round(size * 0.11));
  const left = Math.round(size * 0.2);
  const bars = [
    { y: Math.round(size * 0.26), w: Math.round(size * 0.6), color: BAR },
    { y: Math.round(size * 0.45), w: Math.round(size * 0.38), color: ACCENT },
    { y: Math.round(size * 0.64), w: Math.round(size * 0.6), color: BAR },
  ];
  for (const bar of bars) {
    for (let y = bar.y; y < Math.min(size, bar.y + barH); y++) {
      for (let x = left; x < Math.min(size, left + bar.w); x++) {
        if (insideRounded(x, y)) put(x, y, bar.color);
      }
    }
  }
  return encodePng(size, px);
}

for (const size of [16, 32, 48, 128]) {
  writeFileSync(path.join(outDir, `icon-${size}.png`), drawIcon(size));
  console.log(`icons/icon-${size}.png`);
}
