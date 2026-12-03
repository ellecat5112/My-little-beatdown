/**
 * Match scene: runs a MatchDriver at 60 Hz, presents events through the
 * rollback-safe EventFilter (VFX + SFX), renders the match + HUD, wires the
 * F1 debug overlay, the pause / training menus, and reports the outcome to
 * the GameModeController. Finished matches auto-save a replay.
 */
import { IN_START } from '../../engine/core/input';
import type { TrackId } from '../../engine/audio/audioManager';
import { AdvantageMeter } from '../../engine/debug/frameData';
import { InputHistory } from '../../engine/debug/inputHistory';
import type { MatchRequest } from '../../engine/modes/gameModeController';
import { MatchStatsTracker } from '../../engine/modes/gameModeController';
import { controllerCount, createMatchContext } from '../../engine/modes/matchFactory';
import { LocalDriver, NetTestDriver, ReplayDriver, type MatchDriver } from '../../engine/modes/matchDriver';
import { OnlineDriver } from '../../engine/modes/onlineDrivers';
import { controlledSlot } from '../../engine/ai/cpu';
import { SimpleInputAssist } from '../../engine/input/simpleInputs';
import { hudTheme } from '../../engine/render/hudTheme';
import { LATENCY_PRESETS } from '../../engine/net/transport';
import type { ReplayFile, ReplayMeta } from '../../engine/net/replay';
import { EventFilter } from '../../engine/render/eventFilter';
import { drawText, textWidth } from '../../engine/render/font';
import { MatchRenderer } from '../../engine/render/matchRenderer';
import { VH, VW } from '../../engine/render/screen';
import { VfxManager } from '../../engine/render/vfx';
import { MOVE_KIND, PHASE, type MatchContext, type SimEvent } from '../../engine/sim/types';
import type { App, Scene } from '../app';
import { Announcer } from '../announcer';
import { cycle, panel, UI, type MenuItem } from '../ui/widgets';
import { MenuScene } from './menuScene';

/** Online matches: no pausing, an external abort signal, net readouts. */
export interface OnlineMatchHooks {
  spectating: boolean;
  /** Called every tick before the driver ticks (feed spectator input, ...). */
  beforeTick(): void;
  /** Non-null ends the match scene early (opponent left, desync, ...). */
  abort(): { title: string; detail?: string; good?: boolean } | null;
  /** The player chose to leave (forfeit / stop watching). */
  leave(): void;
  /** Small net readout lines (ping, rollback, link). */
  hud(): string[];
  /** Large centered banner (connecting / waiting for opponent). */
  banner(): string | null;
}

export interface MatchSceneOptions {
  /** Use this driver instead of building one from the request. */
  driver?: MatchDriver;
  online?: OnlineMatchHooks;
  /** Save the finished match's replay (default true). */
  saveReplay?: boolean;
}

/** Write a replay to the user's replays folder; returns its file name or null. */
export async function saveReplay(app: App, replay: ReplayFile, charIds: readonly string[], suffix = ''): Promise<string | null> {
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  const name = `${stamp}_${charIds.join('-vs-')}${suffix}.json`;
  try {
    await app.svc.host.writeUserJson(`replays/${name}`, replay);
    return name;
  } catch (err) {
    console.warn('[replay] save failed', err);
    return null;
  }
}

export interface MatchSceneHooks {
  /** Match finished (not called for training / replays). */
  onFinished(driver: MatchDriver, stats: MatchStatsTracker, replayName: string | null): void;
  onQuit(): void;
  onRestart?(): void;
  onReselect?(): void;
}

const DUMMY_BLOCK = ['none', 'all', 'random', 'after first hit'];
const DUMMY_STANCE = ['stand', 'crouch', 'jump', 'cpu'];

const REPLAY_SPEEDS = [0.25, 0.5, 1, 2, 4];
/** Height of the replay timeline strip at the bottom of the screen. */
const TIMELINE_ZONE = 22;
const TL_X0 = 10;
const TL_X1 = VW - 10;

export class MatchScene implements Scene {
  music: TrackId = 'match';
  readonly ctx: MatchContext;
  driver: MatchDriver;
  private readonly vfx = new VfxManager();
  private readonly renderer: MatchRenderer;
  private filter = new EventFilter();
  private history = new InputHistory(12);
  /** Replay viewer: ticks the timeline stays visible after the last control input. */
  private replayUiTimer = 240;
  private themeKey = '';
  private readonly assists: Array<{ slot: number; assist: SimpleInputAssist } | null> = [null, null, null, null];
  private readonly advantage = new AdvantageMeter();
  private readonly stats = new MatchStatsTracker();
  private prevStart = [0, 0];
  private finished = false;
  private showHistory: boolean;
  private latencyIndex = 2;
  private snow: Array<{ x: number; y: number; s: number }> = [];
  private readonly online: OnlineMatchHooks | null;
  private readonly saveReplay: boolean;
  /** Online "leave match?" prompt (the match keeps running behind it). */
  private leavePrompt = false;
  private promptTick = -1;

  constructor(private readonly app: App, readonly request: MatchRequest, private readonly hooks: MatchSceneHooks, replay?: ReplayFile, opts: MatchSceneOptions = {}) {
    this.online = opts.online ?? null;
    this.saveReplay = opts.saveReplay ?? true;
    const svc = app.svc;
    this.ctx = createMatchContext(svc.registry, svc.hooks, request.setup);
    this.renderer = new MatchRenderer(this.vfx, app.sprites);
    this.showHistory = request.mode === 'training' || app.svc.settings.settings.accessibility.inputDisplay;
    const meta: ReplayMeta = {
      mode: request.mode,
      characters: request.setup.characters,
      palettes: request.setup.palettes ?? [],
      stage: request.setup.stage,
      config: this.ctx.config,
      simAddons: svc.hooks.simFingerprint(),
      modifiers: request.modifiers,
    };
    if (opts.driver) {
      this.driver = opts.driver;
      this.ctx = opts.driver.ctx;
    } else if (replay) {
      this.driver = new ReplayDriver(this.ctx, replay);
    } else if (request.mode === 'netTest') {
      this.latencyIndex = Math.max(0, LATENCY_PRESETS.findIndex((p) => p.profile === request.latency));
      this.driver = new NetTestDriver(
        this.ctx,
        request.latency ?? LATENCY_PRESETS[2]!.profile,
        request.inputDelay ?? svc.settings.settings.input.inputDelay,
        request.sources[1]!,
        request.label,
        meta,
        svc.engineVersion,
      );
    } else {
      this.driver = new LocalDriver(this.ctx, request.sources, request.label, meta, svc.engineVersion, request.modifiers, request.mode === 'training');
    }
    for (const c of this.ctx.chars) for (const p of c.palettes) for (const sp of ['idle0', 'idle1', 'walk0']) app.sprites.get(c, sp, { kind: 'palette', id: p.id });
    this.announcer = new Announcer(app.audio, this.ctx.chars, this.ctx.config.roundsToWin, this.ctx.config.rules === 'teams');
  }

  private readonly announcer: Announcer;

  private get local(): LocalDriver | null {
    return this.driver instanceof LocalDriver ? this.driver : null;
  }

  enter(): void {
    this.attachDebug();
    this.prevStart = [this.app.input.sample(0) & IN_START, this.app.input.sample(1) & IN_START];
  }

  resume(): void {
    this.attachDebug();
    this.prevStart = [IN_START, IN_START];
  }

  exit(): void {
    this.app.debug.attach(null);
    this.app.audio.hushVoice();
  }

  rollbackStats() {
    return this.driver.rollback;
  }

  private attachDebug(): void {
    const local = this.local;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.app.debug.attach({
      ctx: this.ctx,
      get world() {
        return self.driver.world;
      },
      sx: (x) => this.renderer.sx(x),
      sy: (y) => this.renderer.sy(y),
      history: this.history,
      get rollback() {
        return self.driver.rollback;
      },
      advantage: this.advantage,
      label: this.request.label,
      checksum: () => this.driver.checksum(),
      actions: {
        reset: () => {
          if (local) local.resetRound();
          this.vfx.clear();
          this.filter.reset();
          this.advantage.reset();
        },
        refill: () => local?.refill(),
        cycleDummyBlock: () => {
          const t = this.driver.world.training;
          t.dummyBlock = (t.dummyBlock + 1) % DUMMY_BLOCK.length;
          return DUMMY_BLOCK[t.dummyBlock]!;
        },
        cycleDummyStance: () => {
          const t = this.driver.world.training;
          t.dummyStance = (t.dummyStance + 1) % DUMMY_STANCE.length;
          local?.setDummyCpu(t.dummyStance === 3, this.app.svc.settings.settings.gameplay.cpuDifficulty);
          return DUMMY_STANCE[t.dummyStance]!;
        },
        saveState: () => {
          if (!local) return 'Save state: local matches only';
          local.saveState();
          return `State saved (frame ${local.world.frame})`;
        },
        loadState: () => {
          if (!local) return 'Load state: local matches only';
          const ok = local.loadState();
          this.filter.reset();
          return ok ? `State loaded (frame ${local.world.frame})` : 'No saved state';
        },
      },
    });
  }

  onKey(code: string): boolean {
    if (code === 'Escape') {
      if (this.online) this.toggleLeavePrompt();
      else this.openPause();
      return true;
    }
    if (code === 'F12' && this.local?.training) {
      this.showHistory = !this.showHistory;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------- update

  private toggleLeavePrompt(): void {
    if (this.finished) return;
    this.leavePrompt = !this.leavePrompt;
    this.promptTick = this.app.ticks;
    this.app.sfx(this.leavePrompt ? 'ui_select' : 'ui_back');
  }

  update(): void {
    const local = [0, 1, 2, 3].map((d) => this.app.input.sample(d));
    this.applyAccessibility(local);
    for (const p of [0, 1] as const) {
      const pressed = local[p] & IN_START && !this.prevStart[p];
      this.prevStart[p] = local[p] & IN_START;
      // Replays have no pause menu: the viewer's own controls handle Start / confirm.
      if (pressed && this.driver instanceof ReplayDriver) break;
      if (pressed && !this.finished) {
        if (this.online) {
          this.toggleLeavePrompt();
          break;
        }
        this.openPause();
        return;
      }
    }
    if (this.online) {
      const abort = this.finished ? null : this.online.abort();
      if (abort) {
        this.finished = true;
        this.app.toast({ kind: abort.good ? 'info' : 'error', title: abort.title, detail: abort.detail });
        this.hooks.onQuit();
        return;
      }
      if (this.leavePrompt && this.promptTick !== this.app.ticks) {
        for (const { action } of this.app.actions) {
          if (action === 'confirm') {
            this.leavePrompt = false;
            this.finished = true;
            this.online.leave();
            return;
          }
          if (action === 'back') this.toggleLeavePrompt();
        }
      }
      // The match keeps running behind the prompt; the player just stops inputting.
      if (this.leavePrompt) local[0] = local[1] = 0;
      this.online.beforeTick();
    }
    if (this.driver instanceof ReplayDriver && !this.replayControls(this.driver)) return;
    const fr = this.driver.tick(local);
    const w = this.driver.world;
    const halfW = VW / 2;
    const toPan = (x: number) => Math.max(-0.8, Math.min(0.8, (x - (this.renderer.cam.left + halfW)) / halfW));
    const fresh: SimEvent[] = [];
    // Group by resim flag so the filter can drop stale corrections.
    for (const { e, resim } of fr.events) {
      for (const ok of this.filter.accept([e], resim)) fresh.push(ok);
    }
    for (const e of fresh) {
      this.vfx.handle(e);
      this.stats.feed(e);
    }
    this.app.audio.handleEvents(fresh, toPan);
    this.announcer.handle(fresh, w);
    if (fr.advanced) {
      this.history.push(fr.inputs, w.fighters.map((f) => f.facing));
      if (this.local?.training) this.advantage.update(w);
    }
    this.vfx.settings = this.app.vfxSettings();
    this.vfx.update();
    this.stats.observe(w, this.ctx.chars.map((c) => c.stats.maxHp));
    this.renderer.animatedParallax = this.app.svc.settings.settings.graphics.parallax === 'animated' && !this.app.svc.settings.settings.accessibility.reduceMotion;
    this.announcer.tick();
    this.updateMusic();

    if (!this.finished && this.driver.finished() && !(this.local?.training)) {
      this.finished = true;
      if (this.driver instanceof ReplayDriver) {
        // Stay on the last frame (the viewer can seek back); exit with Esc.
        this.driver.paused = true;
        this.replayUiTimer = 240;
        return;
      }
      void this.finish();
    }
    if (this.driver instanceof ReplayDriver && this.finished && !this.driver.finished()) this.finished = false;
  }

  /**
   * Accessibility: HUD theme, and the simple-inputs assist which turns
   * Special + direction into real motion inputs before the driver sees them.
   */
  private applyAccessibility(local: number[]): void {
    const acc = this.app.svc.settings.settings.accessibility;
    const key = `${acc.colorMode}|${acc.highContrastHud}`;
    if (key !== this.themeKey) {
      this.themeKey = key;
      this.renderer.theme = hudTheme(acc.colorMode, acc.highContrastHud);
    }
    const d = this.driver;
    const w = d.world;
    for (let dev = 0; dev < local.length; dev++) {
      let slot = -1;
      if (acc.simpleInputs[dev]) {
        if (d instanceof OnlineDriver) slot = dev === 0 ? controlledSlot(this.ctx, w, this.ctx.config.controls[d.slot] ?? d.slot) : -1;
        else if ((d instanceof LocalDriver || d instanceof NetTestDriver) && dev < controllerCount(this.ctx)) slot = controlledSlot(this.ctx, w, dev);
      }
      const f = w.fighters[slot];
      if (!f) {
        this.assists[dev] = null;
        continue;
      }
      let a = this.assists[dev];
      if (!a || a.slot !== slot) a = this.assists[dev] = { slot, assist: new SimpleInputAssist(this.ctx.chars[slot]!.commands) };
      local[dev] = a.assist.apply(local[dev]!, f.facing);
    }
  }

  /** Replay viewer input. Returns false when the scene was closed. */
  private replayControls(d: ReplayDriver): boolean {
    const ui = this.app.input.pointer;
    const sec = 60;
    let seekTo: number | null = null;
    let touched = false;
    let toggled = false;
    for (const { action } of this.app.actions) {
      touched = true;
      switch (action) {
        case 'back':
          this.hooks.onQuit();
          return false;
        case 'confirm':
        case 'start':
          // Enter is both a menu key and P1's Start: one toggle per tick.
          if (toggled) break;
          toggled = true;
          d.paused = !d.paused;
          if (!d.paused && d.finished()) seekTo = 0;
          break;
        case 'left':
          seekTo = (seekTo ?? d.cursor) - 5 * sec;
          break;
        case 'right':
          seekTo = Math.min(d.indexedFrames, (seekTo ?? d.cursor) + 5 * sec);
          break;
        case 'up':
          d.speed = REPLAY_SPEEDS[Math.min(REPLAY_SPEEDS.length - 1, REPLAY_SPEEDS.indexOf(d.speed) + 1)]!;
          break;
        case 'down':
          d.speed = REPLAY_SPEEDS[Math.max(0, REPLAY_SPEEDS.indexOf(d.speed) - 1)]!;
          break;
        case 'aux':
          d.paused = true;
          d.stepFrame();
          break;
        case 'tabL':
        case 'tabR': {
          const at: number = seekTo ?? d.cursor;
          const jumps = d.markers.filter((m) => m.kind === 'round' || m.kind === 'ko').map((m) => m.frame);
          // A small grace so "previous" from just after a marker goes one further back.
          const prev: number | undefined = jumps.filter((f) => f < at - 30).pop();
          const next = jumps.find((f) => f > at);
          if (action === 'tabL') seekTo = prev ?? 0;
          else if (next !== undefined) seekTo = next;
          break;
        }
        default:
          break;
      }
    }
    if (ui.moved && ui.y >= VH - TIMELINE_ZONE) touched = true;
    if (ui.clicked && ui.y >= VH - TIMELINE_ZONE && ui.x >= TL_X0 && ui.x <= TL_X1) {
      seekTo = Math.min(d.indexedFrames, Math.round(((ui.x - TL_X0) / (TL_X1 - TL_X0)) * d.frames));
      touched = true;
    }
    if (touched) this.replayUiTimer = 240;
    else if (!d.paused && this.replayUiTimer > 0) this.replayUiTimer--;
    if (seekTo !== null) {
      d.seek(seekTo);
      // Presentation state belongs to the old position: start it fresh.
      this.renderer.reset();
      this.vfx.clear();
      this.filter = new EventFilter();
      this.history = new InputHistory(12);
      this.announcer.clear();
      this.finished = false;
    }
    return true;
  }

  private updateMusic(): void {
    const w = this.driver.world;
    const final =
      w.phase === PHASE.FIGHT &&
      (w.fighters.some((f) => f.awakened !== 0) || w.fighters.every((f) => f.roundWins === this.ctx.config.roundsToWin - 1 && this.ctx.config.roundsToWin > 1));
    const want: TrackId = final ? 'final' : 'match';
    if (want !== this.music) {
      this.music = want;
      this.app.syncMusic();
    }
  }

  private async finish(): Promise<void> {
    const svc = this.app.svc;
    const w = this.driver.world;
    svc.hooks.emit('match.onEnd', {
      winnerSlot: w.fighters.find((f) => f.team === w.matchWinner)?.slot ?? -1,
      characters: this.ctx.chars.map((c) => c.id),
      mode: this.request.mode,
    });
    const replay = this.saveReplay ? this.driver.replay() : null;
    const name = replay ? await saveReplay(this.app, replay, this.ctx.chars.map((c) => c.id)) : null;
    this.hooks.onFinished(this.driver, this.stats, name);
  }

  // ------------------------------------------------------------- menus

  private openPause(): void {
    this.app.sfx('ui_select');
    const training = this.local?.training ?? false;
    const items: MenuItem[] = [{ label: 'Resume', onConfirm: () => this.app.pop() }];
    if (training) items.push({ label: 'Training Options', onConfirm: () => this.openTraining() });
    if (this.driver instanceof NetTestDriver) {
      const d = this.driver;
      items.push({
        label: 'Latency',
        value: () => LATENCY_PRESETS[this.latencyIndex]!.name,
        onLeft: () => this.setLatency(d, -1),
        onRight: () => this.setLatency(d, 1),
        help: 'Change simulated network conditions live (both peers keep running)',
      });
    }
    items.push({ label: 'Move List', onConfirm: () => this.openMoveList() });
    items.push({ label: 'Settings', onConfirm: () => this.app.push(this.app.makeSettings()) });
    if (this.hooks.onRestart) {
      items.push({
        label: 'Restart Match',
        onConfirm: () => {
          this.app.pop();
          this.hooks.onRestart!();
        },
      });
    }
    if (this.hooks.onReselect) {
      items.push({
        label: 'Character Select',
        onConfirm: () => {
          this.app.pop();
          this.hooks.onReselect!();
        },
      });
    }
    items.push({
      label: 'Quit Match',
      onConfirm: () => {
        this.app.pop();
        this.hooks.onQuit();
      },
      color: UI.bad,
    });
    this.app.push(new MenuScene(this.app, { title: 'PAUSED', items, overlay: true, width: 200 }));
  }

  private setLatency(d: NetTestDriver, dir: number): void {
    this.latencyIndex = (this.latencyIndex + dir + LATENCY_PRESETS.length) % LATENCY_PRESETS.length;
    d.setProfile(LATENCY_PRESETS[this.latencyIndex]!.profile);
  }

  private openTraining(): void {
    const local = this.local!;
    const t = () => local.world.training;
    const cpuDiff = () => this.app.svc.settings.settings.gameplay.cpuDifficulty;
    const items: MenuItem[] = [
      { label: 'Dummy Block', value: () => DUMMY_BLOCK[t().dummyBlock]!, onLeft: () => (t().dummyBlock = cycle([0, 1, 2, 3], t().dummyBlock, -1)), onRight: () => (t().dummyBlock = cycle([0, 1, 2, 3], t().dummyBlock, 1)) },
      {
        label: 'Dummy Stance',
        value: () => DUMMY_STANCE[t().dummyStance]!,
        onLeft: () => {
          t().dummyStance = cycle([0, 1, 2, 3], t().dummyStance, -1);
          local.setDummyCpu(t().dummyStance === 3, cpuDiff());
        },
        onRight: () => {
          t().dummyStance = cycle([0, 1, 2, 3], t().dummyStance, 1);
          local.setDummyCpu(t().dummyStance === 3, cpuDiff());
        },
      },
      { label: 'Infinite HP', value: () => (t().infiniteHp ? 'ON' : 'OFF'), onLeft: () => (t().infiniteHp = !t().infiniteHp), onRight: () => (t().infiniteHp = !t().infiniteHp) },
      { label: 'Infinite Meter', value: () => (t().infiniteMeter ? 'ON' : 'OFF'), onLeft: () => (t().infiniteMeter = !t().infiniteMeter), onRight: () => (t().infiniteMeter = !t().infiniteMeter) },
      { label: 'Input History', value: () => (this.showHistory ? 'ON' : 'OFF'), onLeft: () => (this.showHistory = !this.showHistory), onRight: () => (this.showHistory = !this.showHistory) },
      { label: 'Refill HP / Meter', onConfirm: () => local.refill() },
      { label: 'Save State', onConfirm: () => (local.saveState(), this.app.toast({ kind: 'info', title: 'State saved' })) },
      { label: 'Load State', onConfirm: () => this.app.toast({ kind: 'info', title: local.loadState() ? 'State loaded' : 'No saved state' }) },
      {
        label: 'Reset Positions',
        onConfirm: () => {
          local.resetRound();
          this.vfx.clear();
          this.app.pop();
          this.app.pop();
        },
      },
    ];
    this.app.push(new MenuScene(this.app, { title: 'TRAINING OPTIONS', items, overlay: true, width: 220 }));
  }

  private openMoveList(): void {
    const items: MenuItem[] = [];
    this.ctx.chars.forEach((c, slot) => {
      items.push({ label: `${slot + 1}P ${c.name}`, header: true, color: slot === 0 ? '#ff5a5a' : '#4ab0ff' });
      const plain = (cmd: (typeof c.commands)[number]) => notation(cmd.motion, cmd.charge, cmd.buttons, cmd.air);
      // Target combos read as a route: "M > M > H" from the move that starts them.
      const route = (cmd: (typeof c.commands)[number], depth = 0): string => {
        if (!cmd.chainOnly || depth > 6) return plain(cmd);
        const from = c.states.find((s) => s.chain.includes(cmd.state));
        const prev = from && c.commands.find((k) => k.state === from.index && (!k.chainOnly || depth < 6));
        return prev ? `${route(prev, depth + 1)} > ${plain(cmd)}` : plain(cmd);
      };
      const ordered = [...c.commands.filter((k) => !k.chainOnly), ...c.commands.filter((k) => k.chainOnly)];
      for (const cmd of ordered) {
        const st = c.states[cmd.state - 100];
        if (!st || (st.kind === 0 && !cmd.chainOnly)) continue;
        // A super's plain-S shortcut is listed with its motion ("236S or S").
        const shortcut = (k: (typeof c.commands)[number]) => k.motion.length === 0 && !k.held && st.kind === MOVE_KIND.super;
        if (shortcut(cmd) && c.commands.some((k) => k !== cmd && k.state === cmd.state && k.motion.length > 0)) continue;
        const alt = c.commands.find((k) => k !== cmd && k.state === cmd.state && shortcut(k));
        items.push({
          label: cmd.name,
          value: () => (alt ? `${route(cmd)} or ${plain(alt)}` : route(cmd)),
          help: cmd.chainOnly ? 'Target combo: press in sequence on hit or block' : cmd.requiresAwakening ? 'Awakening only' : undefined,
        });
      }
    });
    this.app.push(new MenuScene(this.app, { title: 'MOVE LIST', items, overlay: true, width: 260 }));
  }

  // --------------------------------------------------------------- draw

  draw(g: CanvasRenderingContext2D, dt: number): void {
    const w = this.driver.world;
    const svc = this.app.svc;
    const holidays = svc.economy.activeEvents();
    const holiday = holidays[0]?.holiday ?? null;
    const names = this.ctx.chars.map((c) => c.name.toUpperCase());
    const competitive = this.ctx.config.competitive;
    const advantageMarks = this.ctx.chars.map((_, i) => {
      if (competitive || this.ctx.chars.length !== 2) return 0;
      const o = 1 - i;
      return svc.registry.matchups.verdict(this.ctx.chars[i]!.groups, this.ctx.chars[o]!.groups);
    });
    this.renderer.draw(g, this.ctx, w, {
      names,
      paletteIds: this.request.setup.palettes ?? [],
      holidayBanner: holiday ? { text: holiday.banner.text, color: holiday.banner.color } : null,
      trainingLines: this.local?.training && !this.app.debug.open ? this.trainingLines() : null,
      inputHistory: this.showHistory && !this.app.debug.open ? [this.history.lines(0, 10), this.history.lines(1, 10)] : [],
      advantageMarks,
      modeLabel: this.request.label,
    }, dt);
    if (holiday?.modifiers?.stageTint) {
      g.globalAlpha = 0.12;
      g.fillStyle = holiday.modifiers.stageTint;
      g.fillRect(0, 0, VW, VH);
      g.globalAlpha = 1;
    }
    if (holiday?.modifiers?.snow && this.app.vfxSettings().density > 0) this.drawSnow(g);
    svc.hooks.emit('hud.draw', { g, width: VW, height: VH, holiday, frame: w.frame });
    if (this.request.callout && w.phase === PHASE.INTRO && w.round === 1) {
      drawText(g, `"${this.request.callout}"`, VW / 2, 124, { color: '#ffffff', align: 'center' });
    }
    if (this.driver instanceof NetTestDriver) this.drawNetPanel(g, this.driver);
    if (this.online) this.drawOnline(g, this.online);
    this.drawCaptions(g);
    if (this.driver instanceof ReplayDriver) this.drawTimeline(g, this.driver);
  }

  /** Announcer captions (accessibility), under the big center messages. */
  private drawCaptions(g: CanvasRenderingContext2D): void {
    const acc = this.app.svc.settings.settings.accessibility;
    if (!acc.captions || !this.announcer.captions.length) return;
    const scale = acc.largeCaptions ? 2 : 1;
    const lh = 9 * scale + 2;
    const lines = this.announcer.captions.map((c) => c.text.toUpperCase());
    const wmax = Math.min(VW - 8, Math.max(...lines.map((l) => textWidth(l, scale))) + 10);
    const top = 122;
    g.fillStyle = acc.highContrastHud ? '#000000' : 'rgba(0,0,0,0.7)';
    g.fillRect(Math.round(VW / 2 - wmax / 2), top, wmax, lines.length * lh + 3);
    lines.forEach((l, i) => drawText(g, `${l}`, VW / 2, top + 3 + i * lh, { color: i === lines.length - 1 ? '#ffffff' : '#b8b0d8', scale, align: 'center' }));
  }

  /** Replay viewer: progress bar with round / K.O. markers and transport state. */
  private drawTimeline(g: CanvasRenderingContext2D, d: ReplayDriver): void {
    const show = d.paused || this.replayUiTimer > 0;
    if (!show) {
      drawText(g, 'REPLAY', VW - 6, VH - 9, { color: UI.info, align: 'right' });
      return;
    }
    const top = VH - TIMELINE_ZONE;
    g.globalAlpha = 0.82;
    g.fillStyle = UI.bg0;
    g.fillRect(0, top, VW, TIMELINE_ZONE);
    g.globalAlpha = 1;
    g.fillStyle = UI.line;
    g.fillRect(0, top, VW, 1);
    const x = (f: number) => TL_X0 + Math.round(((TL_X1 - TL_X0) * f) / Math.max(1, d.frames));
    const by = VH - 12;
    // Track: indexed (seekable) part brighter than the part still being scanned.
    g.fillStyle = '#2a2450';
    g.fillRect(TL_X0, by, TL_X1 - TL_X0, 4);
    g.fillStyle = UI.bg2;
    g.fillRect(TL_X0, by, x(d.indexedFrames) - TL_X0, 4);
    g.fillStyle = UI.info;
    g.fillRect(TL_X0, by + 1, x(d.cursor) - TL_X0, 2);
    for (const m of d.markers) {
      const mx = x(m.frame);
      g.fillStyle = m.kind === 'ko' ? UI.bad : m.kind === 'round' ? UI.accent : m.kind === 'awaken' ? UI.select : UI.dim;
      g.fillRect(mx, by - (m.kind === 'awaken' ? 2 : 3), 1, m.kind === 'awaken' ? 8 : 10);
    }
    g.fillStyle = '#ffffff';
    g.fillRect(x(d.cursor) - 1, by - 3, 3, 10);
    const time = (f: number) => `${Math.floor(f / 3600)}:${String(Math.floor(f / 60) % 60).padStart(2, '0')}`;
    const ty = top + 4;
    const state = d.finished() ? 'END' : d.paused ? 'PAUSED' : d.speed === 1 ? 'PLAY' : `${d.speed}X`;
    drawText(g, `${state}  ${time(d.cursor)} / ${time(d.frames)}`, TL_X0, ty, { color: '#ffffff' });
    const status = d.verified === null ? `SCANNING ${Math.floor(d.indexed * 100)}%` : d.verified ? 'VERIFIED' : 'CHECKSUM MISMATCH';
    drawText(g, status, TL_X1, ty, { color: d.verified === false ? UI.bad : d.verified ? UI.good : UI.dim, align: 'right' });
    const hint = 'ENTER PAUSE  </> 5S  UP/DN SPEED  Q/E ROUND  U STEP  ESC EXIT';
    if (textWidth(hint) < VW - 8) drawText(g, hint, VW / 2, top - 9, { color: UI.dim, align: 'center' });
  }

  private trainingLines(): string[] {
    const t = this.driver.world.training;
    const adv = this.advantage.last;
    return [
      `BLOCK ${DUMMY_BLOCK[t.dummyBlock]}`,
      `STANCE ${DUMMY_STANCE[t.dummyStance]}`,
      `ADV ${adv === null ? '-' : adv > 0 ? '+' + adv : adv}${this.advantage.lastKind ? ' ' + this.advantage.lastKind : ''}`,
      'START: menu  F1: debug',
    ];
  }

  private drawNetPanel(g: CanvasRenderingContext2D, d: NetTestDriver): void {
    const a = d.a.stats;
    const b = d.b.stats;
    const desync = a.desyncFrame >= 0 || b.desyncFrame >= 0;
    const lines = [
      `${LATENCY_PRESETS[this.latencyIndex]?.name ?? ''} delay ${d.a.inputDelay}f`,
      `A f${a.frame} rb ${a.lastRollbackFrames} ping ${a.pingMs}`,
      `B f${b.frame} rb ${b.lastRollbackFrames} ping ${b.pingMs}`,
      `sync ${desync ? 'DESYNC' : 'OK'} (${a.checksumsCompared} cmp)`,
    ];
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(VW / 2 - 70, 150, 140, lines.length * 8 + 4);
    lines.forEach((l, i) => drawText(g, l, VW / 2, 152 + i * 8, { color: i === 3 ? (desync ? UI.bad : UI.good) : UI.text, align: 'center', shadow: null }));
  }

  private drawOnline(g: CanvasRenderingContext2D, o: OnlineMatchHooks): void {
    if (this.app.svc.settings.settings.online.netHud && !this.app.debug.open) {
      const lines = o.hud();
      // Above the meter bars, left side.
      lines.forEach((l, i) => drawText(g, l, 4, VH - 34 - (lines.length - 1 - i) * 8, { color: UI.dim }));
    }
    const banner = o.banner();
    if (banner) {
      g.fillStyle = 'rgba(0,0,0,0.65)';
      g.fillRect(0, 92, VW, 18);
      drawText(g, banner, VW / 2, 97, { color: UI.accent, align: 'center' });
    }
    if (this.leavePrompt) {
      const w = 220;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(0, 0, VW, VH);
      panel(g, (VW - w) / 2, 80, w, 46, UI.select);
      drawText(g, o.spectating ? 'STOP WATCHING?' : 'FORFEIT THIS MATCH?', VW / 2, 86, { color: UI.accent, align: 'center' });
      drawText(g, o.spectating ? 'You return to the room.' : 'Your opponent wins. The match keeps running!', VW / 2, 99, { color: UI.dim, align: 'center' });
      drawText(g, 'Enter/J: leave    Esc/K: keep playing', VW / 2, 112, { color: UI.text, align: 'center' });
    }
  }

  private drawSnow(g: CanvasRenderingContext2D): void {
    if (this.snow.length < 60) this.snow.push({ x: Math.random() * VW, y: -2, s: 0.3 + Math.random() * 0.7 });
    g.fillStyle = '#ffffff';
    for (const f of this.snow) {
      f.y += f.s;
      f.x += Math.sin((f.y + f.s * 100) / 14) * 0.3;
      if (f.y > VH) {
        f.y = -2;
        f.x = Math.random() * VW;
      }
      g.globalAlpha = 0.5 + f.s * 0.4;
      g.fillRect(Math.round(f.x), Math.round(f.y), f.s > 0.7 ? 2 : 1, f.s > 0.7 ? 2 : 1);
    }
    g.globalAlpha = 1;
  }
}

function notation(motion: number[], charge: { dir: string; frames: number } | null, buttons: number, air: boolean): string {
  const names = [[16, 'L'], [32, 'M'], [64, 'H'], [128, 'S'], [256, 'I'], [512, 'A']] as const;
  const btn = names.filter(([b]) => buttons & b).map(([, n]) => n).join('+');
  const chg = charge ? `[${charge.dir === 'back' ? 4 : 2}]` : '';
  return `${air ? 'j.' : ''}${chg}${motion.map((m) => (m < 0 ? '' : m)).join('')}${btn ? (motion.length || chg ? ' ' : '') + btn : ''}`;
}
