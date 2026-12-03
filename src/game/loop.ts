/**
 * Fixed-timestep game loop.
 *
 *  - Simulation/menu logic ticks at exactly 60 Hz from an accumulator
 *    (render rate is decoupled: 30/60/120/unlimited caps never change
 *    game speed or determinism).
 *  - When the window is hidden or unfocused, rendering drops to the
 *    "background FPS" setting (or pauses entirely) to save battery.
 *  - VSync off + unlimited cap uses a timer-driven loop instead of rAF
 *    (Electron disables the GPU vsync with a command-line switch).
 */
export const TICK_MS = 1000 / 60;
const MAX_CATCHUP = 5;

export interface LoopConfig {
  fpsCap: '30' | '60' | '120' | 'unlimited';
  backgroundFps: '30' | '15' | '5' | 'pause';
  vsync: boolean;
}

export class GameLoop {
  private acc = 0;
  private last = 0;
  private lastRender = 0;
  private running = false;
  /** True while paused in the background ("pause" background setting). */
  backgroundPaused = false;
  /** Ticks dropped because the machine could not keep up. */
  droppedTicks = 0;
  /**
   * Online matches must keep simulating in the background (the opponent
   * would otherwise stall): ignores "pause" and keeps at least 30 Hz wakeups.
   */
  keepAlive = false;

  constructor(
    private readonly tick: () => void,
    private readonly render: (dtMs: number) => void,
    private readonly config: () => LoopConfig,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.schedule();
  }

  stop(): void {
    this.running = false;
  }

  private background(): boolean {
    return document.hidden || !document.hasFocus();
  }

  private schedule(): void {
    if (!this.running) return;
    const cfg = this.config();
    if (this.background()) {
      if (this.keepAlive) {
        this.backgroundPaused = false;
        setTimeout(() => this.frame(performance.now()), 1000 / Math.max(30, cfg.backgroundFps === 'pause' ? 30 : Number(cfg.backgroundFps)));
      } else if (cfg.backgroundFps === 'pause') {
        this.backgroundPaused = true;
        setTimeout(() => this.frame(performance.now()), 200);
      } else {
        this.backgroundPaused = false;
        setTimeout(() => this.frame(performance.now()), 1000 / Number(cfg.backgroundFps));
      }
      return;
    }
    this.backgroundPaused = false;
    if (!cfg.vsync && cfg.fpsCap === 'unlimited') {
      setTimeout(() => this.frame(performance.now()), 0);
    } else if (document.hidden) {
      setTimeout(() => this.frame(performance.now()), TICK_MS);
    } else {
      requestAnimationFrame((t) => this.frame(t));
    }
  }

  private frame(now: number): void {
    if (!this.running) return;
    let dt = now - this.last;
    this.last = now;
    if (dt < 0) dt = 0;
    if (dt > 250) dt = 250;
    if (this.backgroundPaused) {
      this.acc = 0;
      this.schedule();
      return;
    }
    this.acc += dt;
    let steps = 0;
    while (this.acc >= TICK_MS && steps < MAX_CATCHUP) {
      this.tick();
      this.acc -= TICK_MS;
      steps++;
    }
    if (steps === MAX_CATCHUP && this.acc >= TICK_MS) {
      this.droppedTicks += Math.floor(this.acc / TICK_MS);
      this.acc = 0;
    }
    const cfg = this.config();
    const cap = this.background() ? 0 : cfg.fpsCap === '30' ? 1000 / 30 : cfg.fpsCap === '60' ? 1000 / 60 : cfg.fpsCap === '120' ? 1000 / 120 : 0;
    if (now - this.lastRender >= cap - 1.5) {
      this.render(now - this.lastRender);
      this.lastRender = now;
    }
    this.schedule();
  }
}
