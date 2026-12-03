/**
 * Equestria set pieces for stage backgrounds. Each one is drawn once into a
 * cached strip by the StageRenderer, so they can afford a little detail.
 *
 * Colour slots per kind (missing slots fall back to the last given colour):
 *   hills        body, highlight, flower dots
 *   houses       wall, roof, window, door/trim, roof shade
 *   trees        trunk, leaves, leaf highlight, fruit
 *   castle       stone, stone shade, roof, gold trim, window
 *   cloudfloor   cloud, shade, outline
 *   rainbowfalls mist/foam (bands are always the rainbow)
 *   fence        wood, shade
 *   sea          deep, mid, wave highlight
 *   lighthouse   wall, stripe, lamp, rock
 *   grass        dirt, grass, grass shade, flowers...
 *   planks       wood, gap, highlight
 *   sun          disc, glow, ray
 *   balloons     envelope colours... (the basket is always brown)
 */
import type { Prng } from '../core/prng';
import type { LayerJson } from '../data/schema';
import { VH } from './screen';

type Ctx = CanvasRenderingContext2D;

function disc(g: Ctx, cx: number, cy: number, r: number): void {
  for (let y = -r; y <= r; y++) {
    const w = Math.round(Math.sqrt(r * r - y * y + r * 0.6));
    g.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1);
  }
}

function tri(g: Ctx, cx: number, base: number, halfW: number, h: number): void {
  for (let y = 0; y < h; y++) {
    const w = Math.round((halfW * (y + 1)) / h);
    g.fillRect(cx - w, base - h + y, w * 2 + 1, 1);
  }
}

const RAINBOW = ['#ff4a4a', '#ff9a2a', '#ffe14a', '#5ad05a', '#3aa0ff', '#8a5aff'];

/** Draws a pony layer into `g` (a strip `width` px wide). Returns false for unknown kinds. */
export function drawPonyLayer(g: Ctx, def: LayerJson, width: number, r: Prng): boolean {
  const col = (i: number) => def.colors[Math.min(i, def.colors.length - 1)] ?? '#000';
  const y0 = def.y ?? 150;
  const h = def.height ?? 40;
  switch (def.kind) {
    case 'hills': {
      const a1 = 0.6 + r.int(40) / 100;
      const a2 = 1.3 + r.int(60) / 100;
      const p1 = r.int(628) / 100;
      for (let x = 0; x < width; x++) {
        const top = Math.round(y0 + h * 0.5 - h * 0.5 * (0.6 * Math.sin((x / 120) * a1 + p1) + 0.4 * Math.sin((x / 70) * a2)));
        g.fillStyle = col(0);
        g.fillRect(x, top, 1, VH - top);
        g.fillStyle = col(1);
        g.fillRect(x, top, 1, 2);
        if (def.colors.length > 2 && r.int(23) === 0) {
          g.fillStyle = col(2 + r.int(def.colors.length - 2));
          g.fillRect(x, top + 4 + r.int(Math.max(1, VH - top - 6)), 1, 1);
        }
      }
      return true;
    }
    case 'houses': {
      let x = 6 + r.int(30);
      while (x < width - 40) {
        const w = 30 + r.int(18);
        const bh = 20 + r.int(10);
        const base = y0 + h;
        // walls with timber trim
        g.fillStyle = col(0);
        g.fillRect(x, base - bh, w, bh);
        g.fillStyle = col(3);
        g.fillRect(x, base - bh, 1, bh);
        g.fillRect(x + w - 1, base - bh, 1, bh);
        g.fillRect(x, base - bh, w, 1);
        // thatched roof (rounded hay cap)
        const rh = 12 + r.int(8);
        g.fillStyle = col(1);
        for (let yy = 0; yy < rh; yy++) {
          const t = yy / rh;
          const ww = Math.round((w / 2 + 4) * Math.sqrt(t));
          g.fillRect(x + w / 2 - ww, base - bh - rh + yy, ww * 2, 1);
        }
        g.fillStyle = col(4);
        for (let yy = 3; yy < rh; yy += 4) g.fillRect(x + 2, base - bh - rh + yy, w - 4, 1);
        // windows and door
        g.fillStyle = col(2);
        g.fillRect(x + 4, base - bh + 6, 6, 6);
        if (w > 36) g.fillRect(x + w - 10, base - bh + 6, 6, 6);
        g.fillStyle = col(3);
        g.fillRect(x + 6, base - bh + 6, 1, 6);
        g.fillRect(x + w / 2 - 3, base - 11, 7, 11);
        // little chimney or flower box
        if (r.int(2)) g.fillRect(x + w - 12, base - bh - rh + 2, 4, 8);
        else {
          for (let k = 0; k < 6; k++) {
            g.fillStyle = ['#ff6ab0', '#ffe066', '#c08aff'][k % 3]!;
            g.fillRect(x + 4 + k, base - bh + 12, 1, 1);
          }
        }
        x += w + 16 + r.int(40);
      }
      return true;
    }
    case 'trees': {
      for (let x = 10 + r.int(30); x < width - 10; x += 46 + r.int(46)) {
        const base = y0 + h;
        const th = 14 + r.int(10);
        g.fillStyle = col(0);
        g.fillRect(x - 2, base - th, 5, th);
        g.fillRect(x - 4, base - 2, 9, 2);
        const cy = base - th - 10;
        g.fillStyle = col(1);
        disc(g, x - 8, cy + 3, 9);
        disc(g, x + 8, cy + 3, 9);
        disc(g, x, cy - 4, 11);
        g.fillStyle = col(2);
        disc(g, x - 3, cy - 8, 4);
        g.fillStyle = col(3);
        for (let k = 0; k < 7; k++) {
          const ax = x - 12 + r.int(24);
          const ay = cy - 8 + r.int(16);
          g.fillRect(ax, ay, 2, 2);
        }
      }
      return true;
    }
    case 'castle': {
      const base = y0 + h;
      const cx = width * (0.3 + r.int(40) / 100);
      // cliff
      g.fillStyle = col(1);
      for (let x = 0; x < width; x++) {
        const d = Math.abs(x - cx) / (width * 0.35);
        const top = Math.round(base - 20 * Math.max(0, 1 - d * d) + Math.sin(x / 9) * 2);
        g.fillRect(x, top, 1, VH - top);
      }
      // towers
      const towers = 7;
      for (let i = 0; i < towers; i++) {
        const tx = Math.round(cx + (i - (towers - 1) / 2) * 16 + r.int(6));
        const tw = 8 + r.int(6);
        const th = 30 + r.int(h) + (i === 3 ? 30 : 0);
        const top = base - 16 - th;
        g.fillStyle = col(0);
        g.fillRect(tx - tw / 2, top, tw, th + 16);
        g.fillStyle = col(1);
        g.fillRect(tx + tw / 2 - 2, top, 2, th + 16);
        g.fillStyle = col(2);
        tri(g, tx, top, tw / 2 + 2, 14 + r.int(10));
        g.fillStyle = col(3);
        g.fillRect(tx - tw / 2 - 1, top, tw + 2, 1);
        g.fillRect(tx, top - 26, 1, 4);
        g.fillStyle = col(4);
        for (let wy = top + 5; wy < base - 20; wy += 9) g.fillRect(tx - 1, wy, 2, 4);
      }
      // waterfall off the cliff
      g.fillStyle = '#bfe8ff';
      g.fillRect(Math.round(cx + width * 0.12), base - 4, 3, VH);
      return true;
    }
    case 'cloudfloor': {
      // Lumpy cloud ground with soft shading underneath.
      g.fillStyle = col(1);
      g.fillRect(0, y0 + 6, width, VH - y0);
      for (let x = -10; x < width + 10; x += 12 + r.int(10)) {
        g.fillStyle = col(0);
        disc(g, x, y0 + 4, 7 + r.int(6));
      }
      g.fillStyle = col(0);
      g.fillRect(0, y0 + 2, width, 6);
      g.fillStyle = col(2);
      g.globalAlpha = 0.5;
      for (let x = 0; x < width; x += 3) if (r.int(3) === 0) g.fillRect(x, y0 + 10 + r.int(Math.max(1, VH - y0 - 12)), 2, 1);
      g.globalAlpha = 1;
      return true;
    }
    case 'rainbowfalls': {
      for (let x = 20 + r.int(60); x < width - 20; x += 140 + r.int(120)) {
        const top = y0 - r.int(30);
        RAINBOW.forEach((c, i) => {
          g.fillStyle = c;
          g.fillRect(x + i * 2, top, 2, VH - top);
        });
        g.fillStyle = col(0);
        g.globalAlpha = 0.7;
        disc(g, x + 6, VH - 30, 10);
        g.globalAlpha = 1;
        // glimmers
        g.fillStyle = '#ffffff';
        for (let k = 0; k < 8; k++) g.fillRect(x + r.int(12), top + r.int(VH - top), 1, 2);
      }
      return true;
    }
    case 'fence': {
      const top = y0;
      g.fillStyle = col(0);
      for (let x = 0; x < width; x += 14) {
        g.fillRect(x, top, 3, h);
        g.fillRect(x, top - 2, 3, 2);
      }
      g.fillRect(0, top + 4, width, 2);
      g.fillRect(0, top + h - 7, width, 2);
      g.fillStyle = col(1);
      g.fillRect(0, top + 6, width, 1);
      g.fillRect(0, top + h - 5, width, 1);
      return true;
    }
    case 'sea': {
      g.fillStyle = col(0);
      g.fillRect(0, y0, width, VH - y0);
      g.fillStyle = col(1);
      for (let y = y0; y < VH; y += 6) for (let x = (y * 7) % 23; x < width; x += 18 + r.int(16)) g.fillRect(x, y, 6 + r.int(6), 1);
      g.fillStyle = col(2);
      g.fillRect(0, y0, width, 1);
      for (let x = 0; x < width; x += 9 + r.int(9)) g.fillRect(x, y0 + 2 + r.int(8), 3, 1);
      return true;
    }
    case 'lighthouse': {
      const lx = Math.round(def.x ?? width * 0.7);
      const base = y0 + h;
      g.fillStyle = col(3);
      disc(g, lx, base + 4, 16);
      g.fillRect(lx - 22, base, 44, VH - base);
      const th = 64;
      for (let yy = 0; yy < th; yy++) {
        const w = Math.round(6 + (yy / th) * 4);
        g.fillStyle = Math.floor(yy / 10) % 2 ? col(1) : col(0);
        g.fillRect(lx - w, base - th + yy, w * 2, 1);
      }
      g.fillStyle = '#3a3a48';
      g.fillRect(lx - 8, base - th - 2, 16, 2);
      g.fillStyle = col(2);
      g.fillRect(lx - 5, base - th - 10, 10, 8);
      g.fillStyle = '#3a3a48';
      tri(g, lx, base - th - 10, 7, 7);
      return true;
    }
    case 'grass': {
      g.fillStyle = col(0);
      g.fillRect(0, y0, width, VH - y0);
      g.fillStyle = col(1);
      g.fillRect(0, y0, width, 4);
      g.fillStyle = col(2);
      for (let x = 0; x < width; x += 2) {
        if (r.int(3) === 0) g.fillRect(x, y0 - 1 - r.int(3), 1, 3);
      }
      g.fillRect(0, y0 + 4, width, 1);
      // dirt speckles and a few flowers
      g.globalAlpha = 0.35;
      g.fillStyle = col(2);
      for (let i = 0; i < width / 6; i++) g.fillRect(r.int(width), y0 + 6 + r.int(VH - y0 - 6), 2, 1);
      g.globalAlpha = 1;
      if (def.colors.length > 3) {
        for (let x = 4; x < width; x += 18 + r.int(30)) {
          g.fillStyle = col(3 + r.int(def.colors.length - 3));
          g.fillRect(x, y0 - 3, 1, 1);
          g.fillRect(x - 1, y0 - 2, 3, 1);
          g.fillRect(x, y0 - 1, 1, 1);
        }
      }
      // distance ticks every 32px, as on the plain floor
      g.fillStyle = col(2);
      for (let x = 0; x < width; x += 32) g.fillRect(x, y0 + 6, 1, 2);
      return true;
    }
    case 'planks': {
      g.fillStyle = col(0);
      g.fillRect(0, y0, width, VH - y0);
      g.fillStyle = col(1);
      for (let y = y0 + 6; y < VH; y += 6) g.fillRect(0, y, width, 1);
      for (let y = y0; y < VH; y += 6) {
        for (let x = (y * 13) % 40; x < width; x += 40) g.fillRect(x, y, 1, 6);
      }
      g.fillStyle = col(2);
      g.fillRect(0, y0, width, 1);
      for (let x = 0; x < width; x += 32) g.fillRect(x, y0 + 2, 1, 2);
      return true;
    }
    case 'sun': {
      const sx = Math.round(def.x ?? width * 0.75);
      const sy = y0;
      const rad = h;
      g.fillStyle = col(1);
      g.globalAlpha = 0.25;
      disc(g, sx, sy, rad + 8);
      g.globalAlpha = 0.45;
      disc(g, sx, sy, rad + 3);
      g.globalAlpha = 1;
      g.fillStyle = col(0);
      disc(g, sx, sy, rad);
      if (def.colors.length > 2) {
        g.fillStyle = col(2);
        disc(g, sx - Math.round(rad / 3), sy - Math.round(rad / 3), Math.max(1, Math.round(rad / 4)));
      }
      return true;
    }
    case 'balloons': {
      for (let x = 30 + r.int(60); x < width - 20; x += 120 + r.int(140)) {
        const by = y0 + r.int(h);
        const c = col(r.int(def.colors.length));
        g.fillStyle = c;
        disc(g, x, by, 9);
        g.fillRect(x - 5, by + 9, 11, 2);
        g.fillStyle = '#ffffff';
        g.globalAlpha = 0.5;
        g.fillRect(x - 5, by - 5, 2, 4);
        g.globalAlpha = 1;
        g.fillStyle = '#5a3a20';
        g.fillRect(x - 5, by + 11, 1, 6);
        g.fillRect(x + 5, by + 11, 1, 6);
        g.fillRect(x - 4, by + 17, 9, 5);
      }
      return true;
    }
    default:
      return false;
  }
}
