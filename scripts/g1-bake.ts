/**
 * G1 Pack sprite baker: `npx vite-node scripts/g1-bake.ts`
 *
 * Builds the add-on's own sprite sheet (public/addons-sample/g1-pack/sprites)
 * from the core sheet, for every pony in scripts/g1/roster.json:
 *  - their base pony's stand / walk (/ fly) frames, horn removed for earth
 *    ponies built on a unicorn body, the old cutie mark painted over,
 *  - recoloured coat, mane and eyes (shades follow the base pony's own
 *    lightness steps, so outlines and shading survive),
 *  - their G1 cutie mark stamped on the flank,
 *  - every limb-posed fighting frame (the same pose rig as the core ponies),
 *  - an emblem (`<prefix>mark`) and a projectile icon (`<prefix>proj`, the
 *    cutie mark drawn large with an outline).
 * Cells are named `g1_<id>.<frame>`; characters use `"prefix": "g1_<id>."`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { blankPix, cutCell, hexToRgba32, trim, type Pix, type SheetPixels } from '../src/engine/render/spriteForge';
import type { AtlasJson, CharacterJson, SheetSpriteJson } from '../src/engine/data/schema';
import { decodePng, encodePng } from './lib/png';
import { buildRig, renderPose } from './lib/poseRig';
import { POSES } from './lib/poses';
import { clearMark, matchOffset, stampOnto, variantEmblem, type Stamp } from './lib/variantArt';

const ROOT = resolve(__dirname, '..');
const PUBLIC = join(ROOT, 'public');
const OUT_DIR = join(PUBLIC, 'addons-sample/g1-pack/sprites');

interface Pony {
  id: string;
  kind: 'earth' | 'pegasus' | 'unicorn';
  base: string;
  coat: string;
  mane: string;
  eye: string;
  symbol: { legend: Record<string, string>; rows: string[] };
}

/** What each base body is made of (stand-frame coordinates). */
interface Base {
  coat: string[];
  mane: string[];
  eye: string[];
  /** Fixed lightness offsets for mane colours (rainbow manes); otherwise relative to mane[0]. */
  maneL?: Record<string, number>;
  mark: [number, number, number, number];
  horn?: { rect: [number, number, number, number]; colors: string[] };
  frames: string[];
  anchors: { legLine: number; front: number; rear: number; head: [number, number]; horn: [number, number] };
}

const BASES: Record<string, Base> = {
  twilight: {
    coat: ['#c0a6c6', '#b89bbd', '#5f4266'], mane: ['#8a43a9', '#312b4f', '#433a6b', '#ac3cbd'], eye: ['#770077'],
    mark: [19, 28, 26, 35], horn: { rect: [44, 2, 51, 7], colors: ['#5f4266', '#b89bbd', '#c0a6c6'] },
    frames: ['stand', 'walk1', 'walk2'], anchors: { legLine: -12, front: 6, rear: -6, head: [12, -36], horn: [20, -49] },
  },
  rarity: {
    coat: ['#ffffff', '#e7e7e7', '#c0c0c0'], mane: ['#42268a', '#1f043c', '#362073', '#593186', '#6d3ca3'], eye: ['#409fff'],
    mark: [23, 29, 32, 37], horn: { rect: [46, 0, 55, 8], colors: ['#ffffff', '#e7e7e7', '#c0c0c0'] },
    frames: ['stand', 'walk1', 'walk2'], anchors: { legLine: -12, front: 6, rear: -6, head: [12, -37], horn: [18, -52] },
  },
  moonoc: {
    coat: ['#ffffff', '#f3f3f3', '#c0c0c0'], mane: ['#4174fa', '#042886', '#031c5a'], eye: ['#7398fb'],
    mark: [22, 28, 30, 35], horn: { rect: [47, 2, 54, 8], colors: ['#ffffff', '#c0c0c0'] },
    frames: ['stand', 'walk1', 'walk2'], anchors: { legLine: -12, front: 6, rear: -6, head: [10, -32], horn: [13, -51] },
  },
  pinkie: {
    coat: ['#ffb7db', '#ec88bf'], mane: ['#f271ab', '#e91675', '#ee4893'], eye: ['#55aaff'],
    mark: [23, 28, 31, 35], frames: ['stand', 'walk1', 'walk2'], anchors: { legLine: -12, front: 6, rear: -6, head: [12, -36], horn: [16, -46] },
  },
  dash: {
    coat: ['#62cef2', '#0f9ac8'], mane: ['#c5184d', '#fcfa94', '#ff8000', '#008000', '#0b6c8c', '#400040'], eye: [],
    maneL: { '#fcfa94': 0.2, '#ff8000': 0.1, '#c5184d': 0, '#008000': -0.06, '#0b6c8c': -0.14, '#400040': -0.28 },
    mark: [24, 28, 31, 36], frames: ['stand', 'walk1', 'walk2', 'fly0', 'fly1', 'fly2', 'fly3', 'fly4'],
    anchors: { legLine: -12, front: 6, rear: -6, head: [15, -36], horn: [18, -46] },
  },
  fluttershy: {
    coat: ['#fcfa94', '#f0e615'], mane: ['#faabf3', '#f228e3'], eye: ['#00b0b0'],
    mark: [22, 28, 31, 35], frames: ['stand', 'walk1', 'walk2', 'fly'], anchors: { legLine: -12, front: 6, rear: -6, head: [11, -36], horn: [16, -44] },
  },
  goldoc: {
    coat: ['#e9d798', '#c9a62c'], mane: ['#cb7d0a', '#945b07', '#e9c27c', '#e4b761', '#aa6909', '#dea53a'], eye: ['#0080ff'],
    mark: [24, 27, 36, 37], frames: ['stand', 'walk1', 'walk2'], anchors: { legLine: -12, front: 6, rear: -6, head: [12, -34], horn: [18, -46] },
  },
};

// ----------------------------------------------------------------- colour

type HSL = [number, number, number];
function hexToHsl(hex: string): HSL {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslToHex([h, s, l]: HSL): string {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return '#' + [f(0), f(8), f(4)].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
}

/** Map a base role's colours onto a target colour, keeping each colour's lightness step from the role's main colour. */
function roleMap(src: string[], target: string, fixed?: Record<string, number>): Array<[string, string]> {
  if (!src.length) return [];
  const [th, ts, tl] = hexToHsl(target);
  const l0 = hexToHsl(src[0]!)[2];
  return src.map((c) => {
    const dl = fixed?.[c] ?? hexToHsl(c)[2] - l0;
    // Very light targets (white coats) lose saturation in their shadows less.
    const l = Math.max(0.06, Math.min(1, tl + dl * (tl > 0.92 ? 0.9 : 1)));
    const s = dl < -0.2 ? Math.min(1, ts + 0.15) : ts;
    return [c, hslToHex([th, s, l])] as [string, string];
  });
}

const opaque = (c: number) => c >>> 24 >= 16;

function recolorPix(p: Pix, pairs: Array<[string, string]>): Pix {
  const m = new Map(pairs.map(([a, b]) => [hexToRgba32(a), hexToRgba32(b)]));
  const out = { ...p, data: p.data.slice() };
  for (let i = 0; i < out.data.length; i++) {
    const c = out.data[i]!;
    if (c && m.has(c)) out.data[i] = m.get(c)!;
  }
  return out;
}

/** Remove a horn: clear its pixels inside the rect, then patch small holes from their neighbours. */
function eraseHorn(p: Pix, horn: NonNullable<Base['horn']>, dx: number, dy: number): void {
  const cols = new Set(horn.colors.map(hexToRgba32));
  const [x0, y0, x1, y1] = horn.rect;
  const erased: number[] = [];
  for (let y = y0 + dy; y <= y1 + dy; y++) {
    for (let x = x0 + dx; x <= x1 + dx; x++) {
      if (x < 0 || y < 0 || x >= p.w || y >= p.h) continue;
      const i = y * p.w + x;
      if (cols.has(p.data[i]!)) {
        p.data[i] = 0;
        erased.push(i);
      }
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    for (const i of erased) {
      if (p.data[i]) continue;
      const x = i % p.w, y = (i / p.w) | 0;
      const n = new Map<number, number>();
      let k = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const X = x + ox, Y = y + oy;
          if (X < 0 || Y < 0 || X >= p.w || Y >= p.h) continue;
          const c = p.data[Y * p.w + X]!;
          if (!opaque(c)) continue;
          k++;
          n.set(c, (n.get(c) ?? 0) + 1);
        }
      }
      if (k >= 5) p.data[i] = [...n].sort((a, b) => b[1] - a[1])[0]![0];
    }
  }
}

function markStamp(pony: Pony, base: Base): Stamp {
  const [x0, y0, x1, y1] = base.mark;
  const w = Math.max(...pony.symbol.rows.map((r) => r.length));
  const h = pony.symbol.rows.length;
  // Centre the mark in the old mark's box.
  return { on: 'body', at: [Math.round((x0 + x1 + 1 - w) / 2), Math.round((y0 + y1 + 1 - h) / 2)], rows: pony.symbol.rows, legend: pony.symbol.legend };
}

function buildFrame(pony: Pony, base: Base, stand: Pix, frame: Pix): Pix {
  const out = { ...frame, data: frame.data.slice() };
  const headRows = stand.py - 26;
  const head = matchOffset(stand, frame, 0, headRows);
  const body = matchOffset(stand, frame, headRows, stand.py - 13, 8, stand.w - 8);
  if (pony.kind === 'earth' && base.horn) eraseHorn(out, base.horn, head[0], head[1]);
  clearMark(out, base.mark, body[0], body[1], 0);
  const pairs = [...roleMap(base.coat, pony.coat), ...roleMap(base.mane, pony.mane, base.maneL), ...roleMap(base.eye, pony.eye)];
  const col = recolorPix(out, pairs);
  const s = markStamp(pony, base);
  stampOnto(col, s, s.at[0] + body[0], s.at[1] + body[1]);
  return col;
}

/** The cutie mark drawn 2x with a dark outline: the pony's projectile. */
function projIcon(pony: Pony): Pix {
  const rows = pony.symbol.rows;
  const w = Math.max(...rows.map((r) => r.length)) * 2 + 4;
  const h = rows.length * 2 + 4;
  const p = blankPix(w, h, w >> 1, h >> 1);
  stampOnto(p, { on: 'body', at: [0, 0], rows, legend: pony.symbol.legend }, 2, 2, 2);
  const ink = hexToRgba32('#2a1a3a');
  const src = p.data.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (src[y * w + x]) continue;
      let near = false;
      for (let oy = -1; oy <= 1 && !near; oy++) for (let ox = -1; ox <= 1 && !near; ox++) {
        const X = x + ox, Y = y + oy;
        if (X >= 0 && Y >= 0 && X < w && Y < h && src[Y * w + X]) near = true;
      }
      if (near) p.data[y * w + x] = ink;
    }
  }
  return p;
}

function loadSheet(path: string): SheetPixels {
  const img = decodePng(readFileSync(path));
  return { w: img.width, h: img.height, data: new Uint32Array(img.data.buffer, img.data.byteOffset, img.width * img.height) };
}

function main(): void {
  const roster = JSON.parse(readFileSync(join(ROOT, 'scripts/g1/roster.json'), 'utf8')) as Pony[];
  const atlasPath = join(PUBLIC, 'assets/sprites/equestria.atlas.json');
  const atlas = JSON.parse(readFileSync(atlasPath, 'utf8')) as AtlasJson;
  const sheet = loadSheet(join(dirname(atlasPath), atlas.image));
  const cell = (name: string): Pix => {
    const c = atlas.cells[name];
    if (!c) throw new Error(`core atlas has no ${name}`);
    return cutCell(sheet, c);
  };
  const template = JSON.parse(readFileSync(join(PUBLIC, 'assets/characters/_templates/base_pony.json'), 'utf8')) as CharacterJson;
  const tDerive = (template.sprite as SheetSpriteJson).derive ?? {};

  const frames: Array<{ name: string; pix: Pix; center?: boolean }> = [];
  for (const pony of roster) {
    const base = BASES[pony.base];
    if (!base) throw new Error(`${pony.id}: unknown base ${pony.base}`);
    const pre = `g1_${pony.id}.`;
    const bStand = cell(`${pony.base}.stand`);
    const stand = buildFrame(pony, base, bStand, bStand);
    for (const f of base.frames) frames.push({ name: pre + f, pix: f === 'stand' ? stand : buildFrame(pony, base, bStand, cell(`${pony.base}.${f}`)) });
    const rig = buildRig(stand, base.anchors);
    for (const [pose, spec] of Object.entries(POSES)) {
      if (!tDerive[pose]) continue;
      frames.push({ name: `${pre}pose.${pose}`, pix: trim(renderPose(rig, spec)) });
    }
    frames.push({ name: pre + 'mark', pix: variantEmblem(cell(`${pony.base}.mark`), { on: 'body', at: [0, 0], ...pony.symbol }), center: true });
    frames.push({ name: pre + 'proj', pix: projIcon(pony), center: true });
  }

  // Shelf-pack.
  const W = 1024;
  let x = 0, y = 0, rowH = 0;
  const placed: Array<{ name: string; pix: Pix; x: number; y: number; center?: boolean }> = [];
  for (const f of frames) {
    if (x + f.pix.w > W) {
      x = 0;
      y += rowH + 1;
      rowH = 0;
    }
    placed.push({ ...f, x, y });
    x += f.pix.w + 1;
    rowH = Math.max(rowH, f.pix.h);
  }
  const H = y + rowH;
  const view = new Uint32Array(W * H);
  const cells: AtlasJson['cells'] = {};
  for (const p of placed) {
    for (let r = 0; r < p.pix.h; r++) view.set(p.pix.data.subarray(r * p.pix.w, (r + 1) * p.pix.w), (p.y + r) * W + p.x);
    cells[p.name] = { rect: [p.x, p.y, p.pix.w, p.pix.h], pivot: p.center ? 'center' : [p.pix.px, p.pix.py] };
  }
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, 'g1_sheet.png'), encodePng({ width: W, height: H, data: new Uint8Array(view.buffer) }));
  const out: AtlasJson = { schema: 'mlb.atlas/1', id: 'g1pack', image: 'g1_sheet.png', size: [W, H], cells } as AtlasJson;
  // One cell per line keeps the file diffable.
  const lines = Object.entries(cells).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  writeFileSync(join(OUT_DIR, 'g1.atlas.json'), `{\n "schema": "mlb.atlas/1",\n "id": "g1pack",\n "image": "g1_sheet.png",\n "size": [${W}, ${H}],\n "cells": {\n${lines.join(',\n')}\n }\n}\n`);
  void out;
  console.log(`g1 sheet ${W}x${H}, ${placed.length} cells for ${roster.length} ponies`);
}

main();
