/**
 * Sprite forge: cuts cells out of an RGBA sprite sheet and derives new poses
 * from them with a small set of pixel-art friendly operations.
 *
 * Artists only need to draw a few frames per character (stand + walk cycle,
 * optional flying frames). Everything a fighting game needs on top (crouch,
 * jump, hit reactions, knockdown, bucks, rears, casts...) is described in data
 * as a recipe of operations on those frames, e.g.
 *
 *   "crouch": { "from": "stand", "ops": [ { "op": "legs", "rows": 8 } ] }
 *   "buck1":  { "from": "walk2", "ops": [ { "op": "flipX" }, { "op": "rotate", "deg": -28, "about": "front" } ] }
 *
 * Coordinates are relative to the sprite PIVOT (the point between the hooves
 * on the ground) with y growing downward, so anything above the ground has a
 * negative y. This module is DOM-free so tools and tests can run it in Node.
 */

/** Packed RGBA in the platform's ImageData Uint32 layout (little endian: 0xAABBGGRR). */
export type Rgba32 = number;

export interface Pix {
  w: number;
  h: number;
  /** Pivot position inside the image (px). */
  px: number;
  py: number;
  data: Uint32Array;
}

export interface SheetPixels {
  w: number;
  h: number;
  data: Uint32Array;
}

export interface AtlasCellJson {
  /** [x, y, w, h] on the sheet. */
  rect: [number, number, number, number];
  /** Pivot inside the rect. Default: bottom centre of the opaque pixels. "center" for effects. */
  pivot?: [number, number] | 'center' | 'bottom';
}

/** Named reference points, relative to the pivot (y negative = above ground). */
export interface AnchorsJson {
  /** y of the first row of the legs (top of the leg band). */
  legLine?: number;
  /** x of the front / rear hooves. */
  front?: number;
  rear?: number;
  /** Centre of the head (used for icons and some rotations). */
  head?: [number, number];
  /** Horn tip (unicorns) or mouth (dragons) for glows and projectile spawns. */
  horn?: [number, number];
  /** Default glow colour (magic aura). */
  magic?: string;
}

export type ForgeOp =
  | { op: 'legs'; rows: number }
  | { op: 'rotate'; deg: number; about?: AnchorRef }
  | { op: 'shear'; k: number; about?: AnchorRef }
  | { op: 'scale'; x?: number; y?: number; about?: AnchorRef }
  | { op: 'flipX'; about?: AnchorRef }
  | { op: 'flipY'; about?: AnchorRef }
  | { op: 'shift'; x?: number; y?: number }
  | { op: 'glow'; at?: AnchorRef; r?: number; color?: string }
  | { op: 'overlay'; cell: string; at?: AnchorRef; under?: boolean; flipX?: boolean }
  | { op: 'tint'; color: string; amount: number };

export type AnchorRef = 'pivot' | 'front' | 'rear' | 'head' | 'horn' | 'center' | [number, number];

export interface DeriveJson {
  from: string;
  ops?: ForgeOp[];
}

// ------------------------------------------------------------------ colours

export function packRgba(r: number, g: number, b: number, a = 255): Rgba32 {
  return ((a & 255) << 24 | (b & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;
}

export function unpackRgba(c: Rgba32): [number, number, number, number] {
  return [c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24];
}

export function parseHex(hex: string): [number, number, number, number] {
  const h = hex.replace('#', '');
  if (h.length === 8) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16)];
  if (h.length === 6) return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 255];
  if (h.length === 3) return [parseInt(h[0]! + h[0], 16), parseInt(h[1]! + h[1], 16), parseInt(h[2]! + h[2], 16), 255];
  return [255, 0, 255, 255];
}

export function hexToRgba32(hex: string): Rgba32 {
  const [r, g, b, a] = parseHex(hex);
  return packRgba(r, g, b, a);
}

export function rgba32ToHex(c: Rgba32): string {
  const [r, g, b] = unpackRgba(c);
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** Any visible pixel (translucent art such as magic auras is kept as drawn). */
const opaque = (c: Rgba32) => c >>> 24 >= 16;

// -------------------------------------------------------------------- cells

export function blankPix(w: number, h: number, px: number, py: number): Pix {
  return { w, h, px, py, data: new Uint32Array(Math.max(0, w * h)) };
}

/** Cut a cell out of a sheet. Nearly invisible pixels (alpha < 16) are dropped; translucency is kept. */
export function cutCell(sheet: SheetPixels, cell: AtlasCellJson): Pix {
  const [x0, y0, w, h] = cell.rect;
  const out = blankPix(w, h, 0, 0);
  let minX = w;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = x0 + x;
      const sy = y0 + y;
      if (sx < 0 || sy < 0 || sx >= sheet.w || sy >= sheet.h) continue;
      const c = sheet.data[sy * sheet.w + sx]!;
      if (!opaque(c)) continue;
      out.data[y * w + x] = c >>> 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (Array.isArray(cell.pivot)) {
    out.px = cell.pivot[0];
    out.py = cell.pivot[1];
  } else if (cell.pivot === 'center') {
    out.px = Math.floor(w / 2);
    out.py = Math.floor(h / 2);
  } else {
    out.px = maxX >= 0 ? Math.round((minX + maxX) / 2) : Math.floor(w / 2);
    out.py = maxY >= 0 ? maxY : h - 1;
  }
  return out;
}

/** Bounding box of opaque pixels: [minX, minY, maxX, maxY] or null when empty. */
export function opaqueBounds(p: Pix): [number, number, number, number] | null {
  let x0 = p.w;
  let y0 = p.h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      if (!opaque(p.data[y * p.w + x]!)) continue;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : [x0, y0, x1, y1];
}

export function trim(p: Pix): Pix {
  const b = opaqueBounds(p);
  if (!b) return blankPix(1, 1, 0, 0);
  const [x0, y0, x1, y1] = b;
  const out = blankPix(x1 - x0 + 1, y1 - y0 + 1, p.px - x0, p.py - y0);
  for (let y = y0; y <= y1; y++) out.data.set(p.data.subarray(y * p.w + x0, y * p.w + x1 + 1), (y - y0) * out.w);
  return out;
}

/** Crop a fixed-size window around a pivot-relative centre (used for portraits / icons). */
export function cropAround(p: Pix, cx: number, cy: number, w: number, h: number): Pix {
  const out = blankPix(w, h, 0, 0);
  const sx0 = p.px + cx - Math.floor(w / 2);
  const sy0 = p.py + cy - Math.floor(h / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = sx0 + x;
      const sy = sy0 + y;
      if (sx < 0 || sy < 0 || sx >= p.w || sy >= p.h) continue;
      out.data[y * w + x] = p.data[sy * p.w + sx]!;
    }
  }
  return out;
}

// ------------------------------------------------------------ affine maths

type Mat = [number, number, number, number, number, number]; // x' = a x + c y + e ; y' = b x + d y + f
const ID: Mat = [1, 0, 0, 1, 0, 0];

function mul(m: Mat, n: Mat): Mat {
  // m after n
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function apply(m: Mat, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-9;
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

const around = (m: Mat, ax: number, ay: number): Mat => mul([1, 0, 0, 1, ax, ay], mul(m, [1, 0, 0, 1, -ax, -ay]));

/** Resample an image through an affine map (pivot-relative coords). */
function warp(p: Pix, m: Mat): Pix {
  const corners = [
    apply(m, -p.px, -p.py),
    apply(m, p.w - p.px, -p.py),
    apply(m, -p.px, p.h - p.py),
    apply(m, p.w - p.px, p.h - p.py),
  ];
  const minX = Math.floor(Math.min(...corners.map((c) => c[0]))) - 1;
  const minY = Math.floor(Math.min(...corners.map((c) => c[1]))) - 1;
  const maxX = Math.ceil(Math.max(...corners.map((c) => c[0]))) + 1;
  const maxY = Math.ceil(Math.max(...corners.map((c) => c[1]))) + 1;
  const out = blankPix(maxX - minX, maxY - minY, -minX, -minY);
  const inv = invert(m);
  for (let y = 0; y < out.h; y++) {
    for (let x = 0; x < out.w; x++) {
      const [sx, sy] = apply(inv, x - out.px + 0.5, y - out.py + 0.5);
      const ix = Math.floor(sx + p.px);
      const iy = Math.floor(sy + p.py);
      if (ix < 0 || iy < 0 || ix >= p.w || iy >= p.h) continue;
      const c = p.data[iy * p.w + ix]!;
      if (c) out.data[y * out.w + x] = c;
    }
  }
  return trim(out);
}

// ------------------------------------------------------------- raster ops

function removeLegRows(p: Pix, legLine: number, rows: number): Pix {
  const r0 = p.py + legLine;
  const bandH = p.py - r0; // rows between the leg line and the hoof row
  const n = Math.max(0, Math.min(rows, bandH - 1));
  if (n <= 0 || r0 < 0) return p;
  const out = blankPix(p.w, p.h - n, p.px, p.py - n);
  for (let y = 0, oy = 0; y < p.h; y++) {
    if (y >= r0 && y < r0 + n) continue;
    out.data.set(p.data.subarray(y * p.w, (y + 1) * p.w), oy * p.w);
    oy++;
  }
  return out;
}

function stamp(dst: Pix, src: Pix, atX: number, atY: number, under: boolean, flip: boolean): Pix {
  // Grow the destination so the stamped image fits.
  const sx0 = atX - (flip ? src.w - 1 - src.px : src.px);
  const sy0 = atY - src.py;
  const minX = Math.min(-dst.px, sx0);
  const minY = Math.min(-dst.py, sy0);
  const maxX = Math.max(dst.w - dst.px, sx0 + src.w);
  const maxY = Math.max(dst.h - dst.py, sy0 + src.h);
  const out = blankPix(maxX - minX, maxY - minY, -minX, -minY);
  const blit = (img: Pix, ox: number, oy: number, flipX: boolean, onlyEmpty: boolean) => {
    for (let y = 0; y < img.h; y++) {
      for (let x = 0; x < img.w; x++) {
        const c = img.data[y * img.w + (flipX ? img.w - 1 - x : x)]!;
        if (!c) continue;
        const i = (oy + y + out.py) * out.w + (ox + x + out.px);
        if (onlyEmpty && out.data[i]) continue;
        out.data[i] = c;
      }
    }
  };
  if (under) {
    blit(dst, -dst.px, -dst.py, false, false);
    blit(src, sx0, sy0, flip, true);
  } else {
    blit(dst, -dst.px, -dst.py, false, false);
    blit(src, sx0, sy0, flip, false);
  }
  return out;
}

function glowDisc(r: number, color: string): Pix {
  const [cr, cg, cb] = parseHex(color);
  const size = r * 2 + 1;
  const out = blankPix(size, size, r, r);
  const core = packRgba(Math.min(255, cr + 120), Math.min(255, cg + 120), Math.min(255, cb + 120));
  const ring = packRgba(cr, cg, cb);
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      const d = x * x + y * y;
      if (d > r * r + r * 0.5) continue;
      out.data[(y + r) * size + (x + r)] = d <= (r - 1) * (r - 1) * 0.5 ? core : ring;
    }
  }
  return out;
}

function tintPix(p: Pix, color: string, amount: number): Pix {
  const [tr, tg, tb] = parseHex(color);
  const out = { ...p, data: new Uint32Array(p.data.length) };
  for (let i = 0; i < p.data.length; i++) {
    const c = p.data[i]!;
    if (!c) continue;
    const [r, g, b, a] = unpackRgba(c);
    out.data[i] = packRgba(r + (tr - r) * amount, g + (tg - g) * amount, b + (tb - b) * amount, a);
  }
  return out;
}

// ------------------------------------------------------------------ forge

export interface ForgeContext {
  anchors: AnchorsJson;
  /** Resolve another sprite (base cell or derived) by name. */
  resolve(name: string): Pix | null;
}

function anchorPoint(ref: AnchorRef | undefined, a: AnchorsJson, img: Pix | null): [number, number] {
  if (Array.isArray(ref)) return ref;
  switch (ref) {
    case 'front':
      return [a.front ?? 10, 0];
    case 'rear':
      return [a.rear ?? -10, 0];
    case 'head':
      return a.head ?? [12, -36];
    case 'horn':
      return a.horn ?? a.head ?? [14, -46];
    case 'center': {
      if (!img) return [0, -20];
      return [Math.round(img.w / 2 - img.px), Math.round(img.h / 2 - img.py)];
    }
    default:
      return [0, 0];
  }
}

/** Apply a recipe of operations to a base image. */
export function forge(base: Pix, ops: ForgeOp[], ctx: ForgeContext): Pix {
  let img = base;
  let m: Mat = ID;
  let pending = false;
  // Anchor positions follow every operation so later ops can reference them.
  const track: Array<(x: number, y: number) => [number, number]> = [];
  const mapAnchor = (pt: [number, number]): [number, number] => {
    let q = pt;
    for (const f of track) q = f(q[0], q[1]);
    return apply(m, q[0], q[1]);
  };
  const flush = () => {
    if (!pending) return;
    img = warp(img, m);
    const done = m;
    track.push((x, y) => apply(done, x, y));
    m = ID;
    pending = false;
  };
  const a = ctx.anchors;
  for (const op of ops) {
    switch (op.op) {
      case 'legs': {
        flush();
        const line = a.legLine ?? -12;
        const rows = op.rows | 0;
        img = removeLegRows(img, line, rows);
        track.push((x, y) => [x, y < line ? y + rows : y]);
        break;
      }
      case 'rotate': {
        const [ax, ay] = mapAnchor(anchorPoint(op.about, a, img));
        const r = (op.deg * Math.PI) / 180;
        m = mul(around([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0], ax, ay), m);
        pending = true;
        break;
      }
      case 'shear': {
        const [ax, ay] = mapAnchor(anchorPoint(op.about, a, img));
        // Positive k leans the top of the sprite forward (+x).
        m = mul(around([1, 0, -op.k, 1, 0, 0], ax, ay), m);
        pending = true;
        break;
      }
      case 'scale': {
        const [ax, ay] = mapAnchor(anchorPoint(op.about, a, img));
        m = mul(around([op.x ?? 1, 0, 0, op.y ?? 1, 0, 0], ax, ay), m);
        pending = true;
        break;
      }
      case 'flipX': {
        const [ax] = mapAnchor(anchorPoint(op.about, a, img));
        m = mul(around([-1, 0, 0, 1, 0, 0], ax, 0), m);
        pending = true;
        break;
      }
      case 'flipY': {
        const [, ay] = mapAnchor(anchorPoint(op.about ?? 'center', a, img));
        m = mul(around([1, 0, 0, -1, 0, 0], 0, ay), m);
        pending = true;
        break;
      }
      case 'shift':
        m = mul([1, 0, 0, 1, op.x ?? 0, op.y ?? 0], m);
        pending = true;
        break;
      case 'glow': {
        flush();
        const [gx, gy] = mapAnchor(anchorPoint(op.at ?? 'horn', a, img));
        img = stamp(img, glowDisc(Math.max(1, op.r ?? 3), op.color ?? a.magic ?? '#ffd0ff'), Math.round(gx), Math.round(gy), false, false);
        break;
      }
      case 'overlay': {
        flush();
        const src = ctx.resolve(op.cell);
        if (!src) break;
        const [ox, oy] = mapAnchor(anchorPoint(op.at ?? 'pivot', a, img));
        img = stamp(img, src, Math.round(ox), Math.round(oy), !!op.under, !!op.flipX);
        break;
      }
      case 'tint':
        flush();
        img = tintPix(img, op.color, Math.max(0, Math.min(1, op.amount)));
        break;
    }
  }
  flush();
  return trim(img);
}

/** Every distinct opaque colour of an image, most frequent first. */
export function colorsOf(images: Pix[]): Rgba32[] {
  const count = new Map<Rgba32, number>();
  for (const p of images) for (const c of p.data) if (c) count.set(c, (count.get(c) ?? 0) + 1);
  return [...count.entries()].sort((x, y) => y[1] - x[1]).map((e) => e[0]);
}

/** Apply an exact colour map ("#rrggbb" -> "#rrggbb") to an image. */
export function recolor(p: Pix, map: Map<Rgba32, Rgba32>): Pix {
  if (map.size === 0) return p;
  const out = { ...p, data: new Uint32Array(p.data.length) };
  for (let i = 0; i < p.data.length; i++) {
    const c = p.data[i]!;
    out.data[i] = c ? map.get(c) ?? c : 0;
  }
  return out;
}

export function colorMap(map: Record<string, string> | undefined): Map<Rgba32, Rgba32> {
  const out = new Map<Rgba32, Rgba32>();
  for (const [k, v] of Object.entries(map ?? {})) out.set(hexToRgba32(k), hexToRgba32(v));
  return out;
}
