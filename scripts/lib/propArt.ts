/**
 * Pixel art for the stage props (interactables), baked into the Equestria
 * sheet as `prop.<look>` cells by `npm run sprites -- bake`. Each cell is
 * drawn bottom-centred on the prop's hit box; the match renderer falls back
 * to its code-drawn shapes for looks without a cell (and keeps animating
 * the swaying vine and the bouncing fountain in code).
 *
 * The art is painted with a few tiny helpers rather than typed out as grids
 * because most props are shaded shapes (planks, staves, straw); every colour
 * comes from the small palettes below.
 */
import { blankPix, hexToRgba32, type Pix } from '../../src/engine/render/spriteForge';

class Painter {
  readonly pix: Pix;
  constructor(w: number, h: number) {
    this.pix = blankPix(w, h, w >> 1, h);
  }
  set(x: number, y: number, hex: string): void {
    if (x < 0 || y < 0 || x >= this.pix.w || y >= this.pix.h) return;
    this.pix.data[y * this.pix.w + x] = hexToRgba32(hex);
  }
  get(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.pix.w || y >= this.pix.h ? 0 : this.pix.data[y * this.pix.w + x]!;
  }
  rect(x: number, y: number, w: number, h: number, hex: string): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, hex);
  }
  disc(cx: number, cy: number, r: number, hex: string): void {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r + 0.3) this.set(x, y, hex);
  }
  /** Paint a 1px outline around every opaque pixel (outside it). */
  outline(hex: string): void {
    const { w, h } = this.pix;
    const solid = (x: number, y: number) => this.get(x, y) >>> 24 > 0;
    const edge: Array<[number, number]> = [];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) edge.push([x, y]);
    for (const [x, y] of edge) this.set(x, y, hex);
  }
}

/** Tiny deterministic hash for texture noise. */
const noise = (x: number, y: number) => (((x * 73856093) ^ (y * 19349663)) >>> 0) % 7;

function appleCrate(): Pix {
  // Box 20x16 + apples on top; 1px outline -> 22 wide.
  const p = new Painter(22, 21);
  const top = 5;
  for (let r = 0; r < 16; r++) {
    const plank = r % 4;
    const c = plank === 0 ? '#e0a868' : plank === 3 ? '#8a5a2a' : '#c0884a';
    p.rect(1, top + r, 20, 1, c);
  }
  // corner posts and a brace
  for (const x of [1, 2, 18, 19]) p.rect(x, top, 1, 16, x === 1 || x === 18 ? '#a06a34' : '#7a4a20');
  for (let k = 0; k < 13; k++) p.set(4 + k, top + 14 - k, k % 2 ? '#a06a34' : '#8a5a2a');
  // apples peeking out
  for (const ax of [4, 9, 14, 18]) {
    p.disc(ax, top - 1, 2, '#d8262c');
    p.set(ax - 1, top - 2, '#ff8080');
    p.set(ax + 1, top, '#9a1018');
    p.set(ax, top - 4, '#5a3a10');
    p.set(ax + 1, top - 4, '#4aa83a');
  }
  p.outline('#2a1a10');
  return p.pix;
}

function hayBale(): Pix {
  // Box 24x14, rounded, with twine.
  const w = 24;
  const h = 14;
  const p = new Painter(w + 2, h + 2);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const corner = (x < 2 || x >= w - 2) && (y < 1 || y >= h - 1);
      if (corner || ((x === 0 || x === w - 1) && (y < 2 || y >= h - 2))) continue;
      const n = noise(x >> 1, y);
      let c = n < 2 ? '#e0b440' : n < 5 ? '#f0c850' : '#ffe080';
      if (y < 2) c = n < 3 ? '#fff0a0' : '#ffe080';
      if (y >= h - 2) c = n < 4 ? '#c89a30' : '#d8aa38';
      if (x >= w - 3) c = '#c89a30';
      p.set(x + 1, y + 1, c);
    }
  for (const tx of [5, w - 6]) for (let y = 0; y < h; y++) p.set(tx + 1, y + 1, y % 3 ? '#8a3a10' : '#b05a20');
  // stray straws on top
  p.set(4, 0, '#ffe080');
  p.set(10, 0, '#f0c850');
  p.set(17, 0, '#ffe080');
  p.outline('#6a4a10');
  return p.pix;
}

function cake(): Pix {
  // Box 18x14: plate, two tiers, frosting drips, a candle (flame is animated in code).
  const p = new Painter(20, 21);
  const base = 20;
  p.rect(0, base - 1, 20, 1, '#c8c8d8');
  p.rect(1, base - 2, 18, 1, '#ffffff');
  // bottom tier
  p.rect(1, base - 9, 18, 7, '#ffd0e8');
  p.rect(1, base - 9, 18, 2, '#ff7ab8');
  for (const dx of [2, 5, 9, 12, 16]) p.rect(dx, base - 7, 1, 1 + (dx % 3), '#ff7ab8');
  p.rect(1, base - 4, 18, 1, '#f0a0c8');
  for (const dx of [3, 8, 13]) p.set(dx, base - 5, '#d8262c');
  // top tier
  p.rect(4, base - 14, 12, 5, '#ffd0e8');
  p.rect(4, base - 14, 12, 2, '#ff7ab8');
  for (const dx of [5, 8, 11, 14]) p.set(dx, base - 12, '#ff7ab8');
  p.set(6, base - 13, '#ffe0f0');
  p.set(9, base - 14, '#ffe0f0');
  // sprinkles
  for (const [sx, sy, c] of [[6, base - 11, '#5ab4ff'], [12, base - 10, '#7ee06a'], [3, base - 6, '#ffe066'], [15, base - 6, '#5ab4ff']] as const) p.set(sx, sy, c);
  // candle
  p.rect(10, base - 19, 1, 5, '#5ab4ff');
  p.set(10, base - 18, '#ffffff');
  p.set(10, base - 16, '#ffffff');
  p.outline('#6a2040');
  return p.pix;
}

function barrel(): Pix {
  // Box 16x18: curved staves with two iron hoops.
  const w = 16;
  const h = 18;
  const p = new Painter(w + 2, h + 2);
  const stave = ['#6a3a1a', '#8a502a', '#a0603a', '#b87a4a', '#c88a5a', '#b87a4a', '#a0603a', '#a0603a', '#8a502a', '#8a502a', '#7a4422', '#6a3a1a', '#5a3018'];
  for (let y = 0; y < h; y++) {
    const bulge = y === 0 || y === h - 1 ? 1 : 0;
    for (let x = bulge; x < w - bulge; x++) {
      const i = Math.min(stave.length - 1, Math.floor(((x - bulge) / (w - 2 * bulge)) * stave.length));
      p.set(x + 1, y + 1, x % 4 === 3 ? '#5a3018' : stave[i]!);
    }
  }
  p.rect(2, 1, w - 2, 1, '#4a2810');
  for (const hy of [3, h - 4]) {
    p.rect(1, hy + 1, w, 2, '#4a4a58');
    p.rect(3, hy + 1, 4, 1, '#8a8a9a');
  }
  p.outline('#2a1a10');
  return p.pix;
}

function cloud(): Pix {
  // Box 24x10: a solid bounce cloud.
  const p = new Painter(28, 14);
  const puffs: Array<[number, number, number]> = [[6, 8, 4], [12, 6, 5], [18, 7, 4.5], [22, 9, 3.5], [9, 10, 3.5], [15, 10, 3.5]];
  for (const [x, y, r] of puffs) p.disc(x, y, r, '#ffffff');
  // underside shade
  for (let y = 0; y < p.pix.h; y++)
    for (let x = 0; x < p.pix.w; x++) if (p.get(x, y) >>> 24 && !(p.get(x, y + 1) >>> 24 && p.get(x, y + 2) >>> 24)) p.set(x, y, '#d8e4f8');
  for (const [x, y] of [[10, 3], [11, 3], [5, 6], [17, 4]] as const) p.set(x, y, '#f0f8ff');
  p.outline('#8aa0c8');
  return p.pix;
}

function teaCart(): Pix {
  // Box 18x16: a little cart with a teapot and cups.
  const p = new Painter(22, 19);
  const g = 18;
  // wheels
  for (const wx of [5, 16]) {
    p.disc(wx, g - 2, 2.5, '#5a3a6a');
    p.set(wx, g - 2, '#ffd040');
  }
  // body
  p.rect(2, g - 8, 18, 4, '#d0b0f0');
  p.rect(2, g - 8, 18, 1, '#f0e0ff');
  p.rect(2, g - 5, 18, 1, '#a080c8');
  for (const dx of [5, 10, 15]) p.set(dx, g - 6, '#ffd040');
  // handle
  p.rect(20, g - 12, 1, 5, '#8a5ad0');
  // teapot: round body, lid with a knob, spout to the left, handle to the right
  p.disc(9, g - 11.5, 3, '#ff9ad0');
  p.rect(7, g - 15, 5, 1, '#ffd040');
  p.set(9, g - 16, '#ffd040');
  p.set(5, g - 12, '#ff9ad0');
  p.set(4, g - 13, '#ff9ad0');
  p.set(3, g - 14, '#ff9ad0');
  p.set(12, g - 13, '#d870a8');
  p.set(13, g - 12, '#d870a8');
  p.set(12, g - 11, '#d870a8');
  p.set(8, g - 13, '#ffffff');
  p.set(7, g - 12, '#ffd8f0');
  p.rect(7, g - 10, 5, 1, '#d870a8');
  // cups
  for (const cx of [15, 18]) {
    p.rect(cx - 1, g - 10, 2, 2, '#ffffff');
    p.set(cx - 1, g - 10, '#ff8ac0');
  }
  p.outline('#3a2050');
  return p.pix;
}

/** Prop looks with sheet art, keyed by `look` (cell name `prop.<look>`). */
export const PROP_ART: Record<string, () => Pix> = {
  applecrate: appleCrate,
  haybale: hayBale,
  cake,
  barrel,
  cloud,
  teacart: teaCart,
};
