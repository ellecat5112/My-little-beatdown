/**
 * Shared types and drawing helpers for the scripted super cutscenes
 * (cinematics.ts for Twilight, cineMane.ts for the rest of the Mane 6).
 */
import type { CompiledCharacter, FighterState } from '../sim/types';
import type { SpriteBank } from './sprites';
import type { VfxManager } from './vfx';

export interface CineEnv {
  g: CanvasRenderingContext2D;
  /** Stage px -> screen px. */
  sx(x: number): number;
  sy(y: number): number;
  sprites: SpriteBank;
  vfx: VfxManager;
  self: FighterState;
  char: CompiledCharacter;
  /** The held victim (or the nearest opponent), if any. */
  target: FighterState | null;
  /** Frames since the state began (simulation time). */
  t: number;
  /** Seconds of wall-clock time (for idle shimmer during super freeze). */
  time: number;
  /** Index of the current animation frame. */
  frameIndex: number;
  /** True exactly once when `t` reaches `n` (for one-shot particles and shakes). */
  at(n: number): boolean;
  /** Settings from the state's `cineParams` (cutscene templates), or {}. */
  params: Record<string, unknown>;
  /** How long the victim is held (the state's throw holdFrames), for templates that scale to it. */
  hold: number;
  /** The attacker's current palette id. */
  palette: string;
  /** Horn tip in stage px. */
  horn(): [number, number];
  /** Current frame's hit boxes in stage px, facing applied: [x0, y0, x1, y1]. */
  hitBoxes(): Array<[number, number, number, number]>;
}

/** How the cutscene changes the way a fighter is drawn this frame. */
export interface FighterFx {
  /** Not drawn at all (shadow included). */
  hide?: boolean;
  /** Offset in stage px. */
  dx?: number;
  dy?: number;
  /** Rotation in radians about the feet. */
  rot?: number;
  /** Squash and stretch [scaleX, scaleY] about the feet. */
  squash?: [number, number];
  /** Solid colour laid over the sprite (e.g. charred black), 0..1. */
  tint?: string;
  tintAlpha?: number;
  alpha?: number;
}

export interface Cinematic {
  /** Drawn behind the fighters. */
  back?(e: CineEnv): void;
  /** Drawn in front of the fighters. */
  front?(e: CineEnv): void;
  /** Squash and stretch of the victim, [scaleX, scaleY] about the feet. */
  squash?(e: CineEnv): [number, number] | null;
  /** How the victim is drawn (overrides `squash`). */
  victim?(e: CineEnv): FighterFx | null;
  /** How the attacker is drawn. */
  self?(e: CineEnv): FighterFx | null;
  /** Black bars and no HUD while it plays. */
  letterbox?: boolean;
}

export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOut = (t: number) => 1 - (1 - t) * (1 - t);

// ------------------------------------------------------ pixel-art upscaling

const bigCache = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

/** Scale2x twice (4x) without inventing colours: smooth giant pixel art. */
export function epx4(src: HTMLCanvasElement): HTMLCanvasElement {
  const hit = bigCache.get(src);
  if (hit) return hit;
  let w = src.width;
  let h = src.height;
  let data = new Uint32Array(src.getContext('2d')!.getImageData(0, 0, w, h).data.buffer.slice(0));
  for (let pass = 0; pass < 2; pass++) {
    const out = new Uint32Array(w * h * 4);
    const get = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : data[y * w + x]!);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const P = get(x, y), A = get(x, y - 1), B = get(x + 1, y), C = get(x - 1, y), D = get(x, y + 1);
        let e1 = P, e2 = P, e3 = P, e4 = P;
        if (C === A && C !== D && A !== B) e1 = A;
        if (A === B && A !== C && B !== D) e2 = B;
        if (D === C && D !== B && C !== A) e3 = C;
        if (B === D && B !== A && D !== C) e4 = D;
        const i = y * 2 * (w * 2) + x * 2;
        out[i] = e1;
        out[i + 1] = e2;
        out[i + w * 2] = e3;
        out[i + w * 2 + 1] = e4;
      }
    }
    data = out;
    w *= 2;
    h *= 2;
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const img = new ImageData(new Uint8ClampedArray(data.buffer), w, h);
  c.getContext('2d')!.putImageData(img, 0, 0);
  bigCache.set(src, c);
  return c;
}

/** Draw an atlas cell with its feet (pivot) at screen x,y, scaled and rotated. */
export function drawCell(e: CineEnv, name: string, x: number, y: number, scale: number, facing: number, rot = 0, alpha = 1): boolean {
  const cell = e.sprites.cell('equestria', name);
  if (!cell) return false;
  const { g } = e;
  const big = scale >= 1.75;
  const img = big ? epx4(cell.img) : cell.img;
  const k = big ? scale / 4 : scale;
  const pk = big ? 4 : 1;
  g.save();
  g.globalAlpha = alpha;
  g.translate(Math.round(x), Math.round(y));
  if (rot) g.rotate(rot);
  g.scale(facing * k, k);
  g.drawImage(img, -cell.px * pk, -cell.py * pk);
  g.restore();
  return true;
}

export function beam(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, width: number, colors: string[], jitter: number): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const ang = Math.atan2(y1 - y0, x1 - x0);
  g.save();
  g.translate(x0, y0);
  g.rotate(ang);
  colors.forEach((c, i) => {
    const wv = Math.max(1, Math.round(width * (1 - i / colors.length) + (Math.random() - 0.5) * jitter));
    g.fillStyle = c;
    g.fillRect(0, -wv / 2, len, wv);
  });
  g.restore();
}

