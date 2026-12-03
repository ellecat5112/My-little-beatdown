/**
 * Perf HUD (toggle in Settings or F3): FPS, frame time (avg / worst over the
 * last second), simulation ms per tick, rollback frames and ping.
 */
import type { RollbackStats } from '../net/rollback';
import { drawText } from '../render/font';
import { VW } from '../render/screen';

export class PerfMeter {
  private frameTimes: number[] = [];
  private simTimes: number[] = [];
  private last = 0;
  fps = 60;
  avgMs = 16.7;
  worstMs = 16.7;
  simMs = 0;
  particles = 0;

  /** Call once per presented frame with performance.now(). */
  frame(now: number): void {
    if (this.last > 0) {
      this.frameTimes.push(now - this.last);
      if (this.frameTimes.length > 60) this.frameTimes.shift();
      const sum = this.frameTimes.reduce((a, b) => a + b, 0);
      this.avgMs = sum / this.frameTimes.length;
      this.worstMs = Math.max(...this.frameTimes);
      this.fps = 1000 / Math.max(0.001, this.avgMs);
    }
    this.last = now;
  }

  sim(ms: number): void {
    this.simTimes.push(ms);
    if (this.simTimes.length > 60) this.simTimes.shift();
    this.simMs = this.simTimes.reduce((a, b) => a + b, 0) / this.simTimes.length;
  }
}

export function drawPerfHud(g: CanvasRenderingContext2D, m: PerfMeter, rb: RollbackStats | null, renderScale: number): void {
  const rows = [
    `FPS ${m.fps.toFixed(0)}`,
    `frame ${m.avgMs.toFixed(1)}ms max ${m.worstMs.toFixed(1)}`,
    `sim ${m.simMs.toFixed(2)}ms  x${renderScale}`,
    `fx ${m.particles}`,
  ];
  if (rb) rows.push(`rb ${rb.lastRollbackFrames}f ping ${rb.pingMs}ms`);
  const w = 108;
  const x = VW - w - 2;
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillRect(x, 38, w, rows.length * 8 + 4);
  rows.forEach((r, i) => {
    const bad = (i === 0 && m.fps < 55) || (i === 1 && m.worstMs > 25);
    drawText(g, r, x + 3, 40 + i * 8, { color: bad ? '#ff7070' : '#a0ffa0', shadow: null });
  });
}
