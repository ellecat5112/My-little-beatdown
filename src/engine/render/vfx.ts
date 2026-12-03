/**
 * Pixel-art VFX manager (presentation only). Spawns particles and screen
 * effects from simulation events, scaled by the user's device settings:
 * particle density, hit-flash and screen-shake intensity, afterimages.
 * Uses its own non-deterministic RNG on purpose: none of this feeds back
 * into the simulation.
 */
import type { SimEvent } from '../sim/types';
import { drawText } from './font';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
  gravity: number;
  kind: 'dot' | 'ring' | 'line' | 'text' | 'burst' | 'disc' | 'streak';
  text?: string;
  radius?: number;
}

export interface VfxSettings {
  density: number; // permille
  flash: number; // permille
  shake: number; // permille
  afterimages: boolean;
  /** Blood and gore in super cutscenes. */
  gore: boolean;
}

const SPARK_COLORS: Record<string, string[]> = {
  light: ['#ffffff', '#fff3a0'],
  medium: ['#ffffff', '#ffd040', '#ff9a30'],
  heavy: ['#ffffff', '#ffb030', '#ff5a20', '#ff2a10'],
  special: ['#ffffff', '#9af0ff', '#4cc9ff', '#ff70ff'],
  super: ['#ffffff', '#ffe066', '#ff5aa0', '#7a3cff'],
  counter: ['#ffffff', '#ff3040', '#ffe066'],
  block: ['#bfe8ff', '#6ab0ff', '#ffffff'],
};

const TEXTS: Record<string, [string, string]> = {
  counter: ['COUNTER!', '#ff5050'],
  punish: ['PUNISH!', '#ff9a30'],
  throw: ['THROW', '#ffe066'],
  tech: ['TECH!', '#9af0ff'],
  parry: ['PARRY!', '#7ee0ff'],
  cancel: ['', '#fff'],
  nometer: ['NEED MAGIC!', '#ff8ad8'],
};

export class VfxManager {
  private particles: Particle[] = [];
  shakeX = 0;
  shakeY = 0;
  private shakeTime = 0;
  private shakeMag = 0;
  private shakeDir: 'h' | 'v' = 'h';
  /** Per-entity white-flash frames remaining. */
  readonly flash = new Map<number, number>();
  screenFlash = 0;
  screenFlashColor = '#ffffff';
  superDarken = 0;
  settings: VfxSettings = { density: 1000, flash: 1000, shake: 1000, afterimages: true, gore: true };
  /** Optional extra frames of slowdown on KO (presentation-only feel). */
  koZoom = 0;

  private count(n: number): number {
    if (this.settings.density <= 0) return 0;
    return Math.max(1, Math.round((n * this.settings.density) / 1000));
  }

  private rand(a: number, b: number): number {
    return a + Math.random() * (b - a);
  }

  /** Handle simulation events (already de-duplicated by EventFilter). */
  handle(e: SimEvent): void {
    switch (e.kind) {
      case 'vfx':
        this.spawn(e.id, e.x, e.y, e.param);
        break;
      case 'shake':
        this.shake(e.param, e.id === 'v' ? 'v' : 'h');
        break;
      case 'flash':
        if (this.settings.flash > 0) this.flash.set(e.entity, Math.max(1, Math.round((e.param * this.settings.flash) / 1000)));
        break;
      case 'text': {
        const t = TEXTS[e.id];
        if (t && t[0]) this.particles.push({ x: e.x, y: e.y - 40, vx: 0, vy: -0.3, life: 50, max: 50, color: t[1], size: 1, gravity: 0, kind: 'text', text: t[0] });
        break;
      }
      case 'awaken':
        if (e.id === 'start') {
          this.ring(e.x, e.y, '#ffe066', 60);
          this.ring(e.x, e.y, '#ffffff', 40);
          this.superDarken = e.param;
          this.screenFlashColor = '#ffffff';
          this.screenFlash = Math.round((8 * this.settings.flash) / 1000);
        }
        break;
      case 'ko':
        this.screenFlashColor = '#ffffff';
        this.screenFlash = Math.round((14 * this.settings.flash) / 1000);
        this.shake(8, 'h');
        this.koZoom = 60;
        break;
      case 'transition':
        if (e.id !== 'arrive') {
          this.screenFlashColor = '#ffffff';
          this.screenFlash = Math.round((10 * this.settings.flash) / 1000);
          for (let i = 0; i < this.count(40); i++) this.dot(e.x, e.y - 16, this.rand(-4, 4), this.rand(-5, 1), '#c8a070', 50, 2, 0.15);
        }
        break;
    }
  }

  shake(mag: number, dir: 'h' | 'v'): void {
    const m = (mag * this.settings.shake) / 1000;
    if (m <= 0) return;
    this.shakeMag = Math.max(this.shakeMag, m);
    this.shakeTime = Math.max(this.shakeTime, 10 + mag);
    this.shakeDir = dir;
  }

  private dot(x: number, y: number, vx: number, vy: number, color: string, life: number, size = 1, gravity = 0.08): void {
    this.particles.push({ x, y, vx, vy, life, max: life, color, size, gravity, kind: 'dot' });
  }

  private ring(x: number, y: number, color: string, life: number): void {
    if (this.settings.density <= 0) return;
    this.particles.push({ x, y, vx: 0, vy: 0, life, max: life, color, size: 1, gravity: 0, kind: 'ring', radius: 2 });
  }

  spawn(id: string, x: number, y: number, param: number): void {
    if (id.startsWith('spark_') || id === 'counter' || id === 'block') {
      const type = id === 'counter' ? 'counter' : id === 'block' ? 'block' : id.slice(6);
      const cols = SPARK_COLORS[type] ?? SPARK_COLORS['light']!;
      const power = type === 'light' ? 0 : type === 'medium' || type === 'block' ? 1 : type === 'heavy' || type === 'counter' ? 2 : 3;
      const n = [8, 14, 22, 30][power]!;
      const dir = param >= 0 ? 1 : -1;
      // Spray of sparks, mostly in the direction of the blow.
      for (let i = 0; i < this.count(n); i++) {
        const a = this.rand(-1.3, 1.3);
        const s = this.rand(1.2, 2.5 + power * 1.3);
        this.dot(x, y, Math.cos(a) * s * dir, Math.sin(a) * s, cols[i % cols.length]!, 10 + Math.floor(Math.random() * (10 + power * 4)), i % 3 === 0 ? 2 : 1, 0.06);
      }
      // Impact star: a jagged white burst that pops and shrinks.
      this.particles.push({ x, y, vx: 0, vy: 0, life: 5 + power * 2, max: 5 + power * 2, color: cols[1] ?? '#ffffff', size: 6 + power * 5, gravity: 0, kind: 'burst', radius: Math.random() * Math.PI });
      this.particles.push({ x, y, vx: 0, vy: 0, life: 3 + power, max: 3 + power, color: '#ffffff', size: 4 + power * 3, gravity: 0, kind: 'disc' });
      // Starburst lines
      for (let i = 0; i < this.count(2 + power * 2); i++) {
        const a = Math.random() * Math.PI * 2;
        this.particles.push({ x, y, vx: Math.cos(a), vy: Math.sin(a), life: 6 + power, max: 6 + power, color: '#ffffff', size: 6 + power * 5, gravity: 0, kind: 'line' });
      }
      if (type === 'block') return;
      if (power >= 1) this.ring(x, y, cols[1]!, 10 + power * 4);
      if (power >= 2) {
        // Heavy blows: a second shockwave, flying debris and radial speed lines.
        this.ring(x, y, '#ffffff', 8 + power * 3);
        for (let i = 0; i < this.count(4 + power * 2); i++) this.dot(x, y, this.rand(0.5, 3.5) * dir, this.rand(-4, -1), i % 2 ? '#ffffff' : cols[2] ?? '#ffd040', 30, 2, 0.22);
        for (let i = 0; i < this.count(8 + power * 4); i++) {
          const a = (i / (8 + power * 4)) * Math.PI * 2 + Math.random() * 0.3;
          this.particles.push({ x, y, vx: Math.cos(a), vy: Math.sin(a), life: 8, max: 8, color: i % 2 ? '#ffffff' : cols[1]!, size: 18 + power * 8, gravity: 0, kind: 'streak', radius: 8 + power * 2 });
        }
        if (this.settings.flash > 0) {
          // A one or two frame impact flash sells the weight of the hit.
          this.screenFlashColor = type === 'super' ? '#fff0ff' : '#ffffff';
          this.screenFlash = Math.max(this.screenFlash, Math.round(((power - 1) * 3 * this.settings.flash) / 1000));
        }
      }
      return;
    }
    switch (id) {
      case 'dust':
        for (let i = 0; i < this.count(6); i++) this.dot(x + this.rand(-4, 4), y - 1, this.rand(-0.8, 0.8) - param * 0.5, this.rand(-0.6, -0.1), '#c8b8a0', 16, 2, 0);
        break;
      case 'walljump':
      case 'recover':
        for (let i = 0; i < this.count(6); i++) this.dot(x, y - 12, this.rand(-1.5, 1.5), this.rand(-1.5, 1.5), '#e0f0ff', 14, 1, 0);
        break;
      case 'shockwave':
        this.ring(x, y, '#ffffff', 30);
        for (let i = 0; i < this.count(30); i++) {
          const a = (i / 30) * Math.PI * 2;
          this.dot(x, y, Math.cos(a) * 3, Math.sin(a) * 3, i % 2 ? '#ffe066' : '#ffffff', 26, 2, 0);
        }
        break;
      case 'superflash':
        this.superDarken = param;
        this.ring(x, y, '#ffffff', 20);
        break;
      case 'flame_burst':
        for (let i = 0; i < this.count(14); i++) this.dot(x + this.rand(-6, 6), y - this.rand(0, 20), this.rand(-0.6, 0.6), this.rand(-2.5, -0.5), i % 2 ? '#ffb020' : '#ff5a20', 20, 2, -0.02);
        break;
      case 'wind_burst':
        for (let i = 0; i < this.count(14); i++) this.dot(x + this.rand(-10, 10), y - this.rand(0, 24), this.rand(-2, 2), this.rand(-2, 0), '#c8f8ff', 18, 1, 0);
        break;
      case 'quake':
        for (let i = 0; i < this.count(20); i++) this.dot(x + this.rand(-30, 30), y, this.rand(-0.5, 0.5), this.rand(-3, -1), '#b08a5a', 24, 2, 0.15);
        this.shake(4, 'v');
        break;
      case 'bounce':
      case 'wallsplat':
        for (let i = 0; i < this.count(10); i++) this.dot(x, y, this.rand(-2, 2), this.rand(-3, 0), '#d0c0a0', 18, 2, 0.12);
        break;
      case 'telegraph':
        for (let i = 0; i < this.count(8); i++) this.dot(x + this.rand(-8, 8), y - 2, 0, this.rand(-0.8, -0.2), '#ffe080', 30, 1, 0);
        break;
      case 'hazard':
        for (let i = 0; i < this.count(24); i++) this.dot(x + this.rand(-10, 10), y + this.rand(0, 50), this.rand(-0.6, 0.6), this.rand(-3, -1), i % 2 ? '#ffffff' : '#d0e8ff', 24, 2, -0.02);
        break;
      case 'debris':
      case 'chip':
        for (let i = 0; i < this.count(id === 'chip' ? 4 : 14); i++) this.dot(x, y, this.rand(-2.5, 2.5), this.rand(-3, -0.5), i % 2 ? '#a0703c' : '#6a4a2a', 26, 2, 0.15);
        break;
      case 'parry':
      case 'armor':
        this.ring(x, y, id === 'parry' ? '#7ee0ff' : '#c080ff', 14);
        break;
      case 'clash':
      case 'fizzle':
        for (let i = 0; i < this.count(8); i++) this.dot(x, y, this.rand(-2, 2), this.rand(-2, 2), '#ffffff', 10, 1, 0);
        break;
      case 'respawn':
        this.ring(x, y - 8, '#ffffff', 12);
        break;
      // ---- pony effects
      case 'sparkle':
        for (let i = 0; i < this.count(12); i++) {
          const a = this.rand(0, Math.PI * 2);
          const s = this.rand(0.4, 1.6);
          this.dot(x + this.rand(-6, 6), y - this.rand(4, 28), Math.cos(a) * s, Math.sin(a) * s, ['#ffffff', '#ffe8ff', '#e0a0ff', '#fff6a0'][i % 4]!, 18, i % 4 === 0 ? 2 : 1, 0);
        }
        this.ring(x, y - 16, '#f0c0ff', 10);
        break;
      case 'rainbow': {
        const bands = ['#ff4a4a', '#ff9a2a', '#ffe14a', '#5ad05a', '#3aa0ff', '#8a5aff'];
        for (let i = 0; i < this.count(24); i++) {
          const a = (i / 24) * Math.PI * 2;
          this.dot(x, y - 16, Math.cos(a) * 2.5, Math.sin(a) * 2.5, bands[i % bands.length]!, 22, 2, 0);
        }
        this.ring(x, y - 16, '#ffffff', 18);
        break;
      }
      case 'slam':
        // Something huge hit the ground: dust walls both ways, rocks and a big ring.
        for (let i = 0; i < this.count(40); i++) {
          const side = i % 2 ? 1 : -1;
          this.dot(x + side * this.rand(0, 30), y - this.rand(0, 6), side * this.rand(1, 5), this.rand(-2.5, -0.2), i % 3 ? '#c8b8a0' : '#a08a6a', 34, 3, 0.04);
        }
        for (let i = 0; i < this.count(16); i++) this.dot(x + this.rand(-20, 20), y - 4, this.rand(-3, 3), this.rand(-6, -2), i % 2 ? '#7a6a5a' : '#5a4a3a', 40, 2, 0.25);
        this.ring(x, y - 4, '#ffffff', 26);
        this.ring(x, y - 4, '#e0d0b0', 34);
        this.shake(10, 'v');
        break;
      case 'magicburst': {
        const cols = ['#ffffff', '#ffd0ff', '#e070ff', '#a040ff'];
        for (let i = 0; i < this.count(36); i++) {
          const a = (i / 36) * Math.PI * 2;
          const s = this.rand(1.5, 4.5);
          this.dot(x, y, Math.cos(a) * s, Math.sin(a) * s, cols[i % cols.length]!, 24, i % 3 === 0 ? 2 : 1, 0);
        }
        this.ring(x, y, '#ffffff', 24);
        this.ring(x, y, '#e070ff', 32);
        this.particles.push({ x, y, vx: 0, vy: 0, life: 8, max: 8, color: '#ffffff', size: 16, gravity: 0, kind: 'disc' });
        break;
      }
      case 'magicflare':
        // Frame effect: a burst of magic in front of the caster (param = facing).
        this.spawn('magicburst', x + (param >= 0 ? 1 : -1) * 34, y - 28, 0);
        this.shake(3, 'h');
        break;
      case 'poof':
        for (let i = 0; i < this.count(28); i++) {
          const a = this.rand(0, Math.PI * 2);
          this.dot(x + Math.cos(a) * this.rand(0, 20), y - this.rand(0, 50), Math.cos(a) * this.rand(0.3, 1.5), this.rand(-1.4, 0.2), i % 2 ? '#ffffff' : '#e8e0f0', 30, 3, -0.01);
        }
        this.ring(x, y - 24, '#ffffff', 20);
        break;
      case 'confetti':
        for (let i = 0; i < this.count(20); i++) {
          this.dot(x + this.rand(-8, 8), y - this.rand(10, 30), this.rand(-1.8, 1.8), this.rand(-2.5, -0.5), ['#ff5fa8', '#ffe066', '#5ab4ff', '#7ae05a', '#c08aff'][i % 5]!, 34, 2, 0.06);
        }
        break;
      default:
        break;
    }
  }

  /** A single particle for scripted effects (cinematics). */
  puff(x: number, y: number, vx: number, vy: number, color: string, life: number, size = 1, gravity = 0): void {
    if (this.settings.density <= 0 || Math.random() * 1000 > this.settings.density) return;
    this.dot(x, y, vx, vy, color, life, size, gravity);
  }

  /** Continuous emitters driven by the renderer (trails, auras). */
  trail(x: number, y: number, color: string): void {
    if (this.settings.density <= 0 || Math.random() * 1000 > this.settings.density) return;
    this.dot(x + this.rand(-2, 2), y + this.rand(-2, 2), this.rand(-0.3, 0.3), this.rand(-0.3, 0.3), color, 12, 1, 0);
  }

  aura(x: number, y: number, color: string): void {
    if (this.settings.density <= 0 || Math.random() * 1000 > this.settings.density * 0.6) return;
    this.dot(x + this.rand(-8, 8), y - this.rand(0, 26), this.rand(-0.2, 0.2), this.rand(-1.2, -0.4), color, 20, 1, 0);
  }

  /** Advance one presentation frame. */
  update(): void {
    for (const p of this.particles) {
      if (p.kind === 'streak' || p.kind === 'burst' || p.kind === 'disc') {
        p.life--;
        continue;
      }
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.life--;
      if (p.kind === 'ring') p.radius = (p.radius ?? 2) + 2;
    }
    if (this.particles.length > 0) this.particles = this.particles.filter((p) => p.life > 0);
    if (this.particles.length > 1500) this.particles.splice(0, this.particles.length - 1500);
    if (this.shakeTime > 0) {
      this.shakeTime--;
      const m = this.shakeMag * (this.shakeTime / 20);
      const v = Math.round((this.shakeTime % 2 ? 1 : -1) * Math.min(6, m));
      this.shakeX = this.shakeDir === 'h' ? v : 0;
      this.shakeY = this.shakeDir === 'v' ? v : Math.round(v / 3);
      if (this.shakeTime === 0) this.shakeMag = 0;
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }
    for (const [k, v] of this.flash) {
      if (v <= 1) this.flash.delete(k);
      else this.flash.set(k, v - 1);
    }
    if (this.screenFlash > 0) this.screenFlash--;
    if (this.superDarken > 0) this.superDarken--;
    if (this.koZoom > 0) this.koZoom--;
  }

  /** Draw world-space particles (camera offset applied by caller). */
  draw(g: CanvasRenderingContext2D, camX: number, camY: number): void {
    for (const p of this.particles) {
      const x = Math.round(p.x - camX);
      const y = Math.round(p.y - camY);
      const a = Math.min(1, p.life / (p.max * 0.5));
      g.globalAlpha = a;
      if (p.kind === 'dot') {
        g.fillStyle = p.color;
        g.fillRect(x, y, p.size, p.size);
      } else if (p.kind === 'line') {
        g.fillStyle = p.color;
        const len = Math.round(p.size * (p.life / p.max));
        for (let i = 2; i < len; i++) g.fillRect(Math.round(x + p.vx * i), Math.round(y + p.vy * i), 1, 1);
      } else if (p.kind === 'ring') {
        g.strokeStyle = p.color;
        g.lineWidth = 1;
        g.beginPath();
        g.arc(x + 0.5, y + 0.5, p.radius ?? 2, 0, Math.PI * 2);
        g.stroke();
      } else if (p.kind === 'burst') {
        // Jagged 8-point star, shrinking as it fades.
        const r = p.size * (0.5 + 0.5 * (p.life / p.max));
        g.fillStyle = p.color;
        g.beginPath();
        for (let i = 0; i < 16; i++) {
          const ang = (p.radius ?? 0) + (i / 16) * Math.PI * 2;
          const rr = i % 2 ? r * 0.38 : r;
          const px = x + Math.cos(ang) * rr;
          const py = y + Math.sin(ang) * rr;
          if (i === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.closePath();
        g.fill();
      } else if (p.kind === 'disc') {
        g.fillStyle = p.color;
        g.beginPath();
        g.arc(x + 0.5, y + 0.5, Math.max(1, p.size * (p.life / p.max)), 0, Math.PI * 2);
        g.fill();
      } else if (p.kind === 'streak') {
        // Radial speed line moving outwards from the impact.
        g.fillStyle = p.color;
        const t = 1 - p.life / p.max;
        const r0 = (p.radius ?? 6) + t * p.size;
        const len = Math.round(p.size * 0.6 * (1 - t) + 3);
        for (let i = 0; i < len; i++) g.fillRect(Math.round(x + p.vx * (r0 + i)), Math.round(y + p.vy * (r0 + i)), 1, 1);
      } else if (p.kind === 'text' && p.text) {
        drawText(g, p.text, x, y, { color: p.color, align: 'center' });
      }
    }
    g.globalAlpha = 1;
  }

  clear(): void {
    this.particles = [];
    this.flash.clear();
    this.screenFlash = 0;
    this.superDarken = 0;
  }

  get particleCount(): number {
    return this.particles.length;
  }
}
