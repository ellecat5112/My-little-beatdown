/**
 * Super cutscenes for Applejack, Rarity, Fluttershy, Pinkie Pie and Rainbow
 * Dash (presentation only, see cinematics.ts for the rules).
 *
 * Every one of them is the second half of a cinematic grab: the move's
 * startup state grabs the opponent inside its red box and switches to a
 * `*_cine` state that holds them in place for `hold` frames, then deals the
 * damage and launches them (see the character JSON). These functions only
 * draw what happens in between, from the cine state's frame counter `t`.
 *
 * Gore (blood, the red smear, the bloody pulp) follows the Cutscene Gore
 * setting: with it off, the same moments throw sparkles, stars and confetti.
 */
import { fpToPx } from '../core/fixed';
import { clamp01, easeOut, lerp, type CineEnv, type Cinematic } from './cineKit';
import { drawText, textWidth } from './font';
import { VW } from './screen';

export const TAU = Math.PI * 2;
export const easeIn = (t: number) => t * t;

/** Stable pseudo-random number in [0, 1) for index i (no flicker between frames). */
export function hash(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export interface Spot {
  /** Attacker x (stage px). */
  a: number;
  /** Victim x. */
  v: number;
  /** Attacker facing (+1 right). */
  dir: number;
}

export function spot(e: CineEnv): Spot {
  const a = fpToPx(e.self.x);
  const dir = e.self.facing;
  const v = e.target ? fpToPx(e.target.x) : a + dir * 80;
  return { a, v, dir };
}

export const gore = (e: CineEnv) => e.vfx.settings.gore;
const SOFT = ['#ffe066', '#ff7ac8', '#7ae0ff', '#ffffff', '#c08aff'];
const BLOOD = ['#c80018', '#e01020', '#900010', '#ff2a3a'];

/** Blood spray (or sparkles with gore off). */
export function bleed(e: CineEnv, x: number, y: number, n: number, force = 2, up = 1.5): void {
  const cols = gore(e) ? BLOOD : SOFT;
  for (let i = 0; i < n; i++) {
    const ang = Math.random() * TAU;
    const sp = Math.random() * force;
    e.vfx.puff(x + (Math.random() - 0.5) * 6, y + (Math.random() - 0.5) * 6, Math.cos(ang) * sp, Math.sin(ang) * sp - up, cols[i % cols.length]!, 26 + ((Math.random() * 14) | 0), gore(e) ? 2 : 1, 0.16);
  }
}

/** Grey ash drifting up and away. */
export function ash(e: CineEnv, x: number, y: number, n: number, wind = 0.6): void {
  for (let i = 0; i < n; i++) {
    const c = ['#3a3430', '#5a524c', '#8a8078', '#221c1a'][i % 4]!;
    e.vfx.puff(x + (Math.random() - 0.5) * 22, y - Math.random() * 30, wind * Math.random() + (Math.random() - 0.5) * 0.4, -0.2 - Math.random() * 0.8, c, 40 + ((Math.random() * 30) | 0), 2, -0.005);
  }
}

export function flame(e: CineEnv, x: number, y: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const c = ['#ffe066', '#ff9a2a', '#ff4a1a', '#ffffff'][i % 4]!;
    e.vfx.puff(x + (Math.random() - 0.5) * 20, y - Math.random() * 30, (Math.random() - 0.5) * 0.6, -0.6 - Math.random() * 1.2, c, 18 + ((Math.random() * 10) | 0), 2, -0.02);
  }
}

export function flashScreen(e: CineEnv, frames: number, color = '#ffffff'): void {
  e.vfx.screenFlashColor = color;
  e.vfx.screenFlash = Math.max(e.vfx.screenFlash, Math.round((frames * e.vfx.settings.flash) / 1000));
}

export function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  g.fillStyle = color;
  g.beginPath();
  g.arc(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.max(0.5, r), 0, TAU);
  g.fill();
}

export function oval(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string, rot = 0): void {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.max(0.5, rx), Math.max(0.5, ry), rot, 0, TAU);
  g.fill();
}

export function rect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  g.fillStyle = color;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/** A character sprite (any of its frames) in a palette, feet at stage x,y. */
export function drawChar(e: CineEnv, sprite: string, x: number, y: number, facing: number, palette = 'default', alpha = 1, rot = 0): void {
  const img = e.sprites.get(e.char, sprite, { kind: 'palette', id: palette });
  if (!img) return;
  const [pvx, pvy] = e.sprites.pivot(e.char, sprite);
  const { g } = e;
  g.save();
  g.globalAlpha = alpha;
  g.translate(e.sx(x), e.sy(y));
  if (rot) g.rotate(rot);
  g.scale(facing, 1);
  g.drawImage(img, -pvx, -pvy);
  g.restore();
}

/** A Wonderbolt: Dash's frame in the navy flight suit, ice-blue mane, goggles and a lightning stripe. */
function wonderbolt(e: CineEnv, sprite: string, x: number, y: number, facing: number): void {
  drawChar(e, sprite, x, y, facing, 'flightsuit');
  const { g } = e;
  const X = (dx: number) => e.sx(x + facing * dx);
  const Y = (dy: number) => e.sy(y + dy);
  // Yellow lightning stripe down the flank
  g.strokeStyle = '#ffd030';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(X(-10), Y(-22));
  g.lineTo(X(-2), Y(-18));
  g.lineTo(X(-5), Y(-15));
  g.lineTo(X(6), Y(-12));
  g.stroke();
  // Goggles: dark strap, amber lens with a glint
  rect(g, Math.min(X(9), X(19)), Y(-37), 10, 1, '#2a2a3a');
  rect(g, Math.min(X(14), X(20)), Y(-38), 6, 4, '#202838');
  rect(g, Math.min(X(15), X(19)), Y(-37), 4, 2, '#ffb030');
  rect(g, X(facing > 0 ? 18 : 16), Y(-37), 1, 1, '#ffffff');
}

// ================================================================== props

function apple(g: CanvasRenderingContext2D, x: number, y: number, r = 3, rot = 0): void {
  disc(g, x, y, r, '#c8121e');
  disc(g, x - r * 0.35, y - r * 0.35, Math.max(0.6, r * 0.35), '#ff6a6a');
  const sx = Math.round(x + Math.sin(rot) * r);
  const sy = Math.round(y - Math.cos(rot) * r);
  rect(g, sx, sy - 2, 1, 2, '#5a3416');
  rect(g, sx + 1, sy - 2, 2, 1, '#3aa040');
}

function appleTree(g: CanvasRenderingContext2D, x: number, gy: number, grow: number, sway: number, seed: number): void {
  if (grow <= 0) return;
  const h = 110 * easeOut(grow);
  const tw = 4 + 6 * grow;
  // Trunk with a darker side and two branches.
  g.fillStyle = '#7a4a24';
  g.beginPath();
  g.moveTo(x - tw, gy);
  g.lineTo(x - tw * 0.5 + sway * 0.3, gy - h);
  g.lineTo(x + tw * 0.5 + sway * 0.3, gy - h);
  g.lineTo(x + tw, gy);
  g.fill();
  rect(g, x + tw * 0.2, gy - h * 0.9, Math.max(1, tw * 0.4), h * 0.9, '#5a3418');
  rect(g, x - tw - 4, gy - 3, tw * 2 + 8, 3, '#5a3418');
  // Canopy
  const cy = gy - h;
  const cr = 10 + 34 * easeOut(grow);
  const blobs: Array<[number, number, number, string]> = [
    [0, -6, 1, '#2f8a3a'],
    [-0.75, 0.15, 0.7, '#2f8a3a'],
    [0.75, 0.1, 0.72, '#2f8a3a'],
    [-0.35, -0.45, 0.68, '#3fa848'],
    [0.4, -0.5, 0.66, '#3fa848'],
    [0, -0.2, 0.6, '#57c05c'],
  ];
  for (const [bx, by, br, c] of blobs) disc(g, x + bx * cr + sway, cy + by * cr, br * cr * 0.8, c);
  if (grow > 0.6) {
    const n = Math.round(14 * (grow - 0.6) / 0.4);
    for (let i = 0; i < n; i++) {
      const ang = hash(seed + i) * TAU;
      const d = Math.sqrt(hash(seed + i + 50)) * cr * 0.85;
      apple(g, x + Math.cos(ang) * d + sway, cy - cr * 0.2 + Math.sin(ang) * d * 0.7, 2.5);
    }
  }
}

function appleCart(g: CanvasRenderingContext2D, x: number, y: number, w = 56): void {
  const h = w * 0.36;
  // Heap of apples
  for (let i = 0; i < 26; i++) {
    const px = x - w * 0.45 + hash(i + 900) * w * 0.9;
    const py = y - h - 2 - hash(i + 950) * 9 * (1 - Math.abs(px - x) / (w * 0.55));
    apple(g, px, py, 3);
  }
  // Box with planks
  rect(g, x - w / 2, y - h, w, h, '#8a5428');
  for (let i = 1; i < 4; i++) rect(g, x - w / 2, y - h + (h * i) / 4, w, 1, '#5a3418');
  rect(g, x - w / 2, y - h, 3, h, '#5a3418');
  rect(g, x + w / 2 - 3, y - h, 3, h, '#5a3418');
  // Wheels
  for (const wx of [x - w * 0.3, x + w * 0.3]) {
    disc(g, wx, y, h * 0.42, '#3a2414');
    disc(g, wx, y, h * 0.28, '#a07040');
    disc(g, wx, y, 2, '#3a2414');
  }
  rect(g, x + w / 2, y - h * 0.6, 14, 2, '#5a3418');
}

function bear(g: CanvasRenderingContext2D, x: number, gy: number, dir: number, pose: number, t: number, s = 1): void {
  const fur = '#6a3e1e';
  const dark = '#4a2a12';
  const snout = '#b07a44';
  const bob = Math.round(Math.sin(t * 0.5) * 1);
  const k = (n: number) => n * s;
  // Legs
  rect(g, x - k(14), gy - k(10), k(7), k(10), dark);
  rect(g, x + k(7), gy - k(10), k(7), k(10), dark);
  // Body
  oval(g, x, gy - k(18) + bob, k(20), k(13), fur);
  oval(g, x - dir * k(4), gy - k(22) + bob, k(12), k(8), '#7a4a24');
  // Head
  const hx = x + dir * k(18);
  const hy = gy - k(28) + bob;
  disc(g, hx, hy, k(9), fur);
  disc(g, hx - dir * k(5), hy - k(8), k(3), fur);
  disc(g, hx + dir * k(4), hy - k(8), k(3), fur);
  oval(g, hx + dir * k(7), hy + k(2), k(5), k(4), snout);
  rect(g, hx + dir * k(10) - 1, hy, 2, 2, '#111111');
  rect(g, hx + dir * k(2), hy - k(3), 2, 2, '#111111');
  // Teeth when roaring / mauling
  if (pose > 0) {
    rect(g, hx + dir * k(6) - k(3), hy + k(4), k(6), k(3), '#5a0a0a');
    rect(g, hx + dir * k(6) - k(2), hy + k(4), 1, 2, '#ffffff');
    rect(g, hx + dir * k(6) + k(1), hy + k(4), 1, 2, '#ffffff');
  }
  // Paw: 0 down, 1 raised, 2 swiping forward
  const px = pose === 2 ? hx + dir * k(10) : pose === 1 ? hx + dir * k(2) : x + dir * k(14);
  const py = pose === 2 ? gy - k(16) : pose === 1 ? gy - k(46) : gy - k(8);
  oval(g, px, py, k(5), k(4), dark);
  for (let i = -1; i <= 1; i++) rect(g, px + dir * k(4), py + i * k(2), dir * k(3), 1, '#f0e8d8');
}

type Critter = 'bunny' | 'squirrel' | 'bird' | 'deer' | 'mouse' | 'duck' | 'beaver' | 'fox';
const CRITTERS: Critter[] = ['bunny', 'squirrel', 'bird', 'deer', 'mouse', 'duck', 'beaver', 'fox', 'bunny', 'bird', 'squirrel', 'bunny'];

function critter(g: CanvasRenderingContext2D, kind: Critter, x: number, gy: number, dir: number, t: number): void {
  const hop = Math.abs(Math.sin(t * 0.6 + x * 0.1));
  switch (kind) {
    case 'bunny': {
      const y = gy - hop * 6;
      oval(g, x, y - 4, 5, 4, '#f4f0ec');
      disc(g, x + dir * 4, y - 7, 3, '#f4f0ec');
      rect(g, x + dir * 3, y - 14, 2, 5, '#f4f0ec');
      rect(g, x + dir * 5, y - 13, 1, 4, '#ffb0c8');
      disc(g, x - dir * 5, y - 4, 1.5, '#ffffff');
      rect(g, x + dir * 5, y - 8, 1, 1, '#d02060');
      break;
    }
    case 'squirrel': {
      const y = gy - hop * 4;
      oval(g, x, y - 4, 4, 3, '#c0602a');
      disc(g, x + dir * 4, y - 6, 2.5, '#c0602a');
      oval(g, x - dir * 5, y - 9, 3, 6, '#e07a3a', dir * 0.4);
      rect(g, x + dir * 5, y - 7, 1, 1, '#111');
      break;
    }
    case 'bird': {
      const y = gy - 40 - Math.sin(x * 0.07) * 18;
      const flap = Math.sin(t * 1.4 + x) > 0 ? -3 : 2;
      oval(g, x, y, 4, 2.5, '#4aa0ff');
      g.strokeStyle = '#2a70d0';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x - 6, y + flap);
      g.lineTo(x, y);
      g.lineTo(x + 6, y + flap);
      g.stroke();
      rect(g, x + dir * 4, y - 1, dir * 2, 1, '#ffb020');
      break;
    }
    case 'deer': {
      const y = gy - hop * 8;
      rect(g, x - 6, y - 8, 2, 8, '#8a5a30');
      rect(g, x + 4, y - 8, 2, 8, '#8a5a30');
      oval(g, x, y - 11, 9, 5, '#b07a44');
      rect(g, x + dir * 7, y - 22, 3, 10, '#b07a44');
      oval(g, x + dir * 10, y - 22, 4, 3, '#b07a44');
      g.strokeStyle = '#6a4020';
      g.beginPath();
      g.moveTo(x + dir * 8, y - 24);
      g.lineTo(x + dir * 6, y - 30);
      g.moveTo(x + dir * 10, y - 25);
      g.lineTo(x + dir * 12, y - 31);
      g.stroke();
      rect(g, x - dir * 8, y - 13, 2, 2, '#ffffff');
      break;
    }
    case 'mouse': {
      const y = gy - hop * 2;
      oval(g, x, y - 2, 3, 2, '#9a9aa8');
      disc(g, x + dir * 3, y - 4, 1.5, '#c0c0d0');
      rect(g, x - dir * 7, y - 2, 4, 1, '#d0a0b0');
      break;
    }
    case 'duck': {
      const y = gy - hop * 3;
      oval(g, x, y - 4, 5, 3.5, '#ffe066');
      disc(g, x + dir * 4, y - 8, 2.5, '#ffe066');
      rect(g, x + dir * 6, y - 8, dir * 3, 2, '#ff9a20');
      break;
    }
    case 'beaver': {
      const y = gy - hop * 2;
      oval(g, x, y - 5, 6, 4, '#7a4a24');
      disc(g, x + dir * 5, y - 7, 3, '#7a4a24');
      oval(g, x - dir * 8, y - 2, 4, 1.5, '#4a2a12');
      rect(g, x + dir * 7, y - 6, 1, 2, '#ffffff');
      break;
    }
    case 'fox': {
      const y = gy - hop * 5;
      oval(g, x, y - 6, 7, 4, '#ff7a1a');
      disc(g, x + dir * 6, y - 9, 3.5, '#ff7a1a');
      rect(g, x + dir * 5, y - 14, 2, 3, '#ff7a1a');
      oval(g, x - dir * 9, y - 7, 5, 2.5, '#ff7a1a', dir * 0.3);
      disc(g, x - dir * 13, y - 7, 1.5, '#ffffff');
      break;
    }
  }
}

/** A huge dragon's head and neck reaching in from above the screen edge. */
function dragon(g: CanvasRenderingContext2D, hx: number, hy: number, dir: number, mouth: number, t: number): void {
  const scale = 1.4;
  const k = (n: number) => n * scale;
  const green = '#2f9a4a';
  const dark = '#1f6a32';
  const belly = '#e8d070';
  // Neck: a chain of discs curving back up and off screen.
  for (let i = 12; i >= 0; i--) {
    const p = i / 12;
    const nx = hx - dir * k(20 + p * 90) + Math.sin(p * 3 + t * 0.05) * k(6);
    const ny = hy - k(10 + p * p * 160);
    disc(g, nx, ny, k(15 - p * 2), dark);
    disc(g, nx + dir * k(3), ny + k(2), k(12 - p * 2), green);
    disc(g, nx + dir * k(8), ny + k(6), k(5), belly);
    if (i % 2 === 0) {
      g.fillStyle = '#8a3ad0';
      g.beginPath();
      g.moveTo(nx - dir * k(8), ny - k(10));
      g.lineTo(nx - dir * k(14), ny - k(20));
      g.lineTo(nx - dir * k(2), ny - k(13));
      g.fill();
    }
  }
  // Head
  oval(g, hx, hy, k(20), k(13), green);
  // Upper jaw (snout), lower jaw drops with `mouth`
  const jaw = mouth * k(12);
  g.fillStyle = green;
  g.beginPath();
  g.moveTo(hx + dir * k(8), hy - k(8));
  g.lineTo(hx + dir * k(42), hy - k(2));
  g.lineTo(hx + dir * k(42), hy + k(4));
  g.lineTo(hx + dir * k(8), hy + k(4));
  g.fill();
  g.fillStyle = dark;
  g.beginPath();
  g.moveTo(hx + dir * k(6), hy + k(6));
  g.lineTo(hx + dir * k(38), hy + k(6) + jaw);
  g.lineTo(hx + dir * k(36), hy + k(12) + jaw);
  g.lineTo(hx + dir * k(4), hy + k(12));
  g.fill();
  if (mouth > 0.1) {
    g.fillStyle = '#7a0a14';
    g.beginPath();
    g.moveTo(hx + dir * k(10), hy + k(4));
    g.lineTo(hx + dir * k(40), hy + k(4));
    g.lineTo(hx + dir * k(36), hy + k(6) + jaw);
    g.lineTo(hx + dir * k(8), hy + k(8));
    g.fill();
    for (let i = 0; i < 5; i++) {
      const tx = hx + dir * k(14 + i * 6);
      rect(g, tx, hy + k(4), 2, 3, '#ffffff');
      rect(g, tx + dir * 2, hy + k(5) + jaw - 2, 2, 3, '#ffffff');
    }
  }
  // Nostril smoke, eye, horns, fin
  rect(g, hx + dir * k(38), hy - k(3), 2, 2, '#111111');
  oval(g, hx + dir * k(6), hy - k(5), k(5), k(4), '#ffe040');
  rect(g, hx + dir * k(6), hy - k(8), 2, k(7), '#111111');
  g.fillStyle = '#f0e8c8';
  g.beginPath();
  g.moveTo(hx - dir * k(8), hy - k(10));
  g.lineTo(hx - dir * k(30), hy - k(26));
  g.lineTo(hx - dir * k(4), hy - k(4));
  g.fill();
  g.beginPath();
  g.moveTo(hx - dir * k(2), hy - k(12));
  g.lineTo(hx - dir * k(18), hy - k(32));
  g.lineTo(hx + dir * k(4), hy - k(8));
  g.fill();
}

/** Dragon fire, outside in (red) and Spike's green fire. */
export const FIRE = ['#a01010', '#ff4a1a', '#ff9a2a', '#ffe066', '#ffffff'];
export const GREEN_FIRE = ['#0a5a1a', '#1aa83a', '#40e060', '#b0ff90', '#ffffff'];

/** Fire breath from (x0,y0) to (x1,y1), layered and flickering. */
export function fireBreath(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, width: number, t: number, colors = FIRE): void {
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const len = Math.hypot(x1 - x0, y1 - y0);
  g.save();
  g.translate(x0, y0);
  g.rotate(ang);
  const widths = [1, 0.8, 0.6, 0.38, 0.16];
  const layers: Array<[string, number]> = colors.map((c, i) => [c, widths[i] ?? 0.16]);
  for (const [c, wk] of layers) {
    g.fillStyle = c;
    g.beginPath();
    g.moveTo(0, 0);
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const d = (i / steps) * len;
      const wv = (4 + (d / len) * width) * wk + Math.sin(t * 1.7 + i * 1.3) * 2;
      g.lineTo(d, -wv);
    }
    for (let i = steps; i >= 0; i--) {
      const d = (i / steps) * len;
      const wv = (4 + (d / len) * width) * wk + Math.cos(t * 1.9 + i * 1.1) * 2;
      g.lineTo(d, wv);
    }
    g.fill();
  }
  g.restore();
}

function balloon(g: CanvasRenderingContext2D, x: number, y: number, color: string, r: number, t: number, string = 14): void {
  g.strokeStyle = '#e8e8e8';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x, y + r * 1.2);
  for (let i = 1; i <= 4; i++) g.lineTo(x + Math.sin(t * 0.3 + i + x) * 2, y + r * 1.2 + (string * i) / 4);
  g.stroke();
  oval(g, x, y, r, r * 1.2, color);
  oval(g, x - r * 0.35, y - r * 0.45, r * 0.25, r * 0.35, 'rgba(255,255,255,0.7)');
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x - 1.5, y + r * 1.25);
  g.lineTo(x + 1.5, y + r * 1.25);
  g.lineTo(x, y + r * 1.05);
  g.fill();
}

const PARTY = ['#ff5fa8', '#ffe066', '#5ab4ff', '#7ae05a', '#c08aff', '#ff9a2a', '#ff3a3a'];

function streamer(g: CanvasRenderingContext2D, x: number, y: number, len: number, color: string, t: number): void {
  g.strokeStyle = color;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(x, y);
  for (let i = 1; i <= 8; i++) g.lineTo(x + Math.sin(t * 0.25 + i * 0.9 + x) * 5, y + (len * i) / 8);
  g.stroke();
}

/** Pinkie's "M1 Abrams", party edition: hull, treads, turret, hatch Pinkie, barrel. */
function partyTank(g: CanvasRenderingContext2D, x: number, gy: number, dir: number, t: number, recoil: number, aim: number): void {
  // Treads
  const tw = 78;
  oval(g, x, gy - 7, tw / 2, 7, '#2a2a2a');
  for (let i = 0; i < 6; i++) disc(g, x - tw / 2 + 9 + i * 12, gy - 7, 4, '#5a5a5a');
  for (let i = 0; i < 14; i++) rect(g, x - tw / 2 + ((i * 6 + t * 2 * dir) % tw + tw) % tw, gy - 1, 3, 1, '#111111');
  // Hull
  g.fillStyle = '#7a8a46';
  g.beginPath();
  g.moveTo(x - tw / 2 - 4, gy - 12);
  g.lineTo(x + tw / 2 + 4, gy - 12);
  g.lineTo(x + dir * (tw / 2 - 4), gy - 22);
  g.lineTo(x - dir * (tw / 2 - 6), gy - 22);
  g.fill();
  rect(g, x - tw / 2 - 4, gy - 13, tw + 8, 2, '#5a6a32');
  // Turret
  const tx = x - dir * 4;
  const ty = gy - 26;
  oval(g, tx, ty, 20, 7, '#6b7a3a');
  rect(g, tx - 18, ty - 1, 36, 3, '#5a6a32');
  // Barrel
  g.save();
  g.translate(tx + dir * 14, ty);
  g.rotate(dir * -aim);
  g.fillStyle = '#4a5a2a';
  const bx = -recoil;
  g.fillRect(dir > 0 ? bx : -(bx + 46), -2, 46, 4);
  g.fillStyle = '#3a4a20';
  g.fillRect(dir > 0 ? bx + 40 : -(bx + 46), -3, 6, 6);
  g.restore();
  // Star and confetti decals
  g.fillStyle = '#ffffff';
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 2 : 5;
    const ang = (i / 10) * TAU - Math.PI / 2;
    g.lineTo(x + Math.cos(ang) * r, gy - 17 + Math.sin(ang) * r);
  }
  g.fill();
  for (let i = 0; i < 6; i++) rect(g, x - 30 + hash(i + 40) * 60, gy - 20 + hash(i + 80) * 6, 2, 1, PARTY[i % PARTY.length]!);
  // Pinkie in the hatch, party hat on.
  const px = tx - dir * 6;
  const py = ty - 9;
  disc(g, px, py, 6, '#f5b7d0');
  for (let i = 0; i < 6; i++) disc(g, px - dir * 4 + Math.cos(i) * 5, py - 3 + Math.sin(i * 1.7) * 4, 3, '#e4007c');
  rect(g, px + dir * 2, py - 1, 2, 2, '#2a7ab0');
  g.fillStyle = PARTY[(t >> 3) % PARTY.length]!;
  g.beginPath();
  g.moveTo(px - 4, py - 6);
  g.lineTo(px + 4, py - 6);
  g.lineTo(px + dir, py - 18);
  g.fill();
  disc(g, px + dir, py - 18, 1.5, '#ffffff');
}

function needle(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  g.strokeStyle = '#d8e0f0';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
  g.fillStyle = '#ffffff';
  g.fillRect(Math.round(x0) - 1, Math.round(y0) - 1, 2, 2);
}

function stickyNote(g: CanvasRenderingContext2D, x: number, y: number, color: string, rot: number): void {
  g.save();
  g.translate(Math.round(x), Math.round(y));
  g.rotate(rot);
  g.fillStyle = color;
  g.fillRect(-4, -4, 8, 8);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(-3, -2, 6, 1);
  g.fillRect(-3, 0, 4, 1);
  g.fillStyle = '#ff2a2a';
  g.fillRect(-1, -5, 2, 2);
  g.restore();
}

/** Fabric wrapped around a pony-sized box from the ground up (`cover` 0..1). */
function fabricWrap(g: CanvasRenderingContext2D, x: number, gy: number, cover: number, t: number, wobble = 0): void {
  const h = 36 * cover;
  const w = 26;
  const top = gy - h;
  g.save();
  g.beginPath();
  g.rect(Math.round(x - w / 2 + wobble), Math.round(top), w, Math.round(h));
  g.clip();
  rect(g, x - w / 2 + wobble, top, w, h, '#7a3ab0');
  for (let i = -6; i < 12; i++) {
    const yy = gy - i * 6 + ((t * 0.2) % 6);
    g.fillStyle = i % 2 ? '#3ac0c0' : '#d070ff';
    g.beginPath();
    g.moveTo(x - w / 2 + wobble, yy);
    g.lineTo(x + w / 2 + wobble, yy - 8);
    g.lineTo(x + w / 2 + wobble, yy - 5);
    g.lineTo(x - w / 2 + wobble, yy + 3);
    g.fill();
  }
  g.restore();
}

/** Rarity's diamond-encrusted gown, drawn over her (feet at x, gy). */
function gown(g: CanvasRenderingContext2D, x: number, gy: number, dir: number, t: number, alpha: number): void {
  if (alpha <= 0) return;
  g.save();
  g.globalAlpha = alpha;
  // Skirt
  g.fillStyle = '#e8e0ff';
  g.beginPath();
  g.moveTo(x - dir * 6, gy - 24);
  g.lineTo(x + dir * 10, gy - 24);
  g.lineTo(x + dir * 22, gy);
  g.lineTo(x - dir * 22, gy);
  g.fill();
  g.fillStyle = '#b8a8f0';
  for (let i = 0; i < 5; i++) {
    const px = x - dir * 20 + dir * i * 10;
    g.beginPath();
    g.moveTo(px, gy);
    g.lineTo(px + dir * 5, gy - 6);
    g.lineTo(px + dir * 10, gy);
    g.fill();
  }
  // Bodice and sash
  rect(g, x - 8, gy - 30, 18, 7, '#c8b8ff');
  rect(g, x - 9, gy - 24, 20, 2, '#7a50d0');
  // Diamonds glinting in turn
  for (let i = 0; i < 14; i++) {
    const px = x - 16 + hash(i + 300) * 32;
    const py = gy - 2 - hash(i + 330) * 24;
    if (Math.abs(px - x) > 6 + (gy - py) * -0.5 + 22) continue;
    const on = (t + i * 5) % 20 < 4;
    rect(g, px, py, on ? 2 : 1, on ? 2 : 1, on ? '#ffffff' : '#9ae8ff');
    if (on) {
      rect(g, px - 2, py, 6, 1, 'rgba(255,255,255,0.8)');
      rect(g, px, py - 2, 1, 6, 'rgba(255,255,255,0.8)');
    }
  }
  g.restore();
}

export function speech(g: CanvasRenderingContext2D, text: string, x: number, y: number, color = '#ffffff'): void {
  const w = textWidth(text) + 8;
  rect(g, x - w / 2, y - 6, w, 11, '#ffffff');
  rect(g, x - w / 2 + 1, y - 5, w - 2, 9, '#2a1a3a');
  drawText(g, text, x, y - 3, { color, align: 'center' });
}

// ================================================= Applejack: Applebuck Season

/*
 * Default super. AJ stamps the ground, an apple tree bursts up right under
 * the opponent, she dashes over and bucks it, and every apple in Sweet
 * Apple Acres comes down on their head until they are buried.
 */
const TREE = { sprout: 20, grown: 60, dash: 62, buck: 78, rain: 82, rainEnd: 128, hold: 150 } as const;

const ajTree: Cinematic = {
  letterbox: true,
  self(e) {
    const { a, v, dir } = spot(e);
    const t = e.t;
    const to = v - dir * 30 - a;
    if (t < TREE.dash) return null;
    if (t < TREE.buck) return { dx: to * easeOut((t - TREE.dash) / (TREE.buck - TREE.dash)) };
    if (t < TREE.hold) return { dx: to };
    return { dx: to * (1 - clamp01((t - TREE.hold) / 14)), dy: -Math.sin(clamp01((t - TREE.hold) / 14) * Math.PI) * 14 };
  },
  victim(e) {
    const t = e.t;
    if (t < TREE.rain || t >= TREE.hold) return null;
    const p = clamp01((t - TREE.rain) / (TREE.rainEnd - TREE.rain));
    const bonk = (t - TREE.rain) % 6 < 2 ? 0.08 : 0;
    return { squash: [1 + p * 0.5 + bonk, 1 - p * 0.55 - bonk], rot: Math.sin(t * 0.9) * 0.06 * (1 - p) };
  },
  back(e) {
    const { v, dir } = spot(e);
    const t = e.t;
    const { g } = e;
    const tx = v + dir * 10;
    if (t >= TREE.sprout - 8 && t < TREE.sprout + 4) {
      // Cracks in the ground under them.
      const p = clamp01((t - TREE.sprout + 8) / 8);
      for (let i = 0; i < 5; i++) rect(g, e.sx(tx - 14 + i * 7), e.sy(0) - 1, 4 * p, 1, '#3a2414');
    }
    if (t >= TREE.sprout) {
      const grow = clamp01((t - TREE.sprout) / (TREE.grown - TREE.sprout));
      // Shakes hard when bucked.
      const shake = t >= TREE.buck && t < TREE.buck + 30 ? Math.sin(t * 2.4) * 5 * (1 - (t - TREE.buck) / 30) : Math.sin(t * 0.08) * 1;
      const fade = t >= TREE.hold + 10 ? 1 - clamp01((t - TREE.hold - 10) / 10) : 1;
      g.globalAlpha = fade;
      appleTree(g, e.sx(tx), e.sy(0), grow, shake, 7);
      g.globalAlpha = 1;
    }
  },
  front(e) {
    const { v, dir } = spot(e);
    const t = e.t;
    const { g, vfx } = e;
    const tx = v + dir * 10;
    if (e.at(TREE.sprout)) {
      vfx.spawn('quake', tx, 0, 0);
      vfx.shake(5, 'v');
    }
    if (t >= TREE.sprout && t < TREE.grown && t % 4 === 0) vfx.spawn('dust', tx + (Math.random() - 0.5) * 30, 0, 0);
    if (e.at(TREE.buck)) {
      vfx.spawn('slam', tx, 0, 0);
      vfx.shake(8, 'h');
      flashScreen(e, 4);
      drawText(g, 'BUCK!', e.sx(tx - dir * 30), e.sy(-80), { color: '#ffe066', align: 'center', scale: 2 });
    }
    if (t >= TREE.buck && t < TREE.buck + 10) drawText(g, 'BUCK!', e.sx(tx - dir * 30), e.sy(-80), { color: '#ffe066', align: 'center', scale: 2 });
    // The apple storm: a metric ton of apples raining down onto them.
    if (t >= TREE.rain && t < TREE.rainEnd + 20) {
      const n = 70;
      for (let i = 0; i < n; i++) {
        const born = TREE.rain + (i / n) * (TREE.rainEnd - TREE.rain);
        const age = t - born;
        if (age < 0) continue;
        const x0 = tx + (hash(i) - 0.5) * 70;
        const xt = v + (hash(i + 7) - 0.5) * 26;
        const fallT = 14;
        if (age < fallT) {
          const p = age / fallT;
          apple(g, e.sx(lerp(x0, xt, p)), e.sy(lerp(-110 + hash(i + 3) * 30, -10, easeIn(p))), 3, age * 0.5);
        } else if (age < fallT + 1) {
          if (i % 3 === 0) vfx.puff(xt, -20, (Math.random() - 0.5) * 2, -1.5, '#ff4040', 16, 1, 0.15);
        }
      }
      if (t % 5 === 0 && t < TREE.rainEnd) {
        vfx.shake(3, 'v');
        if (t % 15 === 0) bleed(e, v, -24, 3, 1.5);
      }
      // The pile grows over them.
      const pile = clamp01((t - TREE.rain - 10) / (TREE.rainEnd - TREE.rain));
      const ph = pile * 30;
      for (let i = 0; i < Math.round(pile * 60); i++) {
        const px = v + (hash(i + 500) - 0.5) * (40 - (hash(i + 600) * ph * 0.6));
        const py = -hash(i + 700) * ph * (1 - Math.abs(px - v) / 26);
        apple(g, e.sx(px), e.sy(py - 2), 3, hash(i) * 6);
      }
    }
    if (t >= TREE.rainEnd + 20 && t < TREE.hold) {
      for (let i = 0; i < 60; i++) {
        const px = v + (hash(i + 500) - 0.5) * (40 - hash(i + 600) * 18);
        const py = -hash(i + 700) * 30 * (1 - Math.abs(px - v) / 26);
        apple(g, e.sx(px), e.sy(py - 2), 3, hash(i) * 6);
      }
    }
    if (e.at(TREE.hold)) {
      // They burst out of the pile.
      for (let i = 0; i < 16; i++) vfx.puff(v, -12, (Math.random() - 0.5) * 6, -Math.random() * 5, '#c8121e', 30, 3, 0.25);
      vfx.spawn('debris', v, -10, 0);
    }
  },
};

// ======================================== Applejack: Granny's Apple Barrage

/*
 * Awakened super. AJ pops an apple up and bucks it at the opponent's head:
 * CRACK. Again. And again. Then a blurry barrage of a hundred more, then she
 * stops, tips her hat, and a cart full of apples drops on them.
 */
const BARRAGE = { toss: 0, kick1: 26, hit1: 32, kick2: 42, hit2: 47, kick3: 54, hit3: 58, blur: 64, blurEnd: 112, stop: 118, cart: 128, crash: 146, hold: 170 } as const;
const BARRAGE_KICKS: Array<[number, number]> = [
  [BARRAGE.kick1, BARRAGE.hit1],
  [BARRAGE.kick2, BARRAGE.hit2],
  [BARRAGE.kick3, BARRAGE.hit3],
];

const ajBarrage: Cinematic = {
  letterbox: true,
  victim(e) {
    const t = e.t;
    if (t >= BARRAGE.hold) return null;
    for (const [, hit] of BARRAGE_KICKS) if (t >= hit && t < hit + 6) return { rot: -e.self.facing * 0.35 * (1 - (t - hit) / 6), dx: e.self.facing * 2 };
    if (t >= BARRAGE.blur && t < BARRAGE.blurEnd) return { rot: -e.self.facing * (0.15 + Math.sin(t * 2.5) * 0.12), dx: Math.sin(t * 3) * 2 };
    if (t >= BARRAGE.blurEnd && t < BARRAGE.crash) return { rot: Math.sin(t * 0.3) * 0.15 };
    if (t >= BARRAGE.crash) {
      const p = clamp01((t - BARRAGE.crash) / 3);
      return { squash: [lerp(1, 1.9, p), lerp(1, 0.14, p)] };
    }
    return null;
  },
  front(e) {
    const { a, v, dir } = spot(e);
    const t = e.t;
    const { g, vfx } = e;
    const head = -28;
    // The first apple: tossed up, falls, bucked.
    if (t < BARRAGE.kick1) {
      const p = t / BARRAGE.kick1;
      apple(g, e.sx(a + dir * 6), e.sy(-30 - Math.sin(p * Math.PI) * 50), 3, t * 0.4);
    }
    for (const [kick, hit] of BARRAGE_KICKS) {
      if (t >= kick && t < hit) {
        const p = (t - kick) / (hit - kick);
        const x = lerp(a - dir * 14, v, p);
        apple(g, e.sx(x), e.sy(lerp(-14, head, p)), 3, t);
        g.strokeStyle = 'rgba(255,255,255,0.6)';
        g.beginPath();
        g.moveTo(e.sx(x - dir * 18), e.sy(lerp(-14, head, p)));
        g.lineTo(e.sx(x), e.sy(lerp(-14, head, p)));
        g.stroke();
      }
      if (e.at(hit)) {
        vfx.shake(6, 'h');
        flashScreen(e, 3);
        vfx.spawn('magicburst', v, head, 0);
        for (let i = 0; i < 10; i++) vfx.puff(v, head, (Math.random() - 0.5) * 4, -Math.random() * 3, i % 2 ? '#ffffff' : '#ffe8c0', 20, 2, 0.15);
        bleed(e, v, head, 8, 2.5);
      }
      if (t >= hit && t < hit + 8) drawText(g, 'CRACK!', e.sx(v), e.sy(head - 24 - (t - hit)), { color: '#ff3030', align: 'center', scale: 2 });
      // A fresh apple pops up for the next kick.
      if (t >= hit && t < hit + 8) apple(g, e.sx(a + dir * 4), e.sy(-30 - (t - hit) * 2), 3);
    }
    // The blurry barrage
    if (t >= BARRAGE.blur && t < BARRAGE.blurEnd) {
      for (let i = 0; i < 6; i++) {
        const p = ((t * 0.35 + i / 6) % 1);
        const y = head + (hash(i + (t >> 2)) - 0.5) * 12;
        const x = lerp(a - dir * 10, v, p);
        apple(g, e.sx(x), e.sy(y), 3, t + i);
        g.strokeStyle = 'rgba(255,255,255,0.45)';
        g.beginPath();
        g.moveTo(e.sx(x - dir * 26), e.sy(y));
        g.lineTo(e.sx(x), e.sy(y));
        g.stroke();
      }
      // Speed lines across the whole screen.
      for (let i = 0; i < 8; i++) rect(g, e.sx(a) + dir * hash(i + t) * 160, e.sy(-10 - hash(i * 3 + t) * 60), dir * 30, 1, 'rgba(255,255,255,0.35)');
      if (t % 3 === 0) {
        vfx.shake(3, 'h');
        vfx.puff(v, head, (Math.random() - 0.5) * 3, -Math.random() * 2, '#ff6a6a', 14, 2, 0.15);
        if (t % 9 === 0) bleed(e, v, head, 3, 2);
      }
      if (t % 12 < 6) drawText(g, 'CRACK CRACK CRACK', e.sx(v), e.sy(-70), { color: '#ff3030', align: 'center' });
    }
    // She stops. Hat tip. Shadow grows over them ...
    if (t >= BARRAGE.stop && t < BARRAGE.crash + 2) {
      // Dizzy stars
      for (let i = 0; i < 3; i++) {
        const ang = t * 0.25 + (i * TAU) / 3;
        rect(g, e.sx(v + Math.cos(ang) * 9), e.sy(head - 10 + Math.sin(ang) * 3), 2, 2, '#ffe066');
      }
    }
    if (t >= BARRAGE.cart && t < BARRAGE.crash) {
      const p = (t - BARRAGE.cart) / (BARRAGE.crash - BARRAGE.cart);
      oval(g, e.sx(v), e.sy(0), 10 + 22 * p, 3 + 3 * p, 'rgba(0,0,0,0.45)');
      appleCart(g, e.sx(v), e.sy(lerp(-260, -8, easeIn(p))));
      if (t >= BARRAGE.cart + 4 && t < BARRAGE.cart + 16) drawText(g, '!', e.sx(v), e.sy(-58), { color: '#ffe066', align: 'center', scale: 2 });
    }
    if (e.at(BARRAGE.crash)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.shake(9, 'v');
      flashScreen(e, 6);
      for (let i = 0; i < 24; i++) vfx.puff(v, -14, (Math.random() - 0.5) * 7, -Math.random() * 6, '#c8121e', 34, 3, 0.25);
      bleed(e, v, -4, 14, 3, 1);
    }
    if (t >= BARRAGE.crash && t < BARRAGE.hold + 10) {
      g.globalAlpha = 1 - clamp01((t - BARRAGE.hold) / 10);
      appleCart(g, e.sx(v), e.sy(-4));
      g.globalAlpha = 1;
    }
  },
};

// ====================================================== Rarity: Haute Couture

/*
 * Default super. A swirl of magic and fabric, and Rarity steps out in a new
 * diamond-encrusted gown. The shimmer off a thousand facets focuses on the
 * opponent like sunlight through a lens: they glow, char, and crumble to ash.
 */
const GOWN = { change: 30, pose: 30, shine: 56, char: 96, crumble: 122, hold: 150 } as const;

const rarityGown: Cinematic = {
  letterbox: true,
  self(e) {
    if (e.t < GOWN.change) return { alpha: 0.35 + 0.3 * Math.sin(e.t * 1.4) };
    return null;
  },
  victim(e) {
    const t = e.t;
    if (t >= GOWN.hold || t < GOWN.shine) return null;
    if (t >= GOWN.crumble) return { hide: true };
    if (t < GOWN.char) {
      const p = (t - GOWN.shine) / (GOWN.char - GOWN.shine);
      return { tint: '#ff7a1a', tintAlpha: 0.15 + 0.55 * p, dx: Math.sin(t * 2) * p };
    }
    return { tint: '#1a0f0a', tintAlpha: lerp(0.7, 1, clamp01((t - GOWN.char) / 10)), squash: [1, 1 - 0.04 * Math.sin(t)] };
  },
  front(e) {
    const { a, v, dir } = spot(e);
    const t = e.t;
    const { g, vfx } = e;
    if (t < GOWN.change) {
      // Changing cloud: magic, ribbons and a curtain of sparkles.
      for (let i = 0; i < 10; i++) {
        const ang = t * 0.3 + (i * TAU) / 10;
        const r = 16 + Math.sin(t * 0.2 + i) * 4;
        disc(g, e.sx(a + Math.cos(ang) * r), e.sy(-20 + Math.sin(ang) * r * 0.6), 4, i % 2 ? '#9ae8ff' : '#d0a8ff');
      }
      if (t % 2 === 0) vfx.puff(a + (Math.random() - 0.5) * 30, -20 + (Math.random() - 0.5) * 30, 0, -0.4, '#ffffff', 14, 2);
    }
    if (e.at(GOWN.change)) {
      vfx.spawn('poof', a, 0, 0);
      vfx.spawn('sparkle', a, -30, 0);
      flashScreen(e, 4, '#f0e8ff');
    }
    if (t >= GOWN.change) gown(g, e.sx(a), e.sy(0), dir, t, clamp01((t - GOWN.change) / 4));
    if (t >= GOWN.pose && t < GOWN.shine) {
      // Glints and light rays fanning off the gown.
      for (let i = 0; i < 6; i++) {
        const ang = -Math.PI / 2 + (i - 2.5) * 0.4 + Math.sin(t * 0.1) * 0.1;
        g.strokeStyle = `rgba(255,255,255,${0.15 + 0.15 * Math.sin(t * 0.5 + i)})`;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(e.sx(a), e.sy(-16));
        g.lineTo(e.sx(a + Math.cos(ang) * 80), e.sy(-16 + Math.sin(ang) * 80));
        g.stroke();
      }
      if (t === GOWN.pose + 8) drawText(g, 'SIMPLY DIVINE.', e.sx(a), e.sy(-64), { color: '#e8d8ff', align: 'center' });
    }
    if (t >= GOWN.pose + 8 && t < GOWN.shine) drawText(g, 'SIMPLY DIVINE.', e.sx(a), e.sy(-64), { color: '#e8d8ff', align: 'center' });
    // The shimmer focused into searing rays.
    if (t >= GOWN.shine && t < GOWN.crumble) {
      const p = clamp01((t - GOWN.shine) / 16);
      for (let i = 0; i < 7; i++) {
        const sx0 = a - 14 + hash(i + 10) * 28;
        const sy0 = -2 - hash(i + 20) * 26;
        const jitter = Math.sin(t * 0.7 + i) * 3;
        g.strokeStyle = i % 3 === 0 ? `rgba(160,232,255,${0.8 * p})` : `rgba(255,255,255,${0.9 * p})`;
        g.lineWidth = i % 2 ? 1 : 2;
        g.beginPath();
        g.moveTo(e.sx(sx0), e.sy(sy0));
        g.lineTo(e.sx(v + jitter), e.sy(-18 + jitter));
        g.stroke();
      }
      disc(g, e.sx(v), e.sy(-18), 6 + p * 6 + Math.sin(t) * 2, `rgba(255,255,255,${0.6 * p})`);
      if (t % 2 === 0) flame(e, v, -2, t < GOWN.char ? 2 : 4);
      if (t % 3 === 0) e.vfx.puff(v + (Math.random() - 0.5) * 16, -30, 0, -0.6, '#3a3430', 40, 3, -0.01);
      if (t % 6 === 0) vfx.shake(2, 'h');
    }
    if (e.at(GOWN.crumble)) {
      ash(e, v, 0, 40, dir * 0.8);
      vfx.shake(3, 'v');
    }
    // Ash pile where they stood, wind blowing it toward the edge.
    if (t >= GOWN.crumble && t < GOWN.hold) {
      const p = clamp01((t - GOWN.crumble) / (GOWN.hold - GOWN.crumble));
      oval(g, e.sx(v + dir * p * 6), e.sy(-2), 12 - p * 3, 3, '#3a3430');
      oval(g, e.sx(v + dir * p * 6), e.sy(-3), 8 - p * 2, 2, '#5a524c');
      if (t % 3 === 0) ash(e, v, 0, 2, dir * 1.2);
    }
    if (e.at(GOWN.hold)) vfx.spawn('poof', v, 0, 0);
  },
};

// ================================================= Rarity: The Critique

/*
 * Awakened super. Rarity struts up, wraps the opponent in fabric, pins it
 * with needles and sticky notes, and starts pointing out everything wrong
 * with them. Each critique stings (their self-esteem bar says so). Then she
 * rips the fabric away and every needle goes in at once.
 */
const CRIT = { wrap: 0, wrapped: 34, point: 40, pointEnd: 112, grab: 116, rip: 124, maiden: 128, closed: 140, hold: 190 } as const;
const CRITIQUES = ['TACKY!', 'SPLIT ENDS!', 'THAT COLOR?!', 'POSTURE!', 'DARLING... NO.', 'POLYESTER?!'];
const NOTE_COLORS = ['#ffe066', '#ff9ad0', '#9ae8ff', '#b0ff9a'];

const rarityCritique: Cinematic = {
  letterbox: true,
  victim(e) {
    const t = e.t;
    if (t >= CRIT.hold) return null;
    if (t >= CRIT.point && t < CRIT.pointEnd) {
      const k = (t - CRIT.point) % 12;
      return k < 3 ? { squash: [1.05, 0.93], dx: e.self.facing * 1 } : null;
    }
    if (t >= CRIT.closed) {
      const p = clamp01((t - CRIT.closed) / 30);
      return { dx: Math.sin(t * 2.2) * (1 - p) * 1.5, tint: gore(e) ? '#a00010' : '#ffffff', tintAlpha: 0.25 * (1 - p) };
    }
    return null;
  },
  front(e) {
    const { a, v, dir } = spot(e);
    const t = e.t;
    const { g, vfx } = e;
    // Fabric wrapping from the hooves up, then the pins and notes.
    if (t < CRIT.rip) {
      const cover = clamp01(t / CRIT.wrapped);
      fabricWrap(g, e.sx(v), e.sy(0), cover, t, t >= CRIT.point && (t - CRIT.point) % 12 < 3 ? dir : 0);
      if (t < CRIT.wrapped && t % 3 === 0) vfx.puff(v + (Math.random() - 0.5) * 30, -cover * 36, 0, -0.3, '#d070ff', 12, 1);
      const pins = clamp01((t - CRIT.wrapped + 10) / 20);
      for (let i = 0; i < Math.round(pins * 10); i++) {
        const nx = v + (hash(i + 40) - 0.5) * 22;
        const ny = -4 - hash(i + 41) * 30;
        if (i % 2) stickyNote(g, e.sx(nx), e.sy(ny), NOTE_COLORS[i % 4]!, (hash(i) - 0.5) * 0.6);
        else needle(g, e.sx(nx - 4), e.sy(ny - 4), e.sx(nx + 1), e.sy(ny + 1));
      }
    }
    // The critique: she points, it stings, the self-esteem bar drains.
    if (t >= CRIT.point && t < CRIT.rip) {
      const n = Math.min(CRITIQUES.length, Math.floor((t - CRIT.point) / 12) + 1);
      const k = (t - CRIT.point) % 12;
      if (t < CRIT.pointEnd) {
        const text = CRITIQUES[(n - 1) % CRITIQUES.length]!;
        speech(g, text, e.sx(a - dir * 6), e.sy(-80 - (n % 2) * 8), '#ffd0ff');
        // A pointing line from her hoof to the flaw.
        g.strokeStyle = 'rgba(255,208,255,0.7)';
        g.setLineDash([2, 2]);
        g.beginPath();
        g.moveTo(e.sx(a + dir * 10), e.sy(-24));
        g.lineTo(e.sx(v + (hash(n) - 0.5) * 16), e.sy(-10 - hash(n + 9) * 24));
        g.stroke();
        g.setLineDash([]);
        if (k === 0) {
          vfx.spawn('sparkle', v, -20, 0);
          vfx.shake(2, 'h');
          bleed(e, v + (hash(n) - 0.5) * 16, -10 - hash(n + 9) * 24, 3, 1.2, 0.5);
        }
      }
      const esteem = 1 - clamp01((t - CRIT.point) / (CRIT.pointEnd - CRIT.point));
      rect(g, e.sx(v) - 20, e.sy(-48), 40, 6, '#1a0a1a');
      rect(g, e.sx(v) - 19, e.sy(-47), 38 * esteem, 4, esteem > 0.3 ? '#ff7ac8' : '#ff3030');
      drawText(g, 'SELF-ESTEEM', e.sx(v), e.sy(-56), { color: '#ffffff', align: 'center' });
    }
    if (t >= CRIT.pointEnd && t < CRIT.rip) speech(g, 'HOLD STILL.', e.sx(a - dir * 6), e.sy(-80), '#ffffff');
    // Rip!
    if (e.at(CRIT.rip)) {
      flashScreen(e, 3);
      vfx.shake(4, 'h');
      for (let i = 0; i < 18; i++) vfx.puff(v, -18, (Math.random() - 0.3) * dir * 5, -Math.random() * 4, i % 2 ? '#7a3ab0' : '#3ac0c0', 30, 3, 0.15);
    }
    // The iron maiden: a ring of needles closing in from every side.
    if (t >= CRIT.rip && t < CRIT.hold) {
      const close = easeIn(clamp01((t - CRIT.maiden) / (CRIT.closed - CRIT.maiden)));
      const back = t > CRIT.hold - 20 ? clamp01((t - (CRIT.hold - 20)) / 20) : 0;
      const n = 28;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * TAU;
        const cx = v;
        const cy = -18;
        const r0 = lerp(56, 6, close) + back * 30;
        const r1 = r0 + 12;
        needle(g, e.sx(cx + Math.cos(ang) * r1), e.sy(cy + Math.sin(ang) * r1 * 0.9), e.sx(cx + Math.cos(ang) * r0), e.sy(cy + Math.sin(ang) * r0 * 0.9));
      }
    }
    if (e.at(CRIT.closed)) {
      vfx.shake(7, 'h');
      flashScreen(e, 4, gore(e) ? '#ff2030' : '#ffffff');
      bleed(e, v, -18, 26, 3.5, 1);
    }
    if (t > CRIT.closed && t < CRIT.closed + 30 && t % 5 === 0) bleed(e, v + (Math.random() - 0.5) * 12, -18 + (Math.random() - 0.5) * 20, 3, 1.5, 0.5);
    if (t >= CRIT.closed && t < CRIT.closed + 30) drawText(g, 'FABULOUS.', e.sx(a), e.sy(-64), { color: '#e8d8ff', align: 'center' });
  },
};

// =============================================== Fluttershy: Bear Necessity

/*
 * Default super. Fluttershy screams (the one time she is loud), and her big
 * friend Harry the bear comes charging out of the woods and mauls the
 * opponent behind a cloud of fur and dust.
 */
const BEAR = { scream: 4, screamEnd: 34, charge: 36, arrive: 62, maul: 64, maulEnd: 136, leave: 140, hold: 160 } as const;

const flutterBear: Cinematic = {
  letterbox: true,
  victim(e) {
    const t = e.t;
    if (t >= BEAR.hold) return null;
    if (t >= BEAR.maul + 6 && t < BEAR.maulEnd) return { hide: true };
    if (t >= BEAR.maulEnd) {
      const p = clamp01((t - BEAR.maulEnd) / 10);
      return gore(e) ? { squash: [1.4, 0.45], tint: '#8a0010', tintAlpha: 0.55 * (1 - p * 0.3) } : { squash: [1.3, 0.55], rot: Math.sin(t * 0.4) * 0.2 };
    }
    return null;
  },
  front(e) {
    const { a, v, dir } = spot(e);
    const t = e.t;
    const { g, vfx } = e;
    // The scream: shout rings out of her and the screen shakes.
    if (t >= BEAR.scream && t < BEAR.screamEnd) {
      for (let i = 0; i < 4; i++) {
        const k = ((t - BEAR.scream) * 2 + i * 10) % 40;
        g.strokeStyle = `rgba(255,240,180,${1 - k / 40})`;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(e.sx(a + dir * 12) + 0.5, e.sy(-24) + 0.5, Math.max(1, k * 2), dir > 0 ? -0.8 : Math.PI - 0.8, dir > 0 ? 0.8 : Math.PI + 0.8);
        g.stroke();
      }
      drawText(g, 'AAAAAAAAH!', e.sx(a), e.sy(-66) + Math.sin(t * 3) * 2, { color: '#ffe066', align: 'center', scale: 2 });
      if (t % 4 === 0) vfx.shake(3, 'h');
    }
    // Harry charges in from the far edge.
    const from = v + dir * (VW * 0.45);
    if (t >= BEAR.charge && t < BEAR.arrive) {
      const p = easeIn((t - BEAR.charge) / (BEAR.arrive - BEAR.charge));
      const bx = lerp(from, v + dir * 18, p);
      bear(g, e.sx(bx), e.sy(0), -dir, t % 8 < 4 ? 1 : 0, t, 1.15);
      if (t % 3 === 0) vfx.spawn('dust', bx, 0, dir);
      if (t === BEAR.charge + 2) drawText(g, 'ROAAAR!', e.sx(bx), e.sy(-60), { color: '#ff7a3a', align: 'center', scale: 2 });
    }
    if (e.at(BEAR.arrive)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.shake(7, 'h');
    }
    // The maul: a cartoon fight cloud with claws, fur and worse flying out.
    if (t >= BEAR.maul && t < BEAR.maulEnd) {
      const cy = -20;
      for (let i = 0; i < 9; i++) {
        const ang = i * 0.7 + t * 0.4;
        const r = 20 + Math.sin(t * 0.9 + i) * 6;
        disc(g, e.sx(v + Math.cos(ang) * r), e.sy(cy + Math.sin(ang) * r * 0.7), 17 + Math.sin(t + i) * 3, i % 2 ? '#e8dcc8' : '#cbb89a');
      }
      // Harry's big head and back bulging out of the top of the cloud.
      oval(g, e.sx(v + dir * 4), e.sy(cy - 20), 22, 12, '#6a3e1e');
      // Paws, claws and a pony hoof poking out of the cloud
      const k = (t >> 2) % 4;
      const pk = (n: number) => [[-1, -1], [1, -0.6], [-0.6, 1], [1, 0.8]][(n + k) % 4]!;
      for (let i = 0; i < 2; i++) {
        const [px, py] = pk(i);
        oval(g, e.sx(v + px * 26), e.sy(cy + py * 18), 5, 4, '#4a2a12');
        for (let c = -1; c <= 1; c++) rect(g, e.sx(v + px * 30), e.sy(cy + py * 18 + c * 2), px * 3, 1, '#f0e8d8');
      }
      const [hx, hy] = pk(2);
      rect(g, e.sx(v + hx * 24), e.sy(cy + hy * 16), 4, 4, '#555566');
      const bh = cy - 34 + Math.sin(t * 0.8) * 3;
      disc(g, e.sx(v - dir * 12), e.sy(bh), 10, '#6a3e1e');
      disc(g, e.sx(v - dir * 18), e.sy(bh - 9), 3.5, '#6a3e1e');
      disc(g, e.sx(v - dir * 6), e.sy(bh - 9), 3.5, '#6a3e1e');
      oval(g, e.sx(v - dir * 20), e.sy(bh + 3), 5, 4, '#b07a44');
      rect(g, e.sx(v - dir * 14), e.sy(bh - 3), 2, 2, '#111111');
      rect(g, e.sx(v - dir * 23), e.sy(bh + 6), 6, 3, '#5a0a0a');
      if (t % 6 === 0) {
        vfx.shake(4, (t >> 1) % 2 ? 'h' : 'v');
        bleed(e, v + (Math.random() - 0.5) * 20, cy, 6, 3, 1.5);
        vfx.puff(v, cy, (Math.random() - 0.5) * 3, -2, '#6a3e1e', 20, 2, 0.1);
      }
      if (t % 18 < 9) drawText(g, ['CHOMP', 'RRRAWR', 'SNIKT', 'THWACK'][(t / 18) % 4 | 0]!, e.sx(v + ((t / 18) % 2 ? 30 : -30)), e.sy(-60), { color: '#ffffff', align: 'center' });
    }
    if (t >= BEAR.maulEnd && t < BEAR.hold + 20) {
      // Harry ambles off, satisfied.
      const p = clamp01((t - BEAR.leave) / 30);
      bear(g, e.sx(lerp(v + dir * 22, v + dir * 160, p)), e.sy(0), dir, 0, t, 1.15);
      if (gore(e) && t < BEAR.hold) oval(g, e.sx(v), e.sy(0), 18, 3, 'rgba(140,0,16,0.8)');
    }
  },
};

// ============================================ Fluttershy: The Whole Forest

/*
 * Awakened super. A confident Fluttershy whistles and every animal she has
 * ever befriended stampedes over the opponent, thousands of them. Then the
 * dragon she once stared down shows up and finishes the job.
 */
const HORDE = { whistle: 0, run: 22, runEnd: 120, dragon: 112, breath: 146, char: 160, crumble: 176, hold: 200 } as const;

const flutterHorde: Cinematic = {
  letterbox: true,
  victim(e) {
    const t = e.t;
    if (t >= HORDE.hold) return null;
    if (t >= HORDE.crumble) return { hide: true };
    if (t >= HORDE.breath) return { tint: t < HORDE.char ? '#ff6a1a' : '#1a0f0a', tintAlpha: t < HORDE.char ? 0.6 : 1, dx: Math.sin(t * 2) };
    if (t >= HORDE.run + 20 && t < HORDE.runEnd) return { rot: Math.sin(t * 0.8) * 0.25, squash: [1.1, 0.85 + 0.1 * Math.sin(t * 1.3)] };
    return null;
  },
  back(e) {
    // Back layer of the stampede (behind the fighters).
    const { a, v, dir } = spot(e);
    const t = e.t;
    if (t < HORDE.run || t >= HORDE.runEnd + 30) return;
    drawStampede(e, a, v, dir, t, 0);
  },
  front(e) {
    const { a, v, dir } = spot(e);
    const t = e.t;
    const { g, vfx } = e;
    if (t < HORDE.run) {
      drawText(g, 'EVERYPONY... I MEAN, EVERYONE!', e.sx(a), e.sy(-66), { color: '#ffd0f0', align: 'center' });
      if (t % 4 === 0) vfx.puff(a + dir * 8, -26, dir * 0.5, -0.5, '#ffffff', 16, 1);
    }
    if (t >= HORDE.run && t < HORDE.runEnd + 30) {
      drawStampede(e, a, v, dir, t, 1);
      if (t % 4 === 0) {
        vfx.shake(2, 'v');
        vfx.spawn('dust', v + (Math.random() - 0.5) * 80, 0, dir);
      }
      if (t > HORDE.run + 20 && t < HORDE.runEnd && t % 8 === 0) bleed(e, v, -20, 2, 1.5);
      if (t === HORDE.run + 10 || (t > HORDE.run + 10 && t < HORDE.run + 40)) drawText(g, 'x1,000,000', e.sx(v), e.sy(-70), { color: '#ffe066', align: 'center', scale: 2 });
    }
    // The dragon leans in from above the far side ...
    if (t >= HORDE.dragon && t < HORDE.hold + 16) {
      const inP = easeOut(clamp01((t - HORDE.dragon) / 26));
      const outP = clamp01((t - HORDE.hold) / 16);
      const hx = v + dir * lerp(150, 70, inP) + dir * outP * 80;
      const hy = lerp(-200, -62, inP) - outP * 140;
      const mouth = t >= HORDE.breath - 6 && t < HORDE.crumble ? 1 : t >= HORDE.dragon + 26 ? 0.5 : 0;
      dragon(g, e.sx(hx), e.sy(hy), -dir, mouth, t);
      if (e.at(HORDE.dragon + 20)) {
        vfx.shake(6, 'v');
        drawText(g, 'ROOOAAARRR', e.sx(hx), e.sy(hy - 40), { color: '#ff7a3a', align: 'center', scale: 2 });
      }
      if (t >= HORDE.dragon + 20 && t < HORDE.dragon + 34) drawText(g, 'ROOOAAARRR', e.sx(hx), e.sy(hy - 40), { color: '#ff7a3a', align: 'center', scale: 2 });
      // ... and breathes fire on the opponent.
      if (t >= HORDE.breath && t < HORDE.crumble + 6) {
        const mx = hx - dir * 1.4 * 40;
        const my = hy + 1.4 * 6;
        fireBreath(g, e.sx(mx), e.sy(my), e.sx(v - dir * 10), e.sy(-6), 26, t);
        flame(e, v, 0, 5);
        if (t % 3 === 0) vfx.shake(3, 'h');
      }
    }
    if (e.at(HORDE.crumble)) ash(e, v, 0, 50, -dir * 0.8);
    if (t >= HORDE.crumble && t < HORDE.hold) {
      oval(g, e.sx(v), e.sy(-2), 12, 3, '#3a3430');
      if (t % 3 === 0) ash(e, v, 0, 2, -dir);
    }
    if (e.at(HORDE.hold)) vfx.spawn('poof', v, 0, 0);
  },
};

/** One layer of the stampede: critters streaming from behind Fluttershy past the opponent. */
function drawStampede(e: CineEnv, a: number, v: number, dir: number, t: number, layer: number): void {
  const { g } = e;
  const start = a - dir * 60;
  const end = v + dir * 200;
  const span = end - start;
  const n = 150;
  const age = t - HORDE.run;
  const ending = clamp01((t - HORDE.runEnd) / 30);
  for (let i = layer; i < n; i += 2) {
    const speed = 2.4 + hash(i) * 2.2;
    const off = hash(i + 100) * span * dir;
    const d = ((age * speed + off * dir) % Math.abs(span)) / Math.abs(span);
    // As it ends, the herd thins out from the back.
    if (ending > 0 && hash(i + 200) < ending) continue;
    const kind = CRITTERS[i % CRITTERS.length]!;
    const x = start + d * span;
    const gy = 0 - (layer === 0 ? 3 : -2) - hash(i + 300) * 4;
    critter(g, kind, e.sx(x), e.sy(gy), dir, t + i);
  }
}

// ========================================================== Pinkie: Party!

/*
 * Default super. It rains balloons, streamers and confetti; Pinkie dances.
 * The balloons pile up until the opponent can't be seen, then the whole
 * bunch floats off into the sky ... and they're gone. (They come back down
 * eventually. Hard.)
 */
const PARTY_T = { rain: 0, shroud: 70, lift: 108, gone: 140, fall: 152, land: 178, hold: 180 } as const;

const pinkieBalloons: Cinematic = {
  letterbox: true,
  self(e) {
    const t = e.t;
    if (t >= PARTY_T.hold + 10) return null;
    return { dy: -Math.abs(Math.sin(t * 0.25)) * 6, rot: Math.sin(t * 0.25) * 0.12 };
  },
  victim(e) {
    const t = e.t;
    if (t >= PARTY_T.hold) return null;
    if (t >= PARTY_T.shroud && t < PARTY_T.lift) return { hide: true };
    if (t >= PARTY_T.lift && t < PARTY_T.fall) return { hide: true };
    if (t >= PARTY_T.fall) {
      const p = clamp01((t - PARTY_T.fall) / (PARTY_T.land - PARTY_T.fall));
      return { dy: lerp(-280, 0, easeIn(p)), rot: t * 0.4 };
    }
    return null;
  },
  back(e) {
    const { v } = spot(e);
    const t = e.t;
    const { g } = e;
    if (t > PARTY_T.rain + 10 && t < PARTY_T.lift) {
      // Streamers hanging from the top of the screen.
      for (let i = 0; i < 12; i++) streamer(g, e.sx(v - 150 + i * 26), e.sy(-200), 60 + hash(i) * 70, PARTY[i % PARTY.length]!, t);
    }
  },
  front(e) {
    const { a, v } = spot(e);
    const t = e.t;
    const { g, vfx } = e;
    if (t % 6 === 0 && t < PARTY_T.lift) vfx.spawn('confetti', v + (Math.random() - 0.5) * 200, -120, 0);
    // Background balloons drifting down all over the screen.
    if (t < PARTY_T.lift + 30) {
      for (let i = 0; i < 40; i++) {
        const x = v + (hash(i + 1000) - 0.5) * 420;
        const y = -240 + ((t * (0.8 + hash(i + 1100)) + hash(i + 1200) * 260) % 260);
        balloon(g, e.sx(x), e.sy(y), PARTY[i % PARTY.length]!, 4 + hash(i + 1300) * 2, t, 6);
      }
    }
    const n = 90;
    // Balloons fall from the sky and pile up over the opponent.
    for (let i = 0; i < n; i++) {
      const born = (i / n) * PARTY_T.shroud;
      if (t < born) continue;
      const fall = clamp01((t - born) / 26);
      const restX = v + (hash(i) - 0.5) * 46;
      const restY = -8 - hash(i + 1) * 40 * (1 - Math.abs(restX - v) / 30);
      const x0 = restX + (hash(i + 2) - 0.5) * 80;
      let x = lerp(x0, restX, easeOut(fall)) + Math.sin(t * 0.1 + i) * 2;
      let y = lerp(-240, restY, easeOut(fall));
      if (t >= PARTY_T.lift) {
        // The whole bunch lifts off together and drifts up out of sight.
        const p = easeIn(clamp01((t - PARTY_T.lift) / (PARTY_T.gone - PARTY_T.lift)));
        y -= p * 300;
        x += Math.sin(p * 4 + i) * 6 * p;
      }
      if (y < -320) continue;
      balloon(g, e.sx(x), e.sy(y), PARTY[i % PARTY.length]!, 6 + hash(i + 4) * 3, t, 8);
    }
    if (t >= PARTY_T.rain && t < PARTY_T.lift && t % 30 < 15) drawText(g, 'PARTY!', e.sx(a), e.sy(-70), { color: '#ff7ac8', align: 'center', scale: 2 });
    if (t >= PARTY_T.gone && t < PARTY_T.fall + 16) {
      drawText(g, '?', e.sx(v), e.sy(-40 - Math.abs(Math.sin(t * 0.2)) * 6), { color: '#ffe066', align: 'center', scale: 3 });
      drawText(g, 'WHERE\'D THEY GO?', e.sx(a), e.sy(-70), { color: '#ffffff', align: 'center' });
    }
    if (t >= PARTY_T.fall && t < PARTY_T.land) {
      // A couple of popped balloons trailing their fall.
      const p = clamp01((t - PARTY_T.fall) / (PARTY_T.land - PARTY_T.fall));
      const y = lerp(-280, 0, easeIn(p));
      oval(g, e.sx(v), e.sy(0), 4 + 16 * p, 2 + 2 * p, 'rgba(0,0,0,0.45)');
      for (let i = 0; i < 2; i++) rect(g, e.sx(v - 6 + i * 12), e.sy(y - 40 - i * 6), 3, 2, PARTY[i]!);
    }
    if (e.at(PARTY_T.land)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.shake(8, 'v');
      vfx.spawn('confetti', v, -10, 0);
    }
  },
};

// ======================================================= Pinkie: Party Tank

/*
 * Awakened super. Pinkie inflates into a balloon and floats off the top of
 * the screen. A moment of quiet. Then a tank rolls in (party hat, Pinkie in
 * the hatch) and fires point blank.
 */
const TANK = { inflate: 0, float: 22, gone: 56, roll: 74, stop: 108, aim: 110, fire: 124, smoke: 128, out: 150, hold: 170 } as const;

const pinkieTank: Cinematic = {
  letterbox: true,
  self(e) {
    const t = e.t;
    if (t < TANK.out) return { hide: true };
    return null;
  },
  victim(e) {
    const t = e.t;
    if (t >= TANK.hold) return null;
    if (t >= TANK.gone && t < TANK.roll) return { rot: Math.sin(t * 0.15) * 0.08 };
    // Direct hit: nothing left but a fine red mist.
    if (t >= TANK.fire + 2) return { hide: true };
    return null;
  },
  front(e) {
    const { a, v, dir } = spot(e);
    const t = e.t;
    const { g, vfx } = e;
    const mane = '#e4007c';
    const body = '#f5b7d0';
    // Balloon Pinkie: puffs up and floats away
    if (t < TANK.gone) {
      const inf = clamp01(t / TANK.float);
      const rise = easeIn(clamp01((t - TANK.float) / (TANK.gone - TANK.float))) * 260;
      const x = a + Math.sin(t * 0.1) * 8 * clamp01((t - TANK.float) / 10);
      const y = -22 - rise - inf * 6;
      const r = lerp(10, 18, inf);
      g.strokeStyle = '#e8e8e8';
      g.beginPath();
      g.moveTo(e.sx(x), e.sy(y + r * 1.2));
      g.lineTo(e.sx(x + Math.sin(t * 0.3) * 3), e.sy(y + r * 1.2 + 16));
      g.stroke();
      oval(g, e.sx(x), e.sy(y), r, r * 1.15, body);
      for (let i = 0; i < 8; i++) disc(g, e.sx(x - dir * r * 0.6 + Math.cos(i * 0.9) * r * 0.5), e.sy(y - r * 0.7 + Math.sin(i * 1.4) * r * 0.4), r * 0.35, mane);
      rect(g, e.sx(x + dir * r * 0.3), e.sy(y - 3), 2, 3, '#2a7ab0');
      rect(g, e.sx(x + dir * r * 0.3) - 1, e.sy(y + 3), 4, 1, '#c03070');
      oval(g, e.sx(x - r * 0.3), e.sy(y - r * 0.5), r * 0.2, r * 0.3, 'rgba(255,255,255,0.6)');
      if (t === 2) vfx.spawn('poof', a, 0, 0);
      if (t > TANK.float && t < TANK.float + 18) drawText(g, 'WHEEE!', e.sx(x), e.sy(y - 30), { color: '#ff7ac8', align: 'center' });
    }
    if (t >= TANK.gone && t < TANK.roll) {
      drawText(g, '...', e.sx(v), e.sy(-48), { color: '#ffffff', align: 'center', scale: 2 });
    }
    // The tank rolls in from behind where Pinkie stood.
    if (t >= TANK.roll - 10 && t < TANK.out + 4) {
      const p = easeOut(clamp01((t - TANK.roll) / (TANK.stop - TANK.roll)));
      const tx = lerp(a - dir * 220, a - dir * 20, p);
      const recoil = t >= TANK.fire && t < TANK.fire + 10 ? 10 * (1 - (t - TANK.fire) / 10) : 0;
      const aim = t >= TANK.aim ? lerp(0.15, 0.04, clamp01((t - TANK.aim) / 10)) : 0.15;
      if (t >= TANK.roll - 10 && t < TANK.roll) vfx.shake(2, 'v');
      partyTank(g, e.sx(tx), e.sy(0), dir, t, recoil, aim);
      if (t < TANK.stop && t % 4 === 0) vfx.spawn('dust', tx - dir * 40, 0, -dir);
      if (t >= TANK.aim && t < TANK.fire) drawText(g, 'SURPRISE!!', e.sx(tx), e.sy(-64), { color: '#ffe066', align: 'center', scale: 2 });
      if (e.at(TANK.fire)) {
        const mx = tx - dir * 4 + dir * 60;
        vfx.spawn('magicburst', mx, -26, 0);
        for (let i = 0; i < 20; i++) vfx.puff(mx, -26, dir * Math.random() * 6, (Math.random() - 0.5) * 3, i % 2 ? '#ffe066' : '#ff9a2a', 14, 3);
      }
      if (t >= TANK.fire && t < TANK.fire + 3) {
        // Shell streak
        const mx = tx + dir * 56;
        g.fillStyle = '#ffffff';
        g.fillRect(Math.min(e.sx(mx), e.sx(v)), e.sy(-26) - 1, Math.abs(e.sx(v) - e.sx(mx)), 3);
      }
    }
    if (e.at(TANK.fire + 2)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.spawn('magicburst', v, -18, 0);
      vfx.spawn('confetti', v, -20, 0);
      vfx.spawn('confetti', v, -30, 0);
      vfx.shake(12, 'h');
      flashScreen(e, 10, gore(e) ? '#ffd0d0' : '#fff0c0');
      flame(e, v, 0, 12);
      bleed(e, v, -18, 30, 4, 1);
    }
    if (t >= TANK.fire + 2 && t < TANK.fire + 12) {
      // The blast flash
      const p = (t - TANK.fire - 2) / 10;
      disc(g, e.sx(v), e.sy(-18), 30 * (1 - p) + 6, `rgba(255,${(220 - p * 100) | 0},80,${0.8 * (1 - p)})`);
    }
    if (t >= TANK.fire + 2 && t < TANK.hold) {
      // The mist: a slowly spreading, thinning cloud where they stood.
      const p = clamp01((t - TANK.fire - 2) / (TANK.hold - TANK.fire - 2));
      const cols = gore(e) ? ['200,0,24', '160,0,16', '230,40,50'] : ['255,122,200', '255,224,102', '122,224,255'];
      for (let i = 0; i < 9; i++) {
        const ang = hash(i + 70) * TAU;
        const d = (6 + hash(i + 71) * 22) * (0.4 + p * 1.2);
        const r = (10 + hash(i + 72) * 10) * (0.6 + p * 0.9);
        const a = 0.65 * (1 - p) * (0.6 + 0.4 * Math.sin(t * 0.2 + i));
        oval(g, e.sx(v + Math.cos(ang) * d), e.sy(-18 + Math.sin(ang) * d * 0.6 - p * 10), r, r * 0.7, `rgba(${cols[i % 3]},${a.toFixed(3)})`);
      }
      if (t % 2 === 0) {
        const c = gore(e) ? BLOOD : SOFT;
        for (let i = 0; i < 3; i++) e.vfx.puff(v + (Math.random() - 0.5) * 40, -6 - Math.random() * 34, (Math.random() - 0.5) * 0.5, -0.15 - Math.random() * 0.3, c[i % c.length]!, 40, 1, 0.004);
      }
      if (t < TANK.fire + 30) drawText(g, 'KA-BOOM!', e.sx(v), e.sy(-80), { color: '#ff7a1a', align: 'center', scale: 2 });
    }
    if (e.at(TANK.fire + 2)) {
      // The burst of mist itself.
      const c = gore(e) ? BLOOD : SOFT;
      for (let i = 0; i < 60; i++) {
        const ang = Math.random() * TAU;
        const sp = 0.5 + Math.random() * 3;
        vfx.puff(v, -18, Math.cos(ang) * sp, Math.sin(ang) * sp * 0.7 - 0.5, c[i % c.length]!, 40 + ((Math.random() * 30) | 0), 1, 0.02);
      }
    }
    if (e.at(TANK.hold)) vfx.spawn('poof', v, 0, 0);
    // Pinkie pops out of the tank and it vanishes.
    if (e.at(TANK.out)) {
      vfx.spawn('poof', a - dir * 20, 0, 0);
      vfx.spawn('confetti', a, -20, 0);
    }
  },
};

// ===================================================== Dash: Sonic Rainboom

/*
 * Default super. Dash rockets straight up off the screen, dives back down
 * from the clouds, breaks the sound barrier in a rainbow ring and slams into
 * the opponent at full speed. What's left is a smear (or a rainbow scorch).
 */
const BOOM = { up: 0, gone: 18, dive: 34, ring: 64, strike: 84, impact: 96, crater: 100, hop: 136, hold: 150 } as const;
const RAINBOW = ['#ff3a3a', '#ff9a2a', '#ffe14a', '#4ad04a', '#3a9aff', '#9a4aff'];

function rainbowTrail(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, width: number): void {
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const len = Math.hypot(x1 - x0, y1 - y0);
  g.save();
  g.translate(x0, y0);
  g.rotate(ang);
  const band = width / RAINBOW.length;
  RAINBOW.forEach((c, i) => {
    g.fillStyle = c;
    g.fillRect(0, -width / 2 + i * band, len, Math.ceil(band));
  });
  g.restore();
}

const dashRainboom: Cinematic = {
  letterbox: true,
  self(e) {
    const { a, v, dir } = spot(e);
    const t = e.t;
    if (t < BOOM.gone) return { dy: -easeIn(t / BOOM.gone) * 260 };
    if (t < BOOM.impact) return { hide: true };
    if (t < BOOM.hop) return { dx: v - dir * 10 - a };
    if (t < BOOM.hold + 6) {
      const p = clamp01((t - BOOM.hop) / (BOOM.hold + 6 - BOOM.hop));
      return { dx: (v - dir * 10 - a) * (1 - p), dy: -Math.sin(p * Math.PI) * 30 };
    }
    return null;
  },
  victim(e) {
    const t = e.t;
    if (t >= BOOM.impact && t < BOOM.hold) return { hide: true };
    if (t >= BOOM.ring && t < BOOM.impact) return { rot: -e.self.facing * 0.1 };
    return null;
  },
  front(e) {
    const { a, v, dir } = spot(e);
    const t = e.t;
    const { g, vfx } = e;
    if (t < BOOM.gone + 4) {
      const y = -easeIn(Math.min(1, t / BOOM.gone)) * 260;
      rainbowTrail(g, e.sx(a), e.sy(0), e.sx(a), e.sy(y - 10), 10);
      if (t === 1) vfx.spawn('dust', a, 0, 0);
    }
    // High in the sky: the dive, the vapour cone, the ring.
    const sky = { x: v - dir * 110, y: -120 };
    if (t >= BOOM.dive && t < BOOM.strike) {
      const p = (t - BOOM.dive) / (BOOM.strike - BOOM.dive);
      const x = lerp(sky.x - dir * 40, sky.x + dir * 30, p);
      const y = lerp(-165, sky.y + 30, p);
      rainbowTrail(g, e.sx(sky.x - dir * 60), e.sy(-180), e.sx(x), e.sy(y), 8);
      drawChar(e, 'dive', x, y, dir, 'default', 1, dir * 0.6);
      if (t < BOOM.ring) {
        // The vapour cone forming in front of her.
        const c = clamp01((t - BOOM.dive) / (BOOM.ring - BOOM.dive));
        g.globalAlpha = 0.3 + c * 0.5;
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.moveTo(e.sx(x + dir * 10), e.sy(y + 8));
        g.lineTo(e.sx(x - dir * 6), e.sy(y - 14 - c * 10));
        g.lineTo(e.sx(x - dir * 18), e.sy(y + 18 + c * 6));
        g.fill();
        g.globalAlpha = 1;
        if (t % 4 === 0) vfx.shake(1 + c * 3, 'h');
      }
    }
    if (e.at(BOOM.ring)) {
      flashScreen(e, 8);
      vfx.shake(8, 'h');
    }
    if (t >= BOOM.ring && t < BOOM.ring + 40) {
      // The rainboom: rainbow rings blasting outward.
      const p = (t - BOOM.ring) / 40;
      const cx = e.sx(lerp(sky.x - dir * 40, sky.x + dir * 30, (BOOM.ring - BOOM.dive) / (BOOM.strike - BOOM.dive)));
      const cy = e.sy(lerp(-165, sky.y + 30, (BOOM.ring - BOOM.dive) / (BOOM.strike - BOOM.dive)));
      RAINBOW.forEach((c, i) => {
        g.strokeStyle = c;
        g.globalAlpha = 1 - p;
        g.lineWidth = 3;
        g.beginPath();
        g.arc(cx + 0.5, cy + 0.5, Math.max(1, 10 + p * 220 - i * 4), 0, TAU);
        g.stroke();
      });
      g.globalAlpha = 1;
      if (t < BOOM.ring + 14) drawText(g, 'KA-BOOM!', cx, cy - 30, { color: '#ffffff', align: 'center', scale: 2 });
    }
    // The strike: a rainbow comet straight into them.
    if (t >= BOOM.strike && t < BOOM.impact) {
      const p = easeIn((t - BOOM.strike) / (BOOM.impact - BOOM.strike));
      const x = lerp(sky.x + dir * 30, v, p);
      const y = lerp(sky.y + 30, -16, p);
      rainbowTrail(g, e.sx(sky.x + dir * 20), e.sy(sky.y + 20), e.sx(x), e.sy(y), 14);
      disc(g, e.sx(x), e.sy(y), 8, '#ffffff');
      drawChar(e, 'dive', x, y + 10, dir, 'default', 1, dir * 0.9);
    }
    if (e.at(BOOM.impact)) {
      flashScreen(e, 12);
      vfx.shake(14, 'v');
      vfx.spawn('slam', v, 0, 0);
      vfx.spawn('rainbow', v, -10, 0);
      bleed(e, v, -14, 40, 6, 2);
    }
    if (t >= BOOM.impact && t < BOOM.hold + 10) {
      const fade = 1 - clamp01((t - BOOM.hold) / 10);
      g.globalAlpha = fade;
      // Crater
      oval(g, e.sx(v), e.sy(0), 30, 4, '#2a1a10');
      if (gore(e)) {
        // The red smear, streaked out along the ground in the direction she hit.
        g.fillStyle = '#a00010';
        g.beginPath();
        g.moveTo(e.sx(v - dir * 10), e.sy(-1));
        g.lineTo(e.sx(v + dir * 70), e.sy(-1));
        g.lineTo(e.sx(v + dir * 90), e.sy(1));
        g.lineTo(e.sx(v - dir * 16), e.sy(2));
        g.fill();
        g.fillStyle = '#d01020';
        for (let i = 0; i < 9; i++) oval(g, e.sx(v + dir * hash(i) * 80), e.sy(-1 + hash(i + 3) * 2), 2 + hash(i + 6) * 5, 1.5, '#d01020');
        // Drips up the wall of the frame
        for (let i = 0; i < 6; i++) rect(g, e.sx(v + dir * (20 + hash(i + 12) * 60)), e.sy(-1 - hash(i + 15) * 8), 2, 2 + hash(i + 18) * 6, '#a00010');
      } else {
        for (let i = 0; i < RAINBOW.length; i++) rect(g, e.sx(v - dir * 10) + Math.min(0, dir * 90), e.sy(-3 + i), 90, 1, RAINBOW[i]!);
      }
      g.globalAlpha = 1;
      if (t < BOOM.impact + 30 && t % 3 === 0) vfx.puff(v + (Math.random() - 0.5) * 40, -Math.random() * 20, (Math.random() - 0.5) * 2, -1, RAINBOW[(Math.random() * 6) | 0]!, 30, 2);
      if (t >= BOOM.impact + 10 && t < BOOM.hop) drawText(g, '20% COOLER.', e.sx(v - dir * 10), e.sy(-60), { color: '#7ad0ff', align: 'center' });
    }
    if (e.at(BOOM.hold)) vfx.spawn('poof', v, 0, 0);
  },
};

// ============================================== Dash: Wonderbolt Tornado

/*
 * Awakened super. The Wonderbolts line up beside Dash, salute, then all five
 * streak back and forth across the screen until the air itself spins into a
 * tornado. It lifts the opponent, spins them, flings them into the sky and
 * the ground swallows them on the way down.
 */
const TORNADO = { lineup: 0, salute: 24, streak: 34, funnel: 60, lift: 76, fling: 148, gone: 160, fall: 176, crash: 190, hold: 200 } as const;

const dashTornado: Cinematic = {
  letterbox: true,
  self(e) {
    const t = e.t;
    if (t >= TORNADO.streak && t < TORNADO.gone) return { hide: true };
    return null;
  },
  victim(e) {
    const t = e.t;
    if (t >= TORNADO.hold) return null;
    if (t >= TORNADO.lift && t < TORNADO.fling) {
      const p = clamp01((t - TORNADO.lift) / 50);
      return { dy: -p * 90 + Math.sin(t * 0.4) * 4, rot: t * 0.5 * p, dx: Math.sin(t * 0.35) * 14 * p };
    }
    if (t >= TORNADO.fling && t < TORNADO.fall) return { dy: lerp(-90, -400, easeIn(clamp01((t - TORNADO.fling) / 12))), rot: t * 0.6 };
    if (t >= TORNADO.fall && t < TORNADO.crash) return { dy: lerp(-400, 0, easeIn((t - TORNADO.fall) / (TORNADO.crash - TORNADO.fall))), rot: Math.PI };
    if (t >= TORNADO.crash) return { dy: 10, squash: [1.3, 0.6], rot: Math.PI };
    return null;
  },
  back(e) {
    const { v } = spot(e);
    const t = e.t;
    const { g } = e;
    if (t < TORNADO.funnel || t >= TORNADO.fling + 12) return;
    // The funnel: stacked, spinning ellipses that widen toward the top.
    const grow = clamp01((t - TORNADO.funnel) / 24);
    const fade = 1 - clamp01((t - TORNADO.fling) / 12);
    const top = -200 * grow;
    g.globalAlpha = 0.75 * fade;
    for (let y = 0; y > top; y -= 6) {
      const k = -y / 200;
      const wv = 8 + k * 60;
      const sway = Math.sin(t * 0.15 + k * 3) * 10 * k;
      const c = ((y / 6 + (t >> 1)) & 1) ? '#c8d0e0' : '#9aa4b8';
      oval(g, e.sx(v + sway), e.sy(y), wv, 3 + k * 4, c);
    }
    g.globalAlpha = 1;
  },
  front(e) {
    const { a, v, dir } = spot(e);
    const t = e.t;
    const { g, vfx } = e;
    // Line-up and salute: four Wonderbolts fly in beside Dash.
    if (t < TORNADO.streak) {
      for (let i = 0; i < 4; i++) {
        const p = easeOut(clamp01((t - i * 3) / 18));
        const x = lerp(a - dir * (220 + i * 30), a - dir * (24 + i * 26), p);
        const y = -4 - (i % 2) * 6;
        wonderbolt(e, p < 1 ? 'fly2' : 'fly1', x, y - 6, dir);
      }
      if (t >= TORNADO.salute) drawText(g, 'WONDERBOLTS!', e.sx(a - dir * 30), e.sy(-66), { color: '#7ad0ff', align: 'center', scale: 2 });
    }
    // Back and forth across the whole screen in streaks of colour.
    if (t >= TORNADO.streak && t < TORNADO.gone) {
      const left = v - 200;
      const width = 400;
      for (let i = 0; i < 5; i++) {
        const speed = 0.05 + clamp01((t - TORNADO.streak) / 60) * 0.12;
        const ph = ((t - TORNADO.streak) * speed + i * 0.21) % 2;
        const goingRight = ph < 1;
        const p = goingRight ? ph : 2 - ph;
        const x = left + p * width;
        const y = -14 - i * 10 - Math.sin(p * Math.PI) * 10;
        const trail = goingRight ? -60 : 60;
        const col = i === 0 ? RAINBOW : ['#d4f6ff', '#2c3fa6', '#ffd030'];
        const band = 6 / col.length;
        col.forEach((c, k) => rect(g, e.sx(x + Math.min(0, trail)), e.sy(y - 3 + k * band), Math.abs(trail), Math.ceil(band), c));
        if (i === 0) drawChar(e, 'dash', x, y + 10, goingRight ? 1 : -1);
        else wonderbolt(e, 'fly2', x, y + 10, goingRight ? 1 : -1);
      }
      if (t % 4 === 0) vfx.puff(v + (Math.random() - 0.5) * 60, -Math.random() * 100, (Math.random() - 0.5) * 4, -1, '#ffffff', 20, 1);
    }
    if (t >= TORNADO.lift && t < TORNADO.fling && t % 3 === 0) {
      vfx.puff(v + (Math.random() - 0.5) * 50, -Math.random() * 30, (Math.random() - 0.5) * 3, -2, ['#7a5a3a', '#4aa040', '#a08060'][(Math.random() * 3) | 0]!, 30, 2, -0.02);
      if (t % 12 === 0) vfx.shake(3, 'h');
    }
    if (e.at(TORNADO.fling)) {
      vfx.shake(6, 'v');
      flashScreen(e, 4);
    }
    if (t >= TORNADO.gone && t < TORNADO.fall) drawText(g, 'SO LONG!', e.sx(v), e.sy(-80), { color: '#ffffff', align: 'center', scale: 2 });
    if (t >= TORNADO.fall && t < TORNADO.crash) {
      const p = (t - TORNADO.fall) / (TORNADO.crash - TORNADO.fall);
      oval(g, e.sx(v), e.sy(0), 4 + 16 * p, 2 + 2 * p, 'rgba(0,0,0,0.45)');
      if (p > 0.5) for (let i = 0; i < 3; i++) rect(g, e.sx(v - 8 + i * 8), e.sy(lerp(-400, 0, easeIn(p)) - 60 - i * 10), 1, 30, 'rgba(255,255,255,0.6)');
    }
    if (e.at(TORNADO.crash)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.spawn('quake', v, 0, 0);
      vfx.shake(14, 'v');
      flashScreen(e, 6);
      bleed(e, v, -4, 12, 3, 2);
    }
    if (t >= TORNADO.crash && t < TORNADO.hold + 10) {
      // Crater with cracks running out.
      oval(g, e.sx(v), e.sy(1), 26, 5, '#2a1a10');
      for (let i = 0; i < 6; i++) rect(g, e.sx(v + (i - 2.5) * 12), e.sy(1) + (i % 2), 9, 1, '#120a06');
      drawText(g, 'TO THE LITHOSPHERE!', e.sx(v), e.sy(-60), { color: '#ffe066', align: 'center' });
    }
  },
};

export const MANE_CINEMATICS: Record<string, Cinematic> = {
  ajTree,
  ajBarrage,
  rarityGown,
  rarityCritique,
  flutterBear,
  flutterHorde,
  pinkieBalloons,
  pinkieTank,
  dashRainboom,
  dashTornado,
};

/** Hold lengths (frames) the move data must match; checked by the tests. */
export const MANE_HOLDS: Record<string, number> = {
  ajTree: TREE.hold,
  ajBarrage: BARRAGE.hold,
  rarityGown: GOWN.hold,
  rarityCritique: CRIT.hold,
  flutterBear: BEAR.hold,
  flutterHorde: HORDE.hold,
  pinkieBalloons: PARTY_T.hold,
  pinkieTank: TANK.hold,
  dashRainboom: BOOM.hold,
  dashTornado: TORNADO.hold,
};

