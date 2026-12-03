/**
 * 32x32 indexed-color sprites + pre-cached palette-swap tables (CLUT).
 *
 * Sprites are stored ONCE as 8-bit palette indices. Each (sprite, palette)
 * pair is rendered into a tiny canvas the first time it is needed and then
 * cached, so alternate colors, Awakening palettes, white hit-flash
 * silhouettes and tinted afterimages never duplicate sprite sheets.
 *
 * Sheet characters (the pony roster) use real art from a sprite atlas plus
 * derived poses (see spriteForge.ts / sheetSprites.ts); they are stored as
 * RGBA and palettes are exact colour swaps. Characters without art can still
 * use `"sprite": {"type":"procedural"}`, a chunky humanoid drawn from pose
 * keypoints (see POSES) with indexed CLUT palettes.
 */
import type { CompiledCharacter } from '../sim/types';
import type { AtlasJson, ProceduralBuildJson } from '../data/schema';
import { SheetSprites, type AtlasSource } from './sheetSprites';
import { colorMap, colorsOf, parseHex, recolor, rgba32ToHex, type Pix, type SheetPixels } from './spriteForge';

export const CELL = 32;

// [head, neck, hip, elbowF, handF, elbowB, handB, kneeF, footF, kneeB, footB] (x,y pairs)
type Pose = number[];
const P = (...n: number[]): Pose => n;
const LEGS_IDLE = [19, 25, 20, 31, 12, 25, 10, 31];

export const POSES: Record<string, Pose> = {
  idle0: P(15, 7, 15, 11, 15, 19, 19, 15, 22, 13, 12, 15, 17, 12, ...LEGS_IDLE),
  idle1: P(15, 8, 15, 12, 15, 20, 19, 16, 22, 14, 12, 16, 17, 13, 19, 26, 20, 31, 12, 26, 10, 31),
  walk0: P(15, 7, 15, 11, 15, 19, 19, 15, 22, 13, 12, 15, 17, 12, 18, 25, 21, 31, 13, 25, 10, 31),
  walk1: P(15, 6, 15, 10, 15, 19, 19, 15, 22, 13, 12, 15, 17, 12, 17, 25, 17, 31, 15, 25, 14, 30),
  walk2: P(15, 7, 15, 11, 15, 19, 19, 15, 22, 13, 12, 15, 17, 12, 14, 25, 12, 31, 17, 25, 20, 31),
  walk3: P(15, 6, 15, 10, 15, 19, 19, 15, 22, 13, 12, 15, 17, 12, 16, 25, 15, 30, 16, 25, 17, 31),
  crouch: P(16, 15, 16, 18, 14, 24, 20, 21, 22, 18, 13, 21, 18, 19, 21, 25, 20, 31, 10, 26, 10, 31),
  jump: P(15, 6, 15, 10, 15, 18, 19, 12, 21, 9, 11, 13, 13, 9, 19, 21, 17, 26, 12, 22, 11, 27),
  fall: P(15, 6, 15, 10, 15, 18, 20, 10, 22, 7, 10, 11, 8, 8, 18, 24, 19, 30, 13, 24, 12, 29),
  dash: P(19, 9, 18, 13, 14, 20, 21, 17, 23, 14, 11, 15, 8, 17, 19, 25, 22, 31, 10, 25, 6, 30),
  backdash: P(12, 8, 13, 12, 16, 20, 17, 15, 20, 13, 11, 15, 15, 13, 20, 25, 22, 31, 13, 26, 11, 31),
  hover: P(15, 6, 15, 10, 15, 18, 20, 9, 24, 7, 10, 9, 6, 7, 17, 24, 17, 30, 13, 24, 12, 29),
  block: P(14, 8, 14, 12, 15, 20, 18, 13, 18, 9, 16, 14, 17, 10, 18, 26, 19, 31, 12, 26, 10, 31),
  crouchblock: P(15, 16, 15, 19, 13, 24, 19, 18, 19, 15, 17, 19, 18, 16, 20, 25, 19, 31, 9, 26, 9, 31),
  hit0: P(12, 8, 13, 12, 15, 20, 16, 16, 18, 18, 10, 14, 8, 16, 18, 26, 19, 31, 13, 26, 11, 31),
  hit1: P(11, 9, 12, 13, 15, 20, 15, 17, 16, 20, 9, 15, 7, 18, 18, 26, 20, 31, 13, 26, 11, 31),
  hitlow: P(12, 16, 13, 19, 15, 24, 17, 21, 19, 23, 10, 20, 8, 22, 20, 26, 20, 31, 11, 27, 10, 31),
  hitair: P(9, 14, 12, 15, 19, 18, 11, 10, 9, 7, 14, 10, 15, 7, 23, 14, 27, 11, 23, 20, 27, 22),
  knockdown: P(6, 27, 9, 27, 17, 28, 11, 25, 13, 23, 9, 29, 12, 30, 22, 26, 27, 28, 22, 29, 27, 30),
  win0: P(15, 6, 15, 10, 15, 19, 19, 7, 20, 2, 12, 14, 14, 17, 18, 25, 19, 31, 12, 25, 10, 31),
  win1: P(15, 6, 15, 10, 15, 19, 19, 8, 21, 3, 12, 14, 14, 17, 18, 25, 20, 31, 12, 25, 10, 31),
  jab0: P(15, 7, 15, 11, 15, 19, 18, 15, 20, 14, 12, 15, 17, 12, ...LEGS_IDLE),
  jab1: P(16, 7, 16, 11, 15, 19, 21, 13, 27, 13, 12, 15, 16, 13, 19, 25, 21, 31, 12, 25, 10, 31),
  strike0: P(14, 7, 14, 11, 15, 19, 15, 15, 17, 14, 12, 14, 14, 12, ...LEGS_IDLE),
  strike1: P(17, 7, 17, 11, 15, 19, 22, 12, 28, 12, 13, 15, 12, 18, 20, 25, 23, 31, 12, 25, 9, 31),
  heavy0: P(12, 7, 13, 11, 15, 19, 10, 12, 8, 9, 11, 15, 10, 18, 18, 25, 20, 31, 12, 25, 10, 31),
  heavy1: P(18, 8, 17, 12, 15, 19, 23, 9, 28, 10, 13, 15, 11, 18, 21, 25, 24, 31, 12, 25, 9, 31),
  heavy2: P(18, 9, 17, 13, 15, 20, 22, 16, 25, 20, 13, 16, 11, 19, 21, 26, 24, 31, 12, 26, 9, 31),
  crlow0: P(16, 15, 16, 18, 14, 24, 19, 21, 19, 20, 13, 21, 18, 19, 21, 25, 20, 31, 10, 26, 10, 31),
  crlow1: P(17, 15, 17, 18, 14, 24, 22, 20, 27, 20, 13, 21, 17, 19, 21, 25, 20, 31, 10, 26, 10, 31),
  crkick: P(13, 15, 13, 18, 13, 24, 16, 20, 18, 19, 10, 21, 12, 23, 19, 27, 27, 29, 10, 26, 10, 31),
  sweep: P(10, 17, 11, 20, 13, 25, 13, 22, 12, 27, 9, 23, 8, 27, 20, 28, 28, 30, 11, 28, 10, 31),
  uppercut0: P(15, 13, 15, 16, 14, 22, 17, 21, 19, 24, 12, 18, 14, 16, 19, 25, 20, 31, 11, 26, 10, 31),
  uppercut1: P(17, 6, 16, 10, 15, 18, 20, 5, 21, 0, 12, 14, 12, 17, 18, 24, 19, 31, 12, 24, 10, 31),
  rise: P(17, 6, 16, 10, 15, 18, 20, 5, 21, 0, 12, 13, 11, 16, 19, 21, 17, 27, 13, 23, 12, 29),
  airpunch: P(16, 6, 16, 10, 15, 18, 21, 12, 27, 13, 12, 12, 14, 9, 19, 21, 18, 26, 12, 22, 11, 27),
  airkick: P(13, 7, 13, 11, 14, 18, 16, 13, 18, 10, 10, 12, 8, 10, 20, 21, 27, 25, 12, 22, 12, 27),
  airheavy: P(18, 10, 17, 13, 14, 19, 22, 15, 25, 19, 14, 14, 12, 17, 19, 23, 23, 27, 11, 23, 9, 27),
  throw0: P(16, 8, 16, 12, 15, 19, 20, 14, 23, 15, 17, 15, 21, 17, ...LEGS_IDLE),
  throw1: P(17, 8, 17, 12, 15, 19, 23, 13, 27, 14, 20, 15, 25, 16, 20, 25, 22, 31, 12, 25, 10, 31),
  grab: P(17, 8, 17, 12, 15, 19, 22, 11, 26, 10, 21, 15, 26, 15, 21, 25, 24, 31, 11, 25, 8, 31),
  cast0: P(14, 7, 14, 11, 15, 19, 12, 15, 10, 15, 11, 14, 10, 13, ...LEGS_IDLE),
  cast1: P(16, 7, 16, 11, 15, 19, 21, 13, 26, 14, 19, 14, 25, 16, 20, 25, 22, 31, 12, 25, 9, 31),
  super0: P(15, 7, 15, 11, 15, 19, 20, 10, 22, 6, 10, 10, 8, 6, 19, 25, 22, 31, 11, 25, 8, 31),
  dashpunch: P(20, 9, 19, 13, 14, 20, 24, 13, 29, 13, 14, 15, 10, 17, 19, 25, 23, 31, 10, 25, 6, 30),
};

/** Pivot overrides for effect sprites (projectiles are drawn centered). */
export const FX_PIVOTS: Record<string, [number, number]> = {
  fx_tornado0: [16, 31],
  fx_tornado1: [16, 31],
};

type Buf = Uint8Array;

function put(b: Buf, x: number, y: number, c: number): void {
  if (x >= 0 && y >= 0 && x < CELL && y < CELL) b[y * CELL + x] = c;
}

function brush(b: Buf, x: number, y: number, size: number, c: number): void {
  const o = Math.floor((size - 1) / 2);
  for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) put(b, x - o + dx, y - o + dy, c);
}

function line(b: Buf, x0: number, y0: number, x1: number, y1: number, size: number, c: number): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    brush(b, x0, y0, size, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

function disc(b: Buf, cx: number, cy: number, r: number, c: number): void {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) put(b, cx + x, cy + y, c);
}

function outline(b: Buf): void {
  const copy = b.slice();
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; x++) {
      if (copy[y * CELL + x] !== 0) continue;
      const n = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < CELL && yy < CELL && copy[yy * CELL + xx]! > 1;
      if (n(x - 1, y) || n(x + 1, y) || n(x, y - 1) || n(x, y + 1)) b[y * CELL + x] = 1;
    }
  }
}

export function drawProceduralPose(pose: Pose, build: ProceduralBuildJson = {}): Buf {
  const b = new Uint8Array(CELL * CELL);
  const bulk = Math.max(2, Math.min(4, build.bulk ?? 3));
  const hr = Math.max(2, Math.min(5, build.headSize ?? 4));
  const [hx, hy, nx, ny, px, py, efx, efy, hfx, hfy, ebx, eby, hbx, hby, kfx, kfy, ffx, ffy, kbx, kby, fbx, fby] = pose as [
    number, number, number, number, number, number, number, number, number, number, number, number, number, number,
    number, number, number, number, number, number, number, number,
  ];
  const lying = Math.abs(ny - py) < 4;
  // Back limbs (shade)
  line(b, px, py, kbx, kby, bulk, 4);
  line(b, kbx, kby, fbx, fby, bulk, 4);
  brush(b, fbx + 1, fby, 2, 1);
  line(b, nx, ny + 1, ebx, eby, Math.max(2, bulk - 1), 4);
  line(b, ebx, eby, hbx, hby, Math.max(2, bulk - 1), 4);
  brush(b, hbx, hby, 2, 2);
  // Cape/scarf behind the body
  if (build.accessory === 'cape') {
    line(b, nx - 1, ny + 1, px - 5, py + 4, 3, 5);
  }
  // Torso
  line(b, nx, ny, px, py, bulk + 2, 3);
  if (!lying) line(b, nx + 1, ny + 1, px + 1, py - 2, 1, 7);
  // Belt
  if (build.accessory === 'belt' || build.accessory === 'scarf' || !build.accessory) brush(b, px, py - 1, bulk + 2, 6);
  // Front leg (pants = secondary)
  line(b, px, py, kfx, kfy, bulk, 5);
  line(b, kfx, kfy, ffx, ffy, bulk, 5);
  brush(b, ffx + 1, ffy, 2, 1);
  // Head
  disc(b, hx, hy, hr - 1, 2);
  // Hair
  const hair = build.hair ?? 'spiky';
  if (hair === 'spiky') {
    for (let i = -hr + 1; i <= hr - 1; i += 2) line(b, hx + i, hy - hr + 1, hx + i - 1, hy - hr - 2, 1, 6);
    line(b, hx - hr + 1, hy - hr + 1, hx + hr - 1, hy - hr + 1, 2, 6);
    put(b, hx - hr, hy - 1, 6);
  } else if (hair === 'long') {
    line(b, hx - hr + 1, hy - hr + 1, hx + hr - 2, hy - hr + 1, 2, 5);
    line(b, hx - hr + 1, hy - hr + 2, hx - hr, hy + hr + 3, 2, 5);
  } else if (hair === 'ponytail') {
    line(b, hx - hr + 1, hy - hr + 1, hx + hr - 2, hy - hr + 1, 2, 7);
    line(b, hx - hr, hy - 1, hx - hr - 4, hy + 2, 2, 7);
  } else if (hair === 'hood') {
    disc(b, hx - 1, hy - 1, hr, 3);
    disc(b, hx + 1, hy + 1, hr - 2, 2);
  } else if (hair === 'crest') {
    line(b, hx - 2, hy - hr, hx + 2, hy - hr - 3, 2, 6);
  }
  // Eye (facing right)
  put(b, hx + Math.max(1, hr - 2), hy - 1, 1);
  // Scarf at the neck
  if (build.accessory === 'scarf') {
    line(b, nx - 1, ny, nx + 2, ny, 2, 6);
    line(b, nx - 1, ny, nx - 5, ny + 2, 1, 6);
  }
  // Front arm (primary) + hand (skin)
  line(b, nx, ny + 1, efx, efy, Math.max(2, bulk - 1), 3);
  line(b, efx, efy, hfx, hfy, Math.max(2, bulk - 1), 3);
  brush(b, hfx, hfy, 2, 2);
  outline(b);
  return b;
}

/** Simple indexed effect sprites (projectiles etc.). */
export function drawFx(name: string): Buf | null {
  const b = new Uint8Array(CELL * CELL);
  const phase = name.endsWith('1') ? 1 : 0;
  if (name.startsWith('fx_fireball')) {
    disc(b, 16, 16, 5, 3);
    disc(b, 17 + phase, 16, 3, 7);
    disc(b, 18, 16, 1, 6);
    line(b, 10, 14 + phase, 6, 13 + phase * 2, 2, 4);
    line(b, 10, 18 - phase, 7, 19, 1, 4);
  } else if (name.startsWith('fx_gale')) {
    for (let i = 0; i < 6; i++) put(b, 18 + (i >> 1), 11 + i * 2 - phase, 7);
    line(b, 19, 10, 21, 16, 2, 5);
    line(b, 21, 16, 19, 22, 2, 5);
    line(b, 12, 14 + phase, 16, 15, 1, 3);
    line(b, 12, 18 - phase, 16, 17, 1, 3);
  } else if (name.startsWith('fx_tornado')) {
    for (let y = 2; y < 31; y++) {
      const w = 2 + Math.floor((31 - y) / 4);
      const off = Math.round(Math.sin((y + phase * 3) / 3) * 2);
      line(b, 16 - w + off, y, 16 + w + off, y, 1, y % 3 === phase ? 7 : 5);
    }
  } else if (name.startsWith('fx_orb')) {
    disc(b, 16, 16, 5, 3);
    disc(b, 15, 15, 3, 5);
    put(b, 14 + phase, 14, 7);
    put(b, 15, 13 + phase, 7);
  } else if (name.startsWith('fx_icicle')) {
    line(b, 10, 16, 22, 16, 3, 3);
    line(b, 22, 16, 25, 16, 1, 5);
    line(b, 11 + phase, 15, 19, 15, 1, 7);
  } else return null;
  outline(b);
  return b;
}

function parseColor(hex: string): [number, number, number, number] {
  return parseHex(hex);
}

export type PaletteVariant = { kind: 'palette'; id: string } | { kind: 'flash' } | { kind: 'tint'; color: string; alpha: number };

type AtlasRegistry = { atlases: Map<string, AtlasJson & { imageUrl: string }> };

/** Sprite storage + render cache for procedural (indexed CLUT) and sheet (RGBA + colour swaps) sprites. */
export class SpriteBank {
  private indexed = new Map<string, Buf>();
  private rendered = new Map<string, HTMLCanvasElement | null>();
  private colorCache = new Map<string, Array<[number, number, number, number]>>();
  private sheets = new Map<string, AtlasSource>();
  private mapCache = new Map<string, Map<number, number>>();
  readonly sheet = new SheetSprites((id) => this.sheets.get(id));
  stats = { indexed: 0, rendered: 0, atlases: 0 };

  /** Load every atlas image of the registry (call once at boot, before rendering). */
  async preload(registry: AtlasRegistry, onError: (id: string, err: Error) => void = () => {}): Promise<void> {
    await Promise.all(
      [...registry.atlases.values()].map(async (a) => {
        try {
          const img = new Image();
          img.src = a.imageUrl;
          await img.decode();
          const cv = document.createElement('canvas');
          cv.width = img.width;
          cv.height = img.height;
          const g = cv.getContext('2d', { willReadFrequently: true })!;
          g.drawImage(img, 0, 0);
          const data = g.getImageData(0, 0, img.width, img.height);
          this.setAtlas(a, { w: img.width, h: img.height, data: new Uint32Array(data.data.buffer.slice(0)) });
        } catch (e) {
          onError(a.id, e as Error);
          this.setAtlas(a, null);
        }
      }),
    );
  }

  /** Provide atlas pixels directly (tests, tools, hot reload). */
  setAtlas(json: AtlasJson, pixels: SheetPixels | null): void {
    this.sheets.set(json.id, { json, pixels });
    this.sheet.clear();
    this.rendered.clear();
    this.stats.atlases = this.sheets.size;
  }

  private indexedFor(c: CompiledCharacter, sprite: string): Buf | null {
    const key = `${c.id}|${sprite}`;
    let b = this.indexed.get(key);
    if (b) return b;
    if (sprite.startsWith('fx_')) b = drawFx(sprite) ?? undefined;
    else if (c.sprite.type === 'procedural') {
      const pose = POSES[sprite] ?? POSES['idle0']!;
      b = drawProceduralPose(pose, c.sprite.build);
    }
    if (!b) return null;
    this.indexed.set(key, b);
    this.stats.indexed = this.indexed.size;
    return b;
  }

  /** Register indexed pixels for a procedural character (tests / tools). */
  putIndexed(charId: string, sprite: string, pixels: Uint8Array): void {
    this.indexed.set(`${charId}|${sprite}`, pixels);
  }

  private colors(c: CompiledCharacter, v: PaletteVariant): Array<[number, number, number, number]> {
    const key = v.kind === 'palette' ? `${c.id}|p|${v.id}` : v.kind === 'flash' ? 'flash' : `tint|${v.color}|${v.alpha}`;
    let cols = this.colorCache.get(key);
    if (cols) return cols;
    if (v.kind === 'palette') {
      const p = c.palettes.find((x) => x.id === v.id) ?? c.palettes[0]!;
      cols = (p.colors ?? ['#00000000', '#ffffff']).map(parseColor);
    } else if (v.kind === 'flash') {
      cols = Array.from({ length: 256 }, (_, i) => (i === 0 ? [0, 0, 0, 0] : [255, 255, 255, 255]) as [number, number, number, number]);
    } else {
      const [r, g, b] = parseColor(v.color);
      const a = Math.round(v.alpha * 255);
      cols = Array.from({ length: 256 }, (_, i) => (i === 0 ? [0, 0, 0, 0] : [r, g, b, i === 1 ? a : Math.round(a * 0.7)]) as [number, number, number, number]);
    }
    this.colorCache.set(key, cols);
    return cols;
  }

  private swapMap(c: CompiledCharacter, paletteId: string): Map<number, number> {
    const key = `${c.id}|${paletteId}`;
    let m = this.mapCache.get(key);
    if (!m) {
      const p = c.palettes.find((x) => x.id === paletteId) ?? c.palettes[0];
      m = colorMap(p?.map);
      this.mapCache.set(key, m);
    }
    return m;
  }

  /** Pivot of a sprite (where its feet / centre sit), honouring sheet cells. */
  pivot(c: CompiledCharacter, sprite: string): [number, number] {
    if (c.sprite.type === 'sheet') {
      const p = this.sheet.pix(c, sprite);
      if (p) return [p.px, p.py];
    }
    if (sprite.startsWith('fx')) return FX_PIVOTS[sprite] ?? [16, 16];
    return [16, 31];
  }

  /** Pivot of an animation frame: the frame's override or the sprite's own. */
  framePivot(c: CompiledCharacter, fr: { sprite: string; pivotSet?: boolean; pivotX: number; pivotY: number }): [number, number] {
    return fr.pivotSet ? [fr.pivotX, fr.pivotY] : this.pivot(c, fr.sprite);
  }

  /** Get (and cache) a rendered canvas for a sprite in a palette variant. */
  get(c: CompiledCharacter, sprite: string, v: PaletteVariant): HTMLCanvasElement | null {
    const vk = v.kind === 'palette' ? v.id : v.kind === 'flash' ? '#flash' : `#t${v.color}${v.alpha}`;
    const key = `${c.id}|${sprite}|${vk}`;
    if (this.rendered.has(key)) return this.rendered.get(key)!;
    const cv = c.sprite.type === 'sheet' ? this.renderSheet(c, this.sheet.pix(c, sprite), v) : this.renderIndexed(c, sprite, v);
    this.rendered.set(key, cv);
    this.stats.rendered = this.rendered.size;
    return cv;
  }

  /** A raw atlas cell (stage props, hazards) with its pivot. */
  cell(atlasId: string, name: string): { img: HTMLCanvasElement; px: number; py: number } | null {
    const key = `@${atlasId}|${name}`;
    const fake = { id: `@${atlasId}`, sprite: { type: 'sheet', atlas: atlasId } } as unknown as CompiledCharacter;
    const pix = this.sheet.pix(fake, name);
    if (!pix) return null;
    let img = this.rendered.get(key);
    if (img === undefined) {
      img = this.renderSheet(fake, pix, { kind: 'palette', id: '' });
      this.rendered.set(key, img);
    }
    return img ? { img, px: pix.px, py: pix.py } : null;
  }

  /** Small portrait for grids and lobby cards (32x32). */
  icon(c: CompiledCharacter, v: PaletteVariant): HTMLCanvasElement | null {
    if (c.sprite.type !== 'sheet') return this.get(c, 'idle0', v);
    const vk = v.kind === 'palette' ? v.id : v.kind === 'flash' ? '#flash' : `#t${v.color}${v.alpha}`;
    const key = `${c.id}|#icon|${vk}`;
    if (this.rendered.has(key)) return this.rendered.get(key)!;
    const cv = this.renderSheet(c, this.sheet.icon(c), v);
    this.rendered.set(key, cv);
    return cv;
  }

  /** The character's emblem (cutie mark) if its sprite data names one. */
  emblem(c: CompiledCharacter): HTMLCanvasElement | null {
    if (c.sprite.type !== 'sheet' || !c.sprite.emblem) return null;
    return this.get(c, c.sprite.emblem, { kind: 'palette', id: c.palettes[0]!.id });
  }

  /** Trail / aura colour for a palette. */
  accent(c: CompiledCharacter, paletteId: string): string {
    const p = c.palettes.find((q) => q.id === paletteId) ?? c.palettes[0];
    if (p?.accent) return p.accent;
    if (c.sprite.type === 'sheet') return c.sprite.anchors?.magic ?? '#ffffff';
    return p?.colors?.[7] ?? '#ffffff';
  }

  /** The most common colours of the idle pose in a palette (for palette swatches). */
  swatch(c: CompiledCharacter, paletteId: string, n = 4): string[] {
    const p = c.palettes.find((q) => q.id === paletteId) ?? c.palettes[0]!;
    if (c.sprite.type !== 'sheet') return (p.colors ?? []).slice(2, 2 + n);
    const idle = this.sheet.pix(c, 'idle0');
    if (!idle) return [];
    return colorsOf([recolor(idle, this.swapMap(c, p.id))])
      .filter((col) => (col & 0xffffff) !== 0)
      .slice(0, n)
      .map(rgba32ToHex);
  }

  private renderIndexed(c: CompiledCharacter, sprite: string, v: PaletteVariant): HTMLCanvasElement | null {
    const idx = this.indexedFor(c, sprite);
    if (!idx) return null;
    const cols = this.colors(c, v);
    const cv = document.createElement('canvas');
    cv.width = CELL;
    cv.height = CELL;
    const g = cv.getContext('2d')!;
    const img = g.createImageData(CELL, CELL);
    for (let i = 0; i < idx.length; i++) {
      const ci = idx[i]!;
      if (ci === 0) continue;
      const col = cols[ci] ?? cols[1] ?? [255, 0, 255, 255];
      img.data[i * 4] = col[0];
      img.data[i * 4 + 1] = col[1];
      img.data[i * 4 + 2] = col[2];
      img.data[i * 4 + 3] = col[3];
    }
    g.putImageData(img, 0, 0);
    return cv;
  }

  private renderSheet(c: CompiledCharacter, pix: Pix | null, v: PaletteVariant): HTMLCanvasElement | null {
    if (!pix || pix.w <= 0 || pix.h <= 0) return null;
    let src = pix;
    if (v.kind === 'palette' && c.palettes) src = recolor(pix, this.swapMap(c, v.id));
    const cv = document.createElement('canvas');
    cv.width = src.w;
    cv.height = src.h;
    const g = cv.getContext('2d')!;
    const img = g.createImageData(src.w, src.h);
    const out = new Uint32Array(img.data.buffer);
    if (v.kind === 'palette') out.set(src.data);
    else {
      const [r, gg, b] = v.kind === 'flash' ? [255, 255, 255] : parseColor(v.color);
      const a = v.kind === 'flash' ? 255 : Math.round(v.alpha * 255);
      const col = ((a << 24) | (b << 16) | (gg << 8) | r) >>> 0;
      for (let i = 0; i < src.data.length; i++) if (src.data[i]) out[i] = col;
    }
    g.putImageData(img, 0, 0);
    return cv;
  }

  /**
   * Draw a sprite with its pivot (feet) at (x, y). `scale` is for the small
   * procedural sprites; sheet sprites (already ~50px tall) use `sheetScale`.
   */
  drawAt(
    g: CanvasRenderingContext2D, c: CompiledCharacter, sprite: string, v: PaletteVariant,
    x: number, y: number, scale: number, opts: { flip?: boolean; sheetScale?: number } = {},
  ): void {
    const img = this.get(c, sprite, v);
    if (!img) return;
    const z = c.sprite.type === 'sheet' ? opts.sheetScale ?? Math.max(1, Math.round(scale * 0.67)) : scale;
    const [pvx, pvy] = this.pivot(c, sprite);
    g.imageSmoothingEnabled = false;
    const dw = Math.round(img.width * z);
    const dh = Math.round(img.height * z);
    const top = Math.round(y - pvy * z);
    if (opts.flip) {
      g.save();
      g.translate(Math.round(x), 0);
      g.scale(-1, 1);
      g.drawImage(img, Math.round(-pvx * z), top, dw, dh);
      g.restore();
    } else g.drawImage(img, Math.round(x - pvx * z), top, dw, dh);
  }

  /** Pre-warm the render cache for a character's palettes (avoids hitches). */
  prewarm(c: CompiledCharacter, paletteIds: string[], sprites: string[]): void {
    for (const p of paletteIds) for (const s of sprites) this.get(c, s, { kind: 'palette', id: p });
  }
}
