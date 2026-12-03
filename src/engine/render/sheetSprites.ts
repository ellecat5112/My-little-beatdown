/**
 * Resolves the sprites of sheet-based characters, DOM-free (the browser
 * SpriteBank, the sprite tool and the tests all use it).
 *
 * Lookup order for a sprite name S of a character:
 *   0. `<prefix>pose.S`  a baked, limb-posed frame (`npm run sprites -- bake`),
 *                         with the effect ops of `derive[S]` applied on top
 *   1. `derive[S]`       a recipe applied to another sprite (recursively resolved)
 *   2. `cells[S]`        an alias to an atlas cell ("stand" -> "<prefix>stand",
 *                         a name containing "." is used as is)
 *   3. `<prefix>S`       a cell of the character's atlas
 *   4. `S`               any cell of the atlas (shared effects, e.g. "critters.pink0")
 *   5. `fx.*`            a built-in pony effect drawn in code (apples, stars, rainbows...)
 */
import type { AtlasJson, SheetSpriteJson } from '../data/schema';
import type { CompiledCharacter } from '../sim/types';
import {
  blankPix, cropAround, cutCell, forge, packRgba, parseHex, trim, type Pix, type SheetPixels,
} from './spriteForge';

export interface AtlasSource {
  json: AtlasJson;
  pixels: SheetPixels | null;
}

type SheetChar = Pick<CompiledCharacter, 'id' | 'sprite'>;

export class SheetSprites {
  private cache = new Map<string, Pix | null>();

  constructor(private readonly atlas: (id: string) => AtlasSource | undefined) {}

  clear(): void {
    this.cache.clear();
  }

  /** The atlas cell a sprite name maps to, if any (no derive). */
  cellOf(s: SheetSpriteJson, name: string, atlas: AtlasJson): string | null {
    const prefix = s.prefix ?? '';
    const alias = s.cells?.[name];
    if (alias) {
      const full = alias.includes('.') ? alias : prefix + alias;
      return atlas.cells[full] ? full : null;
    }
    if (atlas.cells[prefix + name]) return prefix + name;
    if (atlas.cells[name]) return name;
    return null;
  }

  pix(c: SheetChar, name: string, depth = 0): Pix | null {
    if (c.sprite.type !== 'sheet') return null;
    const key = `${c.id}|${name}`;
    if (this.cache.has(key)) return this.cache.get(key)!;
    const s = c.sprite;
    let out: Pix | null = null;
    const src = this.atlas(s.atlas);
    if (depth > 12) return null;
    const recipe = s.derive?.[name];
    // 0. A baked limb-posed frame replaces the recipe; the recipe's effects
    //    (glows, tints, overlays) still apply on top of it.
    const baked = s.prefix && src?.pixels ? src.json.cells[`${s.prefix}pose.${name}`] : undefined;
    if (baked && src?.pixels) {
      out = cutCell(src.pixels, baked);
      const fx = (recipe?.ops ?? []).filter((o) => o.op === 'glow' || o.op === 'tint' || o.op === 'overlay');
      if (fx.length) out = forge(out, fx, { anchors: s.anchors ?? {}, resolve: (n) => this.pix(c, n, depth + 1) });
    } else if (recipe && recipe.from !== name) {
      const base = this.pix(c, recipe.from, depth + 1);
      if (base) out = forge(base, recipe.ops ?? [], { anchors: s.anchors ?? {}, resolve: (n) => this.pix(c, n, depth + 1) });
    } else if (src?.pixels) {
      const cell = this.cellOf(s, name, src.json);
      if (cell) out = cutCell(src.pixels, src.json.cells[cell]!);
    }
    if (!out && name.startsWith('fx.')) out = ponyFx(name);
    this.cache.set(key, out);
    return out;
  }

  /** 32x32 portrait cropped around the head anchor of the idle pose. */
  icon(c: SheetChar, size = 32): Pix | null {
    if (c.sprite.type !== 'sheet') return null;
    const idle = this.pix(c, 'idle0');
    if (!idle) return null;
    const [hx, hy] = c.sprite.anchors?.head ?? [10, -30];
    return cropAround(idle, hx - 2, hy + 4, size, size);
  }
}

/** Every sprite name a character's animations use that cannot be resolved from its data. */
export function missingSprites(c: CompiledCharacter, atlas: AtlasJson): string[] {
  if (c.sprite.type !== 'sheet') return [];
  const s = c.sprite;
  const resolver = new SheetSprites(() => undefined);
  const known = (name: string, depth = 0): boolean => {
    if (depth > 12) return false;
    const r = s.derive?.[name];
    if (r) {
      if (!known(r.from, depth + 1)) return false;
      return (r.ops ?? []).every((o) => o.op !== 'overlay' || known(o.cell, depth + 1));
    }
    if (resolver.cellOf(s, name, atlas)) return true;
    return name.startsWith('fx.') && PONY_FX.has(name.replace(/[0-9]+$/, ''));
  };
  const names = new Set<string>();
  for (const a of c.anims) for (const f of a.frames) names.add(f.sprite);
  for (const n of ['idle0']) names.add(n);
  if (s.emblem) names.add(s.emblem);
  const out: string[] = [];
  for (const n of names) if (!known(n)) out.push(`sprite "${n}" is not an atlas cell, alias or derived pose`);
  return out;
}

// --------------------------------------------------------- built-in effects

const PONY_FX = new Set(['fx.apple', 'fx.bolt', 'fx.star', 'fx.heart', 'fx.balloon', 'fx.rainbow', 'fx.cloud', 'fx.confetti', 'fx.orb', 'fx.note', 'fx.muffin', 'fx.leaf', 'fx.cake']);

function put(p: Pix, x: number, y: number, hex: string): void {
  const ix = x + p.px;
  const iy = y + p.py;
  if (ix < 0 || iy < 0 || ix >= p.w || iy >= p.h) return;
  const [r, g, b] = parseHex(hex);
  p.data[iy * p.w + ix] = packRgba(r, g, b);
}

function disc(p: Pix, cx: number, cy: number, r: number, hex: string): void {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) put(p, cx + x, cy + y, hex);
}

function rect(p: Pix, x: number, y: number, w: number, h: number, hex: string): void {
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) put(p, x + xx, y + yy, hex);
}

function outline(p: Pix, hex: string): void {
  const [r, g, b] = parseHex(hex);
  const col = packRgba(r, g, b);
  const copy = p.data.slice();
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      if (copy[y * p.w + x]) continue;
      const n = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < p.w && yy < p.h && copy[yy * p.w + xx]! !== 0;
      if (n(x - 1, y) || n(x + 1, y) || n(x, y - 1) || n(x, y + 1)) p.data[y * p.w + x] = col;
    }
  }
}

/** Small effect sprites drawn in code (all centred on their pivot). */
export function ponyFx(name: string): Pix | null {
  const base = name.replace(/[0-9]+$/, '');
  const phase = Number(name.slice(base.length) || 0) % 2;
  const p = blankPix(32, 32, 16, 16);
  switch (base) {
    case 'fx.apple':
      disc(p, 0, 1, 4, '#d8262c');
      disc(p, -1, 0, 2, '#f0545a');
      put(p, -2, -1, '#ffd0d0');
      rect(p, 0, -5, 1, 2, '#6a3a14');
      rect(p, 1, -5, 2, 1, '#3cb043');
      outline(p, '#4a0c10');
      break;
    case 'fx.bolt': {
      const pts = phase ? [[-3, -7], [2, -2], [-1, -1], [4, 6]] : [[-4, -6], [1, -1], [-2, 0], [3, 7]];
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, y0] = pts[i]!;
        const [x1, y1] = pts[i + 1]!;
        const n = Math.max(Math.abs(x1! - x0!), Math.abs(y1! - y0!));
        for (let k = 0; k <= n; k++) {
          const x = Math.round(x0! + ((x1! - x0!) * k) / n);
          const y = Math.round(y0! + ((y1! - y0!) * k) / n);
          put(p, x, y, '#fff6a0');
          put(p, x + 1, y, '#ffd21f');
        }
      }
      outline(p, '#8a5a00');
      break;
    }
    case 'fx.star': {
      const r = phase ? 4 : 5;
      for (let i = -r; i <= r; i++) {
        put(p, i, 0, '#ffe066');
        put(p, 0, i, '#ffe066');
      }
      for (let i = -2; i <= 2; i++) {
        put(p, i, i, '#fff3b0');
        put(p, i, -i, '#fff3b0');
      }
      put(p, 0, 0, '#ffffff');
      break;
    }
    case 'fx.heart':
      disc(p, -2, -1, 2, '#ff5fa8');
      disc(p, 2, -1, 2, '#ff5fa8');
      for (let y = 0; y < 5; y++) rect(p, -4 + y, y, 9 - y * 2, 1, '#ff5fa8');
      put(p, -2, -2, '#ffd0e8');
      outline(p, '#8a1050');
      break;
    case 'fx.balloon': {
      const col = phase ? '#5ab4ff' : '#ffd93a';
      disc(p, 0, -3, 4, col);
      put(p, -1, -5, '#ffffff');
      put(p, 0, 2, col);
      for (let y = 3; y < 9; y++) put(p, (y % 2) - 0, y, '#f0f0f0');
      outline(p, '#203050');
      break;
    }
    case 'fx.rainbow': {
      const bands = ['#ff4040', '#ff9a2a', '#ffe14a', '#4ad04a', '#3aa0ff', '#8a5aff'];
      bands.forEach((c, i) => rect(p, -7 + phase, -6 + i * 2, 14, 2, c));
      break;
    }
    case 'fx.cloud':
      disc(p, -4, 1, 3, '#f4f8ff');
      disc(p, 0, -1, 4, '#ffffff');
      disc(p, 4, 1, 3, '#f4f8ff');
      rect(p, -6, 2, 12, 2, '#dfe8f8');
      outline(p, '#8aa0c8');
      break;
    case 'fx.confetti': {
      const cols = ['#ff5fa8', '#ffe066', '#5ab4ff', '#7ae05a', '#c08aff'];
      for (let i = 0; i < 14; i++) {
        const x = ((i * 7 + phase * 3) % 15) - 7;
        const y = ((i * 11 + phase * 5) % 15) - 7;
        rect(p, x, y, 2, 1, cols[i % cols.length]!);
      }
      break;
    }
    case 'fx.orb':
      disc(p, 0, 0, 5, '#c070ff');
      disc(p, 0, 0, 3, '#e8c0ff');
      put(p, -1 + phase, -1, '#ffffff');
      break;
    case 'fx.note':
      rect(p, 1, -6, 1, 8, '#202030');
      rect(p, 2, -6, 3, 1, '#202030');
      disc(p, -1, 2, 2, '#202030');
      put(p, -2, 1, '#8080a0');
      break;
    case 'fx.muffin':
      disc(p, 0, -2, 4, '#8a4a20');
      put(p, -2, -4, '#5a2a10');
      put(p, 1, -3, '#5a2a10');
      for (let y = 1; y < 5; y++) rect(p, -3 + (y >> 2), y, 7 - (y >> 2) * 2, 1, y % 2 ? '#7ab0ff' : '#5a90e0');
      outline(p, '#301808');
      break;
    case 'fx.leaf':
      disc(p, 0, 0, 3, phase ? '#e08a20' : '#d0502a');
      rect(p, -3, 0, 7, 1, '#7a3010');
      break;
    case 'fx.cake':
      rect(p, -6, -2, 12, 7, '#ffd0e8');
      rect(p, -6, -3, 12, 2, '#ff7ab8');
      rect(p, -6, 1, 12, 1, '#ff7ab8');
      rect(p, 0, -7, 1, 4, '#5ab4ff');
      put(p, 0, -8 - phase, '#ffe066');
      outline(p, '#6a2040');
      break;
    default:
      return null;
  }
  return trim(p);
}
