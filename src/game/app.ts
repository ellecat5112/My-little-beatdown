/**
 * App shell: owns the engine services, the scene stack, global hotkeys,
 * toasts, the debug overlay and the perf HUD, and wires settings changes to
 * the subsystems they affect (renderer, audio, economy clock, window mode).
 */
import type { HostInfo, HostPaths, MlbHostApi } from '../../shared/host-api';
import type { AddonRecord } from '../engine/addons/addonLoader';
import type { HookRegistry } from '../engine/addons/hooks';
import { AudioManager, type TrackId } from '../engine/audio/audioManager';
import type { ContentRegistry } from '../engine/data/registry';
import { DebugOverlay } from '../engine/debug/debugOverlay';
import { developerMode } from '../engine/debug/devMode';
import { CrashCounter, crashReport, drawFatal, saveCrashReport } from './crash';
import { UpdateClient } from './updates';
import { drawPerfHud, PerfMeter } from '../engine/debug/perfHud';
import type { EconomyManager, Toast } from '../engine/economy/economy';
import type { ProfileStore } from '../engine/economy/profile';
import { InputManager, type MenuAction } from '../engine/input/inputManager';
import { GameModeController } from '../engine/modes/gameModeController';
import { computeCompat } from '../engine/net/compat';
import { OnlineService } from '../engine/net/onlineService';
import type { RollbackStats } from '../engine/net/rollback';
import { parseIceServers, rtcAvailable, RtcLink } from '../engine/net/rtcLink';
import { drawText, textWidth } from '../engine/render/font';
import { Screen, VW } from '../engine/render/screen';
import { SpriteBank } from '../engine/render/sprites';
import type { VfxSettings } from '../engine/render/vfx';
import { densityPermille, intensityPermille, type Settings, type SettingsManager } from '../engine/settings/settings';
import { GameLoop } from './loop';
import { setStillBackdrops, UI } from './ui/widgets';

export interface Scene {
  /** Music track to play while this scene is on top. */
  music?: TrackId;
  /** Overlay scenes draw on top of the scene below them. */
  overlay?: boolean;
  enter?(): void;
  /** Called when a scene above this one was popped. */
  resume?(): void;
  exit?(): void;
  update(): void;
  /** Called every tick for scenes below the top one. */
  background?(): void;
  draw(g: CanvasRenderingContext2D, dtSec: number): void;
  onKey?(code: string, shift: boolean): boolean;
  /** Rollback stats for the perf HUD (match scenes). */
  rollbackStats?(): RollbackStats | null;
}

export interface Services {
  host: MlbHostApi;
  info: HostInfo;
  paths: HostPaths;
  engineVersion: string;
  registry: ContentRegistry;
  hooks: HookRegistry;
  addons: AddonRecord[];
  settings: SettingsManager;
  profile: ProfileStore;
  economy: EconomyManager;
  canvas: HTMLCanvasElement;
}

interface LiveToast extends Toast {
  life: number;
}

export class App {
  readonly screen: Screen;
  readonly input: InputManager;
  readonly audio = new AudioManager();
  readonly perf = new PerfMeter();
  /** Shared CLUT sprite cache (menus + matches). */
  readonly sprites = new SpriteBank();
  readonly debug: DebugOverlay;
  readonly modes: GameModeController;
  readonly loop: GameLoop;
  private scenes: Scene[] = [];
  private toasts: LiveToast[] = [];
  /** Menu actions for this tick (drained once per tick). */
  actions: Array<{ action: MenuAction; player: number }> = [];
  time = 0;
  ticks = 0;
  /** Scene factories registered at boot (avoids import cycles). */
  makeSettings: () => Scene = () => {
    throw new Error('settings scene not registered');
  };
  makeMainMenu: () => Scene = () => {
    throw new Error('main menu not registered');
  };
  private onlineSvc: OnlineService | null = null;
  private readonly crashes = new CrashCounter();
  /** Desktop self-updates (inert in the browser build). */
  readonly updates: UpdateClient;
  private fatal = false;

  constructor(readonly svc: Services) {
    const g = svc.settings.settings.graphics;
    this.screen = new Screen(svc.canvas, g.renderScale, g.lowDpiCanvas);
    this.input = new InputManager(svc.settings, svc.canvas);
    this.input.toVirtual = (x, y) => this.screen.toVirtual(x, y);
    this.modes = new GameModeController(svc.registry, svc.economy);
    this.debug = new DebugOverlay({
      host: svc.host,
      economy: svc.economy,
      registry: svc.registry,
      hooks: svc.hooks,
      addons: () => svc.addons,
      fps: () => this.perf.fps,
      cycleHoliday: (back) => this.cycleHoliday(back),
    });
    svc.economy.onToast((t) => this.toast(t));
    this.updates = new UpdateClient(svc.host.updates, (t) => this.toast(t));
    svc.settings.onChange((s, path) => this.applySettings(s, path));
    this.applySettings(svc.settings.settings, '*');
    this.loop = new GameLoop(
      () => this.guard('update', () => this.tick()),
      (dt) => this.guard('draw', () => this.render(dt)),
      () => svc.settings.settings.graphics,
    );
    const unlock = () => this.audio.unlock();
    window.addEventListener('keydown', unlock);
    window.addEventListener('mousedown', unlock);
    window.addEventListener('gamepadconnected', unlock);
    window.addEventListener('focus', () => this.audio.setMuted(false));
    window.addEventListener('blur', () => this.audio.setMuted(svc.settings.settings.audio.muteUnfocused));
  }

  /** Online play service (created on first use). */
  get online(): OnlineService {
    if (!this.onlineSvc) {
      const svc = this.svc;
      this.onlineSvc = new OnlineService({
        compat: computeCompat(svc.registry, svc.hooks),
        rtcFactory: rtcAvailable() ? (offerer, send) => new RtcLink(offerer, parseIceServers(svc.settings.settings.online.iceServers), send) : null,
        allowRelay: () => svc.settings.settings.online.relayFallback,
        // Survives a restart for a minute: lets a crashed game rejoin its match.
        store: {
          get: () => {
            try {
              const raw = JSON.parse(localStorage.getItem('mlb.resume') ?? 'null') as { token: string; at: number } | null;
              return raw && Date.now() - raw.at < 60000 ? raw.token : null;
            } catch {
              return null;
            }
          },
          set: (token) => {
            try {
              if (token) localStorage.setItem('mlb.resume', JSON.stringify({ token, at: Date.now() }));
              else localStorage.removeItem('mlb.resume');
            } catch {
              /* storage unavailable: resume only works within this run */
            }
          },
        },
      });
    }
    return this.onlineSvc;
  }

  get onlineStarted(): boolean {
    return this.onlineSvc !== null;
  }

  // ------------------------------------------------------------ settings

  applySettings(s: Settings, path: string): void {
    const all = path === '*';
    if (all || path.startsWith('graphics.renderScale') || path.startsWith('graphics.lowDpiCanvas') || path === 'graphics.preset') {
      this.screen.configure(s.graphics.renderScale, s.graphics.lowDpiCanvas);
    }
    if (all || path === 'graphics.displayMode') void this.svc.host.setDisplayMode(s.graphics.displayMode);
    if (all || path.startsWith('audio')) this.audio.setVolumes(s.audio);
    if (all || path === 'accessibility.reduceMotion') setStillBackdrops(s.accessibility.reduceMotion);
    // Cheats only count in developer mode (a release build ignores them even if a settings file has them).
    const dev = developerMode();
    if (all || path === 'debug.sandboxUnlockAll') this.svc.economy.sandboxUnlockAll = dev && s.debug.sandboxUnlockAll;
    if (all || path === 'debug.dateOverride') {
      try {
        this.svc.economy.clock.setOverride(dev ? s.debug.dateOverride : null);
      } catch {
        this.svc.economy.clock.setOverride(null);
      }
    }
  }

  vfxSettings(): VfxSettings {
    const { graphics: g, accessibility: a } = this.svc.settings.settings;
    return {
      density: densityPermille(g.particleDensity),
      flash: a.reduceFlashing ? 0 : intensityPermille(g.hitFlash),
      shake: a.reduceMotion ? 0 : intensityPermille(g.screenShake),
      afterimages: g.afterimages && !a.reduceMotion,
      gore: a.cutsceneGore,
    };
  }

  private cycleHoliday(back: boolean): string {
    const s = this.svc.settings;
    if (back) {
      s.set('debug', 'dateOverride', null);
      return 'Real clock restored';
    }
    const dates = this.svc.economy.clock.debugDates();
    if (!dates.length) return 'No holidays loaded';
    const cur = s.settings.debug.dateOverride;
    const i = dates.findIndex((d) => d.date === cur);
    const next = dates[(i + 1) % dates.length]!;
    s.set('debug', 'dateOverride', next.date);
    return `Forced date ${next.date} (${next.label})`;
  }

  // ------------------------------------------------------------- crashes

  /** Run one loop step; an exception sends the player back to the menu instead of freezing the game. */
  private guard(where: string, fn: () => void): void {
    if (this.fatal) return;
    try {
      fn();
    } catch (err) {
      this.crashed(err, where);
    }
  }

  /** Record an error (also used for stray errors outside the loop, which don't reset anything). */
  crashed(err: unknown, where: string, recover = true): void {
    console.error(`[crash] ${where}`, err);
    const scene = this.top?.constructor?.name ?? 'none';
    const report = crashReport(err, where, scene, this.svc.info, this.svc.engineVersion);
    const saved = saveCrashReport(this.svc.host, report);
    void this.svc.profile.saveNow().catch(() => undefined);
    if (!recover) return;
    if (this.crashes.hit(performance.now())) {
      this.fatal = true;
      this.loop.stop();
      void saved.then((path) => drawFatal(this.svc.canvas, report, path));
      drawFatal(this.svc.canvas, report, null);
      return;
    }
    try {
      this.reset(this.makeMainMenu());
    } catch (e) {
      this.crashed(e, 'menu');
      return;
    }
    this.toast({ kind: 'error', title: 'Something went wrong', detail: 'Back to the menu; crash report in logs' });
  }

  // -------------------------------------------------------------- scenes

  get top(): Scene | undefined {
    return this.scenes[this.scenes.length - 1];
  }

  push(s: Scene): void {
    // A new scene must not also receive the input that opened it.
    this.actions = [];
    this.scenes.push(s);
    s.enter?.();
    this.syncMusic();
  }

  pop(): void {
    this.actions = [];
    const s = this.scenes.pop();
    s?.exit?.();
    this.top?.resume?.();
    this.syncMusic();
  }

  replace(s: Scene): void {
    const old = this.scenes.pop();
    old?.exit?.();
    this.push(s);
  }

  /** Clear the stack and show `s` (e.g. back to the main menu). */
  reset(s: Scene): void {
    while (this.scenes.length) this.scenes.pop()!.exit?.();
    this.push(s);
  }

  contains(s: Scene): boolean {
    return this.scenes.includes(s);
  }

  /** Pop scenes until `pred` matches the top. */
  popTo(pred: (s: Scene) => boolean): void {
    while (this.scenes.length > 1 && !pred(this.top!)) this.pop();
  }

  syncMusic(): void {
    for (let i = this.scenes.length - 1; i >= 0; i--) {
      const m = this.scenes[i]!.music;
      if (m) {
        this.audio.playMusic(m);
        return;
      }
    }
  }

  // ------------------------------------------------------------ feedback

  sfx(id: string): void {
    this.audio.play(id);
  }

  get menuSounds() {
    return { move: () => this.sfx('ui_move'), select: () => this.sfx('ui_select'), denied: () => this.sfx('denied') };
  }

  toast(t: Toast): void {
    this.toasts.push({ ...t, life: 200 });
    if (this.toasts.length > 4) this.toasts.shift();
    if (t.kind === 'achievement') this.sfx('achievement');
    else if (t.kind === 'unlock') this.sfx('unlock');
    else if (t.kind === 'gift') this.sfx('gift_claim');
    else if (t.kind === 'currency') this.sfx('coin');
  }

  // ---------------------------------------------------------------- loop

  start(): void {
    this.loop.start();
  }

  private tick(): void {
    this.ticks++;
    this.input.poll();
    this.actions = this.input.menu();
    for (const code of this.input.pressedKeys()) {
      const shift = this.input.isKeyDown('ShiftLeft') || this.input.isKeyDown('ShiftRight');
      if (this.debug.handleKey(code, shift)) continue;
      if (code === 'F3') {
        const g = this.svc.settings.settings.graphics;
        this.svc.settings.set('graphics', 'perfHud', !g.perfHud);
        continue;
      }
      if (code === 'F11') {
        const g = this.svc.settings.settings.graphics;
        this.svc.settings.set('graphics', 'displayMode', g.displayMode === 'fullscreen' ? 'windowed' : 'fullscreen');
        continue;
      }
      this.top?.onKey?.(code, shift);
    }
    const online = this.onlineSvc;
    if (online) {
      online.update();
      for (const n of online.notices.splice(0)) this.toast({ kind: n.kind, title: n.title, detail: n.detail?.slice(0, 48) });
      this.loop.keepAlive = online.match !== null;
    }
    for (let i = 0; i < this.scenes.length - 1; i++) this.scenes[i]!.background?.();
    const t0 = performance.now();
    this.top?.update();
    this.perf.sim(performance.now() - t0);
    this.input.endFrame();
    for (const t of this.toasts) t.life--;
    this.toasts = this.toasts.filter((t) => t.life > 0);
  }

  private render(dtMs: number): void {
    const now = performance.now();
    this.perf.frame(now);
    const dt = Math.min(0.1, dtMs / 1000);
    this.time += dt;
    const g = this.screen.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    // Draw from the first opaque scene up.
    let first = this.scenes.length - 1;
    while (first > 0 && this.scenes[first]!.overlay) first--;
    for (let i = Math.max(0, first); i < this.scenes.length; i++) this.scenes[i]!.draw(g, dt);
    this.drawToasts(g);
    this.debug.draw(g);
    if (this.svc.settings.settings.graphics.perfHud) drawPerfHud(g, this.perf, this.top?.rollbackStats?.() ?? null, this.screen.scale);
    this.screen.present();
  }

  private drawToasts(g: CanvasRenderingContext2D): void {
    let y = 34;
    for (const t of this.toasts) {
      const w = Math.max(textWidth(t.title), textWidth(t.detail ?? '')) + 12;
      const x = VW - w - 4 + (t.life > 190 ? (t.life - 190) * 12 : 0);
      const color = t.kind === 'error' ? UI.bad : t.kind === 'achievement' ? UI.accent : t.kind === 'gift' ? '#ff8ad8' : t.kind === 'unlock' ? UI.good : UI.info;
      const h = t.detail ? 20 : 12;
      g.globalAlpha = Math.min(1, t.life / 30);
      g.fillStyle = 'rgba(8,6,20,0.92)';
      g.fillRect(x, y, w, h);
      g.fillStyle = color;
      g.fillRect(x, y, 2, h);
      drawText(g, t.title, x + 6, y + 2, { color, shadow: null });
      if (t.detail) drawText(g, t.detail, x + 6, y + 11, { color: UI.dim, shadow: null });
      g.globalAlpha = 1;
      y += h + 3;
    }
  }
}
