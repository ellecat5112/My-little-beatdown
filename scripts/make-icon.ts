/**
 * Draws the app icon (build-resources/icon.png, 512x512) as 32x32 pixel art
 * scaled 16x: a rainbow heart with a sparkle on a dark tile.
 * electron-builder turns it into the Windows .ico, macOS .icns and Linux icons.
 *
 * Also writes the 64x64 web favicon (public/favicon.png).
 *
 *   npx vite-node scripts/make-icon.ts
 */
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { encodePng } from './lib/png';

const N = 32;
const SCALE = 16;
const px = new Uint32Array(N * N);
const rgba = (hex: string) => {
  const v = parseInt(hex.slice(1), 16);
  return (((255 << 24) | ((v & 0xff) << 16) | (v & 0xff00) | ((v >> 16) & 0xff)) >>> 0);
};
const set = (x: number, y: number, hex: string) => {
  if (x >= 0 && y >= 0 && x < N && y < N) px[y * N + x] = rgba(hex);
};

// Rounded dark tile with a lighter rim.
for (let y = 0; y < N; y++)
  for (let x = 0; x < N; x++) {
    const cx = Math.min(x, N - 1 - x);
    const cy = Math.min(y, N - 1 - y);
    if (cx + cy < 3 && !(cx >= 2 && cy >= 1) && !(cy >= 2 && cx >= 1)) continue;
    const rim = cx === 0 || cy === 0 || (cx + cy === 3 && (cx < 3 && cy < 3));
    set(x, y, rim ? '#8a5ad0' : y < 16 ? '#3a1a5a' : '#2a1040');
  }

// Heart: (x^2 + y^2 - 1)^3 - x^2 y^3 <= 0, in rainbow bands.
const BANDS = ['#ff5a5a', '#ff9a3a', '#ffe14a', '#6ad05a', '#4aa8ff', '#a070ff'];
const inHeart = (x: number, y: number) => {
  const u = (x - 15.5) / 11;
  const v = -(y - 15) / 11;
  return (u * u + v * v - 1) ** 3 - u * u * v ** 3 <= 0;
};
for (let y = 0; y < N; y++)
  for (let x = 0; x < N; x++) {
    if (!inHeart(x, y)) continue;
    const edge = !inHeart(x - 1, y) || !inHeart(x + 1, y) || !inHeart(x, y - 1) || !inHeart(x, y + 1);
    set(x, y, edge ? '#1a0a2a' : BANDS[Math.max(0, Math.min(BANDS.length - 1, Math.floor(((y - 6) / 20) * BANDS.length)))]!);
  }
// Shine and a four-point sparkle.
for (const [x, y] of [[9, 9], [10, 8], [9, 10], [11, 8]] as const) set(x, y, '#ffffff');
for (const [x, y, c] of [[24, 4, '#ffffff'], [24, 3, '#ffe066'], [24, 5, '#ffe066'], [23, 4, '#ffe066'], [25, 4, '#ffe066'], [24, 6, '#ffe066']] as const) set(x, y, c);

function scaled(scale: number): Buffer {
  const W = N * scale;
  const data = new Uint8Array(W * W * 4);
  const out = new Uint32Array(data.buffer);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) out[y * W + x] = px[Math.floor(y / scale) * N + Math.floor(x / scale)]!;
  return encodePng({ width: W, height: W, data });
}
const root = join(__dirname, '..');
mkdirSync(join(root, 'build-resources'), { recursive: true });
writeFileSync(join(root, 'build-resources', 'icon.png'), scaled(SCALE));
writeFileSync(join(root, 'public', 'favicon.png'), scaled(2));
console.log('wrote build-resources/icon.png and public/favicon.png');
