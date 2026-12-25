// Draws the app icon (a cream envelope with a coral flap) as PNG files. Run only to change the icon.
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const BG = [18, 20, 28], PAPER = [243, 230, 205], FOLD = [222, 203, 168], FLAP = [255, 122, 107];

function colorAt(x, y) { // x and y run from 0 to 1
  const [l, r, t, b, rad] = [0.2, 0.8, 0.3, 0.72, 0.045];
  const dx = Math.max(l + rad - x, x - (r - rad), 0);
  const dy = Math.max(t + rad - y, y - (b - rad), 0);
  if (Math.hypot(dx, dy) > rad) return BG;
  const side = Math.abs(x - 0.5) / 0.3; // 0 in the middle, 1 at the edge
  if (y < t + 0.25 * (1 - side)) return FLAP;
  if (y > b - 0.2 * (1 - side)) return FOLD;
  return PAPER;
}

function png(size) {
  const n = 4; // samples per side, for smooth edges
  const rows = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0];
    for (let i = 0; i < n * n; i++) {
      const c = colorAt((x + ((i % n) + 0.5) / n) / size, (y + (Math.floor(i / n) + 0.5) / n) / size);
      c.forEach((v, k) => { sum[k] += v; });
    }
    sum.forEach((v, k) => { rows[y * (size * 3 + 1) + 1 + x * 3 + k] = Math.round(v / (n * n)); });
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size);
  head.writeUInt32BE(size, 4);
  head.set([8, 2], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

for (const [name, size] of [['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512]]) {
  writeFileSync(new URL(`../icons/${name}.png`, import.meta.url), png(size));
}
