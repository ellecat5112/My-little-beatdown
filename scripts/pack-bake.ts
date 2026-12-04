/**
 * Pony pack sprite baker: `npx vite-node scripts/pack-bake.ts <pack>` (g1, g2, g3)
 *
 * Builds an add-on's own sprite sheet (public/addons-sample/<pack>-pack/sprites)
 * from the core sheet, for every pony in scripts/<pack>/roster.json:
 *  - their base pony's stand / walk (/ fly) frames, horn removed for earth
 *    ponies built on a unicorn body, the old cutie mark painted over,
 *  - recoloured coat, mane and eyes (shades follow the base pony's own
 *    lightness steps, so outlines and shading survive),
 *  - their cutie mark stamped on the flank, and an optional hat (crowns,
 *    holiday hats) on the head that every frame and pose carries,
 *  - every limb-posed fighting frame (the same pose rig as the core ponies),
 *  - an emblem (`<prefix>mark`) and a projectile icon (`<prefix>proj`, the
 *    cutie mark drawn large with an outline).
 * Cells are named `<pack>_<id>.<frame>`; characters use `"prefix": "<pack>_<id>."`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { blankPix, cutCell, hexToRgba32, trim, type Pix, type SheetPixels } from '../src/engine/render/spriteForge';
import type { AtlasJson, CharacterJson, SheetSpriteJson } from '../src/engine/data/schema';
import { decodePng, encodePng } from './lib/png';
import { buildRig, renderPose } from './lib/poseRig';
import { POSES } from './lib/poses';
import { HEADROOM, clearMark, matchOffset, stampOnto, variantEmblem, type Stamp } from './lib/variantArt';

const ROOT = resolve(__dirname, '..');
const PUBLIC = join(ROOT, 'public');
const PACK = process.argv[2] ?? 'g1';
const PACKS: Record<string, { width: number }> = { g1: { width: 1024 }, g2: { width: 2048 }, g3: { width: 2048 } };
if (!PACKS[PACK]) throw new Error(`unknown pack ${PACK}; one of ${Object.keys(PACKS).join(', ')}`);
const OUT_DIR = join(PUBLIC, `addons-sample/${PACK}-pack/sprites`);

interface Pony {
  id: string;
  kind: 'earth' | 'pegasus' | 'unicorn';
  base: string;
  coat: string;
  mane: string;
  eye: string;
  symbol: { legend: Record<string, string>; rows: string[] };
  /** A hat from HATS, worn on the head. */
  hat?: string;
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
    coat: ['#c0a6c6', '#b89bbd', '#5f4266', '#9c73a4'], mane: ['#8a43a9', '#312b4f', '#433a6b', '#ac3cbd'], eye: ['#770077'],
    mark: [19, 28, 26, 35], horn: { rect: [44, 2, 51, 7], colors: ['#5f4266', '#b89bbd', '#c0a6c6'] },
    frames: ['stand', 'walk1', 'walk2'], anchors: { legLine: -12, front: 6, rear: -6, head: [12, -36], horn: [20, -49] },
  },
  rarity: {
    coat: ['#ffffff', '#e7e7e7', '#c0c0c0', '#e3e3e3'], mane: ['#42268a', '#1f043c', '#362073', '#593186', '#6d3ca3'], eye: ['#409fff'],
    mark: [23, 29, 32, 37], horn: { rect: [46, 0, 55, 8], colors: ['#ffffff', '#e7e7e7', '#c0c0c0'] },
    frames: ['stand', 'walk1', 'walk2'], anchors: { legLine: -12, front: 6, rear: -6, head: [12, -37], horn: [18, -52] },
  },
  moonoc: {
    coat: ['#ffffff', '#f3f3f3', '#c0c0c0', '#dfdfdf'], mane: ['#4174fa', '#042886', '#031c5a'], eye: ['#7398fb'],
    mark: [22, 28, 30, 35], horn: { rect: [47, 2, 54, 8], colors: ['#ffffff', '#c0c0c0'] },
    frames: ['stand', 'walk1', 'walk2'], anchors: { legLine: -12, front: 6, rear: -6, head: [10, -32], horn: [13, -51] },
  },
  pinkie: {
    coat: ['#ffb7db', '#ec88bf', '#ff9bcd'], mane: ['#f271ab', '#e91675', '#ee4893'], eye: ['#55aaff'],
    mark: [23, 28, 31, 35], frames: ['stand', 'walk1', 'walk2'], anchors: { legLine: -12, front: 6, rear: -6, head: [12, -36], horn: [16, -46] },
  },
  dash: {
    coat: ['#62cef2', '#0f9ac8', '#24baec'], mane: ['#c5184d', '#fcfa94', '#ff8000', '#008000', '#0b6c8c', '#400040'], eye: [],
    maneL: { '#fcfa94': 0.2, '#ff8000': 0.1, '#c5184d': 0, '#008000': -0.06, '#0b6c8c': -0.14, '#400040': -0.28 },
    mark: [24, 28, 31, 36], frames: ['stand', 'walk1', 'walk2', 'fly0', 'fly1', 'fly2', 'fly3', 'fly4'],
    anchors: { legLine: -12, front: 6, rear: -6, head: [15, -36], horn: [18, -46] },
  },
  fluttershy: {
    coat: ['#fcfa94', '#f0e615', '#fbf753'], mane: ['#faabf3', '#f228e3'], eye: ['#00b0b0'],
    mark: [22, 28, 31, 35], frames: ['stand', 'walk1', 'walk2', 'fly'], anchors: { legLine: -12, front: 6, rear: -6, head: [11, -36], horn: [16, -44] },
  },
  goldoc: {
    coat: ['#e9d798', '#c9a62c', '#e2cb78'], mane: ['#cb7d0a', '#945b07', '#e9c27c', '#e4b761', '#aa6909', '#dea53a'], eye: ['#0080ff'],
    mark: [24, 27, 36, 37], frames: ['stand', 'walk1', 'walk2'], anchors: { legLine: -12, front: 6, rear: -6, head: [12, -34], horn: [18, -46] },
  },
};

// ------------------------------------------------------------------- hats

/** Pixel-art hats. `foot` is the hat's bottom-centre pixel: it sits on the top of the head. */
const HATS: Record<string, { rows: string[]; legend: Record<string, string>; foot: [number, number] }> = {
  crown: {
    legend: { y: '#ffd030', Y: '#fff090', o: '#d09010', r: '#e02050', b: '#40a0ff' },
    rows: ['y...y...y', 'yY.yYy.Yy', 'yYyyYyyYy', 'yyyryryyy', 'ooobobooo'],
    foot: [4, 4],
  },
  tiara: {
    legend: { s: '#c8d0f0', S: '#ffffff', p: '#ff60c0', b: '#60c0ff' },
    rows: ['....S....', '...sps...', '.S.sSs.S.', 'sbsssssbs'],
    foot: [4, 3],
  },
  party: {
    legend: { y: '#ffe040', p: '#ff50b0', b: '#40c0ff', w: '#ffffff' },
    rows: ['...ww...', '...yy...', '..pyyp..', '..ybby..', '.pyyyyp.', '.ybbbby.', 'pyyyyyyp'],
    foot: [4, 6],
  },
  santa: {
    legend: { r: '#d02030', R: '#ff4050', w: '#ffffff', g: '#d8d8e8' },
    rows: ['.........ww', '......rrrww', '....rRRRr..', '...rRRRRr..', '..rRRRRRRr.', 'wwwwwwwwwww', 'gwwwwwwwwwg'],
    foot: [5, 6],
  },
  witch: {
    legend: { p: '#4a2070', P: '#7a4aa8', o: '#ff9020' },
    rows: ['.......pp.', '......pPp.', '.....pPPp.', '....pPPp..', '...pPPPp..', '...poooop.', 'pppppppppp'],
    foot: [5, 6],
  },
  sunhat: {
    legend: { y: '#ffe08a', Y: '#fff2c0', r: '#ff5070', g: '#40a040' },
    rows: ['...yyyyyy...', '..yYYYYYYy..', '..rrrrgrrr..', 'yyyyyyyyyyyy'],
    foot: [6, 3],
  },
  earmuffs: {
    legend: { k: '#4050a0', b: '#60a0ff', w: '#ffffff', W: '#d0e8ff' },
    rows: ['...kkkkkkk...', '..k.......k..', '.k.........k.', 'wWw.......wWw', 'wbw.......wbw', 'wWw.......wWw'],
    foot: [6, 3],
  },
  leafcrown: {
    legend: { o: '#e06010', O: '#ff9030', y: '#ffc020', r: '#c03010' },
    rows: ['.O..y..O.', 'oOo.y.oOo', 'oOryyyrOo', 'rrrrrrrrr'],
    foot: [4, 3],
  },
  lantern: {
    legend: { r: '#e02020', R: '#ff6040', y: '#ffd030' },
    rows: ['...y...', '..yyy..', '.rRRRr.', 'rRRyRRr', 'rRyyyRr', '.rRRRr.', '..yyy..', '...y...'],
    foot: [3, 7],
  },
  heartband: {
    legend: { p: '#ff4080', P: '#ffa0c8', r: '#c02060' },
    rows: ['.pp.pp.', 'pPpppPp', 'ppppppp', '.ppppp.', '..ppp..', 'rrrprrr'],
    foot: [3, 5],
  },
};

const HAT_INK = hexToRgba32('#2a1a3a');

/** Put the pony's hat on a (headroom-padded) frame, on the top of the head just behind the horn, outlined so it reads against any mane. */
function wearHat(p: Pix, pony: Pony, base: Base, head: [number, number]): void {
  if (!pony.hat) return;
  const hat = HATS[pony.hat];
  if (!hat) throw new Error(`${pony.id}: unknown hat ${pony.hat}`);
  const cx = p.px + base.anchors.horn[0] + head[0] - 5;
  // Top of the head: the highest opaque pixel near that column.
  let top = p.h;
  for (let x = cx - 2; x <= cx + 2; x++) {
    for (let y = 0; y < p.h; y++) {
      if (x >= 0 && x < p.w && opaque(p.data[y * p.w + x]!)) {
        top = Math.min(top, y);
        break;
      }
    }
  }
  const hp = blankPix(hat.rows[0]!.length + 2, hat.rows.length + 2, 0, 0);
  stampOnto(hp, { on: 'head', at: [0, 0], rows: hat.rows, legend: hat.legend }, 1, 1);
  const src = hp.data.slice();
  for (let y = 0; y < hp.h; y++) for (let x = 0; x < hp.w; x++) {
    if (src[y * hp.w + x]) continue;
    let near = false;
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const X = x + ox, Y = y + oy;
      if (X >= 0 && Y >= 0 && X < hp.w && Y < hp.h && src[Y * hp.w + X]) near = true;
    }
    if (near) hp.data[y * hp.w + x] = HAT_INK;
  }
  const x0 = cx - hat.foot[0] - 1;
  const y0 = top + 3 - hat.foot[1] - 1;
  for (let y = 0; y < hp.h; y++) for (let x = 0; x < hp.w; x++) {
    const c = hp.data[y * hp.w + x]!;
    const X = x0 + x, Y = y0 + y;
    if (c && X >= 0 && Y >= 0 && X < p.w && Y < p.h) p.data[Y * p.w + X] = c;
  }
}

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
  const top = pony.hat ? HEADROOM : 0;
  const out = blankPix(frame.w, frame.h + top, frame.px, frame.py + top);
  out.data.set(frame.data, top * frame.w);
  const headRows = stand.py - 26;
  const head = matchOffset(stand, frame, 0, headRows);
  const body = matchOffset(stand, frame, headRows, stand.py - 13, 8, stand.w - 8);
  if (pony.kind === 'earth' && base.horn) eraseHorn(out, base.horn, head[0], head[1] + top);
  clearMark(out, base.mark, body[0], body[1], top);
  const pairs = [...roleMap(base.coat, pony.coat), ...roleMap(base.mane, pony.mane, base.maneL), ...roleMap(base.eye, pony.eye)];
  const col = recolorPix(out, pairs);
  const s = markStamp(pony, base);
  stampOnto(col, s, s.at[0] + body[0], s.at[1] + body[1] + top);
  wearHat(col, pony, base, head);
  return top ? trim(col) : col;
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
  const roster = JSON.parse(readFileSync(join(ROOT, `scripts/${PACK}/roster.json`), 'utf8')) as Pony[];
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
    const pre = `${PACK}_${pony.id}.`;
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
  const W = PACKS[PACK]!.width;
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
  writeFileSync(join(OUT_DIR, `${PACK}_sheet.png`), encodePng({ width: W, height: H, data: new Uint8Array(view.buffer) }));
  // One cell per line keeps the file diffable.
  const lines = Object.entries(cells).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  writeFileSync(join(OUT_DIR, `${PACK}.atlas.json`), `{\n "schema": "mlb.atlas/1",\n "id": "${PACK}pack",\n "image": "${PACK}_sheet.png",\n "size": [${W}, ${H}],\n "cells": {\n${lines.join(',\n')}\n }\n}\n`);
  console.log(`${PACK} sheet ${W}x${H}, ${placed.length} cells for ${roster.length} ponies`);
}

main();
