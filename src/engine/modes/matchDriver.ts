/**
 * Match drivers: own the simulation for one match and decide where each
 * player's inputs come from.
 *
 *   LocalDriver    - local players / CPU / training dummy, plain stepping,
 *                    replay recording, training save/load state.
 *   NetTestDriver  - two full RollbackSessions connected by a SimulatedLink
 *                    (latency / jitter / loss), live checksum comparison:
 *                    the "rollback & latency tester".
 *   ReplayDriver   - plays back a ReplayFile and verifies its final checksum.
 *
 * All drivers expose the same surface so the match scene doesn't care.
 */
import { CpuController, dummyStanceInput } from '../ai/cpu';
import type { RollbackStats } from '../net/rollback';
import { RollbackSession } from '../net/rollback';
import { ReplayPlayer, ReplayRecorder, type ReplayFile, type ReplayMeta } from '../net/replay';
import { SimulatedLink, type LatencyProfile } from '../net/transport';
import { createWorld, snapshot, startRound, step, worldChecksum } from '../sim/simulate';
import { PHASE, type MatchContext, type SimEvent, type WorldState } from '../sim/types';

export type PlayerSource =
  | { kind: 'local'; device: 0 | 1 }
  | { kind: 'cpu'; difficulty: number }
  | { kind: 'dummy' };

export interface MatchModifiers {
  /** Starting value for every meter-type resource, per slot (or all). */
  startingMeter?: number[];
  /** Slots that begin awakened. */
  awakened?: number[];
}

export interface DriverFrame {
  /** Events produced by this tick, each flagged when it came from a re-simulation. */
  events: Array<{ e: SimEvent; resim: boolean }>;
  /** Raw inputs used for the (newest) frame, for input history. */
  inputs: number[];
  /** True when the driver advanced the simulation this tick. */
  advanced: boolean;
}

export interface MatchDriver {
  readonly ctx: MatchContext;
  readonly world: WorldState;
  readonly rollback: RollbackStats | null;
  readonly label: string;
  /** `local[0]`/`local[1]` = sampled device inputs for local players 0/1. */
  tick(local: [number, number]): DriverFrame;
  checksum(): string;
  finished(): boolean;
  /** Replay of the match so far (null when not recordable). */
  replay(): ReplayFile | null;
}

function applyModifiers(ctx: MatchContext, w: WorldState, mods: MatchModifiers | undefined): void {
  if (!mods) return;
  w.fighters.forEach((f, i) => {
    const c = ctx.chars[i]!;
    const m = mods.startingMeter?.[i];
    if (m !== undefined) c.resources.forEach((r, ri) => r.kind === 'meter' && (f.res[ri] = Math.min(r.max, m)));
    if (mods.awakened?.includes(i) && c.awakening) {
      f.awakened = c.awakening.duration > 0 ? c.awakening.duration : -1;
      f.awakeningUsed = true;
      f.hp = Math.min(f.hp, c.awakening.stats.maxHp);
    }
  });
}

/** Build the initial world for a match (deterministic from ctx + modifiers). */
export function initialWorld(ctx: MatchContext, mods?: MatchModifiers, training = false): WorldState {
  const w = createWorld(ctx);
  if (training) {
    w.training = { enabled: true, infiniteHp: true, infiniteMeter: false, dummyBlock: 0, dummyStance: 0, noTimer: true };
  }
  startRound(ctx, w);
  applyModifiers(ctx, w, mods);
  return w;
}

export function worldHex(w: WorldState): string {
  return worldChecksum(w).toString(16).padStart(8, '0');
}

/** Close a recording and stamp it with the checksum of a clean re-simulation. */
export function finalizeReplay(ctx: MatchContext, rec: ReplayRecorder, mods?: MatchModifiers): ReplayFile {
  const file = rec.finish('');
  const w = initialWorld(ctx, mods);
  const p = new ReplayPlayer(file);
  while (!p.done) step(ctx, w, p.next());
  file.finalChecksum = worldHex(w);
  return file;
}

export class LocalDriver implements MatchDriver {
  world: WorldState;
  readonly rollback = null;
  private cpus: Array<CpuController | null>;
  private recorder: ReplayRecorder | null;
  private saved: WorldState | null = null;
  private lastSum = { frame: -1, hex: '' };

  constructor(
    readonly ctx: MatchContext,
    private readonly sources: PlayerSource[],
    readonly label: string,
    meta: ReplayMeta | null,
    engineVersion: string,
    private readonly mods?: MatchModifiers,
    readonly training = false,
  ) {
    this.world = initialWorld(ctx, mods, training);
    this.cpus = sources.map((s, i) => (s.kind === 'cpu' ? new CpuController(i, s.difficulty, ctx.config.seed) : null));
    this.recorder = meta && !training ? new ReplayRecorder(meta, engineVersion) : null;
  }

  /** Training: the dummy (slot 1) can be switched to CPU control. */
  setDummyCpu(on: boolean, difficulty: number): void {
    this.cpus[1] = on ? new CpuController(1, difficulty, this.ctx.config.seed + this.world.frame) : null;
  }

  tick(local: [number, number]): DriverFrame {
    const inputs = this.sources.map((s, i) => {
      if (s.kind === 'local') return local[s.device];
      if (this.cpus[i]) return this.cpus[i]!.update(this.ctx, this.world);
      if (s.kind === 'dummy') return dummyStanceInput(this.world.training.dummyStance, this.world, i);
      return 0;
    });
    step(this.ctx, this.world, inputs);
    this.recorder?.record(inputs);
    return { events: this.world.events.map((e) => ({ e, resim: false })), inputs, advanced: true };
  }

  checksum(): string {
    if (this.lastSum.frame !== this.world.frame) this.lastSum = { frame: this.world.frame, hex: worldHex(this.world) };
    return this.lastSum.hex;
  }

  finished(): boolean {
    return this.world.phase === PHASE.MATCH_END && this.world.phaseTimer <= 0;
  }

  replay(): ReplayFile | null {
    return this.recorder ? finalizeReplay(this.ctx, this.recorder, this.mods) : null;
  }

  // ----------------------------------------------------- training helpers

  resetRound(): void {
    const training = this.world.training;
    this.world = initialWorld(this.ctx, this.mods, this.training);
    this.world.training = { ...training };
    this.world.phase = PHASE.FIGHT;
  }

  refill(): void {
    this.world.fighters.forEach((f, i) => {
      const c = this.ctx.chars[i]!;
      f.hp = f.awakened !== 0 && c.awakening ? c.awakening.stats.maxHp : c.stats.maxHp;
      c.resources.forEach((r, ri) => (f.res[ri] = r.kind === 'stacks' ? f.res[ri]! : r.max));
      f.awakeningUsed = false;
    });
  }

  saveState(): void {
    this.saved = snapshot(this.world);
  }

  loadState(): boolean {
    if (!this.saved) return false;
    this.world = snapshot(this.saved);
    return true;
  }
}

/**
 * Two rollback peers in one process. Peer A (player 0) is what you see; peer
 * B (player 1) runs its own copy of the match. Every confirmed checksum is
 * exchanged between them, so a desync shows up immediately in the overlay.
 */
export class NetTestDriver implements MatchDriver {
  readonly link: SimulatedLink;
  readonly a: RollbackSession;
  readonly b: RollbackSession;
  private cpu: CpuController | null;
  private pendingEvents: Array<{ e: SimEvent; resim: boolean }> = [];
  private recorder: ReplayRecorder | null;
  private lastInputs: number[] = [0, 0];

  constructor(
    readonly ctx: MatchContext,
    profile: LatencyProfile,
    inputDelay: number,
    private readonly p2: PlayerSource,
    readonly label: string,
    meta: ReplayMeta | null,
    engineVersion: string,
  ) {
    const init = initialWorld(ctx);
    this.link = new SimulatedLink(profile);
    this.a = new RollbackSession(ctx, init, 0, this.link.endpoint(0), inputDelay, (_f, ev, resim) => {
      for (const e of ev) this.pendingEvents.push({ e, resim });
    });
    this.b = new RollbackSession(ctx, init, 1, this.link.endpoint(1), inputDelay);
    this.cpu = p2.kind === 'cpu' ? new CpuController(1, p2.difficulty, ctx.config.seed) : null;
    this.recorder = meta ? new ReplayRecorder(meta, engineVersion) : null;
    this.a.onConfirmed = (_frame, inputs) => this.recorder?.record(inputs);
  }

  get world(): WorldState {
    return this.a.world;
  }

  get rollback(): RollbackStats {
    return this.a.stats;
  }

  setProfile(p: LatencyProfile): void {
    this.link.profile = p;
  }

  tick(local: [number, number]): DriverFrame {
    this.pendingEvents = [];
    const p2in = this.cpu ? this.cpu.update(this.ctx, this.b.world) : this.p2.kind === 'local' ? local[this.p2.device] : 0;
    this.lastInputs = [local[0], p2in];
    const advanced = this.a.advance(local[0]);
    this.b.advance(p2in);
    return { events: this.pendingEvents, inputs: this.lastInputs, advanced };
  }

  checksum(): string {
    return this.a.stats.localChecksum;
  }

  finished(): boolean {
    return this.world.phase === PHASE.MATCH_END && this.world.phaseTimer <= 0;
  }

  replay(): ReplayFile | null {
    return this.recorder ? finalizeReplay(this.ctx, this.recorder) : null;
  }
}

export class ReplayDriver implements MatchDriver {
  world: WorldState;
  readonly rollback = null;
  private player: ReplayPlayer;
  verified: boolean | null = null;

  constructor(readonly ctx: MatchContext, readonly file: ReplayFile, readonly label = 'REPLAY') {
    this.world = initialWorld(ctx, file.meta.modifiers);
    this.player = new ReplayPlayer(file);
  }

  tick(): DriverFrame {
    if (this.player.done) return { events: [], inputs: [0, 0], advanced: false };
    const inputs = this.player.next();
    step(this.ctx, this.world, inputs);
    // Verify as soon as the last recorded frame has been simulated.
    if (this.player.done) this.verified = worldHex(this.world) === this.file.finalChecksum;
    return { events: this.world.events.map((e) => ({ e, resim: false })), inputs, advanced: true };
  }

  checksum(): string {
    return worldHex(this.world);
  }

  finished(): boolean {
    return this.player.done;
  }

  replay(): ReplayFile | null {
    return this.file;
  }
}
