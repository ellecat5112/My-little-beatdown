/**
 * Super cutscenes for Spike and Derpy (presentation only, see cinematics.ts
 * for the rules and cineMane.ts for how a cinematic grab is put together).
 *
 * Spike:  spikeScroll  - wraps the opponent in a scroll and sends it off with green fire
 *         spikeDragon  - Awakened (Greed Mode): grows into a full-grown dragon and goes wild
 * Derpy:  derpyVolcano - boxes the opponent up and delivers them to a volcano
 *         derpyMuffin  - Awakened (Locked In): spots a muffin on their head and eats them
 */
import { clamp01, easeOut, epx4, lerp, type CineEnv, type Cinematic } from './cineKit';
import { FIRE, GREEN_FIRE, TAU, bleed, disc, easeIn, fireBreath, flashScreen, gore, hash, oval, rect, speech, spot } from './cineMane';
import { drawText } from './font';
import { VH, VW } from './screen';

/** Blend two #rrggbb colours. */
function mix(a: string, b: string, t: number): string {
  const p = (s: string, i: number) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16);
  const k = clamp01(t);
  let out = '#';
  for (let i = 0; i < 3; i++) out += Math.round(lerp(p(a, i), p(b, i), k)).toString(16).padStart(2, '0');
  return out;
}

/** One of the attacker's frames in a palette, feet at screen (sx, sy), scaled (smoothly when big). */
function charAt(e: CineEnv, sprite: string, sx: number, sy: number, facing: number, palette: string, scale = 1, rot = 0, alpha = 1): void {
  const img = e.sprites.get(e.char, sprite, { kind: 'palette', id: palette });
  if (!img) return;
  const [pvx, pvy] = e.sprites.pivot(e.char, sprite);
  const big = scale >= 1.75;
  const src = big ? epx4(img) : img;
  const pk = big ? 4 : 1;
  const k = scale / pk;
  const { g } = e;
  g.save();
  g.globalAlpha = alpha;
  g.translate(Math.round(sx), Math.round(sy));
  if (rot) g.rotate(rot);
  g.scale(facing * k, k);
  g.drawImage(src, -pvx * pk, -pvy * pk);
  g.restore();
}

/** The attacker's current palette (the Awakened one while awakened). */
function palOf(e: CineEnv): string {
  return e.self.awakened !== 0 && e.char.awakening ? e.char.awakening.palette : 'default';
}

function smoke(e: CineEnv, x: number, y: number, n: number, colors = ['#3a3430', '#5a524c', '#8a8078']): void {
  for (let i = 0; i < n; i++) {
    e.vfx.puff(x + (Math.random() - 0.5) * 16, y - Math.random() * 20, (Math.random() - 0.5) * 0.5, -0.4 - Math.random() * 0.6, colors[i % colors.length]!, 30 + ((Math.random() * 20) | 0), 2, -0.01);
  }
}

function greenFlame(e: CineEnv, x: number, y: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const c = GREEN_FIRE[1 + (i % 4)]!;
    e.vfx.puff(x + (Math.random() - 0.5) * 22, y - Math.random() * 34, (Math.random() - 0.5) * 0.6, -0.7 - Math.random() * 1.2, c, 18 + ((Math.random() * 10) | 0), 2, -0.02);
  }
}

// ==================================================== Spike: Take a Letter

/*
 * Default super. Spike, the group's scribe, unrolls a scroll, flicks it at
 * the opponent and it wraps them up like a mummy. A deep breath, a blast of
 * his green fire, and they go up in smoke like a letter to the princess.
 */
const SCROLL = { unroll: 6, toss: 22, wrap: 34, wrapped: 74, inhale: 80, fire: 96, fireEnd: 140, crumble: 142, back: 158, hold: 170 } as const;
const PARCH = '#efdcaa';
const PARCH_D = '#b8935a';

/** A parchment scroll: rolled ends and an open sheet of `len` px hanging down from (x, y). */
function scroll(g: CanvasRenderingContext2D, x: number, y: number, len: number, writing: number): void {
  rect(g, x - 9, y, 18, len, PARCH);
  rect(g, x - 9, y, 1, len, PARCH_D);
  rect(g, x + 8, y, 1, len, PARCH_D);
  for (let i = 0; i < Math.floor((len - 4) / 3) * writing; i++) rect(g, x - 6, y + 3 + i * 3, 6 + (hash(i) * 6) | 0, 1, '#5a3a6a');
  oval(g, x, y, 11, 2.5, PARCH_D);
  oval(g, x, y + len, 11, 2.5, PARCH_D);
  oval(g, x, y - 0.5, 10, 1.5, PARCH);
}

const spikeScroll: Cinematic = {
  letterbox: true,
  victim(e) {
    const t = e.t;
    if (t < SCROLL.wrap || t >= SCROLL.hold) return null;
    if (t >= SCROLL.crumble && t < SCROLL.back) return { hide: true };
    if (t >= SCROLL.back) return { tint: '#1a1410', tintAlpha: 0.85 * (1 - (t - SCROLL.back) / 30), squash: [1, 1 - 0.1 * Math.sin((t - SCROLL.back) * 0.6)] };
    const wrapP = clamp01((t - SCROLL.wrap) / (SCROLL.wrapped - SCROLL.wrap));
    if (t < SCROLL.fire + 6) return { tint: PARCH, tintAlpha: 0.25 + wrapP * 0.75, dx: t > SCROLL.wrapped ? Math.sin(t * 1.3) : 0 };
    // Scorch: parchment -> soot black, shaking as it burns
    const burn = clamp01((t - SCROLL.fire - 6) / 30);
    return { tint: mix(PARCH, '#1a1410', burn), tintAlpha: 1, dx: Math.sin(t * 2.1) * 1.5 };
  },
  front(e) {
    const { a, v, dir } = spot(e);
    const t = e.t;
    const { g, vfx } = e;
    // 1. "Take a letter!" - the scroll unrolls out of his claws.
    if (t < SCROLL.toss) {
      const p = easeOut(clamp01((t - SCROLL.unroll) / 14));
      scroll(g, e.sx(a + dir * 14), e.sy(-34), 3 + p * 26, p);
      if (t > 4) speech(g, 'Take a letter!', e.sx(a), e.sy(-56), '#7ae07a');
    }
    // 2. Flicked across the screen, spinning.
    if (t >= SCROLL.toss && t < SCROLL.wrap) {
      const p = (t - SCROLL.toss) / (SCROLL.wrap - SCROLL.toss);
      const x = lerp(a + dir * 14, v, p);
      const y = -26 - Math.sin(p * Math.PI) * 26;
      g.save();
      g.translate(e.sx(x), e.sy(y));
      g.rotate(t * 0.8);
      oval(g, 0, 0, 10, 3, PARCH_D);
      oval(g, 0, 0, 9, 2, PARCH);
      g.restore();
    }
    // 3. The wrap: bands spiral up from the hooves to the head.
    if (t >= SCROLL.wrap && t < SCROLL.crumble) {
      const n = Math.min(10, Math.floor((t - SCROLL.wrap) / 4) + 1);
      const scorch = clamp01((t - SCROLL.fire - 6) / 30);
      for (let i = 0; i < n; i++) {
        const y = -3 - i * 4;
        const tilt = i % 2 ? 2 : -2;
        g.strokeStyle = mix(PARCH_D, '#0a0806', scorch);
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(e.sx(v - 13) + 0.5, e.sy(y - tilt) + 0.5);
        g.lineTo(e.sx(v + 13) + 0.5, e.sy(y + tilt) + 0.5);
        g.stroke();
      }
      if (t < SCROLL.wrapped) {
        // The loose end whipping around them
        const ang = t * 0.9;
        const r = 16;
        const ly = -3 - n * 4;
        g.strokeStyle = PARCH;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(e.sx(v + Math.cos(ang) * r), e.sy(ly + Math.sin(ang) * 3));
        g.lineTo(e.sx(v + Math.cos(ang + 0.8) * r), e.sy(ly + 2 + Math.sin(ang + 0.8) * 3));
        g.stroke();
        if (t % 4 === 0) vfx.puff(v + Math.cos(ang) * r, ly, 0, -0.3, PARCH, 12, 1, 0);
      } else if (t < SCROLL.fire) {
        // Mummy eyes peering out
        rect(g, e.sx(v + dir * -2), e.sy(-30), 2, 1, '#111111');
        rect(g, e.sx(v + dir * -6), e.sy(-30), 2, 1, '#111111');
        if (t < SCROLL.inhale + 10) drawText(g, 'mmph!', e.sx(v), e.sy(-52), { color: '#ffffff', align: 'center' });
      }
    }
    // 4. The deep breath
    if (t >= SCROLL.inhale && t < SCROLL.fire) {
      const k = (t - SCROLL.inhale) / (SCROLL.fire - SCROLL.inhale);
      oval(g, e.sx(a + dir * 8), e.sy(-24), 3 + k * 4, 2 + k * 3, 'rgba(160,80,200,0.55)');
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * TAU + t * 0.1;
        const r = 26 * (1 - ((t * 2 + i * 7) % 26) / 26);
        disc(g, e.sx(a + dir * 10 + Math.cos(ang) * r), e.sy(-24 + Math.sin(ang) * r), 1, '#c0ffc0');
      }
    }
    // 5. Green fire.
    if (t >= SCROLL.fire && t < SCROLL.fireEnd) {
      const p = clamp01((t - SCROLL.fire) / 6);
      const mx = a + dir * 12;
      fireBreath(g, e.sx(mx), e.sy(-24), e.sx(lerp(mx, v + dir * 6, p)), e.sy(-20), 26, t, GREEN_FIRE);
      if (t % 2 === 0) greenFlame(e, v, -4, 3);
      if (t % 6 === 0) vfx.shake(3, 'h');
      if (e.at(SCROLL.fire)) flashScreen(e, 4, '#c0ffc0');
    }
    // 6. Up in smoke: a green swirl carries the ashes off, like his letters to Celestia.
    if (t >= SCROLL.crumble && t < SCROLL.hold + 10) {
      const p = clamp01((t - SCROLL.crumble) / 20);
      oval(g, e.sx(v), e.sy(0), 14 * (1 - p * 0.4), 3, '#2a2420');
      for (let i = 0; i < 18; i++) {
        const k = clamp01((t - SCROLL.crumble - i) / 24);
        if (k <= 0 || k >= 1) continue;
        const ang = i * 1.7 + k * 9;
        disc(g, e.sx(v + Math.cos(ang) * (6 + k * 10)), e.sy(-8 - k * 110), 2 - k, i % 3 ? '#40e060' : '#b0ff90');
      }
      if (e.at(SCROLL.crumble)) {
        vfx.spawn('poof', v, -20, 0);
        smoke(e, v, -10, 16);
      }
      if (t < SCROLL.back) drawText(g, 'SENT!', e.sx(v), e.sy(-60), { color: '#7ae07a', align: 'center', scale: 2 });
    }
  },
};

// ================================================ Spike: Dragon Rampage

/*
 * Awakened super (Greed Mode). Spike keeps growing until he is a full-grown
 * dragon, wings and all, and goes completely wild on the opponent: stomp,
 * claws, tail, a bite and a sky-high pillar of fire, then one last stomp.
 */
const RAMPAGE = { roar: 0, grow: 12, grown: 44, stomp: 50, stompHit: 60, claw: 76, tail: 102, bite: 126, spit: 144, fire: 150, fireEnd: 184, slam: 190, shrink: 208, hold: 222 } as const;
const GIANT = 3.6;

function dragonScale(t: number): number {
  const base = 1.3;
  if (t < RAMPAGE.grow) return base;
  if (t < RAMPAGE.grown) {
    const p = (t - RAMPAGE.grow) / (RAMPAGE.grown - RAMPAGE.grow);
    const steps = Math.ceil(p * 5) / 5;
    return base + (GIANT - base) * easeOut(steps) + Math.sin(t * 1.4) * 0.06 * (1 - p);
  }
  if (t < RAMPAGE.shrink) return GIANT;
  return base;
}

/** Big leathery wings behind the grown dragon. */
function wings(g: CanvasRenderingContext2D, x: number, y: number, dir: number, s: number, flap: number): void {
  for (const side of [1, -1]) {
    const up = (side > 0 ? 1 : 0.8) * (0.7 + flap * 0.3);
    const rx = x - dir * 6 * s;
    const ry = y - 30 * s;
    const tipX = rx - dir * (side > 0 ? 34 : 24) * s;
    const tipY = ry - 34 * s * up;
    g.fillStyle = side > 0 ? '#6a1a6a' : '#4a104a';
    g.beginPath();
    g.moveTo(rx, ry);
    g.lineTo(tipX, tipY);
    g.lineTo(tipX - dir * 4 * s, tipY + 16 * s);
    g.lineTo(rx - dir * 24 * s, ry + 4 * s);
    g.lineTo(rx - dir * 12 * s, ry + 8 * s);
    g.closePath();
    g.fill();
    g.strokeStyle = '#a01010';
    g.lineWidth = Math.max(1, s * 0.6);
    g.beginPath();
    g.moveTo(rx, ry);
    g.lineTo(tipX, tipY);
    g.moveTo(rx, ry);
    g.lineTo(tipX - dir * 4 * s, tipY + 16 * s);
    g.moveTo(rx, ry);
    g.lineTo(rx - dir * 24 * s, ry + 4 * s);
    g.stroke();
  }
}

/** Where the giant stands: back far enough that his head reaches over the opponent. */
function giantX(e: CineEnv): number {
  const { v, dir } = spot(e);
  return v - dir * 46;
}

/** Giant Spike's pose for frame t: sprite, lift (px), lean (rad). */
function giantPose(t: number): [string, number, number] {
  if (t < RAMPAGE.grown) return ['super0', 0, 0];
  if (t < RAMPAGE.stomp) return ['super0', 0, Math.sin(t * 0.8) * 0.03];
  if (t < RAMPAGE.claw) {
    const lift = t < RAMPAGE.stompHit ? Math.sin(((t - RAMPAGE.stomp) / 10) * Math.PI * 0.5) * 18 : Math.max(0, 6 - (t - RAMPAGE.stompHit));
    return ['stand', t < RAMPAGE.stompHit ? lift : 0, t < RAMPAGE.stompHit ? -0.1 : 0];
  }
  if (t < RAMPAGE.tail) return [(t >> 2) % 2 ? 'jab1' : 'jab2', 0, 0.12];
  if (t < RAMPAGE.bite) return ['buck1', 0, -0.05];
  if (t < RAMPAGE.fire) return ['breath', 0, t < RAMPAGE.spit ? 0.22 : 0.1];
  if (t < RAMPAGE.fireEnd) return ['breath', 0, -0.08];
  if (t < RAMPAGE.shrink) {
    const lift = t < RAMPAGE.slam ? (t - RAMPAGE.fireEnd) * 4 : Math.max(0, 8 - (t - RAMPAGE.slam));
    return ['stand', lift, 0];
  }
  return ['stand', 0, 0];
}

const spikeDragon: Cinematic = {
  letterbox: true,
  self(e) {
    const t = e.t;
    return t >= RAMPAGE.grow - 2 && t < RAMPAGE.shrink ? { hide: true } : null;
  },
  victim(e) {
    const t = e.t;
    if (t < RAMPAGE.stompHit || t >= RAMPAGE.hold) return null;
    const scorch = clamp01((t - RAMPAGE.fire - 4) / 26);
    const char = t >= RAMPAGE.fire ? { tint: '#1a1410', tintAlpha: scorch * 0.9 } : {};
    if (t < RAMPAGE.claw) {
      const k = clamp01((t - RAMPAGE.stompHit) / 14);
      return { squash: [lerp(1.7, 1, k), lerp(0.25, 1, easeIn(k))] };
    }
    if (t < RAMPAGE.tail) return { dx: Math.sin(t * 2.3) * 3, rot: Math.sin(t * 0.9) * 0.15 };
    if (t < RAMPAGE.bite) {
      // Tail-whipped up into the air, spinning, and back down
      const p = (t - RAMPAGE.tail - 4) / 20;
      if (p < 0) return null;
      return { dy: -Math.sin(clamp01(p) * Math.PI) * 70, rot: clamp01(p) * TAU * 1.5 };
    }
    if (t < RAMPAGE.spit) return t >= RAMPAGE.bite + 6 ? { hide: true } : { dy: -(t - RAMPAGE.bite) * 4 };
    if (t < RAMPAGE.fire) {
      const p = (t - RAMPAGE.spit) / (RAMPAGE.fire - RAMPAGE.spit);
      return { dy: -lerp(30, 0, easeIn(p)), rot: (1 - p) * 0.6 };
    }
    if (t < RAMPAGE.slam) return { ...char, dx: Math.sin(t * 2.1) * 1.5 };
    const k = clamp01((t - RAMPAGE.slam) / 16);
    return { ...char, squash: [lerp(1.9, 1.1, k), lerp(0.2, 0.9, easeIn(k))] };
  },
  back(e) {
    const t = e.t;
    if (t < RAMPAGE.grow - 2 || t >= RAMPAGE.shrink) return;
    const { a, dir } = spot(e);
    const s = dragonScale(t);
    const p = clamp01((t - RAMPAGE.grow) / (RAMPAGE.grown - RAMPAGE.grow));
    const x = lerp(a, giantX(e), easeOut(p));
    const [sprite, lift, lean] = giantPose(t);
    const flap = Math.sin(t * 0.25);
    if (s > 2) wings(e.g, e.sx(x), e.sy(-lift), dir, s, flap);
    charAt(e, sprite, e.sx(x), e.sy(-lift), dir, palOf(e), s, lean * dir);
  },
  front(e) {
    const t = e.t;
    const { a, v, dir } = spot(e);
    const { g, vfx } = e;
    const x = giantX(e);
    const s = dragonScale(t);
    // The roar and the growth spurts
    if (t < RAMPAGE.grown) {
      if (t % 6 === 0) vfx.shake(3 + (t / 12) | 0, 'v');
      if (t >= RAMPAGE.grow && (t - RAMPAGE.grow) % 7 === 0) {
        vfx.spawn('shockwave', lerp(a, x, clamp01((t - RAMPAGE.grow) / 32)), -20, 0);
        flashScreen(e, 3, '#ff4040');
      }
      if (t < RAMPAGE.grow + 16) drawText(g, 'RRROOOAAARR!', e.sx(a), e.sy(-64) + Math.sin(t * 3) * 2, { color: '#ff6060', align: 'center', scale: 2 });
    }
    // Stomp
    if (e.at(RAMPAGE.stompHit)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.spawn('quake', v, 0, 0);
      vfx.shake(10, 'v');
      bleed(e, v, -4, 10, 3, 1);
    }
    if (t >= RAMPAGE.stompHit && t < RAMPAGE.stompHit + 12) drawText(g, 'STOMP!', e.sx(v), e.sy(-60), { color: '#ffffff', align: 'center', scale: 2 });
    // Claws: three huge slashes
    if (t >= RAMPAGE.claw && t < RAMPAGE.tail) {
      const i = Math.floor((t - RAMPAGE.claw) / 8);
      const k = ((t - RAMPAGE.claw) % 8) / 8;
      if (k < 0.6) {
        for (let c = 0; c < 3; c++) {
          const off = (c - 1) * 7;
          g.strokeStyle = c === 1 ? '#ffffff' : gore(e) ? '#ff3040' : '#ffe066';
          g.lineWidth = 2;
          g.beginPath();
          const sgn = i % 2 ? 1 : -1;
          g.moveTo(e.sx(v - 18 + off), e.sy(-40 + sgn * 6));
          g.lineTo(e.sx(v + 18 + off), e.sy(-4 - sgn * 6));
          g.stroke();
        }
      }
      if ((t - RAMPAGE.claw) % 8 === 2) {
        vfx.shake(5, 'h');
        bleed(e, v, -20, 8, 3, 1.5);
      }
      if (t % 8 < 5) drawText(g, ['SLASH', 'SHRED', 'RIP'][i % 3]!, e.sx(v + (i % 2 ? 26 : -26)), e.sy(-58), { color: '#ffffff', align: 'center' });
    }
    // Tail whip
    if (e.at(RAMPAGE.tail + 4)) {
      vfx.spawn('shockwave', v, -16, 0);
      vfx.shake(8, 'h');
      bleed(e, v, -16, 8, 3, 2);
    }
    if (t >= RAMPAGE.tail && t < RAMPAGE.tail + 12) drawText(g, 'WHAM!', e.sx(v), e.sy(-66), { color: '#ffe066', align: 'center', scale: 2 });
    // Bite: snatched out of the air, chewed, spat out
    if (t >= RAMPAGE.bite + 6 && t < RAMPAGE.spit) {
      if (t % 5 === 0) {
        vfx.shake(4, 'v');
        bleed(e, x + dir * 22 * s * 0.5, -22 * s * 0.8, 5, 2, 1);
      }
      if (t % 10 < 6) drawText(g, 'CHOMP', e.sx(v), e.sy(-80), { color: '#ffffff', align: 'center', scale: 2 });
    }
    if (e.at(RAMPAGE.spit)) vfx.spawn('poof', v, -30, 0);
    // Fire, and lots of it
    if (t >= RAMPAGE.fire && t < RAMPAGE.fireEnd) {
      const mx = x + dir * 14 * s;
      const my = -22 * s;
      const p = clamp01((t - RAMPAGE.fire) / 6);
      fireBreath(g, e.sx(mx), e.sy(my), e.sx(lerp(mx, v + dir * 30, p)), e.sy(-6), 54, t, (t >> 3) % 2 ? GREEN_FIRE : FIRE);
      if (t % 2 === 0) greenFlame(e, v, -2, 4);
      if (t % 5 === 0) vfx.shake(5, 'h');
      if (e.at(RAMPAGE.fire)) flashScreen(e, 5, '#ffb060');
    }
    // One last stomp, and "MINE!"
    if (e.at(RAMPAGE.slam)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.spawn('quake', v, 0, 0);
      vfx.shake(12, 'v');
      flashScreen(e, 4, '#ff4040');
      smoke(e, v, -4, 14);
    }
    if (t >= RAMPAGE.slam && t < RAMPAGE.shrink) drawText(g, 'MINE!!', e.sx(x), e.sy(-GIANT * 52) + 6, { color: '#ff4040', align: 'center', scale: 2 });
    // Poof: back to his (still greedy) self
    if (e.at(RAMPAGE.shrink)) {
      vfx.spawn('poof', x, -40, 0);
      vfx.spawn('poof', a, -20, 0);
      smoke(e, x, -30, 20, ['#a04aa0', '#ff4040', '#ffd0d0']);
    }
  },
};

// ================================================== Derpy: Special Delivery

/*
 * Default super. A cardboard box drops over the opponent, Derpy tapes it up
 * and stamps it, then flies the parcel off. Cut to a volcano: she drops it
 * straight in. Cut back: the opponent falls out of the sky, well done.
 */
const VOLC = { land: 14, tape: 18, tapeEnd: 50, lift: 52, cut: 66, drop: 104, sink: 120, erupt: 124, back: 152, fallEnd: 172, hold: 190 } as const;
const BOX = '#c8955a';
const BOX_D = '#9a6a38';
const TAPE = '#e0d090';

function box(g: CanvasRenderingContext2D, x: number, y: number, rot: number, tape: number, s = 1): void {
  g.save();
  g.translate(Math.round(x), Math.round(y));
  g.rotate(rot);
  g.scale(s, s);
  rect(g, -17, -36, 34, 36, BOX);
  rect(g, -17, -36, 34, 2, BOX_D);
  rect(g, -17, -36, 1, 36, BOX_D);
  rect(g, 16, -36, 1, 36, BOX_D);
  rect(g, -17, -1, 34, 1, BOX_D);
  rect(g, -1, -36, 2, 8, BOX_D);
  // Tape strips, one after another
  if (tape > 0) rect(g, -17, -21, 34, 4, TAPE);
  if (tape > 1) rect(g, -3, -36, 6, 36, TAPE);
  if (tape > 2) {
    g.strokeStyle = TAPE;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-15, -34);
    g.lineTo(15, -2);
    g.moveTo(15, -34);
    g.lineTo(-15, -2);
    g.stroke();
  }
  if (tape > 3) {
    rect(g, -15, -14, 18, 8, '#ffffff');
    drawText(g, 'FRAGILE', -6, -13, { color: '#e02020', align: 'center' });
  }
  g.restore();
}

/** Full-screen volcano at the given phase (screen coordinates). */
function volcano(e: CineEnv, t: number): { cx: number; cy: number } {
  const { g } = e;
  // Sky, banded from ash-purple to lava orange
  const bands = ['#2a0a24', '#3a1030', '#5a1a30', '#8a2a2a', '#c04a2a', '#ff7a30'];
  for (let i = 0; i < bands.length; i++) rect(g, -8, -8 + (i * (VH + 16)) / bands.length, VW + 16, (VH + 16) / bands.length + 1, bands[i]!);
  // Distant ash clouds
  for (let i = 0; i < 6; i++) oval(g, ((i * 83 + t * 0.3) % (VW + 80)) - 40, 20 + (i % 3) * 14, 40, 9, 'rgba(30,20,30,0.6)');
  // The mountain
  const cx = VW * 0.58;
  const cy = VH * 0.64;
  g.fillStyle = '#2a1c1c';
  g.beginPath();
  g.moveTo(cx - 150, VH + 8);
  g.lineTo(cx - 22, cy);
  g.lineTo(cx + 22, cy);
  g.lineTo(cx + 160, VH + 8);
  g.fill();
  g.fillStyle = '#3e2a26';
  g.beginPath();
  g.moveTo(cx - 60, VH + 8);
  g.lineTo(cx - 14, cy + 4);
  g.lineTo(cx + 4, cy + 4);
  g.lineTo(cx + 10, VH + 8);
  g.fill();
  // Lava in the crater and running down the slopes
  oval(g, cx, cy, 22, 5, '#ff6a1a');
  oval(g, cx, cy - 1, 16, 3, '#ffd060');
  g.strokeStyle = '#ff5a10';
  g.lineWidth = 3;
  for (const [x1, y1] of [[cx - 50, cy + 80], [cx + 30, cy + 110], [cx + 70, cy + 70]]) {
    g.beginPath();
    g.moveTo(cx + (x1! - cx) * 0.1, cy + 3);
    g.quadraticCurveTo((cx + x1!) / 2 + Math.sin(t * 0.05) * 3, (cy + y1!) / 2, x1!, y1!);
    g.stroke();
  }
  // Smoke column
  for (let i = 0; i < 8; i++) {
    const k = ((t * 0.6 + i * 12) % 96) / 96;
    oval(g, cx + Math.sin(i * 2 + k * 4) * 10 * k, cy - 6 - k * 90, 6 + k * 20, 4 + k * 12, `rgba(50,40,44,${0.7 * (1 - k)})`);
  }
  return { cx, cy };
}

const derpyVolcano: Cinematic = {
  letterbox: true,
  self(e) {
    const t = e.t;
    if (t >= VOLC.cut && t < VOLC.back) return { hide: true };
    if (t >= VOLC.lift && t < VOLC.cut) return { dy: -easeIn((t - VOLC.lift) / (VOLC.cut - VOLC.lift)) * 160 };
    if (t >= VOLC.back && t < VOLC.back + 20) return { dy: -lerp(140, 0, easeOut((t - VOLC.back) / 20)) };
    return null;
  },
  victim(e) {
    const t = e.t;
    if (t < VOLC.land - 2 || t >= VOLC.hold) return null;
    if (t < VOLC.back + 4) return { hide: true };
    // Falling out of the sky, charred and smoking
    const p = clamp01((t - VOLC.back - 4) / (VOLC.fallEnd - VOLC.back - 4));
    if (p < 1) return { dy: -lerp(220, 0, easeIn(p)), rot: p * TAU * 2, tint: '#1a1410', tintAlpha: 0.9 };
    const k = clamp01((t - VOLC.fallEnd) / 14);
    return { squash: [lerp(1.6, 1, k), lerp(0.4, 1, k)], tint: '#1a1410', tintAlpha: 0.9 - k * 0.3 };
  },
  front(e) {
    const t = e.t;
    const { a, v, dir } = spot(e);
    const { g, vfx } = e;
    // 1. The box drops over them
    if (t < VOLC.cut) {
      const drop = clamp01(t / VOLC.land);
      const lift = t >= VOLC.lift ? easeIn((t - VOLC.lift) / (VOLC.cut - VOLC.lift)) * 160 : 0;
      const tape = t < VOLC.tape ? 0 : Math.min(4, Math.floor((t - VOLC.tape) / 8) + 1);
      const struggle = t > VOLC.land && t < VOLC.lift ? Math.sin(t * 1.7) * 0.06 : 0;
      const bx = t >= VOLC.lift ? lerp(v, a, clamp01((t - VOLC.lift) / 6)) : v;
      box(g, e.sx(bx), e.sy(lerp(-130, 0, easeIn(drop)) - lift), struggle, tape);
      if (e.at(VOLC.land)) {
        vfx.spawn('dust', v, 0, 0);
        vfx.shake(4, 'v');
      }
      if (t >= VOLC.tape && t < VOLC.tapeEnd && (t - VOLC.tape) % 8 < 5) drawText(g, 'RRRIP', e.sx(v + ((t >> 3) % 2 ? 22 : -22)), e.sy(-50), { color: '#ffffff', align: 'center' });
      if (t > VOLC.land && t < VOLC.lift && t % 10 < 5) drawText(g, '?!', e.sx(v + 10), e.sy(-42), { color: '#ffe066' });
      if (t < VOLC.land + 20) speech(g, 'Package for you!', e.sx(a), e.sy(-62), '#ffe680');
    }
    // 2. Cut: the volcano
    if (t >= VOLC.cut && t < VOLC.back) {
      if (e.at(VOLC.cut)) flashScreen(e, 3, '#000000');
      const { cx, cy } = volcano(e, t);
      // Derpy flies in with the parcel hanging under her
      const fly = clamp01((t - VOLC.cut) / (VOLC.drop - VOLC.cut));
      const dx = lerp(-30, cx, easeOut(fly));
      const dy = VH * 0.38 + Math.sin(t * 0.3) * 3;
      const ox = t < VOLC.drop ? dx : lerp(cx, VW + 40, clamp01((t - VOLC.drop) / 30));
      charAt(e, t % 8 < 4 ? 'jump' : 'stand', ox, dy, 1, palOf(e));
      if (t < VOLC.drop) {
        g.strokeStyle = '#4a2a10';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(dx, dy - 8);
        g.lineTo(dx, dy + 2);
        g.stroke();
        box(g, dx, dy + 31, Math.sin(t * 0.2) * 0.08, 4, 0.8);
      } else if (t < VOLC.sink) {
        const p = (t - VOLC.drop) / (VOLC.sink - VOLC.drop);
        box(g, cx, lerp(dy + 31, cy + 10, easeIn(p)), p * 3, 4, 0.8 - p * 0.3);
      }
      if (t >= VOLC.cut + 10 && t < VOLC.drop) speech(g, 'Special delivery!', dx, Math.max(10, dy - 50), '#ffe680');
      // Plop... then the eruption
      if (t >= VOLC.erupt) {
        const k = t - VOLC.erupt;
        if (e.at(VOLC.erupt)) flashScreen(e, 4, '#ffb060');
        if (k % 4 === 0) vfx.shake(6, 'v');
        for (let i = 0; i < 26; i++) {
          const life = (k * 1.2 + i * 3) % 34;
          const ang = -Math.PI / 2 + (hash(i) - 0.5) * 1.6;
          const sp = 3 + hash(i + 40) * 3;
          const px = cx + Math.cos(ang) * sp * life;
          const py = cy + Math.sin(ang) * sp * life + 0.12 * life * life;
          disc(g, px, py, 3 - life / 14, i % 3 ? '#ff6a1a' : '#ffd060');
          if (i % 5 === 0) rect(g, px + 6, py, 4, 3, BOX);
        }
        oval(g, cx, cy - 10, 26 + Math.sin(k) * 3, 14, '#ffb040');
      }
      if (t >= VOLC.erupt + 4) speech(g, "I just don't know what went wrong!", VW * 0.32, VH * 0.2, '#ffe680');
    }
    // 3. Back in the arena: something is falling out of the sky...
    if (t >= VOLC.back && t < VOLC.fallEnd + 4) {
      if (t % 3 === 0) smoke(e, v, -lerp(220, 0, easeIn(clamp01((t - VOLC.back - 4) / (VOLC.fallEnd - VOLC.back - 4)))) - 10, 2);
    }
    if (e.at(VOLC.fallEnd)) {
      vfx.spawn('slam', v, 0, 0);
      vfx.shake(9, 'v');
      smoke(e, v, -6, 12);
    }
    if (t >= VOLC.fallEnd && t < VOLC.hold) drawText(g, 'DELIVERED!', e.sx(a), e.sy(-62), { color: '#ffe680', align: 'center', scale: 2 });
    void dir;
  },
};

// ===================================================== Derpy: Muffin Time

/*
 * Awakened super (Locked In). Derpy spots a muffin on the opponent's head.
 * She locks on, her head goes HUGE, and she eats the muffin. And them.
 * Chew, gulp, burp, spit them back out.
 */
const MUFFIN = { pop: 4, stare: 14, lunge: 34, open: 44, suck: 50, chomp: 62, chewEnd: 116, gulp: 118, small: 132, burp: 134, spit: 150, hold: 170 } as const;

function muffin(g: CanvasRenderingContext2D, x: number, y: number, s = 1): void {
  g.fillStyle = '#d07a40';
  g.beginPath();
  g.moveTo(x - 5 * s, y - 6 * s);
  g.lineTo(x + 5 * s, y - 6 * s);
  g.lineTo(x + 4 * s, y);
  g.lineTo(x - 4 * s, y);
  g.fill();
  for (let i = -1; i <= 1; i++) rect(g, x + i * 3 * s, y - 6 * s, 1, 6 * s, '#a85a28');
  oval(g, x, y - 7 * s, 6.5 * s, 4 * s, '#9a5a2a');
  disc(g, x - 2 * s, y - 8 * s, 1.2 * s, '#4a3aa0');
  disc(g, x + 2.5 * s, y - 7 * s, 1.2 * s, '#4a3aa0');
  disc(g, x + 0.5 * s, y - 10 * s, 1.2 * s, '#4a3aa0');
}

/** Big Derpy's head size for frame t. */
function headScale(t: number): number {
  if (t < MUFFIN.lunge) return 1;
  if (t < MUFFIN.open) return lerp(1, 2.6, easeOut((t - MUFFIN.lunge) / (MUFFIN.open - MUFFIN.lunge)));
  if (t < MUFFIN.gulp) return 2.6;
  if (t < MUFFIN.small) return lerp(2.6, 1, easeIn((t - MUFFIN.gulp) / (MUFFIN.small - MUFFIN.gulp)));
  return 1;
}

/** Where the big Derpy stands while eating. */
function eaterX(e: CineEnv): number {
  const { v, dir } = spot(e);
  return v - dir * 34;
}

const derpyMuffin: Cinematic = {
  letterbox: true,
  self(e) {
    const t = e.t;
    return t >= MUFFIN.lunge && t < MUFFIN.small ? { hide: true } : null;
  },
  victim(e) {
    const t = e.t;
    if (t < MUFFIN.suck || t >= MUFFIN.hold) return null;
    const { v, dir } = spot(e);
    if (t < MUFFIN.chomp) {
      // Sucked up towards the mouth, shrinking
      const p = easeIn((t - MUFFIN.suck) / (MUFFIN.chomp - MUFFIN.suck));
      const mx = eaterX(e) + dir * 16 * 2.6;
      return { dx: (mx - v) * p, dy: -p * 50, squash: [1 - p * 0.6, 1 - p * 0.6], rot: p * dir * 1.2 };
    }
    if (t < MUFFIN.spit) return { hide: true };
    // Spat out, slimy and crumb-covered
    const k = clamp01((t - MUFFIN.spit) / 14);
    return { dy: -Math.sin(k * Math.PI) * 30, rot: (1 - k) * -dir * 2, tint: '#9ad060', tintAlpha: 0.5 };
  },
  back(e) {
    const t = e.t;
    if (t < MUFFIN.lunge || t >= MUFFIN.small) return;
    const { a, dir } = spot(e);
    const s = headScale(t);
    const x = lerp(a, eaterX(e), easeOut(clamp01((t - MUFFIN.lunge) / 10)));
    const chew = t >= MUFFIN.chomp && t < MUFFIN.chewEnd ? Math.abs(Math.sin(t * 0.5)) : 0;
    charAt(e, 'stand', e.sx(x), e.sy(0), dir, palOf(e), s, 0, 1);
    const { g } = e;
    const hx = e.sx(x + dir * 16 * s);
    const hy = e.sy(-28 * s);
    // The mouth: opens wide, CHOMP, then chews with bulging cheeks
    const open = t < MUFFIN.open ? 0 : t < MUFFIN.chomp ? clamp01((t - MUFFIN.open) / 6) : t < MUFFIN.chewEnd ? chew * 0.25 : 0;
    if (open > 0.02) {
      oval(g, hx, hy, 5 * s, (1 + open * 6) * s, '#3a0a14');
      oval(g, hx, hy + open * 3 * s, 3.5 * s, open * 3 * s, '#c84a6a');
      for (let i = -1; i <= 1; i++) {
        rect(g, hx + i * 3 * s - s, hy - (1 + open * 6) * s, 2 * s, 2 * s, '#ffffff');
        rect(g, hx + i * 3 * s - s, hy + (open * 6 - 1) * s, 2 * s, 2 * s, '#ffffff');
      }
    }
    if (t >= MUFFIN.chomp && t < MUFFIN.gulp) {
      const bulge = 1 + chew * 0.25;
      oval(g, hx - dir * 6 * s, hy + 2 * s, 6 * s * bulge, 5 * s * bulge, '#c4c8d4');
      oval(g, hx - dir * 6 * s, hy + 1 * s, 4 * s * bulge, 3 * s * bulge, '#d8dce8');
    }
    // The gulp: a lump sliding down her neck
    if (t >= MUFFIN.gulp && t < MUFFIN.small) {
      const p = (t - MUFFIN.gulp) / (MUFFIN.small - MUFFIN.gulp);
      disc(g, e.sx(x + dir * lerp(12, 4, p) * s), e.sy(lerp(-26, -16, p) * s), 4 * s, '#b0b4c4');
    }
  },
  front(e) {
    const t = e.t;
    const { a, v, dir } = spot(e);
    const { g, vfx } = e;
    // 1. A muffin. On their head.
    if (t >= MUFFIN.pop && t < MUFFIN.chomp) {
      const bob = t < MUFFIN.pop + 6 ? -easeOut((t - MUFFIN.pop) / 6) * 6 + 6 : 0;
      let mx = v;
      let my = -46 - bob;
      if (t >= MUFFIN.suck) {
        const p = easeIn((t - MUFFIN.suck) / (MUFFIN.chomp - MUFFIN.suck));
        mx = lerp(v, eaterX(e) + dir * 16 * 2.6, p);
        my = lerp(-46, -73, p);
      }
      muffin(g, e.sx(mx), e.sy(my));
      if (e.at(MUFFIN.pop)) vfx.spawn('sparkle', v, -50, 0);
      if (t < MUFFIN.stare + 6 && t % 6 < 3) disc(g, e.sx(v + 7), e.sy(-58), 1, '#ffffff');
    }
    // 2. Derpy locks on
    if (t >= MUFFIN.stare && t < MUFFIN.lunge) {
      drawText(g, '!', e.sx(a), e.sy(-58) - (t < MUFFIN.stare + 4 ? (MUFFIN.stare + 4 - t) : 0), { color: '#ffe066', align: 'center', scale: 2 });
      speech(g, 'muffin...?', e.sx(a), e.sy(-72), '#ffe680');
      // Target lock lines from her eye to the muffin
      g.strokeStyle = 'rgba(255,224,102,0.7)';
      g.lineWidth = 1;
      g.setLineDash([2, 2]);
      g.beginPath();
      g.moveTo(e.sx(a + dir * 14), e.sy(-34));
      g.lineTo(e.sx(v), e.sy(-50));
      g.stroke();
      g.setLineDash([]);
    }
    if (e.at(MUFFIN.lunge)) {
      vfx.spawn('superflash', a, -30, 0);
      vfx.shake(4, 'h');
    }
    if (t >= MUFFIN.open && t < MUFFIN.chomp) drawText(g, 'AAAAH-', e.sx(eaterX(e)), e.sy(-120), { color: '#ffffff', align: 'center', scale: 2 });
    // 3. CHOMP
    if (e.at(MUFFIN.chomp)) {
      vfx.shake(8, 'v');
      flashScreen(e, 3);
    }
    if (t >= MUFFIN.chomp && t < MUFFIN.chomp + 14) drawText(g, 'CHOMP!', e.sx(v), e.sy(-100), { color: '#ffe066', align: 'center', scale: 2 });
    if (t >= MUFFIN.chomp + 14 && t < MUFFIN.chewEnd) {
      drawText(g, 'NOM NOM NOM', e.sx(eaterX(e)), e.sy(-120) + Math.sin(t * 0.5) * 2, { color: '#ffffff', align: 'center' });
      if (t % 6 === 0) {
        const hx = eaterX(e) + dir * 16 * 2.6;
        for (let i = 0; i < 3; i++) vfx.puff(hx, -70, dir * (0.5 + Math.random()), -1 - Math.random(), ['#9a5a2a', '#d07a40', '#4a3aa0'][i]!, 24, 1, 0.15);
        if (gore(e) && t % 18 === 0) bleed(e, hx, -66, 3, 1.5, 1);
        vfx.shake(2, 'v');
      }
    }
    if (t >= MUFFIN.gulp && t < MUFFIN.small) drawText(g, '*GULP*', e.sx(eaterX(e)), e.sy(-110), { color: '#ffffff', align: 'center', scale: 2 });
    // 4. Burp
    if (e.at(MUFFIN.burp)) {
      vfx.shake(6, 'h');
      for (let i = 0; i < 10; i++) vfx.puff(a + dir * 16, -30, dir * (1 + Math.random() * 1.5), (Math.random() - 0.5) * 0.8, ['#b0d070', '#d0e890', '#90b050'][i % 3]!, 30, 2, -0.01);
    }
    if (t >= MUFFIN.burp && t < MUFFIN.spit) drawText(g, '*BUURP*', e.sx(a + dir * 20), e.sy(-58), { color: '#b0e070', align: 'center', scale: 2 });
    // 5. Ptooey
    if (e.at(MUFFIN.spit)) {
      vfx.spawn('poof', v, -20, 0);
      for (let i = 0; i < 8; i++) vfx.puff(v, -20, (Math.random() - 0.5) * 3, -1 - Math.random() * 2, '#9ad060', 24, 2, 0.15);
    }
    if (t >= MUFFIN.spit - 4) speech(g, 'Mmm, muffins!', e.sx(a), e.sy(-62), '#ffe680');
  },
};

export const FRIEND_CINEMATICS: Record<string, Cinematic> = { spikeScroll, spikeDragon, derpyVolcano, derpyMuffin };

/** Hold lengths (frames) the move data must match; checked by the tests. */
export const FRIEND_HOLDS: Record<string, number> = {
  spikeScroll: SCROLL.hold,
  spikeDragon: RAMPAGE.hold,
  derpyVolcano: VOLC.hold,
  derpyMuffin: MUFFIN.hold,
};
