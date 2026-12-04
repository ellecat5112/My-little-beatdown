/**
 * Cutscene templates: cinematic supers made from data alone, so add-on
 * characters get full cutscenes without code. A cinematic grab's `_cine`
 * state names a template and fills in its settings:
 *
 *   "cinematic": "kit.rain",
 *   "cineParams": { "prop": "apple", "colors": ["#e02020", "#30a030"], "say": "Soup's on!", "finish": "giant" }
 *
 * Every template stretches its timeline to the state's `throw.holdFrames`
 * (90 to 300 frames work well). Shared settings:
 *
 *   say      line the attacker shouts at the start
 *   end      word splashed over the finisher
 *   colors   theme colours (first is the main one)
 *   prop     a prop from PROPS (heart, star, note, apple, ...) or a list of them
 *   words    impact words for multi-hit templates
 *
 * Template list and their own settings: see TEMPLATE_DOCS at the bottom.
 * Gore follows the Cutscene Gore setting like the hand-made cutscenes.
 */
import { beam, clamp01, easeOut, epx4, lerp, type CineEnv, type Cinematic } from './cineKit';
import { TAU, bleed, disc, easeIn, fireBreath, flashScreen, gore, hash, oval, rect, speech, spot } from './cineMane';
import { drawText } from './font';
import { VH, VW } from './screen';

// ------------------------------------------------------------------ params

function str(e: CineEnv, k: string, d: string): string {
  const v = e.params[k];
  return typeof v === 'string' ? v : d;
}
function num(e: CineEnv, k: string, d: number): number {
  const v = e.params[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}
function colors(e: CineEnv): string[] {
  const v = e.params.colors;
  const list = Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)) : [];
  return list.length ? list : ['#ff8ad8', '#ffe066', '#7ae0ff', '#ffffff'];
}
function props(e: CineEnv, d = 'star'): string[] {
  const v = e.params.prop;
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) {
    const l = v.filter((x): x is string => typeof x === 'string');
    if (l.length) return l;
  }
  return [d];
}
function words(e: CineEnv, d: string[]): string[] {
  const v = e.params.words;
  const l = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  return l.length ? l : d;
}
const pick = <T>(l: T[], i: number): T => l[((Math.floor(i) % l.length) + l.length) % l.length]!;

/** Timeline helper: fraction of the hold elapsed and one-shot checks at a fraction. */
function clock(e: CineEnv) {
  const H = e.hold;
  return {
    H,
    u: e.t / H,
    f: (x: number) => Math.round(H * x),
    at: (x: number) => e.at(Math.round(H * x)),
    /** 0..1 progress through [a, b) of the hold. */
    p: (a: number, b: number) => clamp01((e.t / H - a) / (b - a)),
    in: (a: number, b: number) => e.t >= H * a && e.t < H * b,
  };
}

// ------------------------------------------------------------------- props

/** Draw prop `kind` centred at screen (x, y), about `s` px in radius. */
export function drawProp(g: CanvasRenderingContext2D, kind: string, x: number, y: number, s: number, rot = 0, tint?: string): void {
  g.save();
  g.translate(Math.round(x), Math.round(y));
  if (rot) g.rotate(rot);
  const k = s / 6;
  g.scale(k, k);
  const c = (d: string) => tint ?? d;
  switch (kind) {
    case 'heart':
      disc(g, -2, -1, 3, c('#ff3a6a'));
      disc(g, 2, -1, 3, c('#ff3a6a'));
      g.fillStyle = c('#ff3a6a');
      g.beginPath();
      g.moveTo(-5, 0);
      g.lineTo(0, 6);
      g.lineTo(5, 0);
      g.fill();
      disc(g, -2.5, -2, 1, '#ffffff');
      break;
    case 'star':
    case 'compass': {
      const pts = kind === 'compass' ? 4 : 5;
      g.fillStyle = c(kind === 'compass' ? '#ffd040' : '#ffe066');
      g.beginPath();
      for (let i = 0; i < pts * 2; i++) {
        const a = (i / (pts * 2)) * TAU - Math.PI / 2;
        const r = i % 2 ? 2.4 : 6;
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.fill();
      disc(g, 0, 0, 1.2, '#ffffff');
      break;
    }
    case 'sparkle':
      rect(g, -0.5, -6, 1, 12, c('#ffffff'));
      rect(g, -6, -0.5, 12, 1, c('#ffffff'));
      rect(g, -1.5, -1.5, 3, 3, c('#fff6a0'));
      break;
    case 'note':
      oval(g, -2, 3, 2.6, 2, c('#7a40d0'), -0.4);
      rect(g, 0, -6, 1, 9, c('#7a40d0'));
      rect(g, 0, -6, 4, 2, c('#7a40d0'));
      break;
    case 'snowflake':
      g.strokeStyle = c('#e8f6ff');
      g.lineWidth = 1.2;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI;
        g.beginPath();
        g.moveTo(Math.cos(a) * -6, Math.sin(a) * -6);
        g.lineTo(Math.cos(a) * 6, Math.sin(a) * 6);
        g.stroke();
      }
      disc(g, 0, 0, 1.5, '#ffffff');
      break;
    case 'flower':
    case 'blossom':
    case 'morningglory':
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        disc(g, Math.cos(a) * 3, Math.sin(a) * 3, 2.6, c(kind === 'morningglory' ? '#6a60ff' : '#c060f0'));
      }
      disc(g, 0, 0, 2, '#ffe040');
      break;
    case 'tulip':
      rect(g, -0.5, 1, 1, 6, '#30a040');
      g.fillStyle = c('#ff3a7a');
      g.beginPath();
      g.moveTo(-4, -4);
      g.lineTo(-2, -1);
      g.lineTo(0, -5);
      g.lineTo(2, -1);
      g.lineTo(4, -4);
      g.lineTo(3, 2);
      g.lineTo(-3, 2);
      g.fill();
      break;
    case 'bluebell':
      rect(g, -0.5, -6, 1, 4, '#30a040');
      oval(g, 0, 0, 4, 4, c('#4060e0'));
      rect(g, -4, 2, 8, 2, c('#4060e0'));
      disc(g, -1.5, -1, 1, '#ffffff');
      break;
    case 'rose':
      disc(g, 0, -1, 4.5, c('#d01040'));
      disc(g, 0.5, -1.5, 2.6, '#ff6080');
      disc(g, 0.8, -1.8, 1.2, c('#a00830'));
      rect(g, -0.5, 3, 1, 4, '#30a040');
      oval(g, 2, 5, 2, 1, '#30a040', -0.5);
      break;
    case 'butterfly':
      oval(g, -3, -2, 3, 3.6, c('#ff9020'), -0.3);
      oval(g, 3, -2, 3, 3.6, c('#ff9020'), 0.3);
      oval(g, -2.4, 3, 2, 2.4, c('#ffd040'));
      oval(g, 2.4, 3, 2, 2.4, c('#ffd040'));
      rect(g, -0.5, -4, 1, 9, '#402010');
      break;
    case 'apple':
      disc(g, 0, 1, 5, c('#e02020'));
      disc(g, -2, -1, 1.4, '#ff9090');
      rect(g, -0.5, -6, 1, 3, '#6a3a10');
      oval(g, 2.5, -4.5, 2, 1, '#30a030', -0.4);
      break;
    case 'peach':
      disc(g, 0, 1, 5, c('#ffa070'));
      disc(g, 1.5, 1.5, 3, '#ff6a50');
      rect(g, -0.5, -5, 1, 2, '#6a3a10');
      oval(g, 2.5, -4.5, 2, 1, '#40a040', -0.4);
      break;
    case 'cone':
      g.fillStyle = '#d09050';
      g.beginPath();
      g.moveTo(-3.5, 0);
      g.lineTo(3.5, 0);
      g.lineTo(0, 8);
      g.fill();
      disc(g, 0, -1.5, 4, c('#ff80c0'));
      disc(g, -1.5, -3, 1, '#ffffff');
      disc(g, 0, -6, 1.2, '#e02040');
      break;
    case 'bubble':
      g.strokeStyle = c('#9ad6ff');
      g.lineWidth = 1;
      g.beginPath();
      g.arc(0, 0, 5.5, 0, TAU);
      g.stroke();
      g.globalAlpha *= 0.25;
      disc(g, 0, 0, 5, c('#9ad6ff'));
      g.globalAlpha /= 0.25;
      disc(g, -2, -2, 1.2, '#ffffff');
      break;
    case 'mint':
      disc(g, 0, 0, 5, '#ffffff');
      for (let i = 0; i < 4; i++) {
        g.fillStyle = c('#20b060');
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, 5, (i / 4) * TAU, (i / 4) * TAU + 0.8);
        g.fill();
      }
      rect(g, -8, -1, 3, 2, '#ffffff');
      rect(g, 5, -1, 3, 2, '#ffffff');
      break;
    case 'cotton':
      for (let i = 0; i < 6; i++) disc(g, Math.cos(i) * 3, Math.sin(i * 1.3) * 2.5, 3.2, c('#ffb0d8'));
      disc(g, -1, -1, 2, '#ffe0f0');
      break;
    case 'bow':
      g.fillStyle = c('#ff4aa8');
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(-6, -4);
      g.lineTo(-6, 4);
      g.fill();
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(6, -4);
      g.lineTo(6, 4);
      g.fill();
      disc(g, 0, 0, 1.8, '#ffa8d8');
      break;
    case 'bolt':
      g.fillStyle = c('#3a8aff');
      g.beginPath();
      g.moveTo(1, -7);
      g.lineTo(-4, 1);
      g.lineTo(0, 1);
      g.lineTo(-2, 7);
      g.lineTo(4, -1);
      g.lineTo(0, -1);
      g.fill();
      break;
    case 'balloon':
      oval(g, 0, -2, 4.4, 5, c('#ff4060'));
      disc(g, -1.5, -4, 1, '#ffffff');
      g.strokeStyle = '#606060';
      g.lineWidth = 0.6;
      g.beginPath();
      g.moveTo(0, 3);
      g.quadraticCurveTo(2, 6, 0, 9);
      g.stroke();
      break;
    case 'hotair':
      oval(g, 0, -2, 5.5, 6, c('#ff5a3a'));
      rect(g, -1.5, -8, 3, 12, '#ffe040');
      rect(g, -2.5, 6, 5, 3, '#806040');
      g.strokeStyle = '#806040';
      g.lineWidth = 0.6;
      g.beginPath();
      g.moveTo(-4, 2);
      g.lineTo(-2, 6);
      g.moveTo(4, 2);
      g.lineTo(2, 6);
      g.stroke();
      break;
    case 'parasol':
      g.fillStyle = c('#ff4a90');
      g.beginPath();
      g.arc(0, 0, 6, Math.PI, TAU);
      g.fill();
      rect(g, -0.5, 0, 1, 7, '#806040');
      rect(g, -2, -5, 1, 5, '#ffffff');
      rect(g, 2, -5, 1, 5, '#ffffff');
      break;
    case 'moon':
      disc(g, 0, 0, 5.5, c('#ffe680'));
      disc(g, 2.5, -1.5, 4.6, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-out';
      disc(g, 2.6, -1.6, 4.4, '#000000');
      g.globalCompositeOperation = 'source-over';
      break;
    case 'leaf':
      oval(g, 0, 0, 6, 3, c('#30a050'), 0.6);
      g.strokeStyle = '#1a6030';
      g.lineWidth = 0.6;
      g.beginPath();
      g.moveTo(-4, -3);
      g.lineTo(4, 3);
      g.stroke();
      break;
    case 'crown':
      g.fillStyle = c('#ffd020');
      g.beginPath();
      g.moveTo(-6, 4);
      g.lineTo(-6, -3);
      g.lineTo(-3, 0);
      g.lineTo(0, -5);
      g.lineTo(3, 0);
      g.lineTo(6, -3);
      g.lineTo(6, 4);
      g.fill();
      disc(g, 0, 1, 1.4, '#e02040');
      break;
    case 'whistle':
      oval(g, 1, 1, 4.5, 3.5, c('#c8d0e0'));
      rect(g, -6, -2, 5, 3, c('#c8d0e0'));
      disc(g, 2, 0, 1.2, '#506080');
      break;
    case 'shell':
      g.fillStyle = c('#ffc0b0');
      g.beginPath();
      g.moveTo(0, 5);
      for (let i = 0; i <= 6; i++) {
        const a = Math.PI + (i / 6) * Math.PI;
        g.lineTo(Math.cos(a) * 6, Math.sin(a) * 6 + 2);
      }
      g.fill();
      break;
    case 'sun':
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        rect(g, Math.cos(a) * 6 - 1, Math.sin(a) * 6 - 1, 2, 2, c('#ffb020'));
      }
      disc(g, 0, 0, 4, c('#ffe040'));
      break;
    case 'gem':
      g.fillStyle = c('#60d0ff');
      g.beginPath();
      g.moveTo(-5, -2);
      g.lineTo(-2, -5);
      g.lineTo(2, -5);
      g.lineTo(5, -2);
      g.lineTo(0, 6);
      g.fill();
      rect(g, -2, -4, 2, 2, '#ffffff');
      break;
    case 'cupcake':
      rect(g, -4, 0, 8, 5, c('#ff80b0'));
      oval(g, 0, -1, 5, 3.5, '#fff0f6');
      disc(g, 0, -4, 1.4, '#e02040');
      break;
    case 'drop':
      g.fillStyle = c('#4aa8ff');
      g.beginPath();
      g.moveTo(0, -6);
      g.quadraticCurveTo(5, 2, 0, 5);
      g.quadraticCurveTo(-5, 2, 0, -6);
      g.fill();
      break;
    case 'firework': {
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU;
        rect(g, Math.cos(a) * 5 - 0.5, Math.sin(a) * 5 - 0.5, 1.5, 1.5, i % 2 ? c('#ff6060') : '#ffe060');
      }
      disc(g, 0, 0, 1.5, '#ffffff');
      break;
    }
    case 'sock':
      rect(g, -2, -6, 4, 8, c('#ff70a0'));
      rect(g, -2, 1, 7, 4, c('#ff70a0'));
      rect(g, -2, -3, 4, 1, '#ffffff');
      break;
    case 'baton':
      rect(g, -6, -0.6, 12, 1.2, c('#e0e0ff'));
      disc(g, -6, 0, 1.6, '#ff4080');
      disc(g, 6, 0, 1.6, '#ff4080');
      break;
    default:
      disc(g, 0, 0, 4, c('#ffffff'));
  }
  g.restore();
}

// ----------------------------------------------------------------- helpers

/** The attacker's frame (any pose name), optionally tinted, feet at stage (x, y). */
function poseAt(e: CineEnv, sprite: string, x: number, y: number, facing: number, opts: { scale?: number; tint?: string; alpha?: number; rot?: number } = {}): void {
  const img = e.sprites.get(e.char, sprite, opts.tint ? { kind: 'tint', color: opts.tint, alpha: 1 } : { kind: 'palette', id: e.palette });
  if (!img) return;
  const [pvx, pvy] = e.sprites.pivot(e.char, sprite);
  const sc = opts.scale ?? 1;
  const big = sc >= 1.75;
  const src = big ? epx4(img) : img;
  const pk = big ? 4 : 1;
  const { g } = e;
  g.save();
  g.globalAlpha = opts.alpha ?? 1;
  g.translate(Math.round(e.sx(x)), Math.round(e.sy(y)));
  if (opts.rot) g.rotate(opts.rot);
  g.scale((facing * sc) / pk, sc / pk);
  g.drawImage(src, -pvx * pk, -pvy * pk);
  g.restore();
}

function sayLine(e: CineEnv, until = 0.16): void {
  const line = str(e, 'say', '');
  if (!line || e.t >= e.hold * until) return;
  const { a } = spot(e);
  speech(e.g, line, e.sx(a), e.sy(-62), colors(e)[1] ?? '#ffe680');
}

function endWord(e: CineEnv, from: number, to = 1.05, d = 'K.O.!'): void {
  const w = str(e, 'end', d);
  const c = clock(e);
  if (!w || !c.in(from, to)) return;
  const { v } = spot(e);
  const pop = 1 + (1 - c.p(from, from + 0.05)) * 0.6;
  drawText(e.g, w, e.sx(v), e.sy(-70), { color: colors(e)[0], align: 'center', scale: pop > 1.3 ? 3 : 2 });
}

function impact(e: CineEnv, x: number, y: number, word: string, n = 6, col?: string): void {
  e.vfx.shake(4, 'h');
  e.vfx.spawn('sparkle', x, y, 0);
  const cs = colors(e);
  for (let i = 0; i < n; i++) e.vfx.puff(x, y, (Math.random() - 0.5) * 4, -Math.random() * 3, col ?? pick(cs, i), 22, 2, 0.12);
  if (gore(e) && Math.random() < 0.35) bleed(e, x, y, 3, 2, 1);
  void word;
}

/** A soft vertical-band sky covering the screen (screen coordinates). */
function skyBands(g: CanvasRenderingContext2D, bands: string[]): void {
  for (let i = 0; i < bands.length; i++) rect(g, -8, -8 + (i * (VH + 16)) / bands.length, VW + 16, (VH + 16) / bands.length + 1, bands[i]!);
}

const SKIES: Record<string, string[]> = {
  day: ['#4a9ae8', '#6ab4f0', '#8acaf6', '#aadcfa', '#cceafc'],
  night: ['#0a0a2a', '#14143a', '#1e1e4a', '#28285a', '#34346a'],
  space: ['#05030f', '#0a0620', '#120a30', '#0a0620', '#05030f'],
  sunset: ['#3a1a5a', '#7a2a6a', '#c04a6a', '#ff7a5a', '#ffb060'],
  sea: ['#6ac8f0', '#3aa0d8', '#1a7ab8', '#0a5a98', '#063a70'],
  dream: ['#ffd0f0', '#f0c0ff', '#d0c8ff', '#c0e0ff', '#c8fff0'],
};

function starsField(g: CanvasRenderingContext2D, t: number, n: number, drift = 0.2): void {
  for (let i = 0; i < n; i++) {
    const x = (hash(i) * (VW + 40) + t * drift * (1 + hash(i + 9))) % (VW + 40) - 20;
    const y = hash(i + 50) * VH;
    const tw = (Math.sin(t * 0.2 + i) + 1) / 2;
    rect(g, x, y, 1 + (tw > 0.8 ? 1 : 0), 1, tw > 0.5 ? '#ffffff' : '#a0a0d0');
  }
}

// ================================================================ templates

/* rain: props rain down and bury the opponent. finish: "giant" | "burst" | "bury". count. */
const rain: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    const fin = str(e, 'finish', 'giant');
    if (c.u >= 1) return null;
    if (fin === 'giant' && c.in(0.72, 0.9)) return { squash: [lerp(1.8, 1.1, c.p(0.72, 0.9)), lerp(0.25, 0.8, c.p(0.72, 0.9))] };
    if (c.in(0.12, 0.7)) return { dx: Math.sin(e.t * 1.7) * 1.2, squash: [1, 1 - c.p(0.12, 0.7) * 0.15] };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { a, v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    const pr = props(e, 'star');
    const n = Math.round(num(e, 'count', 70));
    const fin = str(e, 'finish', 'giant');
    sayLine(e);
    // The call: sparkles fly up from the attacker
    if (c.in(0, 0.14) && e.t % 3 === 0) vfx.puff(a + dir * 6, -30, (Math.random() - 0.5) * 1.2, -3, pick(cs, e.t), 20, 2, 0);
    // The downpour
    const t0 = c.f(0.12), t1 = c.f(0.66);
    let landed = 0;
    for (let i = 0; i < n; i++) {
      const start = t0 + (i / n) * (t1 - t0);
      const k = (e.t - start) / 22;
      if (k < 0) continue;
      const px = v + (hash(i) - 0.5) * 46;
      const pileH = Math.min(1, landed / n) * 34;
      if (k < 1) {
        const y = lerp(-170, -4 - (hash(i + 3) * pileH), easeIn(k));
        drawProp(g, pick(pr, i), e.sx(px), e.sy(y), 6, k * 4 * (hash(i + 1) - 0.5), undefined);
      } else {
        landed++;
        if (fin !== 'burst' || e.t < c.f(0.72)) {
          const hgt = 4 + hash(i + 7) * Math.min(34, (i / n) * 40);
          drawProp(g, pick(pr, i), e.sx(v + (hash(i) - 0.5) * (40 - hgt * 0.6)), e.sy(-hgt), 6, hash(i + 2) * TAU * 0.2);
        }
        if (Math.abs(e.t - start - 22) < 0.5) {
          vfx.puff(px, -4, 0, -1, pick(cs, i), 12, 1, 0.1);
          if (i % 6 === 0) vfx.shake(2, 'v');
        }
      }
    }
    if (c.in(0.14, 0.66) && e.t % 14 === 0) drawText(g, pick(words(e, ['BONK', 'THUD', 'PLOP']), e.t / 14), e.sx(v + ((e.t / 14) % 2 ? 30 : -30)), e.sy(-80), { color: '#ffffff', align: 'center' });
    // Finisher
    if (fin === 'giant') {
      const gp = c.p(0.62, 0.72);
      if (c.in(0.56, 0.72)) {
        // Shadow grows first
        oval(g, e.sx(v), e.sy(0), 10 + gp * 30, 2 + gp * 4, 'rgba(0,0,0,0.35)');
        if (c.in(0.56, 0.62) && e.t % 6 < 3) drawText(g, '!', e.sx(v), e.sy(-60), { color: '#ff4040', align: 'center', scale: 3 });
      }
      if (c.in(0.62, 0.95)) {
        const y = c.u < 0.72 ? lerp(-260, -26, easeIn(gp)) : -26 + Math.sin(c.p(0.72, 0.8) * Math.PI) * -10;
        drawProp(g, pr[0]!, e.sx(v), e.sy(y), 34, 0);
      }
      if (c.at(0.72)) {
        vfx.spawn('slam', v, 0, 0);
        vfx.spawn('quake', v, 0, 0);
        vfx.shake(12, 'v');
        flashScreen(e, 4);
        if (gore(e)) bleed(e, v, -6, 14, 3, 1);
      }
    } else if (fin === 'burst' && c.at(0.72)) {
      vfx.shake(9, 'v');
      flashScreen(e, 4, cs[0]);
      for (let i = 0; i < 30; i++) vfx.puff(v, -16, (Math.random() - 0.5) * 7, -Math.random() * 6, pick(cs, i), 34, 2, 0.15);
      vfx.spawn('shockwave', v, -16, 0);
    } else if (fin === 'bury' && c.at(0.72)) {
      vfx.spawn('poof', v, -20, 0);
      vfx.shake(6, 'v');
    }
    endWord(e, 0.74);
  },
};

/* trap: a shell closes around the opponent, lifts them, then breaks.
   shell: bubble | ice | crystal | cotton | bud | box | heart | balloon | ribbon. finish: pop | shatter | drop. lift (px). */
function drawShell(e: CineEnv, kind: string, x: number, y: number, r: number, t: number, cs: string[]): void {
  const { g } = e;
  const X = e.sx(x), Y = e.sy(y);
  switch (kind) {
    case 'ice':
    case 'crystal': {
      g.globalAlpha = 0.55;
      g.fillStyle = kind === 'ice' ? '#bfe8ff' : cs[0]!;
      g.beginPath();
      const pts = kind === 'ice' ? 6 : 8;
      for (let i = 0; i < pts; i++) {
        const a = (i / pts) * TAU + 0.3;
        const rr = r * (0.85 + hash(i) * 0.25);
        g.lineTo(X + Math.cos(a) * rr, Y + Math.sin(a) * rr * 1.1);
      }
      g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1;
      g.stroke();
      rect(g, X - r * 0.4, Y - r * 0.6, 2, r * 0.5, '#ffffff');
      break;
    }
    case 'cotton':
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU + t * 0.02;
        disc(g, X + Math.cos(a) * r * 0.8, Y + Math.sin(a) * r * 0.85, r * 0.42, i % 2 ? cs[0]! : '#ffe0f0');
      }
      disc(g, X, Y, r * 0.7, cs[0]!);
      break;
    case 'bud':
      g.fillStyle = cs[0]!;
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i - 2) * 0.5;
        oval(g, X + Math.cos(a) * r * 0.4, Y + r * 0.1, r * 0.45, r * 1.05, i % 2 ? cs[0]! : cs[1] ?? cs[0]!, (i - 2) * 0.35);
      }
      rect(g, X - 1, Y + r * 0.9, 2, 30, '#30a040');
      break;
    case 'box':
      rect(g, X - r, Y - r, r * 2, r * 2, cs[0]!);
      rect(g, X - r, Y - 3, r * 2, 6, cs[1] ?? '#ffffff');
      rect(g, X - 3, Y - r, 6, r * 2, cs[1] ?? '#ffffff');
      break;
    case 'heart':
      g.globalAlpha = 0.7;
      drawProp(g, 'heart', X, Y, r * 1.1, 0, cs[0]);
      g.globalAlpha = 1;
      break;
    case 'balloon':
      oval(g, X, Y, r, r * 1.15, cs[0]!);
      disc(g, X - r * 0.4, Y - r * 0.5, r * 0.15, '#ffffff');
      rect(g, X - 1, Y + r * 1.1, 2, 4, cs[0]!);
      break;
    case 'ribbon':
      for (let i = 0; i < 7; i++) {
        const yy = Y - r + (i / 6) * r * 2;
        g.strokeStyle = i % 2 ? cs[0]! : cs[1] ?? '#ffffff';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(X - r * 0.8, yy - 3);
        g.lineTo(X + r * 0.8, yy + 3);
        g.stroke();
      }
      drawProp(g, 'bow', X, Y - r - 2, 9, 0, cs[0]);
      break;
    default: {
      // bubble
      g.strokeStyle = cs[0]!;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(X, Y, r, 0, TAU);
      g.stroke();
      g.globalAlpha = 0.18;
      disc(g, X, Y, r, cs[0]!);
      g.globalAlpha = 1;
      oval(g, X - r * 0.4, Y - r * 0.45, r * 0.25, r * 0.15, '#ffffff', -0.6);
    }
  }
}

const trap: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    if (c.u >= 1) return null;
    const lift = num(e, 'lift', 60);
    if (c.in(0.12, 0.6)) return { dy: -easeOut(c.p(0.14, 0.4)) * lift + Math.sin(e.t * 0.15) * 3, rot: Math.sin(e.t * 0.2) * 0.1, alpha: str(e, 'shell', 'bubble') === 'box' ? 0 : 1 };
    if (c.in(0.6, 1)) {
      const fin = str(e, 'finish', 'pop');
      const p = c.p(0.6, 0.72);
      if (fin === 'drop') return p < 1 ? { dy: -lift * (1 - easeIn(p)), squash: [1, 1] } : { squash: [lerp(1.6, 1, c.p(0.72, 0.85)), lerp(0.4, 1, c.p(0.72, 0.85))] };
      return { dy: -lift * (1 - easeIn(p)), rot: (1 - p) * 2 };
    }
    return null;
  },
  front(e) {
    const c = clock(e);
    const { a, v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    const shell = str(e, 'shell', 'bubble');
    const lift = num(e, 'lift', 60);
    const fin = str(e, 'finish', 'pop');
    sayLine(e);
    // A stream of the shell's stuff flies from attacker to victim
    if (c.in(0.04, 0.16)) {
      for (let i = 0; i < 8; i++) {
        const k = ((e.t * 0.05 + i / 8) % 1);
        drawProp(g, pick(props(e, 'sparkle'), i), e.sx(lerp(a + dir * 10, v, k)), e.sy(-30 - Math.sin(k * Math.PI) * 20), 4);
      }
    }
    const y = -20 - (c.in(0.12, 0.6) ? easeOut(c.p(0.14, 0.4)) * lift + Math.sin(e.t * 0.15) * 3 : c.in(0.6, 0.72) ? lift * (1 - easeIn(c.p(0.6, 0.72))) : 0);
    if (c.in(0.1, 0.6) || (fin === 'drop' && c.in(0.6, 0.72))) {
      const grow = easeOut(c.p(0.1, 0.18));
      drawShell(e, shell, v, y, 6 + grow * 22, e.t, cs);
    }
    // While trapped: the attacker taps it, or it just floats there being mocked
    if (c.in(0.3, 0.58) && e.t % 12 === 0) {
      impact(e, v + (Math.random() - 0.5) * 20, y, '');
    }
    if (c.in(0.3, 0.58) && e.t % 24 < 12) drawText(g, pick(words(e, ['boop!', 'tap', 'POKE']), e.t / 24), e.sx(v + 30), e.sy(y - 30), { color: '#ffffff', align: 'center' });
    if (c.at(0.6)) {
      const pieces = shell === 'ice' || shell === 'crystal' ? 'gem' : shell === 'cotton' ? 'cotton' : props(e, 'sparkle')[0]!;
      vfx.shake(8, 'h');
      flashScreen(e, 3, cs[0]);
      for (let i = 0; i < 24; i++) vfx.puff(v, y, (Math.random() - 0.5) * 6, (Math.random() - 0.7) * 5, pick(cs, i), 30, 2, 0.15);
      vfx.spawn('shockwave', v, y, 0);
      drawProp(g, pieces, e.sx(v), e.sy(y), 10);
    }
    if (fin !== 'drop' && c.in(0.6, 0.66)) {
      for (let i = 0; i < 10; i++) {
        const k = c.p(0.6, 0.7);
        const ang = (i / 10) * TAU;
        drawProp(g, pick(props(e, 'sparkle'), i), e.sx(v + Math.cos(ang) * k * 50), e.sy(y + Math.sin(ang) * k * 40), 5, k * 4);
      }
    }
    if (c.at(0.72)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.shake(7, 'v');
    }
    endWord(e, 0.62, 1.05, fin === 'pop' ? 'POP!' : fin === 'drop' ? 'SPLAT!' : 'SHATTER!');
  },
};

/* beam: charge at the horn (or chest), then a huge beam. width. */
const beamT: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    if (c.in(0.32, 0.78)) return { dx: Math.sin(e.t * 2.3) * 2, tint: colors(e)[0], tintAlpha: 0.35 + Math.sin(e.t * 0.6) * 0.2 };
    if (c.in(0.78, 1)) return { tint: '#1a1410', tintAlpha: str(e, 'char', 'yes') === 'yes' ? 0.7 * (1 - c.p(0.85, 1)) : 0, squash: [1, 1 - 0.1 * Math.sin(e.t)] };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { a, v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    const [hx, hy] = e.horn();
    sayLine(e, 0.3);
    if (c.in(0.06, 0.32)) {
      const k = c.p(0.06, 0.32);
      for (let i = 0; i < 4; i++) {
        const r = 40 * (1 - ((e.t * 1.5 + i * 10) % 40) / 40);
        g.strokeStyle = pick(cs, i);
        g.lineWidth = 1;
        g.beginPath();
        g.arc(e.sx(hx) + 0.5, e.sy(hy) + 0.5, Math.max(1, r), 0, TAU);
        g.stroke();
      }
      disc(g, e.sx(hx), e.sy(hy), 2 + k * 8, cs[0]!);
      disc(g, e.sx(hx), e.sy(hy), 1 + k * 4, '#ffffff');
      if (e.t % 5 === 0) vfx.shake(1 + k * 3, 'h');
    }
    if (c.in(0.32, 0.78)) {
      const w = num(e, 'width', 26) + Math.sin(e.t * 0.8) * 3;
      const ex = v + dir * (VW * 0.7);
      const grow = c.p(0.32, 0.36);
      beam(g, e.sx(hx), e.sy(hy), e.sx(lerp(hx, ex, grow)), e.sy(hy + 8), w, [...cs, '#ffffff'], 4);
      disc(g, e.sx(hx), e.sy(hy), w * 0.6, '#ffffff');
      if (e.t % 3 === 0) {
        vfx.shake(4, 'h');
        drawProp(g, pick(props(e, 'sparkle'), e.t), e.sx(v + dir * (10 + Math.random() * 60)), e.sy(-20 + (Math.random() - 0.5) * 30), 6, Math.random() * 3);
        vfx.puff(v, -20, dir * (2 + Math.random() * 3), (Math.random() - 0.5) * 3, pick(cs, e.t), 24, 2, 0);
      }
      if (c.at(0.32)) flashScreen(e, 5, cs[0]);
    }
    if (c.at(0.78)) {
      vfx.spawn('shockwave', v, -20, 0);
      vfx.spawn('magicburst', v, -20, 0);
      vfx.shake(10, 'h');
      flashScreen(e, 4);
      for (let i = 0; i < 30; i++) vfx.puff(v, -20, (Math.random() - 0.5) * 6, (Math.random() - 0.8) * 5, pick(cs, i), 36, 2, 0.1);
    }
    endWord(e, 0.8, 1.05, 'BLAST!');
    void a;
  },
};

/* stampede: a crowd charges over the opponent. kind: ponies | butterflies | birds | waves | prop. count. */
const stampede: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    if (c.in(0.18, 0.78)) {
      const kind = str(e, 'kind', 'ponies');
      if (kind === 'waves') return { dy: -12 - Math.sin(e.t * 0.3) * 6, rot: Math.sin(e.t * 0.25) * 0.5 };
      return { squash: [1.2, 0.6 + Math.abs(Math.sin(e.t * 0.7)) * 0.3], dx: Math.sin(e.t * 1.9) * 2, rot: Math.sin(e.t * 0.5) * 0.2 };
    }
    if (c.in(0.78, 1)) return { dy: -Math.sin(c.p(0.78, 0.95) * Math.PI) * 40, rot: c.p(0.78, 0.95) * TAU };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { a, v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    const kind = str(e, 'kind', 'ponies');
    const n = Math.round(num(e, 'count', 40));
    sayLine(e, 0.18);
    const from = a - dir * (VW * 0.6);
    const to = v + dir * (VW * 0.7);
    const t0 = c.f(0.14), t1 = c.f(0.74);
    if (kind === 'waves' && c.in(0.14, 0.82)) {
      const k = c.p(0.14, 0.3);
      for (let L = 0; L < 3; L++) {
        g.fillStyle = ['#1a7ab8', '#3aa0d8', '#8ad8f8'][L]!;
        g.beginPath();
        g.moveTo(e.sx(from), e.sy(0) + 10);
        for (let i = 0; i <= 30; i++) {
          const x = lerp(from, to, i / 30);
          const crest = -30 - L * 8 + Math.sin(i * 0.7 + e.t * 0.3 + L) * 6;
          g.lineTo(e.sx(x), e.sy(crest * k));
        }
        g.lineTo(e.sx(to), e.sy(0) + 10);
        g.fill();
      }
      if (e.t % 4 === 0) vfx.puff(v + (Math.random() - 0.5) * 40, -30, (Math.random() - 0.5) * 2, -2, '#ffffff', 20, 2, 0.1);
      if (e.t % 10 === 0) vfx.shake(3, 'h');
    }
    for (let i = 0; i < n && kind !== 'waves'; i++) {
      const start = t0 + hash(i) * (t1 - t0 - 30);
      const k = (e.t - start) / 34;
      if (k < 0 || k > 1) continue;
      const x = lerp(from, to, k);
      const lane = (hash(i + 4) - 0.5) * 20;
      const col = pick(cs, i);
      if (kind === 'ponies') {
        poseAt(e, (e.t >> 2) % 2 ? 'walk1' : 'walk2', x, lane * 0.3, dir, { tint: col, alpha: 0.95 });
      } else if (kind === 'cell') {
        poseAt(e, str(e, 'cell', 'proj'), x, lane * 0.3 - 10, dir, { rot: Math.sin(e.t * 0.6 + i) * 0.15 });
      } else if (kind === 'birds' || kind === 'butterflies') {
        const fy = -20 - hash(i + 2) * 50 + Math.sin(e.t * 0.5 + i) * 4;
        drawProp(g, kind === 'birds' ? 'bolt' : 'butterfly', e.sx(x), e.sy(fy), 6 + hash(i) * 3, Math.sin(e.t * 0.8 + i) * 0.3, col);
      } else {
        drawProp(g, pick(props(e, 'heart'), i), e.sx(x), e.sy(-6 - hash(i + 2) * 40), 7, e.t * 0.2 * dir, undefined);
      }
      if (Math.abs(x - v) < 4) {
        vfx.puff(v, -12, dir * 2, -2, col, 18, 2, 0.1);
        if (i % 3 === 0) vfx.shake(3, 'h');
      }
    }
    if (c.in(0.16, 0.74) && e.t % 6 === 0) vfx.spawn('dust', v + (Math.random() - 0.5) * 30, 0, dir);
    if (c.in(0.2, 0.74) && e.t % 16 < 8) drawText(g, pick(words(e, ['STOMP', 'TRAMPLE', 'WHUMP']), e.t / 16), e.sx(v + ((e.t >> 4) % 2 ? 26 : -26)), e.sy(-70), { color: '#ffffff', align: 'center' });
    if (c.at(0.78)) {
      vfx.shake(9, 'v');
      vfx.spawn('slam', v, 0, 0);
      flashScreen(e, 3, cs[0]);
    }
    endWord(e, 0.8, 1.05, 'TRAMPLED!');
  },
};

/* barrage: the attacker flashes around the opponent landing hit after hit. hits. style: teleport | dash. */
const barrage: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    return c.in(0.12, 0.84) ? { hide: true } : null;
  },
  victim(e) {
    const c = clock(e);
    const hits = Math.max(4, Math.round(num(e, 'hits', 10)));
    if (c.in(0.12, 0.76)) {
      const k = c.p(0.12, 0.76) * hits;
      const j = k - Math.floor(k);
      return { dx: (Math.floor(k) % 2 ? 1 : -1) * (1 - j) * 4, dy: -Math.floor(k) * 1.6 - (1 - j) * 3, rot: (Math.floor(k) % 2 ? 0.2 : -0.2) * (1 - j) };
    }
    if (c.in(0.76, 1)) return { dy: -lerp(Math.floor(0.64 * 0 + hits * 1.6), 0, easeIn(c.p(0.84, 1))) - Math.sin(c.p(0.76, 0.84) * Math.PI) * 30, rot: c.p(0.76, 0.84) * TAU };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    const hits = Math.max(4, Math.round(num(e, 'hits', 10)));
    const style = str(e, 'style', 'teleport');
    sayLine(e, 0.12);
    if (c.in(0.12, 0.76)) {
      const k = c.p(0.12, 0.76) * hits;
      const i = Math.floor(k);
      const j = k - i;
      const side = i % 2 ? 1 : -1;
      const vy = -i * 1.6;
      const poses = ['jab1', 'buck1', 'strike1', 'airbuck', 'stomp2', 'jab2'];
      const ax = v + side * 22;
      const ay = i % 3 === 2 ? vy - 24 : vy;
      // Afterimage trail from the previous spot
      const prevSide = -side;
      for (let s = 0; s < 3; s++) {
        const q = clamp01(j * 3 - s * 0.3);
        const tx = lerp(v + prevSide * 22, ax, style === 'dash' ? q : 1);
        poseAt(e, pick(poses, i), tx, ay, -side, { tint: pick(cs, s), alpha: 0.35 - s * 0.1 });
      }
      poseAt(e, pick(poses, i), ax, ay, -side);
      if (j < 0.25) {
        drawProp(g, pick(props(e, 'star'), i), e.sx(v - side * 2), e.sy(vy - 22), 10 - j * 20, j * 4);
        rect(g, e.sx(v) - 14, e.sy(vy - 22), 28, 1, '#ffffff');
      }
      if (Math.floor(k) !== Math.floor(k - hits / (e.hold * 0.64))) impact(e, v, vy - 20, '');
      if (j < 0.6) drawText(g, pick(words(e, ['POW', 'BAM', 'WHAP', 'THWACK']), i), e.sx(v + side * 30), e.sy(vy - 50), { color: pick(cs, i), align: 'center' });
    }
    if (c.in(0.76, 0.84)) {
      poseAt(e, 'rise1', v - dir * 10, -hits * 1.6 - c.p(0.76, 0.84) * 30, dir, { scale: 1.1 });
      if (c.at(0.76)) {
        vfx.spawn('shockwave', v, -30, 0);
        flashScreen(e, 4, cs[0]);
        vfx.shake(10, 'v');
      }
    }
    if (c.at(0.98)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.shake(8, 'v');
    }
    endWord(e, 0.78, 1.05, `${hits} HITS!`);
  },
};

/* skyfall: carry the opponent into the sky, then drive them into the ground. sky: day | night | space | sunset | dream. */
const skyfall: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    if (c.in(0.12, 0.2)) return { dy: -easeIn(c.p(0.12, 0.2)) * 200 };
    if (c.in(0.2, 0.86)) return { hide: true };
    if (c.in(0.86, 0.95)) return { dy: -lerp(120, 0, easeOut(c.p(0.86, 0.95))) };
    return null;
  },
  victim(e) {
    const c = clock(e);
    if (c.in(0.12, 0.2)) return { dy: -easeIn(c.p(0.12, 0.2)) * 200, rot: c.p(0.12, 0.2) * 2 };
    if (c.in(0.2, 0.74)) return { hide: true };
    if (c.in(0.74, 0.86)) return { dy: -lerp(240, 0, easeIn(c.p(0.74, 0.86))), rot: c.p(0.74, 0.86) * TAU * 2, tint: colors(e)[0], tintAlpha: 0.4 };
    if (c.in(0.86, 1)) return { squash: [lerp(1.7, 1, c.p(0.86, 1)), lerp(0.3, 1, c.p(0.86, 1))] };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    sayLine(e, 0.12);
    if (c.in(0.12, 0.2) && e.t % 2 === 0) vfx.puff(v, -20 - c.p(0.12, 0.2) * 150, (Math.random() - 0.5), 1, pick(cs, e.t), 24, 2, 0);
    if (c.in(0.2, 0.74)) {
      if (c.at(0.2)) flashScreen(e, 3, '#ffffff');
      const sky = str(e, 'sky', 'day');
      skyBands(g, SKIES[sky] ?? SKIES.day!);
      if (sky === 'night' || sky === 'space') starsField(g, e.t, 70, 0.4);
      if (sky === 'space') disc(g, VW * 0.8, VH * 0.25, 18, '#ffe680');
      if (sky === 'day' || sky === 'dream' || sky === 'sunset') for (let i = 0; i < 6; i++) oval(g, ((i * 90 - e.t * 2) % (VW + 100)) + 50, 30 + (i % 3) * 50, 30, 9, 'rgba(255,255,255,0.8)');
      // The two of them tumbling through the sky
      const k = c.p(0.2, 0.74);
      const cx = VW / 2 + Math.sin(k * TAU) * 60;
      const cy = VH * 0.5 + Math.cos(k * TAU * 1.5) * 30;
      const rot = k * TAU * 2;
      g.save();
      g.translate(cx, cy);
      g.rotate(rot);
      drawProp(g, pick(props(e, 'star'), 0), 0, 0, 14, -rot);
      g.restore();
      // trail
      for (let i = 1; i < 12; i++) {
        const kk = clamp01(k - i * 0.012);
        disc(g, VW / 2 + Math.sin(kk * TAU) * 60, VH * 0.5 + Math.cos(kk * TAU * 1.5) * 30, 6 - i * 0.4, pick(cs, i));
      }
      const img = e.sprites.get(e.char, 'buck1', { kind: 'palette', id: e.palette });
      if (img) {
        const [pvx, pvy] = e.sprites.pivot(e.char, 'buck1');
        g.save();
        g.translate(cx + 16, cy - 10);
        g.scale(dir, 1);
        g.drawImage(img, -pvx, -pvy);
        g.restore();
      }
      if (c.in(0.6, 0.74) && e.t % 6 < 3) drawText(g, pick(words(e, ['GOING DOWN!']), 0), VW / 2, 30, { color: '#ffffff', align: 'center', scale: 2 });
      if (c.at(0.66)) vfx.shake(6, 'v');
    }
    if (c.in(0.74, 0.86) && e.t % 2 === 0) {
      const y = -lerp(240, 0, easeIn(c.p(0.74, 0.86)));
      vfx.puff(v, y - 20, (Math.random() - 0.5), -1, pick(cs, e.t), 26, 2, -0.02);
    }
    if (c.at(0.86)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.spawn('quake', v, 0, 0);
      vfx.shake(14, 'v');
      flashScreen(e, 5);
      if (gore(e)) bleed(e, v, -4, 14, 3, 1);
      for (let i = 0; i < 24; i++) vfx.puff(v, -4, (Math.random() - 0.5) * 7, -Math.random() * 5, pick(cs, i), 30, 2, 0.15);
    }
    if (c.in(0.86, 1)) oval(g, e.sx(v), e.sy(0), 26, 4, 'rgba(40,20,10,0.5)');
    endWord(e, 0.87, 1.05, 'TOUCHDOWN!');
  },
};

/* whirl: a whirlwind / whirlpool spins the opponent up and flings them. kind: wind | water | petals | snow | fizz | notes. */
const whirl: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    if (c.in(0.14, 0.78)) return { dy: -easeOut(c.p(0.14, 0.5)) * 70 - Math.sin(e.t * 0.2) * 6, rot: e.t * 0.35, dx: Math.sin(e.t * 0.35) * 10 };
    if (c.in(0.78, 1)) {
      const p = c.p(0.78, 0.94);
      return { dx: spot(e).dir * p * 40, dy: -70 * (1 - easeIn(p)) - Math.sin(p * Math.PI) * 30, rot: p * TAU };
    }
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    const kind = str(e, 'kind', 'wind');
    const pr = props(e, kind === 'snow' ? 'snowflake' : kind === 'petals' ? 'flower' : kind === 'notes' ? 'note' : kind === 'fizz' ? 'bubble' : 'leaf');
    sayLine(e, 0.14);
    if (c.in(0.1, 0.82)) {
      const k = c.p(0.1, 0.22) * (1 - c.p(0.76, 0.82));
      // Funnel bands
      for (let i = 0; i < 14; i++) {
        const y = -i * 9;
        const r = (10 + i * 4) * k;
        const ph = e.t * 0.3 + i * 0.6;
        g.strokeStyle = kind === 'water' ? (i % 2 ? '#3aa0d8' : '#8ad8f8') : pick(cs, i);
        g.globalAlpha = 0.6;
        g.lineWidth = 2;
        g.beginPath();
        g.ellipse(e.sx(v + Math.sin(ph) * 3) + 0.5, e.sy(y) + 0.5, Math.max(1, r), Math.max(1, r * 0.25), 0, ph % TAU, (ph % TAU) + 4);
        g.stroke();
        g.globalAlpha = 1;
      }
      // Orbiting props
      for (let i = 0; i < 26; i++) {
        const ang = e.t * 0.25 + i * 1.3;
        const hgt = -((i * 7 + e.t * 0.8) % 120);
        const r = (14 + (-hgt) * 0.35) * k;
        const front = Math.sin(ang) > 0;
        if (!front && i % 2) continue;
        drawProp(g, pick(pr, i), e.sx(v + Math.cos(ang) * r), e.sy(hgt), 4 + (front ? 1 : 0), ang, kind === 'notes' || kind === 'fizz' ? pick(cs, i) : undefined);
      }
      if (e.t % 8 === 0) vfx.shake(3, 'h');
      if (e.t % 10 === 0) vfx.spawn('dust', v + (Math.random() - 0.5) * 40, 0, 0);
    }
    if (c.in(0.2, 0.76) && e.t % 18 < 9) drawText(g, pick(words(e, ['WHOOSH', 'SPIN', 'WHIRL']), e.t / 18), e.sx(v + ((e.t / 18) % 2 ? 40 : -40)), e.sy(-90), { color: '#ffffff', align: 'center' });
    if (c.at(0.94)) {
      vfx.spawn('slam', v + spot(e).dir * 40, 0, 0);
      vfx.shake(8, 'v');
    }
    endWord(e, 0.8, 1.05, 'BLOWN AWAY!');
  },
};

/* drop: a giant prop falls out of the sky onto the opponent. prop (the giant one), size. */
const drop: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    if (c.in(0.5, 0.9)) {
      const k = c.p(0.5, 0.9);
      return gore(e) && k < 0.5 ? { squash: [1.9, 0.18], tint: '#8a0010', tintAlpha: 0.3 } : { squash: [lerp(1.9, 1.05, k), lerp(0.18, 0.9, k)] };
    }
    if (c.in(0.08, 0.5)) return { dx: Math.sin(e.t * 0.5) * 1.5 };
    return null;
  },
  back(e) {
    const c = clock(e);
    const { v } = spot(e);
    if (c.in(0.1, 0.5)) oval(e.g, e.sx(v), e.sy(0), 6 + c.p(0.1, 0.5) * 50, 2 + c.p(0.1, 0.5) * 6, 'rgba(0,0,0,0.4)');
  },
  front(e) {
    const c = clock(e);
    const { v } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    const pr = props(e, 'apple')[0]!;
    const size = num(e, 'size', 48);
    sayLine(e, 0.2);
    if (c.in(0.12, 0.5)) {
      if (e.t % 10 < 6) drawText(g, '!', e.sx(v), e.sy(-58), { color: '#ff4040', align: 'center', scale: 3 });
      if (c.in(0.3, 0.5)) drawText(g, '...huh?', e.sx(v + 20), e.sy(-46), { color: '#ffffff' });
    }
    const y = c.u < 0.5 ? lerp(-420, -size * 0.75, easeIn(c.p(0.3, 0.5))) : -size * 0.75 + (c.in(0.5, 0.6) ? -Math.sin(c.p(0.5, 0.6) * Math.PI) * 14 : 0);
    if (c.in(0.3, 0.82)) drawProp(g, pr, e.sx(v), e.sy(y), size * (c.in(0.5, 0.54) ? 1.08 : 1), 0, undefined);
    if (c.at(0.5)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.spawn('quake', v, 0, 0);
      vfx.shake(16, 'v');
      flashScreen(e, 5);
      if (gore(e)) bleed(e, v, -4, 16, 4, 1);
      for (let i = 0; i < 20; i++) vfx.puff(v, -4, (Math.random() - 0.5) * 8, -Math.random() * 4, pick(cs, i), 30, 2, 0.15);
    }
    if (c.at(0.82)) {
      vfx.spawn('poof', v, -size * 0.6, 0);
      for (let i = 0; i < 14; i++) vfx.puff(v, -size * 0.6, (Math.random() - 0.5) * 6, -Math.random() * 5, pick(cs, i), 30, 3, 0.15);
    }
    if (c.in(0.82, 0.95)) for (let i = 0; i < 8; i++) {
      const k = c.p(0.82, 0.95);
      const ang = -Math.PI / 2 + (i - 3.5) * 0.4;
      drawProp(g, pr, e.sx(v + Math.cos(ang) * k * 70), e.sy(-size * 0.6 + Math.sin(ang) * k * 50 + k * k * 60), 8, k * 6);
    }
    endWord(e, 0.52, 1.05, 'SQUASH!');
  },
};

/* transform: a poof of magic turns the opponent into something, then it gets smashed. into: stone | ice | candy | snowman | flower | gift | toy. */
function drawThing(e: CineEnv, into: string, x: number, crack: number, cs: string[]): void {
  const { g } = e;
  const X = e.sx(x), Y = e.sy(0);
  switch (into) {
    case 'snowman':
      disc(g, X, Y - 10, 11, '#f4fbff');
      disc(g, X, Y - 27, 8, '#ffffff');
      disc(g, X, Y - 39, 6, '#ffffff');
      rect(g, X - 3, Y - 41, 2, 2, '#202020');
      rect(g, X + 1, Y - 41, 2, 2, '#202020');
      rect(g, X + 2, Y - 38, 5, 2, '#ff8020');
      rect(g, X - 7, Y - 33, 14, 3, cs[0]!);
      break;
    case 'flower':
      rect(g, X - 8, Y - 12, 16, 12, '#c06a3a');
      rect(g, X - 9, Y - 14, 18, 3, '#a05a30');
      rect(g, X - 1, Y - 34, 2, 22, '#30a040');
      drawProp(g, 'flower', X, Y - 38, 12, 0, cs[0]);
      break;
    case 'gift':
      rect(g, X - 14, Y - 26, 28, 26, cs[0]!);
      rect(g, X - 2, Y - 26, 4, 26, cs[1] ?? '#ffffff');
      rect(g, X - 14, Y - 15, 28, 4, cs[1] ?? '#ffffff');
      drawProp(g, 'bow', X, Y - 28, 9, 0, cs[1] ?? '#ffffff');
      break;
    case 'toy':
      rect(g, X - 12, Y - 24, 24, 18, cs[0]!);
      disc(g, X - 8, Y - 3, 4, '#404040');
      disc(g, X + 8, Y - 3, 4, '#404040');
      rect(g, X - 2, Y - 34, 4, 10, '#c0c0c0');
      break;
    default:
      // stone / ice / candy: the victim's own pose drawn in the material is handled by victim fx; add cracks + shine here
      break;
  }
  if (crack > 0) {
    g.strokeStyle = '#202020';
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i < Math.ceil(crack * 6); i++) {
      g.moveTo(X + (hash(i) - 0.5) * 20, Y - 40 + hash(i + 1) * 36);
      g.lineTo(X + (hash(i + 2) - 0.5) * 24, Y - 40 + hash(i + 3) * 36);
    }
    g.stroke();
  }
}

const transform: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    return c.in(0.5, 0.74) ? { hide: true } : null;
  },
  victim(e) {
    const c = clock(e);
    const into = str(e, 'into', 'stone');
    if (c.in(0.24, 0.7)) {
      if (into === 'stone') return { tint: '#8a8a90', tintAlpha: 1, squash: [1, 1] };
      if (into === 'ice') return { tint: '#bfe8ff', tintAlpha: 0.9 };
      if (into === 'candy') return { tint: colors(e)[0], tintAlpha: 0.85 };
      return { hide: true };
    }
    if (c.in(0.7, 1)) return { rot: Math.sin(e.t * 0.5) * 0.3, dy: -Math.sin(c.p(0.7, 0.8) * Math.PI) * 30 };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { a, v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    const into = str(e, 'into', 'stone');
    sayLine(e, 0.2);
    if (c.in(0.06, 0.24)) {
      const k = c.p(0.06, 0.24);
      for (let i = 0; i < 6; i++) {
        const q = (k * 1.4 + i / 6) % 1;
        drawProp(g, pick(props(e, 'sparkle'), i), e.sx(lerp(a + dir * 12, v, q)), e.sy(-34 - Math.sin(q * Math.PI) * 24), 5, q * 6);
      }
    }
    if (c.at(0.24)) {
      vfx.spawn('poof', v, -20, 0);
      flashScreen(e, 4, cs[0]);
      for (let i = 0; i < 16; i++) vfx.puff(v, -20, (Math.random() - 0.5) * 4, -Math.random() * 3, pick(cs, i), 30, 2, 0);
    }
    if (c.in(0.24, 0.7)) {
      const crack = c.p(0.5, 0.66);
      drawThing(e, into, v, crack, cs);
      if (into === 'stone' || into === 'ice' || into === 'candy') {
        if (crack > 0) drawThing(e, 'none', v, crack, cs);
        if (into === 'candy') {
          drawProp(g, 'bow', e.sx(v - 18), e.sy(-18), 6, 1.2, cs[1]);
          drawProp(g, 'bow', e.sx(v + 18), e.sy(-18), 6, -1.2, cs[1]);
        }
      }
      if (c.in(0.3, 0.46)) drawText(g, pick(words(e, ['Ta-da!']), 0), e.sx(a), e.sy(-58), { color: cs[1] ?? '#ffffff', align: 'center' });
      // Wind-up
      if (c.in(0.5, 0.66)) {
        poseAt(e, 'buckW', v - dir * 26, 0, dir);
        if (e.t % 8 === 0) vfx.shake(2, 'h');
      }
    }
    if (c.at(0.66)) {
      vfx.shake(12, 'h');
      vfx.spawn('shockwave', v, -20, 0);
      flashScreen(e, 4);
      const chunk = into === 'ice' ? '#bfe8ff' : into === 'stone' ? '#8a8a90' : into === 'snowman' ? '#ffffff' : cs[0]!;
      for (let i = 0; i < 30; i++) vfx.puff(v, -20, (Math.random() - 0.5) * 8, -Math.random() * 6, i % 3 ? chunk : pick(cs, i), 34, 3, 0.18);
    }
    if (c.in(0.66, 0.74)) poseAt(e, 'buck1', v - dir * 26, 0, dir);
    endWord(e, 0.68, 1.05, 'SMASH!');
  },
};

/* concert: spotlights, a stage and sound waves that pound the opponent. */
const concert: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    return c.in(0.1, 0.84) ? { squash: [1.15, 1.15], dy: -4 + Math.abs(Math.sin(e.t * 0.25)) * -4 } : null;
  },
  victim(e) {
    const c = clock(e);
    if (c.in(0.22, 0.8)) {
      const beat = Math.abs(Math.sin(e.t * 0.25));
      return { squash: [1 + beat * 0.25, 1 - beat * 0.25], dx: spot(e).dir * beat * 4 };
    }
    if (c.in(0.8, 1)) return { dy: -Math.sin(c.p(0.8, 0.95) * Math.PI) * 50, rot: c.p(0.8, 0.95) * TAU };
    return null;
  },
  back(e) {
    const c = clock(e);
    if (!c.in(0.08, 0.86)) return;
    const { g } = e;
    const { a } = spot(e);
    const cs = colors(e);
    g.fillStyle = 'rgba(10,0,20,0.55)';
    g.fillRect(-8, -8, VW + 16, VH + 16);
    for (let i = 0; i < 3; i++) {
      const sx = e.sx(a) + (i - 1) * 60 + Math.sin(e.t * 0.05 + i) * 30;
      g.globalAlpha = 0.28;
      g.fillStyle = pick(cs, i);
      g.beginPath();
      g.moveTo(sx, -10);
      g.lineTo(e.sx(a) - 26, e.sy(0));
      g.lineTo(e.sx(a) + 26, e.sy(0));
      g.fill();
      g.globalAlpha = 1;
    }
    rect(g, e.sx(a) - 34, e.sy(0) - 2, 68, 6, '#4a2a5a');
    rect(g, e.sx(a) - 34, e.sy(0) - 3, 68, 1, '#ffe066');
  },
  front(e) {
    const c = clock(e);
    const { a, v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    sayLine(e, 0.18);
    if (c.in(0.2, 0.8)) {
      for (let i = 0; i < 5; i++) {
        const k = ((e.t * 2 + i * 14) % 70) / 70;
        const x = lerp(a + dir * 14, v + dir * 30, k);
        g.strokeStyle = pick(cs, i);
        g.lineWidth = 2;
        g.globalAlpha = 1 - k * 0.6;
        g.beginPath();
        g.arc(e.sx(x) + 0.5, e.sy(-26) + 0.5, Math.max(1, 6 + k * 16), dir > 0 ? -0.9 : Math.PI - 0.9, dir > 0 ? 0.9 : Math.PI + 0.9);
        g.stroke();
        g.globalAlpha = 1;
      }
      for (let i = 0; i < 10; i++) {
        const k = ((e.t * 0.9 + i * 13) % 100) / 100;
        drawProp(g, pick(props(e, 'note'), i), e.sx(lerp(a, v + dir * 40, k) + Math.sin(i + e.t * 0.1) * 6), e.sy(-40 - Math.sin(k * Math.PI) * 40 - i * 2), 5, 0, pick(cs, i));
      }
      if (e.t % 15 === 0) {
        vfx.shake(4, 'h');
        impact(e, v, -24, '');
      }
      if (e.t % 30 < 15) drawText(g, pick(words(e, ['LA LA LA', '~*~', 'OH YEAH']), e.t / 30), e.sx(a), e.sy(-70), { color: cs[1] ?? '#ffffff', align: 'center' });
    }
    if (c.at(0.8)) {
      vfx.spawn('shockwave', v, -24, 0);
      vfx.spawn('magicburst', v, -24, 0);
      flashScreen(e, 4, cs[0]);
      vfx.shake(10, 'h');
    }
    endWord(e, 0.82, 1.05, 'ENCORE!');
  },
};

/* portal: a rift swallows the opponent; hits flash in the void; they fall out of the sky. */
const portal: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    if (c.in(0.16, 0.3)) {
      const k = c.p(0.16, 0.3);
      return { squash: [1 - k * 0.8, 1 - k * 0.8], rot: k * TAU * 2, dy: -k * 30 };
    }
    if (c.in(0.3, 0.76)) return { hide: true };
    if (c.in(0.76, 0.88)) return { dy: -lerp(200, 0, easeIn(c.p(0.76, 0.88))), rot: c.p(0.76, 0.88) * TAU };
    if (c.in(0.88, 1)) return { squash: [lerp(1.6, 1, c.p(0.88, 1)), lerp(0.4, 1, c.p(0.88, 1))] };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    sayLine(e, 0.16);
    const ring = (x: number, y: number, r: number) => {
      for (let i = 0; i < 5; i++) {
        g.strokeStyle = pick(cs, i);
        g.lineWidth = 2;
        g.beginPath();
        g.ellipse(x + 0.5, y + 0.5, Math.max(1, r - i * 3), Math.max(1, (r - i * 3) * 0.45), 0, e.t * 0.2 + i, e.t * 0.2 + i + 5);
        g.stroke();
      }
      oval(g, x, y, Math.max(1, r * 0.6), Math.max(1, r * 0.25), '#0a0420');
    };
    if (c.in(0.06, 0.32)) ring(e.sx(v), e.sy(-50), 34 * c.p(0.06, 0.14) * (1 - c.p(0.3, 0.32)));
    if (c.in(0.3, 0.76)) {
      // Inside the void
      if (c.at(0.3)) flashScreen(e, 3, '#000000');
      skyBands(g, SKIES.space!);
      starsField(g, e.t, 90, 1.2);
      const k = c.p(0.3, 0.76);
      for (let i = 0; i < 6; i++) {
        const ph = (k * 10 + i / 6) % 1;
        disc(g, VW / 2 + Math.cos(i * 1.7) * 140 * ph, VH / 2 + Math.sin(i * 1.7) * 80 * ph, ph * 6, pick(cs, i));
      }
      const hit = Math.floor(k * 9);
      const jx = VW / 2 + (hash(hit) - 0.5) * 120, jy = VH / 2 + (hash(hit + 5) - 0.5) * 60;
      drawProp(g, pick(props(e, 'star'), hit), jx, jy, 16 - ((k * 9) % 1) * 10, k * 20);
      drawText(g, pick(words(e, ['ZAP', 'WARP', 'BLINK', 'POW']), hit), jx, jy - 26, { color: '#ffffff', align: 'center', scale: 2 });
      if (Math.floor(k * 9) !== Math.floor((k - 1 / (e.hold * 0.46)) * 9)) {
        vfx.shake(5, 'h');
        flashScreen(e, 2, pick(cs, hit));
      }
    }
    if (c.in(0.74, 0.86)) ring(e.sx(v), e.sy(-160), 30);
    if (c.at(0.88)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.shake(10, 'v');
      for (let i = 0; i < 16; i++) vfx.puff(v, -4, (Math.random() - 0.5) * 6, -Math.random() * 4, pick(cs, i), 26, 2, 0.15);
    }
    endWord(e, 0.88, 1.05, 'WARPED!');
  },
};

/* bloom: vines burst up and wrap the opponent, a giant flower blooms and closes. prop: the flower. */
const bloom: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    if (c.in(0.2, 0.44)) return { dy: -c.p(0.2, 0.44) * 30, dx: Math.sin(e.t * 1.3) * 1.5 };
    if (c.in(0.44, 0.78)) return { hide: true };
    if (c.in(0.78, 1)) return { dy: -Math.sin(c.p(0.78, 0.95) * Math.PI) * 60, rot: c.p(0.78, 0.95) * TAU };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    const pr = props(e, 'flower')[0]!;
    sayLine(e, 0.16);
    // Vines
    if (c.in(0.1, 0.8)) {
      const k = c.p(0.1, 0.3);
      for (let i = 0; i < 6; i++) {
        g.strokeStyle = i % 2 ? '#2a8a3a' : '#40b050';
        g.lineWidth = 3;
        g.beginPath();
        const bx = v + (i - 2.5) * 10;
        g.moveTo(e.sx(bx), e.sy(0));
        for (let s = 1; s <= 10; s++) {
          const q = (s / 10) * k;
          const yy = -q * 70;
          const xx = bx + Math.sin(q * 9 + i) * 14 * (1 - q * 0.5) + (v - bx) * q;
          g.lineTo(e.sx(xx), e.sy(yy));
        }
        g.stroke();
        if (k > 0.5) oval(g, e.sx(bx + Math.sin(i) * 8), e.sy(-30 - i * 4), 4, 2, '#40b050', i);
      }
    }
    // The bloom
    if (c.in(0.36, 0.8)) {
      const open = c.in(0.36, 0.5) ? easeOut(c.p(0.36, 0.5)) : c.in(0.5, 0.62) ? 1 : 1 - c.p(0.62, 0.7) * 0.8;
      const cx = e.sx(v), cy = e.sy(-66);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * TAU + e.t * 0.01;
        oval(g, cx + Math.cos(ang) * 16 * open, cy + Math.sin(ang) * 10 * open, 12 * Math.max(0.3, open), 7, pick(cs, i), ang);
      }
      disc(g, cx, cy, 8 + open * 4, '#ffe040');
      if (c.in(0.62, 0.78) && e.t % 6 === 0) {
        vfx.shake(4, 'v');
        impact(e, v, -66, '');
      }
      if (c.in(0.62, 0.78) && e.t % 20 < 10) drawText(g, pick(words(e, ['SQUEEZE', 'CRUNCH']), e.t / 20), cx + 40, cy - 20, { color: '#ffffff', align: 'center' });
    }
    if (c.at(0.78)) {
      vfx.shake(10, 'v');
      flashScreen(e, 4, cs[0]);
      for (let i = 0; i < 30; i++) vfx.puff(v, -60, (Math.random() - 0.5) * 7, (Math.random() - 0.7) * 6, pick(cs, i), 40, 3, 0.05);
    }
    if (c.in(0.78, 1)) for (let i = 0; i < 12; i++) {
      const k = c.p(0.78, 1);
      drawProp(g, pr, e.sx(v + Math.cos(i * 0.52) * k * 90), e.sy(-60 + Math.sin(i * 0.52) * k * 60 + k * k * 40), 5, k * 5, pick(cs, i));
    }
    endWord(e, 0.8, 1.05, 'IN BLOOM!');
  },
};

// ============================================================ monster templates (G1 Pack 2)

const LAVA = ['#ff4a10', '#ff9a20', '#ffe060', '#a01808'];
const WATER = ['#0a5a98', '#1a7ab8', '#3aa0d8', '#8ad8f8'];
const ICE = ['#7ac8f0', '#b0e4ff', '#e0f6ff', '#ffffff'];

/** A wavy liquid band from screen x0 to x1 with its crest at screen y. */
function liquid(g: CanvasRenderingContext2D, x0: number, x1: number, crest: number, base: number, t: number, cs: string[], layers = 3): void {
  for (let L = 0; L < layers; L++) {
    g.fillStyle = cs[Math.min(L, cs.length - 1)]!;
    g.beginPath();
    g.moveTo(x0, base);
    for (let i = 0; i <= 24; i++) {
      const x = lerp(x0, x1, i / 24);
      g.lineTo(x, crest + L * 5 + Math.sin(i * 0.8 + t * 0.35 + L * 1.7) * 4);
    }
    g.lineTo(x1, base);
    g.fill();
  }
}

/** A zigzag lightning bolt between two screen points. */
function bolt(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, seed: number, col = '#ffff90'): void {
  g.strokeStyle = col;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(x0, y0);
  for (let i = 1; i < 8; i++) {
    const k = i / 8;
    g.lineTo(lerp(x0, x1, k) + (hash(seed + i) - 0.5) * 18, lerp(y0, y1, k));
  }
  g.lineTo(x1, y1);
  g.stroke();
  g.strokeStyle = '#ffffff';
  g.lineWidth = 1;
  g.stroke();
}

/** A puffy cloud of discs centred at screen (x, y). */
function cloud(g: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, t = 0): void {
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + t * 0.02;
    disc(g, x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.35, r * (0.45 + hash(i) * 0.2), col);
  }
  disc(g, x, y, r * 0.6, col);
}

/** A pony skeleton lying on its side, feet at screen (x, y). */
function skeleton(g: CanvasRenderingContext2D, x: number, y: number, dir: number): void {
  const B = '#f0ead8', D = '#5a5040';
  const r = (px: number, py: number, w: number, h: number, c = B) => rect(g, x + (dir > 0 ? px : -px - w), y + py, w, h, c);
  r(-18, -5, 30, 3, D); r(-17, -5, 28, 2);                       // spine
  for (let i = 0; i < 6; i++) { r(-12 + i * 4, -11, 2, 7, D); r(-12 + i * 4, -10, 1, 6); }  // ribs
  r(12, -10, 11, 8, D); r(13, -9, 9, 6);                          // skull
  rect(g, x + dir * 18 - 1, y - 7, 3, 3, '#201810');              // eye socket
  r(20, -4, 6, 3, D); r(21, -4, 4, 2);                            // jaw
  for (const lx of [-16, -12, 4, 8]) { r(lx, -2, 2, 3, D); r(lx - 4, 0, 8, 1); }  // legs splayed
  r(-26, -4, 9, 2, D); r(-26, -4, 8, 1);                          // tail bone
}

/* wave: the attacker leaps off screen and surfs a wave right across the arena. ride (pose), char: yes | no. */
const wave: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    if (c.in(0.08, 0.22)) return { dy: -easeIn(c.p(0.08, 0.22)) * 220 };
    if (c.in(0.22, 0.9)) return { hide: true };
    return null;
  },
  victim(e) {
    const c = clock(e);
    if (c.in(0.45, 0.82)) {
      const k = c.p(0.45, 0.82);
      const burn = str(e, 'char', 'yes') === 'yes';
      return { dy: -30 - Math.sin(k * Math.PI) * 30, dx: spot(e).dir * k * 40, rot: k * TAU * 1.5, tint: burn ? '#200805' : undefined, tintAlpha: burn ? k * 0.7 : 0 };
    }
    if (c.in(0.82, 1)) return { dx: spot(e).dir * 40, rot: Math.PI / 2, squash: [1, 0.8], tint: str(e, 'char', 'yes') === 'yes' ? '#200805' : undefined, tintAlpha: 0.6 };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = e.params.colors ? colors(e) : LAVA;
    sayLine(e, 0.12);
    if (c.in(0.22, 0.4) && e.t % 8 < 5) drawText(g, 'RUMBLE', VW / 2, 40, { color: cs[1]!, align: 'center', scale: 2 });
    if (c.in(0.22, 0.4) && e.t % 6 === 0) vfx.shake(3, 'v');
    if (c.in(0.3, 0.9)) {
      // The wave front sweeps across the whole screen in the attacker's facing.
      const k = c.p(0.3, 0.8);
      const front = dir > 0 ? lerp(-140, VW + 140, k) : lerp(VW + 140, -140, k);
      const tail = dir > 0 ? -20 : VW + 20;
      const crest = e.sy(0) - 70 - Math.sin(k * Math.PI) * 20;
      const recede = c.p(0.8, 0.9);
      liquid(g, tail, front, crest + recede * 80, VH + 10, e.t, [cs[3] ?? cs[0]!, cs[0]!, cs[1]!, cs[2] ?? cs[1]!], 4);
      // The rider on the crest.
      if (recede < 0.5) {
        const sx = front - dir * 22;
        const stageX = v + (sx - e.sx(v));
        poseAt(e, str(e, 'ride', 'p.lean'), stageX, (crest - e.sy(0)) + 4, dir);
      }
      if (e.t % 3 === 0) vfx.puff(v + (Math.random() - 0.5) * 60, -10 - Math.random() * 40, dir * 2, -2, pick(cs, e.t), 24, 2, 0.12);
    }
    if (c.at(0.5)) { vfx.shake(12, 'h'); flashScreen(e, 3, cs[2]); }
    endWord(e, 0.82, 1.05, 'WIPED OUT!');
  },
};

/* pour: the attacker grips them and pours molten stuff down their throat; they glow, then melt. colors. */
const pour: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    const { a, v, dir } = spot(e);
    const close = v - dir * 26 - a;
    if (c.u < 0.15) return { dx: close * easeOut(c.p(0, 0.15)) };
    return { dx: close };
  },
  victim(e) {
    const c = clock(e);
    const cs = e.params.colors ? colors(e) : LAVA;
    if (c.in(0.12, 0.25)) return { dy: -c.p(0.12, 0.25) * 22 };
    if (c.in(0.25, 0.68)) return { dy: -22, dx: Math.sin(e.t * 1.5) * 1.5, tint: cs[1], tintAlpha: c.p(0.25, 0.68) * 0.75 };
    if (c.in(0.68, 1)) {
      const k = c.p(0.68, 0.9);
      if (gore(e)) return { squash: [1 + k * 1.2, Math.max(0.06, 1 - k)], tint: cs[0], tintAlpha: 0.8, dy: -22 * (1 - k) };
      return { rot: Math.PI / 2 * k, dy: -22 * (1 - k), tint: '#201010', tintAlpha: 0.7 };
    }
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = e.params.colors ? colors(e) : LAVA;
    sayLine(e, 0.14);
    if (c.in(0.25, 0.68)) {
      const mx = e.sx(v + dir * 6), my = e.sy(-60);
      const hx = mx - dir * 8, hy = my - 30;
      g.fillStyle = cs[0]!;
      g.fillRect(Math.min(hx, mx) - 1, hy, Math.abs(mx - hx) + 3, 4);
      for (let i = 0; i < 4; i++) rect(g, mx - 2 + Math.sin(e.t * 0.6 + i) * 1, hy + i * 8, 4, 9, pick(cs, i + (e.t >> 1)));
      if (e.t % 4 === 0) vfx.puff(v + dir * 6, -58, (Math.random() - 0.5) * 2, -1.5, pick(cs, e.t), 20, 2, 0.06);
      if (e.t % 16 < 9) drawText(g, 'GLUG', e.sx(v - dir * 30), e.sy(-80), { color: cs[2] ?? '#ffe060', align: 'center' });
      const glow = c.p(0.4, 0.68);
      if (glow > 0) for (let i = 0; i < 3; i++) rect(g, e.sx(v) - 8 + hash(i + (e.t >> 3)) * 16, e.sy(-40) + hash(i + 7) * 20, 2, 2, '#fff6a0');
    }
    if (c.at(0.68)) { vfx.shake(8, 'h'); flashScreen(e, 3, cs[1]); }
    if (c.in(0.7, 1) && gore(e)) {
      const k = c.p(0.7, 0.9);
      oval(g, e.sx(v), e.sy(0) - 4, 10 + k * 26, 2 + k * 3, cs[0]!);
      oval(g, e.sx(v), e.sy(0) - 5, 6 + k * 16, 1 + k * 2, cs[2] ?? cs[1]!);
      if (e.t % 5 === 0) vfx.puff(v + (Math.random() - 0.5) * 30, -4, 0, -1, '#606060', 30, 2, -0.02);
    }
    endWord(e, 0.72, 1.05, gore(e) ? 'MELTED!' : 'TOASTED!');
  },
};

/* flood: a portal opens over them and pours an entire ocean down. colors (portal). */
const flood: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    if (c.in(0.36, 0.78)) return { dy: -10 - c.p(0.36, 0.78) * 40 + Math.sin(e.t * 0.2) * 6, rot: Math.sin(e.t * 0.12) * 1.2, tint: '#2060a0', tintAlpha: 0.35 };
    if (c.in(0.78, 1)) return { rot: Math.PI / 2, squash: [1.1, 0.8] };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    sayLine(e, 0.14);
    const px = e.sx(v), py = e.sy(-150);
    const open = c.p(0.08, 0.26) * (1 - c.p(0.82, 0.92));
    if (open > 0) {
      oval(g, px, py, 50 * open + 4, 12 * open + 2, cs[0]!);
      oval(g, px, py, 44 * open, 9 * open, '#0a0418');
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + e.t * 0.08;
        rect(g, px + Math.cos(a) * 50 * open, py + Math.sin(a) * 12 * open, 2, 2, pick(cs, i));
      }
    }
    if (c.in(0.26, 0.8)) {
      const fall = c.p(0.26, 0.36);
      const w = 70 * open;
      g.fillStyle = WATER[1]!;
      g.fillRect(px - w / 2, py, w, (e.sy(0) - py) * fall);
      for (let i = 0; i < 6; i++) rect(g, px - w / 2 + hash(i) * w, py + ((e.t * 6 + i * 30) % Math.max(1, (e.sy(0) - py) * fall)), 2, 10, WATER[3]!);
      // Sea level rises to fill the screen.
      const lvl = lerp(e.sy(0) + 8, 10, easeOut(c.p(0.32, 0.6))) + c.p(0.72, 0.84) * (e.sy(0) - 2);
      g.globalAlpha = 0.72;
      liquid(g, -10, VW + 10, lvl, VH + 10, e.t, WATER, 3);
      g.globalAlpha = 1;
      if (e.t % 3 === 0) vfx.puff(v + (Math.random() - 0.5) * 120, -Math.random() * 120, 0, -1.4, '#c0f0ff', 30, 2, -0.02);
      if (c.in(0.4, 0.7) && e.t % 20 < 12) drawText(g, 'BLUB', px + 30, e.sy(-60), { color: '#ffffff', align: 'center' });
    }
    if (c.at(0.34)) { vfx.shake(14, 'v'); flashScreen(e, 3, WATER[3]); }
    endWord(e, 0.82, 1.05, 'WASHED UP!');
  },
};

/* insideout: a spell twists them round and round until they're inside out. */
const insideout: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    if (c.in(0.15, 0.6)) {
      const k = c.p(0.15, 0.6);
      return { dy: -10 - k * 20, squash: [Math.cos(e.t * (0.2 + k * 0.6)), 1 + k * 0.2], rot: Math.sin(e.t * 0.5) * k * 0.6 };
    }
    if (c.in(0.6, 1)) {
      const k = c.p(0.6, 0.7);
      return { dy: -30 * (1 - c.p(0.85, 0.95)), squash: [1 + (1 - k) * 0.4, 1], tint: gore(e) ? '#b01028' : '#ff80c0', tintAlpha: 0.85, rot: c.p(0.85, 0.95) * Math.PI / 2 };
    }
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    sayLine(e, 0.14);
    if (c.in(0.1, 0.62)) {
      const r = 30 + Math.sin(e.t * 0.2) * 3;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU - e.t * 0.1;
        rect(g, e.sx(v) + Math.cos(a) * r, e.sy(-30) + Math.sin(a) * r * 0.4, 3, 3, pick(cs, i));
      }
      if (e.t % 14 < 8) drawText(g, pick(['TWIST', 'TURN', 'WRING'], e.t / 14), e.sx(v), e.sy(-80), { color: cs[0]!, align: 'center' });
    }
    if (c.at(0.6)) {
      flashScreen(e, 5, gore(e) ? '#ff2040' : '#ffffff');
      vfx.shake(10, 'h');
      bleed(e, v, -40, gore(e) ? 30 : 16, 3, 2);
    }
    if (c.in(0.62, 0.9)) {
      // Veins / lining pattern over the turned body.
      for (let i = 0; i < 10; i++) rect(g, e.sx(v) - 12 + hash(i) * 24, e.sy(-50) + hash(i + 3) * 40 + c.p(0.85, 0.95) * 20, 1 + (i % 2), 3, gore(e) ? '#ffd0d0' : pick(cs, i));
    }
    endWord(e, 0.62, 1.05, 'INSIDE OUT!');
  },
};

/* freeze: they're gripped, frozen solid, lifted and dropped so they shatter. */
const freeze: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    const { a, v, dir } = spot(e);
    const close = v - dir * 28 - a;
    return { dx: close * easeOut(c.p(0, 0.12)) };
  },
  victim(e) {
    const c = clock(e);
    if (c.in(0.12, 0.45)) return { tint: '#a0e0ff', tintAlpha: c.p(0.12, 0.45) * 0.8, dx: c.u < 0.3 ? Math.sin(e.t * 1.6) : 0 };
    if (c.in(0.45, 0.62)) return { tint: '#a0e0ff', tintAlpha: 0.8, dy: c.u < 0.56 ? -c.p(0.45, 0.56) * 60 : lerp(-60, 0, easeIn(c.p(0.56, 0.62))) };
    if (c.in(0.62, 1)) return gore(e) ? { hide: true } : { rot: Math.PI / 2, tint: '#a0e0ff', tintAlpha: 0.5, dx: Math.sin(e.t * 2) * 0.8 };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v } = spot(e);
    const { g, vfx } = e;
    const cs = e.params.colors ? colors(e) : ICE;
    sayLine(e, 0.14);
    const lift = c.in(0.45, 0.62) ? (c.u < 0.56 ? -c.p(0.45, 0.56) * 60 : lerp(-60, 0, easeIn(c.p(0.56, 0.62)))) : 0;
    if (c.in(0.14, 0.62)) {
      const k = c.p(0.14, 0.42);
      const h = 64 * k;
      g.globalAlpha = 0.55;
      rect(g, e.sx(v) - 20, e.sy(lift) - h, 40, h, cs[0]!);
      g.globalAlpha = 0.8;
      rect(g, e.sx(v) - 18, e.sy(lift) - h, 3, h, cs[3] ?? '#ffffff');
      rect(g, e.sx(v) + 10, e.sy(lift) - h + 4, 2, h * 0.6, cs[2] ?? '#ffffff');
      g.globalAlpha = 1;
      if (e.t % 5 === 0) vfx.puff(v + (Math.random() - 0.5) * 40, -Math.random() * 60, 0, -0.5, '#ffffff', 20, 1, -0.01);
    }
    if (c.at(0.62)) {
      vfx.shake(14, 'v');
      flashScreen(e, 4, '#e0f6ff');
      for (let i = 0; i < 26; i++) vfx.puff(v, -20, (Math.random() - 0.5) * 9, -Math.random() * 6, pick(cs, i), 40, 3, 0.2);
      if (gore(e)) bleed(e, v, -14, 18, 4, 2);
    }
    if (c.in(0.62, 1)) for (let i = 0; i < 12; i++) {
      const k = Math.min(1, c.p(0.62, 0.72));
      const x = e.sx(v) + (hash(i) - 0.5) * 90 * k;
      const y = e.sy(0) - 3 - Math.sin(k * Math.PI) * 30 * hash(i + 2);
      g.fillStyle = pick(cs, i);
      g.beginPath();
      g.moveTo(x - 4, y + 2); g.lineTo(x + 3, y + 2); g.lineTo(x, y - 5 - (i % 3) * 2);
      g.fill();
    }
    endWord(e, 0.64, 1.05, 'SHATTERED!');
  },
};

/* eons: the helpers raise a giant iceberg around them; a thousand years pass; a skeleton thaws out.
   helper (a cell of the attacker drawn three times), years. */
const eons: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    if (c.in(0.2, 0.45)) return { tint: '#a0e0ff', tintAlpha: c.p(0.2, 0.45) * 0.7, dx: Math.sin(e.t * 1.4) * (1 - c.p(0.2, 0.45)) };
    if (c.in(0.45, 0.7)) return { tint: '#a0e0ff', tintAlpha: 0.7 };
    if (c.u >= 0.7 && c.u < 1) return { hide: true };
    return null;
  },
  self(e) {
    const c = clock(e);
    return c.in(0.45, 0.7) ? { hide: true } : null;
  },
  back(e) {
    const c = clock(e);
    if (!c.in(0.45, 0.7)) return;
    // Time-lapse: the sky flickers day and night.
    const k = c.p(0.45, 0.7);
    const day = Math.sin(e.t * 0.9) > 0;
    e.g.globalAlpha = 0.85;
    skyBands(e.g, day ? SKIES.day! : SKIES.night!);
    e.g.globalAlpha = 1;
    disc(e.g, ((e.t * 23) % (VW + 40)) - 20, 30 + Math.sin(e.t * 0.9) * 20, 6, day ? '#ffe060' : '#e0e0f0');
    void k;
  },
  front(e) {
    const c = clock(e);
    const { v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = e.params.colors ? colors(e) : ICE;
    sayLine(e, 0.14);
    const helper = str(e, 'helper', 'orc');
    if (c.in(0.06, 0.45)) {
      const k = easeOut(c.p(0.06, 0.18));
      const spots = [-56, -34, 40];
      spots.forEach((dx, i) => poseAt(e, helper, v + dx * k + (dx < 0 ? -1 : 1) * (1 - k) * 120, -18, dx < 0 ? 1 : -1, { scale: 1.5 }));
      void dir;
    }
    // The iceberg: a jagged translucent mass that grows from the ground and melts away later.
    const grow = c.p(0.18, 0.4) * (1 - c.p(0.7, 0.85));
    if (grow > 0) {
      const h = 140 * grow, w = 70 * grow;
      const bx = e.sx(v), by = e.sy(0) + 4;
      g.globalAlpha = 0.7;
      g.fillStyle = cs[0]!;
      g.beginPath();
      g.moveTo(bx - w, by); g.lineTo(bx - w * 0.8, by - h * 0.6); g.lineTo(bx - w * 0.3, by - h); g.lineTo(bx + w * 0.1, by - h * 0.82);
      g.lineTo(bx + w * 0.5, by - h * 0.95); g.lineTo(bx + w * 0.9, by - h * 0.5); g.lineTo(bx + w, by);
      g.fill();
      g.fillStyle = cs[2] ?? '#ffffff';
      g.beginPath();
      g.moveTo(bx - w * 0.3, by - h); g.lineTo(bx - w * 0.15, by - h * 0.4); g.lineTo(bx - w * 0.5, by - h * 0.5);
      g.fill();
      g.globalAlpha = 1;
      if (c.u > 0.7 && e.t % 3 === 0) vfx.puff(v + (Math.random() - 0.5) * w, -Math.random() * h, 0, 1.5, cs[1]!, 20, 1, 0.1);
    }
    if (c.at(0.4)) { vfx.shake(10, 'v'); flashScreen(e, 3, '#e0f6ff'); }
    if (c.in(0.45, 0.7)) {
      const yrs = Math.round(num(e, 'years', 1000) * easeOut(c.p(0.45, 0.66)));
      rect(g, 0, VH / 2 - 22, VW, 30, 'rgba(0,0,0,0.6)');
      drawText(g, `${yrs} YEARS LATER...`, VW / 2, VH / 2 - 14, { color: '#ffffff', align: 'center', scale: 2 });
      drawText(g, '>> >> >>', VW / 2, VH / 2 + 2, { color: cs[1]!, align: 'center' });
    }
    if (c.in(0.72, 1)) skeleton(g, e.sx(v), e.sy(0), -dir);
    if (c.in(0.86, 1)) drawText(g, '...oh.', e.sx(v), e.sy(-30), { color: '#ffffff', align: 'center' });
    endWord(e, 0.78, 1.05, 'THAWED OUT!');
  },
};

/* engulf: the attacker becomes a cloud, swallows them up and smothers them. colors. */
const engulf: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    return c.in(0.12, 0.86) ? { hide: true } : null;
  },
  victim(e) {
    const c = clock(e);
    if (c.in(0.3, 0.84)) return { dx: Math.sin(e.t * 1.3) * 2 * (1 - c.p(0.3, 0.84)), dy: -6, tint: '#6070c0', tintAlpha: c.p(0.3, 0.84) * 0.6 };
    if (c.in(0.84, 1)) return { rot: Math.PI / 2 * c.p(0.84, 0.92), tint: '#6070c0', tintAlpha: 0.5 };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { a, v } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    sayLine(e, 0.12);
    if (c.at(0.12)) vfx.spawn('poof', a, -30, 0);
    if (c.in(0.12, 0.86)) {
      const k = easeOut(c.p(0.12, 0.3));
      const x = lerp(a, v, k);
      const r = 18 + c.p(0.3, 0.45) * 24 - c.p(0.8, 0.86) * 30;
      g.globalAlpha = 0.9;
      cloud(g, e.sx(x), e.sy(-30), Math.max(4, r), cs[1] ?? '#c0c8e0', e.t);
      cloud(g, e.sx(x), e.sy(-34), Math.max(3, r * 0.8), cs[0]!, -e.t);
      g.globalAlpha = 1;
      if (c.in(0.3, 0.8)) {
        disc(g, e.sx(x) + 6, e.sy(-40), 2, '#ffff60');
        disc(g, e.sx(x) + 14, e.sy(-40), 2, '#ffff60');
        if (e.t % 18 < 10) drawText(g, pick(['mmph!', '...!', '*gasp*'], e.t / 18), e.sx(v), e.sy(-74), { color: '#ffffff', align: 'center' });
        if (e.t % 8 === 0) vfx.puff(v + (Math.random() - 0.5) * 30, -30, (Math.random() - 0.5) * 2, -1, cs[1] ?? '#c0c8e0', 24, 3, -0.02);
      }
    }
    if (c.at(0.86)) vfx.spawn('poof', v, -30, 0);
    endWord(e, 0.86, 1.05, 'SMOTHERED!');
  },
};

/* wrath: the attacker swells to giant size and the heavens strike them again and again. hits. */
const wrath: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    const s = 1 + easeOut(c.p(0.05, 0.25)) * 1.2 - c.p(0.9, 1) * 1.2;
    return { squash: [s, s] };
  },
  victim(e) {
    const c = clock(e);
    if (c.in(0.3, 0.85)) return { dx: Math.sin(e.t * 2.3) * 2, tint: e.t % 6 < 3 ? '#ffffff' : '#101018', tintAlpha: 0.3 + c.p(0.3, 0.85) * 0.5 };
    if (c.in(0.85, 1)) return { rot: Math.PI / 2, tint: '#101018', tintAlpha: 0.8 };
    return null;
  },
  back(e) {
    const c = clock(e);
    const k = c.p(0.1, 0.3) * (1 - c.p(0.9, 1));
    if (k <= 0) return;
    e.g.globalAlpha = 0.7 * k;
    rect(e.g, -8, -8, VW + 16, VH + 16, '#14142a');
    e.g.globalAlpha = 1;
    for (let i = 0; i < 6; i++) cloud(e.g, ((i * 80 + e.t * 0.3) % (VW + 80)) - 40, 20 + hash(i) * 20, 26, '#2a2a40', e.t + i * 9);
  },
  front(e) {
    const c = clock(e);
    const { v } = spot(e);
    const { g, vfx } = e;
    const cs = e.params.colors ? colors(e) : ['#ffff90', '#a0c0ff', '#ffffff'];
    sayLine(e, 0.2);
    const hits = Math.max(3, Math.round(num(e, 'hits', 9)));
    for (let i = 0; i < hits; i++) {
      const at = 0.3 + (i / hits) * 0.5;
      if (c.in(at, at + 0.035)) {
        bolt(g, e.sx(v) + (hash(i) - 0.5) * 60, -4, e.sx(v) + (hash(i + 1) - 0.5) * 10, e.sy(-24), i * 13 + (e.t >> 1), pick(cs, i));
        if (i % 3 === 0) flashScreen(e, 1, '#ffffff');
      }
      if (c.at(at)) {
        vfx.shake(6, 'v');
        vfx.spawn('sparkle', v, -24, 0);
        if (gore(e)) bleed(e, v, -24, 4, 2, 1);
      }
    }
    if (c.in(0.3, 0.82) && e.t % 14 < 8) drawText(g, pick(words(e, ['KRAKOOM', 'ZZAP', 'BOOM']), e.t / 14), e.sx(v), e.sy(-84), { color: cs[0]!, align: 'center', scale: 2 });
    if (c.at(0.82)) { flashScreen(e, 6, '#ffffff'); vfx.shake(16, 'v'); vfx.spawn('slam', v, 0, 0); }
    endWord(e, 0.85, 1.05, 'SMITED!');
  },
};

/* toss: the attacker hurls a helper at them on a stream of fire. cell (the thing thrown), colors (fire). */
const toss: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    if (c.in(0.45, 0.85)) return { dx: spot(e).dir * c.p(0.45, 0.6) * 20 + Math.sin(e.t * 1.7), tint: '#201008', tintAlpha: c.p(0.5, 0.85) * 0.75, rot: -spot(e).dir * 0.2 };
    if (c.in(0.85, 1)) return { dx: spot(e).dir * 20, rot: Math.PI / 2, tint: '#201008', tintAlpha: 0.75 };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { a, v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = e.params.colors ? colors(e) : FIRE_T;
    sayLine(e, 0.16);
    const cell = str(e, 'cell', 'proj');
    if (c.in(0.2, 0.46)) {
      const k = c.p(0.2, 0.46);
      const x = lerp(a + dir * 20, v, k);
      const y = -40 - Math.sin(k * Math.PI) * 50;
      poseAt(e, cell, x, y, dir, { rot: dir * k * TAU, scale: 1.4 });
      if (e.t % 2 === 0) vfx.puff(x, y, -dir, 0, pick(cs, e.t), 14, 2, 0);
    }
    if (c.in(0.4, 0.85)) {
      fireBreath(g, e.sx(a + dir * 18), e.sy(-40), e.sx(v + dir * 10), e.sy(-30), 22, e.t, cs);
      if (e.t % 3 === 0) vfx.puff(v, -30 - Math.random() * 20, dir, -1.5, pick(cs, e.t), 22, 2, -0.04);
    }
    if (c.at(0.46)) { vfx.shake(10, 'h'); flashScreen(e, 3, cs[2]); vfx.spawn('slam', v, -20, 0); }
    if (c.in(0.46, 0.85)) poseAt(e, cell, v - dir * 6, -46 + Math.sin(e.t * 0.6) * 2, -dir);
    endWord(e, 0.86, 1.05, 'TOASTED!');
  },
};
const FIRE_T = ['#a01010', '#ff4a1a', '#ff9a2a', '#ffe066', '#ffffff'];

/* crush: the attacker comes over and squashes them. style: sit | topple; sprite (pose while on top). */
const crush: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    const { a, v, dir } = spot(e);
    const style = str(e, 'style', 'sit');
    if (style === 'topple') {
      if (c.u < 0.3) return { dx: (v - dir * 30 - a) * easeOut(c.p(0, 0.25)), rot: Math.sin(e.t * 0.6) * 0.06 * c.p(0, 0.3) };
      const k = easeIn(c.p(0.3, 0.42));
      return { dx: v - dir * 30 - a, rot: dir * k * (Math.PI / 2) * (1 - c.p(0.88, 1)) };
    }
    const walk = easeOut(c.p(0, 0.3));
    const hop = c.in(0.3, 0.48) ? -Math.sin(c.p(0.3, 0.48) * Math.PI) * 50 : 0;
    return { dx: (v - a) * walk, dy: hop, squash: c.in(0.48, 0.55) ? [1.15, 0.85] : [1, 1] };
  },
  victim(e) {
    const c = clock(e);
    if (c.in(0.1, 0.4)) return { dx: Math.sin(e.t * 0.9) * 1.5 };
    if (c.in(0.42, 1)) {
      if (gore(e)) return { hide: true };
      return { squash: [1.9, 0.15 + c.p(0.85, 1) * 0.5] };
    }
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    sayLine(e, 0.16);
    if (c.in(0.12, 0.42) && e.t % 10 < 6) drawText(g, '!', e.sx(v), e.sy(-58), { color: '#ff4040', align: 'center', scale: 3 });
    if (c.at(0.45)) {
      vfx.shake(18, 'v');
      vfx.spawn('slam', v, 0, 0);
      vfx.spawn('quake', v, 0, 0);
      flashScreen(e, 4);
      bleed(e, v, -4, gore(e) ? 30 : 14, 5, 1);
    }
    if (c.in(0.45, 1) && gore(e)) {
      const k = Math.min(1, c.p(0.45, 0.5));
      oval(g, e.sx(v + dir * 10), e.sy(0) - 4, 14 + k * 40, 2 + k * 3, '#900010');
      oval(g, e.sx(v + dir * 10), e.sy(0) - 5, 10 + k * 28, 1 + k * 2, '#c80018');
    }
    if (c.in(0.5, 0.85) && e.t % 16 < 10) drawText(g, pick(words(e, ['CRUNCH', 'SQUISH']), e.t / 16), e.sx(v), e.sy(-90), { color: cs[0]!, align: 'center', scale: 2 });
    endWord(e, 0.5, 1.05, gore(e) ? 'RED SMEAR!' : 'FLATTENED!');
  },
};

/* maul: the attacker pounces and a savage dust-up follows. */
const maul: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    const { a, v } = spot(e);
    if (c.u < 0.2) return { dx: (v - a) * easeOut(c.p(0, 0.2)), dy: -Math.sin(c.p(0, 0.2) * Math.PI) * 40 };
    if (c.in(0.2, 0.82)) return { hide: true };
    if (c.u < 1) return { dx: v - a - spot(e).dir * 24 };
    return null;
  },
  victim(e) {
    const c = clock(e);
    if (c.in(0.2, 0.82)) return { hide: true };
    if (c.in(0.82, 1)) return gore(e) ? { hide: true } : { rot: Math.PI / 2, squash: [1.2, 0.7] };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    sayLine(e, 0.16);
    if (c.in(0.2, 0.82)) {
      const x = e.sx(v) + Math.sin(e.t * 0.7) * 6, y = e.sy(-24) + Math.cos(e.t * 0.9) * 3;
      cloud(g, x, y, 30, '#c8b890', e.t * 3);
      cloud(g, x, y - 4, 22, '#e8dcc0', -e.t * 4);
      // Flailing limbs and teeth poking out of the brawl.
      for (let i = 0; i < 4; i++) {
        const ang = e.t * 0.5 + i * 1.6;
        rect(g, x + Math.cos(ang) * 30, y + Math.sin(ang) * 14, 6, 3, i % 2 ? cs[0]! : '#8a8070');
      }
      if (e.t % 10 < 6) drawText(g, pick(words(e, ['GRR', 'SNARL', 'CHOMP', 'RIP']), e.t / 10), x + ((e.t >> 3) % 2 ? 34 : -34), y - 34, { color: '#ffffff', align: 'center' });
      if (e.t % 5 === 0) { vfx.shake(3, 'h'); bleed(e, v + (Math.random() - 0.5) * 20, -24, gore(e) ? 5 : 2, 3, 1.5); }
    }
    if (c.at(0.82)) vfx.spawn('poof', v, -20, 0);
    if (c.in(0.82, 1) && gore(e)) {
      oval(g, e.sx(v), e.sy(0) - 4, 26, 4, '#900010');
      oval(g, e.sx(v), e.sy(0) - 5, 18, 2, '#c80018');
    }
    endWord(e, 0.84, 1.05, gore(e) ? 'RED PASTE!' : 'MAULED!');
  },
};

/* landslide: kind slide (rocks pour down over them) | continent (a whole landmass falls from the sky). */
const landslide: Cinematic = {
  letterbox: true,
  victim(e) {
    const c = clock(e);
    const cont = str(e, 'kind', 'slide') === 'continent';
    const hitAt = cont ? 0.55 : 0.3;
    if (c.in(hitAt, 0.88)) return gore(e) && cont ? { hide: true } : { squash: [1.6, cont ? 0.12 : 0.5], dx: Math.sin(e.t) * 0.6 };
    if (c.in(0.12, hitAt)) return { dx: Math.sin(e.t * 0.6) * 1.4 };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = e.params.colors ? colors(e) : ['#7a7a86', '#5e5e6a', '#9a8a6a', '#a0a0aa'];
    sayLine(e, 0.14);
    if (str(e, 'kind', 'slide') === 'continent') {
      const k = c.p(0.2, 0.55);
      const w = 340;
      const bottom = lerp(-260, 0, easeIn(k));
      if (c.in(0.12, 0.55)) {
        oval(g, e.sx(v), e.sy(0) + 2, 30 + k * 160, 3 + k * 10, 'rgba(0,0,0,0.45)');
        if (c.in(0.12, 0.4) && e.t % 10 < 6) drawText(g, '...?', e.sx(v), e.sy(-56), { color: '#ffffff', align: 'center' });
      }
      if (c.in(0.2, 0.92)) {
        const sink = c.p(0.55, 0.92) * 30;
        const bx = e.sx(v), by = e.sy(bottom + sink);
        g.fillStyle = cs[1]!;
        g.beginPath();
        g.moveTo(bx - w / 2, by - 60);
        for (let i = 0; i <= 10; i++) g.lineTo(bx - w / 2 + (i / 10) * w, by - 10 + hash(i) * 14);
        g.lineTo(bx + w / 2, by - 60);
        g.fill();
        rect(g, bx - w / 2, by - 70, w, 14, cs[0]!);
        rect(g, bx - w / 2, by - 74, w, 5, '#3a9a3a');
        for (let i = 0; i < 12; i++) {
          const tx = bx - w / 2 + 10 + hash(i + 20) * (w - 20);
          rect(g, tx - 1, by - 82, 2, 8, '#6a4a2a');
          disc(g, tx, by - 84, 5, '#2a7a2a');
        }
        for (let i = 0; i < 5; i++) rect(g, bx - w / 2 + 20 + hash(i + 40) * (w - 40), by - 80, 6, 6, '#e8e0d0');
      }
      if (c.at(0.55)) {
        vfx.shake(24, 'v');
        flashScreen(e, 6);
        for (let i = 0; i < 40; i++) vfx.puff(v + (Math.random() - 0.5) * 300, -4, (Math.random() - 0.5) * 6, -Math.random() * 5, pick(cs, i), 40, 3, 0.15);
        if (gore(e)) bleed(e, v, -4, 20, 5, 1);
      }
      endWord(e, 0.58, 1.05, str(e, 'end', 'CONTINENTAL!'));
      return;
    }
    // Slide: boulders tumble in from above the attacker's side and pile up on them.
    for (let i = 0; i < 26; i++) {
      const start = 0.12 + hash(i) * 0.25;
      const k = c.p(start, start + 0.18);
      if (k <= 0) continue;
      const restX = v + (hash(i + 5) - 0.5) * 60;
      const restY = -4 - hash(i + 9) * Math.max(4, 40 - Math.abs(restX - v) * 0.8);
      const x = lerp(restX - dir * 160, restX, k);
      const y = k < 1 ? lerp(-200, restY, easeIn(k)) : restY;
      const r = 5 + hash(i + 3) * 8;
      if (c.u < 0.9) {
        disc(g, e.sx(x), e.sy(y), r, pick(cs, i));
        disc(g, e.sx(x) - r * 0.3, e.sy(y) - r * 0.3, r * 0.4, cs[3] ?? '#a0a0aa');
      }
      if (Math.abs(k - 1) < 0.001 && e.t % 4 === 0) vfx.spawn('dust', restX, 0, dir);
    }
    if (c.in(0.2, 0.55) && e.t % 6 === 0) vfx.shake(4, 'v');
    if (c.at(0.9)) { vfx.spawn('poof', v, -20, 0); for (let i = 0; i < 20; i++) vfx.puff(v, -20, (Math.random() - 0.5) * 7, -Math.random() * 5, pick(cs, i), 30, 3, 0.15); }
    endWord(e, 0.55, 1.05, 'BURIED!');
  },
};

/* pin: the attacker spears them, pins them to the wall and pecks away. hits. */
const pin: Cinematic = {
  letterbox: true,
  self(e) {
    const c = clock(e);
    const { a, v, dir } = spot(e);
    const wall = v + dir * 80;
    if (c.u < 0.18) return { dx: (v - dir * 10 - a) * easeIn(c.p(0, 0.18)), dy: -20 };
    if (c.u < 0.28) return { dx: lerp(v - dir * 10, wall - dir * 18, c.p(0.18, 0.28)) - a, dy: -20 };
    if (c.u < 0.88) return { dx: wall - dir * 18 - a + (e.t % 6 < 3 ? dir * 4 : 0), dy: -20 };
    return null;
  },
  victim(e) {
    const c = clock(e);
    const { dir } = spot(e);
    if (c.in(0.18, 0.28)) return { dx: dir * 80 * c.p(0.18, 0.28), dy: -20, rot: -dir * 0.3 };
    if (c.in(0.28, 0.88)) return { dx: dir * 80, dy: -20, rot: -dir * 0.3, squash: e.t % 6 < 3 ? [0.92, 1] : [1, 1] };
    if (c.in(0.88, 1)) return { dx: dir * 80, dy: -20 * (1 - c.p(0.88, 0.96)), rot: -dir * 0.3 * (1 - c.p(0.88, 0.96)) };
    return null;
  },
  front(e) {
    const c = clock(e);
    const { v, dir } = spot(e);
    const { g, vfx } = e;
    const cs = colors(e);
    sayLine(e, 0.12);
    const wall = v + dir * 80;
    if (c.in(0.2, 1)) {
      rect(g, e.sx(wall + dir * 12) - 3, 0, 6, e.sy(0), '#6a5a4a');
      for (let i = 0; i < 4; i++) rect(g, e.sx(wall + dir * 12) - 2, e.sy(-30) + i * 9 - 10, 4, 1, '#3a2a1a');
    }
    if (c.at(0.28)) { vfx.shake(12, 'h'); flashScreen(e, 3); bleed(e, wall, -40, gore(e) ? 16 : 8, 3, 1); }
    const hits = Math.max(4, Math.round(num(e, 'hits', 14)));
    for (let i = 0; i < hits; i++) if (c.at(0.3 + (i / hits) * 0.55)) {
      vfx.spawn('sparkle', wall - dir * 4, -42 + (hash(i) - 0.5) * 14, 0);
      vfx.shake(2, 'h');
      if (gore(e) && i % 2 === 0) bleed(e, wall - dir * 4, -42, 3, 2, 1);
    }
    if (c.in(0.3, 0.86) && e.t % 8 < 5) drawText(g, pick(words(e, ['PECK', 'PECK', 'PECK!']), e.t / 8), e.sx(wall) - dir * 20 + ((e.t >> 3) % 2 ? 10 : -10), e.sy(-80), { color: cs[0]!, align: 'center' });
    endWord(e, 0.88, 1.05, 'PINNED!');
  },
};

export const TEMPLATES: Record<string, Cinematic> = {
  'kit.rain': rain,
  'kit.trap': trap,
  'kit.beam': beamT,
  'kit.stampede': stampede,
  'kit.barrage': barrage,
  'kit.skyfall': skyfall,
  'kit.whirl': whirl,
  'kit.drop': drop,
  'kit.transform': transform,
  'kit.concert': concert,
  'kit.portal': portal,
  'kit.bloom': bloom,
  'kit.wave': wave,
  'kit.pour': pour,
  'kit.flood': flood,
  'kit.insideout': insideout,
  'kit.freeze': freeze,
  'kit.eons': eons,
  'kit.engulf': engulf,
  'kit.wrath': wrath,
  'kit.toss': toss,
  'kit.crush': crush,
  'kit.maul': maul,
  'kit.landslide': landslide,
  'kit.pin': pin,
};

/** Props a template can draw (`"prop": "<name>"`). */
export const PROPS = [
  'heart', 'star', 'compass', 'sparkle', 'note', 'snowflake', 'flower', 'blossom', 'morningglory', 'tulip', 'bluebell', 'rose',
  'butterfly', 'apple', 'peach', 'cone', 'bubble', 'mint', 'cotton', 'bow', 'bolt', 'balloon', 'hotair', 'parasol', 'moon',
  'leaf', 'crown', 'whistle', 'shell', 'sun', 'gem', 'cupcake', 'drop', 'firework', 'sock', 'baton',
] as const;

export const TEMPLATE_DOCS: Record<string, string> = {
  'kit.rain': 'props rain down and bury them; finish: giant | burst | bury; count',
  'kit.trap': 'a shell traps and lifts them; shell: bubble | ice | crystal | cotton | bud | box | heart | balloon | ribbon; finish: pop | shatter | drop; lift',
  'kit.beam': 'charge, then a huge beam in the theme colours; width; char: yes | no',
  'kit.stampede': 'a crowd charges over them; kind: ponies | butterflies | birds | waves | prop | cell (cell: one of the attacker\'s cells); count',
  'kit.barrage': 'teleporting hit after hit; hits; style: teleport | dash',
  'kit.skyfall': 'up into the sky and back down hard; sky: day | night | space | sunset | dream | sea',
  'kit.whirl': 'a whirlwind spins and flings them; kind: wind | water | petals | snow | fizz | notes',
  'kit.drop': 'a giant prop falls on them; prop; size',
  'kit.transform': 'turned into something, then smashed; into: stone | ice | candy | snowman | flower | gift | toy',
  'kit.concert': 'a stage, spotlights and sound waves',
  'kit.portal': 'a rift swallows them, hits in the void, they fall back out',
  'kit.bloom': 'vines and a giant flower that blooms and squeezes; prop (the flower)',
  'kit.wave': 'the attacker leaps off screen and surfs a wave across the arena; colors (default lava); ride (pose); char: yes | no',
  'kit.pour': 'gripped and fed molten stuff until they glow and melt; colors (default lava)',
  'kit.flood': 'a portal opens overhead and drops an ocean on them; colors (portal rim)',
  'kit.insideout': 'a spell twists them until they turn inside out',
  'kit.freeze': 'gripped, frozen solid, lifted and dropped so they shatter',
  'kit.eons': 'helpers raise an iceberg around them, years fly by, a skeleton thaws out; helper (attacker cell); years',
  'kit.engulf': 'the attacker turns into a cloud and smothers them',
  'kit.wrath': 'the attacker grows huge and lightning strikes again and again; hits',
  'kit.toss': 'a helper is hurled at them on a stream of fire; cell (attacker cell thrown); colors (fire)',
  'kit.crush': 'the attacker squashes them flat; style: sit | topple',
  'kit.maul': 'a pounce and a savage dust-up',
  'kit.landslide': 'rocks pour down on them, or a whole landmass falls; kind: slide | continent',
  'kit.pin': 'speared, pinned to a wall and pecked over and over; hits',
};

/** Hold range the templates are tuned for. */
export const TEMPLATE_HOLD: [number, number] = [90, 300];

