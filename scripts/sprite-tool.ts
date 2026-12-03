/**
 * Sprite tool: `npm run sprites -- <command>`
 *
 *   grid <sheet.png> [--cell 64]
 *       List every non-empty grid cell of a sheet with its opaque bounds, so new
 *       art can be named in an atlas quickly.
 *   anchors <sheet.png> <col> <row> [--cell 64]
 *       Suggest the pivot (between the hooves) and the anchors (leg line,
 *       hooves, head, horn) of a pony drawn in a grid cell.
 *   preview [character ids...] [--out file.png] [--scale 2] [--palette id]
 *       Render every pose a character uses (cells + derived poses) into a
 *       labelled contact sheet with pivots and the ground line marked.
 *       Default: every sheet character, written to sprite-preview.png.
 */
import { readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { ContentRegistry, loadCoreContent } from '../src/engine/data/registry';
import { GLYPHS } from '../src/engine/render/font';
import { SheetSprites } from '../src/engine/render/sheetSprites';
import { colorMap, cutCell, opaqueBounds, recolor, type Pix, type SheetPixels } from '../src/engine/render/spriteForge';
import { decodePng, encodePng } from './lib/png';

const ROOT = resolve(__dirname, '..');
const PUBLIC = join(ROOT, 'public');

function loadSheet(path: string): SheetPixels {
  const img = decodePng(readFileSync(path));
  return { w: img.width, h: img.height, data: new Uint32Array(img.data.buffer, img.data.byteOffset, img.width * img.height) };
}

function flag(args: string[], name: string, def: string): string {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return def;
  const v = args[i + 1] ?? def;
  args.splice(i, 2);
  return v;
}

function grid(args: string[]): void {
  const cell = Number(flag(args, 'cell', '64'));
  const sheet = loadSheet(args[0]!);
  for (let row = 0; row * cell < sheet.h; row++) {
    for (let col = 0; col * cell < sheet.w; col++) {
      const p = cutCell(sheet, { rect: [col * cell, row * cell, cell, cell] });
      const b = opaqueBounds(p);
      if (b) console.log(`col ${col} row ${row}: rect [${col * cell}, ${row * cell}, ${cell}, ${cell}]  opaque [${b[0]}, ${b[1]}]-[${b[2]}, ${b[3]}]`);
    }
  }
}

function anchors(args: string[]): void {
  const cell = Number(flag(args, 'cell', '64'));
  const sheet = loadSheet(args[0]!);
  const col = Number(args[1]);
  const row = Number(args[2]);
  const p = cutCell(sheet, { rect: [col * cell, row * cell, cell, cell], pivot: [0, 0] });
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < p.w && y < p.h && p.data[y * p.w + x] !== 0;
  const b = opaqueBounds(p);
  if (!b) return console.log('empty cell');
  const bottom = b[3];
  const runs: Array<[number, number]> = [];
  for (let x = 0; x < p.w; x++) {
    if (!at(x, bottom)) continue;
    const last = runs[runs.length - 1];
    if (last && last[1] === x - 1) last[1] = x;
    else runs.push([x, x]);
  }
  // Hooves are the wide runs on the ground row (a lone tail tip is ignored).
  const hooves = runs.filter((r) => r[1] - r[0] >= 2);
  const lo = hooves[0] ?? runs[0]!;
  const hi = hooves[hooves.length - 1] ?? runs[runs.length - 1]!;
  const px = Math.round((lo[0] + hi[1]) / 2);
  let belly = bottom;
  for (let y = bottom; y > 0; y--) {
    let solid = true;
    for (let x = lo[1]; x <= hi[0]; x++) if (!at(x, y)) solid = false;
    if (solid) {
      belly = y;
      break;
    }
  }
  const black = (x: number, y: number) => at(x, y) && (p.data[y * p.w + x]! & 0xffffff) === 0;
  let ex = 0;
  let ey = 0;
  let n = 0;
  for (let y = 0; y < bottom - 20; y++) for (let x = 0; x < p.w; x++) if (black(x, y)) (ex += x), (ey += y), n++;
  ex = n ? ex / n : px + 12;
  ey = n ? ey / n : bottom - 36;
  let top = 0;
  for (let y = 0; y < p.h && !top; y++) for (let x = Math.floor(ex) - 3; x < p.w; x++) if (at(x, y)) top = y;
  console.log(JSON.stringify({
    pivot: [px, bottom],
    anchors: {
      legLine: belly + 1 - bottom,
      rear: Math.round((lo[0] + lo[1]) / 2) - px,
      front: Math.round((hi[0] + hi[1]) / 2) - px,
      head: [Math.round(ex) - px - 2, Math.round(ey) - bottom],
      horn: [Math.round(ex) - px + 4, top - bottom],
    },
  }));
}

/** Draw text with the game's 5x7 font into an RGBA buffer. */
function text(img: { w: number; data: Uint32Array }, s: string, x: number, y: number, color: number): void {
  let cx = x;
  for (const ch of s.toUpperCase()) {
    const glyph = GLYPHS[ch];
    if (glyph) {
      glyph.split('|').forEach((rowStr, gy) => {
        for (let gx = 0; gx < rowStr.length; gx++) if (rowStr[gx] === '#') img.data[(y + gy) * img.w + cx + gx] = color;
      });
    }
    cx += 6;
  }
}

async function preview(args: string[]): Promise<void> {
  const out = flag(args, 'out', 'sprite-preview.png');
  const scale = Math.max(1, Number(flag(args, 'scale', '2')));
  const paletteId = flag(args, 'palette', '');
  const registry = new ContentRegistry();
  await loadCoreContent(registry, async (u) => JSON.parse(readFileSync(join(PUBLIC, u), 'utf8')), 'assets/');
  for (const i of registry.issues) console.warn(`${i.severity}: ${i.source}: ${i.message}`);
  const sheets = new Map<string, SheetPixels>();
  for (const a of registry.atlases.values()) sheets.set(a.id, loadSheet(join(PUBLIC, a.imageUrl)));
  const sprites = new SheetSprites((id) => {
    const json = registry.atlases.get(id);
    return json ? { json, pixels: sheets.get(id) ?? null } : undefined;
  });
  const chars = [...registry.characters.values()].filter((c) => c.sprite.type === 'sheet' && (!args.length || args.includes(c.id)));
  const CW = 80;
  const CH = 88;
  const rows: Array<{ id: string; tiles: Array<{ name: string; pix: Pix | null }> }> = [];
  for (const c of chars) {
    const names = new Set<string>();
    for (const a of c.anims) for (const f of a.frames) names.add(f.sprite);
    const pal = c.palettes.find((p) => p.id === paletteId) ?? c.palettes[0]!;
    const map = colorMap(pal.map);
    rows.push({ id: `${c.id} (${pal.id})`, tiles: [...names].map((name) => ({ name, pix: (() => { const p = sprites.pix(c, name); return p ? recolor(p, map) : null; })() })) });
  }
  const perRow = 12;
  const lines = rows.reduce((n, r) => n + 1 + Math.ceil(r.tiles.length / perRow), 0);
  const W = perRow * CW;
  const H = lines * CH;
  const img = { w: W, h: H, data: new Uint32Array(W * H) };
  img.data.fill(0xff3a2e3a);
  let line = 0;
  for (const r of rows) {
    text(img, r.id, 4, line * CH + CH - 12, 0xff66e0ff);
    line++;
    r.tiles.forEach((t, i) => {
      const ox = (i % perRow) * CW;
      const oy = (line + Math.floor(i / perRow)) * CH;
      for (let y = oy; y < oy + CH; y++) for (let x = ox; x < ox + CW; x++) img.data[y * W + x] = ((x >> 3) + (y >> 3)) % 2 ? 0xff5a4a5a : 0xff4e404e;
      const gx = ox + 40;
      const gy = oy + 70;
      for (let x = ox + 2; x < ox + CW - 2; x++) img.data[gy * W + x] = 0xff8080a0;
      if (t.pix) {
        for (let y = 0; y < t.pix.h; y++) {
          for (let x = 0; x < t.pix.w; x++) {
            const c = t.pix.data[y * t.pix.w + x]!;
            const X = gx + x - t.pix.px;
            const Y = gy + y - t.pix.py;
            if (c && X >= ox && X < ox + CW && Y >= oy && Y < oy + CH) img.data[Y * W + X] = c;
          }
        }
        img.data[gy * W + gx] = 0xff0000ff;
      } else text(img, 'MISSING', ox + 18, oy + 30, 0xff4040ff);
      text(img, t.name.slice(0, 12), ox + 3, oy + 76, 0xffffffff);
    });
    line += Math.ceil(r.tiles.length / perRow);
  }
  const big = { width: W * scale, height: H * scale, data: new Uint8Array(W * H * scale * scale * 4) };
  const view = new Uint32Array(big.data.buffer);
  for (let y = 0; y < H * scale; y++) for (let x = 0; x < W * scale; x++) view[y * W * scale + x] = img.data[Math.floor(y / scale) * W + Math.floor(x / scale)]!;
  writeFileSync(out, encodePng(big));
  console.log(`wrote ${out} (${chars.length} characters)`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'grid') grid(rest);
else if (cmd === 'anchors') anchors(rest);
else if (cmd === 'preview') void preview(rest);
else {
  console.log('usage: npm run sprites -- grid <sheet.png> | anchors <sheet.png> <col> <row> | preview [ids] [--out f.png]');
  void dirname;
}
