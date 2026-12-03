/**
 * Scripted cutscenes for cinematic moves (presentation only).
 *
 * A move state names its cutscene with `"cinematic": "<name>"`. While a
 * fighter is in that state, the match renderer calls the cutscene with the
 * state's frame counter, so the drawing follows the simulation exactly
 * (rollback, replays and seeking all show the same thing). Nothing here
 * feeds back into the simulation: damage, timing and the hold on the victim
 * come from the move data (see twilight.json, `tw_spike_cine`).
 *
 * Camera zoom comes from the animation frames (`"camera"`), red range boxes
 * from `"telegraph"`; both are drawn by the renderer itself.
 */
import { fpToPx } from '../core/fixed';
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
  /** Horn tip in stage px. */
  horn(): [number, number];
  /** Current frame's hit boxes in stage px, facing applied: [x0, y0, x1, y1]. */
  hitBoxes(): Array<[number, number, number, number]>;
}

export interface Cinematic {
  /** Drawn behind the fighters. */
  back?(e: CineEnv): void;
  /** Drawn in front of the fighters. */
  front?(e: CineEnv): void;
  /** Squash and stretch of the victim, [scaleX, scaleY] about the feet. */
  squash?(e: CineEnv): [number, number] | null;
  /** Black bars and no HUD while it plays. */
  letterbox?: boolean;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);

// ------------------------------------------------------ pixel-art upscaling

const bigCache = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

/** Scale2x twice (4x) without inventing colours: smooth giant pixel art. */
function epx4(src: HTMLCanvasElement): HTMLCanvasElement {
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
function drawCell(e: CineEnv, name: string, x: number, y: number, scale: number, facing: number, rot = 0, alpha = 1): boolean {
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

function beam(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, width: number, colors: string[], jitter: number): void {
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

// ------------------------------------------------ Twilight: Spike's growth

/*
 * "Hatch the egg!" A filly's magic surge once turned baby Spike into a
 * dragon so big his head went through the roof. Timeline (state frames of
 * tw_spike_cine, see twilight.json):
 *   0-30    Twilight tosses Spike in front of the opponent
 *   30-44   Spike lands, dizzy
 *   44-96   Twilight charges her horn (camera pushes in on her)
 *   96-112  the surge beam hits Spike (white flash)
 *   112-148 Spike grows into a giant dragon (camera pulls back out)
 *   148-168 giant Spike rises up over the opponent ...
 *   168-200 ... and slams down on them
 *   200-214 poof: Spike is small again, the opponent flies out of the crater
 */
const SPIKE = {
  land: 30,
  charge: 44,
  fire: 96,
  grow: 112,
  grown: 148,
  slam: 168,
  shrink: 200,
  gone: 214,
} as const;

function spikeSpot(e: CineEnv): { a: number; v: number; s: number; dir: number } {
  const a = fpToPx(e.self.x);
  const dir = e.self.facing;
  const v = e.target ? fpToPx(e.target.x) : a + dir * 60;
  return { a, v, s: v - dir * 20, dir };
}

/** Giant Spike's scale at state frame t. */
function spikeScale(t: number): number {
  if (t < SPIKE.grow) return 1;
  if (t < SPIKE.grown) {
    // Grows in pulses, like the show: pop, pop, POP.
    const p = (t - SPIKE.grow) / (SPIKE.grown - SPIKE.grow);
    const steps = Math.floor(p * 6) / 6;
    const wobble = Math.sin(t * 1.3) * 0.08 * (1 - p);
    return 1 + 3.6 * easeOut(lerp(steps, p, 0.5)) + wobble;
  }
  if (t < SPIKE.shrink) return 4.6;
  return 1;
}

const spikeGrowth: Cinematic = {
  letterbox: true,
  squash(e) {
    const t = e.t;
    if (t < SPIKE.slam) return t >= SPIKE.grown ? [1 + 0.05 * Math.sin(t), 1] : null;
    if (t < SPIKE.shrink) {
      const p = clamp01((t - SPIKE.slam) / 4);
      return [lerp(1, 1.8, p), lerp(1, 0.18, p)];
    }
    if (t < SPIKE.gone) return [lerp(1.8, 1, clamp01((t - SPIKE.shrink) / 6)), lerp(0.18, 1, clamp01((t - SPIKE.shrink) / 6))];
    return null;
  },
  back(e) {
    const t = e.t;
    const { g } = e;
    const { s } = spikeSpot(e);
    // Magic glow on the floor while he grows.
    if (t >= SPIKE.fire && t < SPIKE.shrink) {
      const r = 10 + spikeScale(t) * 14;
      g.globalAlpha = 0.35 + 0.15 * Math.sin(t * 0.8);
      g.fillStyle = '#e070ff';
      g.beginPath();
      g.ellipse(e.sx(s), e.sy(0), r, r / 5, 0, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
  },
  front(e) {
    const t = e.t;
    const { g, vfx } = e;
    const { a, v, s, dir } = spikeSpot(e);
    const [hx, hy] = e.horn();

    // ---- 1. the toss
    if (t < SPIKE.land) {
      const p = t / SPIKE.land;
      const x = lerp(a - dir * 4, s, p);
      const y = lerp(-46, 0, p) - Math.sin(p * Math.PI) * 52;
      drawCell(e, 'spike.walk1', e.sx(x), e.sy(y), 1, dir, dir * p * Math.PI * 4);
      // Twilight's levitation trail.
      vfx.puff(x + (Math.random() - 0.5) * 12, y - 18 + (Math.random() - 0.5) * 12, 0, -0.3, Math.random() < 0.5 ? '#e070ff' : '#ffffff', 14);
      return;
    }
    if (e.at(SPIKE.land)) vfx.spawn('dust', s, 0, 0);

    // ---- 2. dizzy Spike + the horn charge
    if (t < SPIKE.grow) {
      const dizzy = t < SPIKE.charge + 20 ? Math.sin(t * 0.7) * 0.12 : 0;
      drawCell(e, 'spike.stand', e.sx(s), e.sy(0), 1, -dir, dizzy);
      if (t < SPIKE.charge + 20) {
        // Little stars circling his head.
        for (let i = 0; i < 3; i++) {
          const ang = t * 0.25 + (i * Math.PI * 2) / 3;
          g.fillStyle = '#ffe066';
          g.fillRect(e.sx(s + Math.cos(ang) * 9), e.sy(-40 + Math.sin(ang) * 3), 2, 2);
        }
      }
    }
    if (t >= SPIKE.charge && t < SPIKE.fire) {
      const p = (t - SPIKE.charge) / (SPIKE.fire - SPIKE.charge);
      const sx = e.sx(hx);
      const sy = e.sy(hy);
      // Rings collapsing onto the horn, faster and brighter as it charges.
      for (let i = 0; i < 3; i++) {
        const k = ((t * (1 + p * 2) + i * 10) % 30) / 30;
        g.strokeStyle = i === 0 ? '#ffffff' : '#e070ff';
        g.globalAlpha = 0.4 + 0.6 * k;
        g.lineWidth = 1;
        g.beginPath();
        g.arc(sx + 0.5, sy + 0.5, (1 - k) * (30 + 20 * p), 0, Math.PI * 2);
        g.stroke();
      }
      g.globalAlpha = 1;
      g.fillStyle = '#ffffff';
      const r = 2 + p * 6 + Math.sin(t) * 1;
      g.beginPath();
      g.arc(sx + 0.5, sy + 0.5, r, 0, Math.PI * 2);
      g.fill();
      // Sparkles pulled into the horn.
      for (let i = 0; i < 2; i++) {
        const ang = Math.random() * Math.PI * 2;
        const d = 30 + Math.random() * 30;
        vfx.puff(hx + Math.cos(ang) * d, hy + Math.sin(ang) * d, -Math.cos(ang) * d / 14, -Math.sin(ang) * d / 14, Math.random() < 0.5 ? '#ffffff' : '#ff9ef0', 14);
      }
      if (e.at(SPIKE.charge + 30)) vfx.shake(2, 'h');
    }

    // ---- 3. the surge beam
    if (t >= SPIKE.fire && t < SPIKE.grow + 6) {
      const tx = s;
      const ty = -22 * spikeScale(t);
      const fade = t < SPIKE.grow ? 1 : 1 - (t - SPIKE.grow) / 6;
      g.globalAlpha = fade;
      beam(g, e.sx(hx), e.sy(hy), e.sx(tx), e.sy(ty), 12, ['#7a2aa0', '#e070ff', '#ffb0ff', '#ffffff'], 3);
      g.globalAlpha = 1;
      vfx.puff(tx + (Math.random() - 0.5) * 16, ty + (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, '#ffffff', 12, 2);
    }
    if (e.at(SPIKE.fire)) {
      vfx.screenFlashColor = '#ffffff';
      vfx.screenFlash = Math.max(vfx.screenFlash, Math.round((8 * vfx.settings.flash) / 1000));
      vfx.spawn('magicburst', s, -22, 0);
      vfx.shake(4, 'h');
    }

    // ---- 4. growth
    if (t >= SPIKE.grow && t < SPIKE.shrink) {
      const sc = spikeScale(t);
      let x = s;
      let y = 0;
      if (t >= SPIKE.grown && t < SPIKE.slam) {
        // Steps over the opponent, rising up ...
        const p = (t - SPIKE.grown) / (SPIKE.slam - SPIKE.grown);
        x = lerp(s, v, easeOut(p));
        y = -Math.sin(p * Math.PI * 0.5) * 26;
      } else if (t >= SPIKE.slam) {
        // ... and drops on them.
        x = v;
        y = 0;
      }
      const flick = t < SPIKE.grown && t % 6 < 2;
      drawCell(e, 'spike.stand', e.sx(x), e.sy(y), sc, -dir, 0, 1);
      if (flick) {
        // Growth pulses flash white.
        g.globalCompositeOperation = 'lighter';
        drawCell(e, 'spike.stand', e.sx(x), e.sy(y), sc, -dir, 0, 0.5);
        g.globalCompositeOperation = 'source-over';
      }
      if (t < SPIKE.grown && t % 6 === 0) {
        vfx.shake(3, 'v');
        vfx.spawn('sparkle', x, -sc * 12, 0);
      }
    }
    if (e.at(SPIKE.grown)) vfx.shake(5, 'v');
    if (e.at(SPIKE.slam)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.screenFlashColor = '#ffffff';
      vfx.screenFlash = Math.max(vfx.screenFlash, Math.round((6 * vfx.settings.flash) / 1000));
    }
    if (t >= SPIKE.slam && t < SPIKE.shrink && t % 8 === 0) vfx.spawn('dust', v + (Math.random() - 0.5) * 60, 0, 0);

    // ---- 5. poof: back to baby Spike, who wanders off dizzy
    if (e.at(SPIKE.shrink)) vfx.spawn('poof', v, 0, 0);
    if (t >= SPIKE.shrink && t < SPIKE.gone + 12) {
      const p = (t - SPIKE.shrink) / (SPIKE.gone + 12 - SPIKE.shrink);
      drawCell(e, 'spike.stand', e.sx(v - dir * 26 * p), e.sy(-Math.abs(Math.sin(p * 9)) * 6), 1, -dir, Math.sin(t * 0.6) * 0.15, 1 - clamp01((p - 0.7) / 0.3));
    }
  },
};

// ------------------------------------- Twilight: Supermassive Friendship Blast

const ELEMENTS = ['#ff9a2a', '#ff7ac8', '#3ab0ff', '#a070ff', '#ff3a3a', '#ff4af0'];
const RAINBOW = ['#ff3a3a', '#ff9a2a', '#ffe14a', '#4ad04a', '#3a9aff', '#9a4aff'];

function gem(g: CanvasRenderingContext2D, x: number, y: number, color: string, r: number): void {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x + r * 0.7, y);
  g.lineTo(x, y + r);
  g.lineTo(x - r * 0.7, y);
  g.closePath();
  g.fill();
  g.fillStyle = '#ffffff';
  g.fillRect(Math.round(x - 1), Math.round(y - r / 2), 1, 1);
}

/** Frames of the charge pose before the beam (after the super freeze); see a_blast. */
const BLAST_CHARGE = 16;

const friendshipBlast: Cinematic = {
  front(e) {
    const { g, vfx } = e;
    const [hx, hy] = e.horn();
    const boxes = e.hitBoxes();
    const dir = e.self.facing;
    if (boxes.length === 0 && e.frameIndex === 0) {
      // The six Elements orbit her, tighter and faster as the blast builds.
      const p = clamp01(e.t / BLAST_CHARGE);
      for (let i = 0; i < 6; i++) {
        const ang = e.time * (3 + p * 6) + (i * Math.PI * 2) / 6;
        const r = lerp(30, 10, p);
        gem(g, e.sx(hx + Math.cos(ang) * r), e.sy(hy + Math.sin(ang) * r * 0.6), ELEMENTS[i]!, 4);
      }
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(e.sx(hx) + 0.5, e.sy(hy) + 0.5, 3 + Math.sin(e.time * 30) + p * 3, 0, Math.PI * 2);
      g.fill();
      return;
    }
    if (boxes.length === 0) return;
    // The rainbow: six swirling bands around a white-hot core, as long as the hit box.
    const far = dir > 0 ? Math.max(...boxes.map((b) => b[2])) : Math.min(...boxes.map((b) => b[0]));
    const x0 = e.sx(hx);
    const x1 = e.sx(far);
    const cy = e.sy(hy);
    const step = dir > 0 ? 1 : -1;
    const grow = clamp01((e.t - BLAST_CHARGE + 1) / 8);
    const end = Math.round(lerp(x0, x1, grow));
    // Outer glow
    g.globalAlpha = 0.35;
    g.fillStyle = '#ffffff';
    g.fillRect(Math.min(x0, end), cy - 15, Math.abs(end - x0), 30);
    g.globalAlpha = 0.25;
    g.fillStyle = '#ffd0ff';
    g.fillRect(Math.min(x0, end), cy - 19, Math.abs(end - x0), 38);
    g.globalAlpha = 1;
    for (let x = x0; x !== end; x += step) {
      const d = Math.abs(x - x0);
      for (let i = 0; i < RAINBOW.length; i++) {
        const off = Math.sin(d * 0.12 - e.time * 18 + i * 1.05) * 10;
        g.fillStyle = RAINBOW[i]!;
        g.fillRect(x, Math.round(cy + off) - 2, 1, 4);
      }
    }
    g.fillStyle = '#ffffff';
    g.fillRect(Math.min(x0, end), cy - 3, Math.abs(end - x0), 6);
    // Muzzle flare and the leading edge.
    g.beginPath();
    g.arc(x0 + 0.5, cy + 0.5, 6 + Math.sin(e.time * 40) * 1.5, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(end + 0.5, cy + 0.5, 8 + Math.sin(e.time * 33) * 2, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 3; i++) {
      const px = lerp(hx, far, Math.random() * grow);
      vfx.puff(px, hy + (Math.random() - 0.5) * 18, step * Math.random() * 2, (Math.random() - 0.5) * 1.5, RAINBOW[(Math.random() * 6) | 0]!, 16, 2);
    }
    if (e.t % 4 === 0) vfx.shake(2, 'h');
  },
};

export const CINEMATICS: Record<string, Cinematic> = {
  spikeGrowth,
  friendshipBlast,
};
