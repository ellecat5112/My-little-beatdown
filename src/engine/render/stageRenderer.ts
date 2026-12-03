/**
 * Multi-layer parallax backgrounds. Every layer is pre-rendered ONCE into an
 * offscreen canvas strip (static cache); per frame we only blit. Layers marked
 * `animated` add cheap motion (drift, flicker) unless the user picked
 * "static parallax", in which case only the cached strips are used — ideal for
 * low-end integrated GPUs.
 */
import { Prng } from '../core/prng';
import type { CompiledStage, LayerJson } from '../sim/types';
import { drawPonyLayer } from './ponyLayers';
import { VH, VW } from './screen';

interface CachedLayer {
  def: LayerJson;
  canvas: HTMLCanvasElement;
  /** Width of the strip in px (already includes parallax range). */
  width: number;
}

function rng(seed: number) {
  return new Prng(seed * 7919 + 17);
}

function strip(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(width));
  c.height = height;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  return [c, g];
}

export class StageRenderer {
  private cache = new Map<string, CachedLayer[]>();

  private build(stage: CompiledStage, layoutIdx: number): CachedLayer[] {
    const key = `${stage.id}|${layoutIdx}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const layout = stage.layouts[layoutIdx]!;
    const layers = layout.layers.map((def): CachedLayer => {
      const factor = def.parallax / 1000;
      const width = Math.ceil(VW + (layout.width - VW) * factor) + 64;
      const [c, g] = strip(width, VH);
      const r = rng(def.seed ?? 1);
      const col = (i: number) => def.colors[Math.min(i, def.colors.length - 1)] ?? '#000';
      switch (def.kind) {
        case 'gradient': {
          const n = def.colors.length;
          const band = Math.ceil(VH / (n * 4));
          // Dithered pixel bands instead of a smooth gradient.
          for (let y = 0; y < VH; y += 1) {
            const t = (y / VH) * (n - 1);
            const i = Math.floor(t);
            const frac = t - i;
            const dither = ((y % 2) * 2 + 1) / 4;
            g.fillStyle = col(frac > dither && y % band !== 0 ? i + 1 : i);
            g.fillRect(0, y, width, 1);
          }
          break;
        }
        case 'stars':
          for (let i = 0; i < width / 6; i++) {
            g.fillStyle = col(0);
            g.globalAlpha = 0.4 + r.int(60) / 100;
            g.fillRect(r.int(width), r.int(VH - 80), 1, 1);
          }
          g.globalAlpha = 1;
          break;
        case 'skyline':
        case 'mountains': {
          const base = def.y ?? 120;
          const h = def.height ?? 80;
          let x = 0;
          while (x < width) {
            const w = 10 + r.int(28);
            const bh = def.kind === 'skyline' ? 20 + r.int(h) : 10 + r.int(h);
            g.fillStyle = col(r.int(2));
            g.fillRect(x, base + h - bh, w, VH - (base + h - bh));
            if (def.kind === 'skyline') {
              g.fillStyle = col(2) === col(1) ? '#00000000' : '#ffb06030';
              for (let wy = base + h - bh + 4; wy < VH - 20; wy += 6) for (let wx = x + 2; wx < x + w - 2; wx += 4) if (r.int(4) === 0) g.fillRect(wx, wy, 1, 2);
            }
            x += w;
          }
          break;
        }
        case 'pillars': {
          const base = def.y ?? 70;
          const h = def.height ?? 130;
          for (let x = 8; x < width; x += 60 + r.int(40)) {
            const w = 14 + r.int(10);
            g.fillStyle = col(0);
            g.fillRect(x, base, w, h);
            g.fillStyle = col(1);
            g.fillRect(x + 2, base, 2, h);
            g.fillRect(x - 2, base + h - 6, w + 4, 6);
            g.fillStyle = col(2);
            g.fillRect(x + w / 2 - 1, base + 20 + r.int(40), 3, 3);
          }
          break;
        }
        case 'floor': {
          const y0 = def.y ?? 196;
          const h = VH - y0;
          g.fillStyle = col(0);
          g.fillRect(0, y0, width, h);
          g.fillStyle = col(1);
          for (let x = 0; x < width; x += 16) g.fillRect(x, y0, 1, h);
          g.fillRect(0, y0, width, 1);
          g.fillStyle = col(2);
          g.globalAlpha = 0.35;
          g.fillRect(0, y0, width, 1);
          g.globalAlpha = 1;
          // distance ticks every 32px (useful in training)
          for (let x = 0; x < width; x += 32) g.fillRect(x, y0 + 2, 1, 2);
          break;
        }
        case 'clouds':
          for (let i = 0; i < width / 70; i++) {
            const cx = r.int(width);
            const cy = (def.y ?? 30) + r.int(50);
            g.fillStyle = col(0);
            for (let k = 0; k < 4; k++) g.fillRect(cx + k * 6 - r.int(4), cy - r.int(5), 14 + r.int(10), 4 + r.int(4));
          }
          break;
        case 'particles':
          for (let i = 0; i < width / 4; i++) {
            g.fillStyle = col(r.int(def.colors.length));
            g.fillRect(r.int(width), r.int(VH), 1, 1 + r.int(2));
          }
          break;
        default:
          drawPonyLayer(g, def, width, r);
          break;
      }
      return { def, canvas: c, width };
    });
    this.cache.set(key, layers);
    return layers;
  }

  /**
   * Draw background layers. `camX` is the camera's left edge in stage space
   * (0 = stage left wall). `time` in seconds (presentation only).
   */
  draw(g: CanvasRenderingContext2D, stage: CompiledStage, layoutIdx: number, camX: number, camY: number, time: number, animated: boolean, foreground: boolean): void {
    for (const L of this.build(stage, layoutIdx)) {
      if (!!L.def.foreground !== foreground) continue;
      const factor = L.def.parallax / 1000;
      let x = -Math.round(camX * factor);
      const y = factor >= 1 ? -Math.round(camY) : -Math.round(camY * factor * 0.5);
      if (animated && L.def.animated && L.def.scroll) x -= Math.round(time * L.def.scroll) % (L.width - VW);
      if (animated && L.def.animated && L.def.kind === 'particles') {
        // Rising embers: wrap vertically.
        const dy = Math.round(time * 20) % VH;
        g.drawImage(L.canvas, x, y - dy);
        g.drawImage(L.canvas, x, y - dy + VH);
        continue;
      }
      g.drawImage(L.canvas, x, y);
      if (animated && L.def.animated && (L.def.kind === 'pillars' || L.def.kind === 'stars' || L.def.kind === 'rainbowfalls')) {
        // Cheap flicker overlay
        const a = 0.06 + 0.06 * Math.sin(time * 6);
        g.globalAlpha = a;
        g.fillStyle = L.def.colors[2] ?? L.def.colors[0] ?? '#fff';
        g.fillRect(0, 0, VW, VH);
        g.globalAlpha = 1;
      }
    }
  }

  clear(): void {
    this.cache.clear();
  }
}
