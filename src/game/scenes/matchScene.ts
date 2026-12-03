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
import { createMatchContext } from '../../engine/modes/matchFactory';
import { LocalDriver, NetTestDriver, ReplayDriver, type MatchDriver } from '../../engine/modes/matchDriver';
import { LATENCY_PRESETS } from '../../engine/net/transport';
import type { ReplayFile, ReplayMeta } from '../../engine/net/replay';
import { EventFilter } from '../../engine/render/eventFilter';
import { drawText } from '../../engine/render/font';
import { MatchRenderer } from '../../engine/render/matchRenderer';
import { VH, VW } from '../../engine/render/screen';
import { VfxManager } from '../../engine/render/vfx';
import { PHASE, type MatchContext, type SimEvent } from '../../engine/sim/types';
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

export class MatchScene implements Scene {
  music: TrackId = 'match';
  readonly ctx: MatchContext;
  driver: MatchDriver;
  private readonly vfx = new VfxManager();
  private readonly renderer: MatchRenderer;
  private readonly filter = new EventFilter();
  private readonly history = new InputHistory(12);
  private readonly advantage = new AdvantageMeter();
  private readonly stats = new MatchStatsTracker();
  private prevStart = [0, 0];
  private finished = false;
  private showHistory: boolean;
  private latencyIndex = 2;
  private snow: Array<{ x: number; y: number; s: number }> = [];
  private readonly online: OnlineMatchHooks | null;
  /** Online "leave match?" prompt (the match keeps running behind it). */
  private leavePrompt = false;
  private promptTick = -1;

  constructor(private readonly app: App, readonly request: MatchRequest, private readonly hooks: MatchSceneHooks, replay?: ReplayFile, opts: MatchSceneOptions = {}) {
    this.online = opts.online ?? null;
    const svc = app.svc;
    this.ctx = createMatchContext(svc.registry, svc.hooks, request.setup);
    this.renderer = new MatchRenderer(this.vfx, app.sprites);
    this.showHistory = request.mode === 'training';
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
    this.announcer = new Announcer(app.audio, this.ctx.chars, this.ctx.config.roundsToWin);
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
    const local: [number, number] = [this.app.input.sample(0), this.app.input.sample(1)];
    for (const p of [0, 1] as const) {
      const pressed = local[p] & IN_START && !this.prevStart[p];
      this.prevStart[p] = local[p] & IN_START;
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
    if (this.driver instanceof ReplayDriver && this.app.actions.some((a) => a.action === 'back')) {
      this.hooks.onQuit();
      return;
    }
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
    this.renderer.animatedParallax = this.app.svc.settings.settings.graphics.parallax === 'animated';
    this.updateMusic();

    if (!this.finished && this.driver.finished() && !(this.local?.training)) {
      this.finished = true;
      if (this.driver instanceof ReplayDriver) {
        const ok = this.driver.verified;
        this.app.toast({ kind: ok ? 'info' : 'error', title: ok ? 'Replay verified' : 'Replay checksum mismatch', detail: ok ? 'Deterministic playback OK' : 'Content or engine changed' });
        this.hooks.onQuit();
        return;
      }
      void this.finish();
    }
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
    let name: string | null = null;
    const replay = this.driver.replay();
    if (replay) {
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
      name = `${stamp}_${this.ctx.chars.map((c) => c.id).join('-vs-')}.json`;
      try {
        await svc.host.writeUserJson(`replays/${name}`, replay);
      } catch (err) {
        console.warn('[replay] save failed', err);
        name = null;
      }
    }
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
      for (const cmd of c.commands) {
        const st = c.states[cmd.state - 100];
        if (!st || st.kind === 0) continue;
        items.push({ label: st.name, value: () => notation(cmd.motion, cmd.charge, cmd.buttons, cmd.air), help: st.requiresAwakening ? 'Awakening only' : undefined });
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
    if (this.driver instanceof ReplayDriver) drawText(g, `REPLAY  ${this.driver.file.meta.characters.join(' vs ')}  (Esc: exit)`, VW / 2, VH - 20, { color: UI.info, align: 'center' });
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
