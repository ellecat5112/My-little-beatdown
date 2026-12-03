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
 *   bake [--only prefix,prefix]
 *       Regenerate everything below the hand-made art (`generatedFrom`):
 *        - the variant ponies' frames and emblems (scripts/lib/variantArt.ts),
 *        - the stage props, `prop.<look>` (scripts/lib/propArt.ts),
 *        - the limb-posed fighting frames (scripts/lib/poses.ts) of every pony
 *          with the pose rig (scripts/lib/poseRig.ts), as `<prefix>pose.<name>`.
 *       The art above `generatedFrom` is never touched. A character that
 *       defines (or inherits) its own recipe for a pose keeps it.
 */
import { readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { ContentRegistry, loadCoreContent } from '../src/engine/data/registry';
import { GLYPHS } from '../src/engine/render/font';
import { SheetSprites } from '../src/engine/render/sheetSprites';
import { colorMap, cutCell, opaqueBounds, recolor, type Pix, type SheetPixels } from '../src/engine/render/spriteForge';
import { decodePng, encodePng } from './lib/png';
import { buildRig, renderPose } from './lib/poseRig';
import { POSES } from './lib/poses';
import { PROP_ART } from './lib/propArt';
import { VARIANTS, variantEmblem, variantFrame } from './lib/variantArt';
import { readdirSync } from 'fs';
import { trim } from '../src/engine/render/spriteForge';
import type { AtlasJson, CharacterJson, SheetSpriteJson } from '../src/engine/data/schema';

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

/** The atlas layout used in the repo: one cell per line. */
function formatAtlas(a: AtlasJson): string {
  const { cells, ...head } = a;
  const top = Object.entries(head).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v).replace(/,/g, ", ")}`);
  const lines = Object.entries(cells).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v).replace(/,/g, ', ').replace(/:/g, ': ').replace(/^\{/, '{ ').replace(/\}$/, ' }')}`);
  return `{\n${top.join(',\n')},\n "cells": {\n${lines.join(',\n')}\n }\n}\n`;
}

/** Sprite prefixes the rig cannot pose (not a four-legged pony). */
const NOT_PONIES = new Set(['spike.']);

function bake(args: string[]): void {
  const only = flag(args, 'only', '').split(',').filter(Boolean);
  const atlasPath = join(PUBLIC, 'assets/sprites/equestria.atlas.json');
  const atlas = JSON.parse(readFileSync(atlasPath, 'utf8')) as AtlasJson;
  const sheetPath = join(dirname(atlasPath), atlas.image);
  const full = loadSheet(sheetPath);
  const srcH = atlas.generatedFrom ?? full.h;
  const src: SheetPixels = { w: full.w, h: srcH, data: full.data.subarray(0, full.w * srcH) };
  // Start from the hand-made art only: drop every cell generated last time.
  // A hand-made cell (above generatedFrom) with a generated name wins: it is kept and not generated.
  for (const [k, c] of Object.entries(atlas.cells)) if (c.rect[1] >= srcH) delete atlas.cells[k];
  const handMade = new Set(Object.keys(atlas.cells));
  const generated = new Map<string, Pix>();
  const gen = (name: string, make: () => Pix | null) => {
    if (handMade.has(name)) return;
    const pix = make();
    if (pix) generated.set(name, pix);
  };
  const pixOf = (cell: string): Pix | null => generated.get(cell) ?? (atlas.cells[cell] ? cutCell(src, atlas.cells[cell]!) : null);

  // 1. Variant ponies: their own frames and emblems.
  for (const v of VARIANTS) {
    const stand = pixOf(`${v.base}.stand`);
    if (!stand) throw new Error(`variant ${v.id}: no ${v.base}.stand cell`);
    for (const f of v.frames) {
      const base = pixOf(`${v.base}.${f}`);
      if (!base) throw new Error(`variant ${v.id}: no ${v.base}.${f} cell`);
      gen(`${v.id}.${f}`, () => variantFrame(v, stand, base));
    }
    const tile = pixOf(`${v.base}.mark`);
    if (v.emblem && tile) gen(`${v.id}.mark`, () => variantEmblem(tile, v.emblem!));
  }

  // 2. Stage props.
  for (const [look, paint] of Object.entries(PROP_ART)) gen(`prop.${look}`, paint);

  // 3. Limb-posed fighting frames for every pony (variants included).
  const charDir = join(PUBLIC, 'assets/characters');
  const template = JSON.parse(readFileSync(join(charDir, '_templates/base_pony.json'), 'utf8')) as CharacterJson;
  const tSprite = template.sprite as SheetSpriteJson;
  const chars = new Map(readdirSync(charDir).filter((f) => f.endsWith('.json')).map((f) => {
    const c = JSON.parse(readFileSync(join(charDir, f), 'utf8')) as CharacterJson;
    return [c.id, c] as const;
  }));
  /** Recipes a character defines itself or inherits from a parent character (not the template). */
  const ownRecipes = (c: CharacterJson | undefined, seen = 0): string[] =>
    !c || seen > 8 ? [] : [...Object.keys((c.sprite as SheetSpriteJson | undefined)?.derive ?? {}), ...ownRecipes(c.extends ? chars.get(c.extends) : undefined, seen + 1)];
  const inheritedAnchors = (c: CharacterJson | undefined, seen = 0): SheetSpriteJson['anchors'] =>
    !c || seen > 8 ? {} : { ...inheritedAnchors(c.extends ? chars.get(c.extends) : undefined, seen + 1), ...(c.sprite as SheetSpriteJson | undefined)?.anchors };
  const owners = new Map<string, CharacterJson[]>();
  for (const c of chars.values()) {
    const sp = c.sprite as SheetSpriteJson | undefined;
    if (sp?.prefix) owners.set(sp.prefix, [...(owners.get(sp.prefix) ?? []), c]);
  }
  const frames: Array<{ name: string; pix: Pix }> = [...generated].map(([name, pix]) => ({ name, pix }));
  for (const [prefix, list] of owners) {
    if (NOT_PONIES.has(prefix) || (only.length && !only.includes(prefix.replace(/\.$/, '')))) continue;
    const stand = pixOf(prefix + 'stand');
    if (!stand) continue;
    const anchors = { ...tSprite.anchors, ...inheritedAnchors(list[0]) };
    const rig = buildRig(stand, { legLine: anchors.legLine ?? -12, front: anchors.front ?? 6, rear: anchors.rear ?? -6 });
    const own = new Set(list.flatMap((c) => ownRecipes(c)));
    let n = 0;
    for (const [pose, spec] of Object.entries(POSES)) {
      if (own.has(pose) || !tSprite.derive?.[pose] || handMade.has(`${prefix}pose.${pose}`)) continue;
      frames.push({ name: `${prefix}pose.${pose}`, pix: trim(renderPose(rig, spec)) });
      n++;
    }
    const kept = [...own].filter((k) => POSES[k]);
    console.log(`${prefix.padEnd(15)} ${n} poses${kept.length ? ` (keeps its own: ${kept.join(', ')})` : ''}`);
  }

  // 4. Shelf-pack below the art.
  const W = Math.max(full.w, 768);
  let x = 0;
  let y = srcH + 1;
  let rowH = 0;
  const placed: Array<{ name: string; pix: Pix; x: number; y: number }> = [];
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
  const H = frames.length ? y + rowH : srcH;
  const out = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  const view = new Uint32Array(out.data.buffer);
  for (let r = 0; r < srcH; r++) view.set(src.data.subarray(r * src.w, (r + 1) * src.w), r * W);
  for (const p of placed) {
    for (let r = 0; r < p.pix.h; r++) view.set(p.pix.data.subarray(r * p.pix.w, (r + 1) * p.pix.w), (p.y + r) * W + p.x);
    atlas.cells[p.name] = { rect: [p.x, p.y, p.pix.w, p.pix.h], pivot: p.name.endsWith('.mark') ? 'center' : [p.pix.px, p.pix.py] };
  }
  atlas.size = [W, H];
  atlas.generatedFrom = srcH;
  writeFileSync(sheetPath, encodePng(out));
  writeFileSync(atlasPath, formatAtlas(atlas));
  console.log(`generated ${generated.size} variant frames, emblems and props, and ${frames.length - generated.size} poses into ${atlas.image} (${W}x${H}, generated from row ${srcH})`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'grid') grid(rest);
else if (cmd === 'anchors') anchors(rest);
else if (cmd === 'preview') void preview(rest);
else if (cmd === 'bake') bake(rest);
else {
  console.log('usage: npm run sprites -- grid <sheet.png> | anchors <sheet.png> <col> <row> | preview [ids] [--out f.png] | bake [--only prefixes]');
  void dirname;
}
