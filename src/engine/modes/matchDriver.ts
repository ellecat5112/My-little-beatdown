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
import { controlledSlot, CpuController, dummyStanceInput } from '../ai/cpu';
import type { RollbackStats } from '../net/rollback';
import { RollbackSession } from '../net/rollback';
import { decodeRle, ReplayPlayer, ReplayRecorder, type ReplayFile, type ReplayMeta } from '../net/replay';
import { SimulatedLink, type LatencyProfile } from '../net/transport';
import { createWorld, snapshot, step, worldChecksum } from '../sim/simulate';
import { PHASE, type MatchContext, type SimEvent, type WorldState } from '../sim/types';

export type PlayerSource =
  | { kind: 'local'; device: number }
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
  /** `local[d]` = sampled input of local device d (keyboard 1/2, then extra pads). */
  tick(local: readonly number[]): DriverFrame;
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
  // createWorld() already started round 1.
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
    // One source per controller (fighters sharing a controller in tag share its source).
    this.cpus = sources.map((s, i) => (s.kind === 'cpu' ? new CpuController(controlledSlot(ctx, this.world, i), s.difficulty, ctx.config.seed) : null));
    this.recorder = meta && !training ? new ReplayRecorder(meta, engineVersion) : null;
  }

  /** Training: the dummy (slot 1) can be switched to CPU control. */
  setDummyCpu(on: boolean, difficulty: number): void {
    this.cpus[1] = on ? new CpuController(1, difficulty, this.ctx.config.seed + this.world.frame) : null;
  }

  tick(local: readonly number[]): DriverFrame {
    const inputs = this.sources.map((s, i) => {
      if (s.kind === 'local') return local[s.device] ?? 0;
      const cpu = this.cpus[i];
      if (cpu) {
        cpu.slot = controlledSlot(this.ctx, this.world, i);
        return cpu.update(this.ctx, this.world);
      }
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

  tick(local: readonly number[]): DriverFrame {
    this.pendingEvents = [];
    const p2in = this.cpu ? this.cpu.update(this.ctx, this.b.world) : this.p2.kind === 'local' ? local[this.p2.device] ?? 0 : 0;
    this.lastInputs = [local[0] ?? 0, p2in];
    const advanced = this.a.advance(local[0] ?? 0);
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

/** A point of interest on the replay timeline. */
export interface ReplayMarker {
  /** Replay frame (number of inputs consumed when it happened). */
  frame: number;
  kind: 'round' | 'ko' | 'awaken' | 'end';
  label: string;
}

/** Snapshot spacing for seeking (a seek re-simulates at most this many frames). */
export const KEYFRAME_EVERY = 240;

/**
 * Plays back a ReplayFile with seeking. A background indexer simulates the
 * whole replay ahead of playback in small slices: it stores a world snapshot
 * every KEYFRAME_EVERY frames, collects timeline markers (rounds, K.O.s,
 * Awakenings) and verifies the final checksum. Seeking restores the nearest
 * snapshot and silently re-simulates up to the target frame. Pause, speed
 * (1/4x to 4x) and frame stepping are presentation controls on top.
 */
export class ReplayDriver implements MatchDriver {
  world: WorldState;
  readonly rollback = null;
  /** Inputs consumed by `world` (the playhead). */
  cursor = 0;
  /** Null until the indexer reaches the end, then whether the final checksum matched. */
  verified: boolean | null = null;
  paused = false;
  /** Playback speed multiplier. */
  speed = 1;
  readonly markers: ReplayMarker[] = [];
  private readonly streams: number[][];
  private readonly keyframes = new Map<number, WorldState>();
  private idxWorld: WorldState;
  private idxCursor = 0;
  private acc = 0;
  private stepOnce = false;
  private lastInputs: number[];

  constructor(readonly ctx: MatchContext, readonly file: ReplayFile, readonly label = 'REPLAY') {
    this.world = initialWorld(ctx, file.meta.modifiers);
    this.streams = file.inputs.map(decodeRle);
    this.lastInputs = this.streams.map(() => 0);
    this.keyframes.set(0, snapshot(this.world));
    this.idxWorld = snapshot(this.world);
  }

  get frames(): number {
    return this.file.frames;
  }

  /** Frames the indexer has scanned (seeking past this is clamped). */
  get indexedFrames(): number {
    return this.idxCursor;
  }

  /** How far the indexer got (0..1). */
  get indexed(): number {
    return this.frames ? this.idxCursor / this.frames : 1;
  }

  private inputsAt(i: number): number[] {
    return this.streams.map((st) => st[i] ?? 0);
  }

  /** Advance the background indexer by up to `budget` frames. */
  index(budget = 600): void {
    const w = this.idxWorld;
    for (let n = 0; n < budget && this.idxCursor < this.frames; n++) {
      step(this.ctx, w, this.inputsAt(this.idxCursor));
      this.idxCursor++;
      if (this.idxCursor % KEYFRAME_EVERY === 0) this.keyframes.set(this.idxCursor, snapshot(w));
      for (const e of w.events) {
        if (e.kind === 'round' && e.id === 'fight') this.markers.push({ frame: this.idxCursor, kind: 'round', label: `R${e.param}` });
        else if (e.kind === 'round' && (e.id === 'ko' || e.id === 'timeover')) this.markers.push({ frame: this.idxCursor, kind: 'ko', label: e.id === 'ko' ? 'KO' : 'TIME' });
        else if (e.kind === 'awaken' && e.id === 'start') this.markers.push({ frame: this.idxCursor, kind: 'awaken', label: 'AWK' });
      }
    }
    if (this.idxCursor >= this.frames && this.verified === null) {
      this.verified = worldHex(w) === this.file.finalChecksum;
      this.markers.push({ frame: this.frames, kind: 'end', label: 'END' });
    }
  }

  /** Jump to a replay frame (0..frames). */
  seek(target: number): void {
    target = Math.max(0, Math.min(this.frames, Math.round(target)));
    let base = 0;
    for (const k of this.keyframes.keys()) if (k <= target && k > base) base = k;
    // Stepping forward from the current playhead is cheaper when it is closer.
    if (!(target >= this.cursor && this.cursor >= base)) {
      this.world = snapshot(this.keyframes.get(base)!);
      this.cursor = base;
    }
    while (this.cursor < target) {
      step(this.ctx, this.world, this.inputsAt(this.cursor));
      this.cursor++;
    }
    this.world.events = [];
    this.acc = 0;
  }

  /** While paused: advance exactly one frame on the next tick. */
  stepFrame(): void {
    this.stepOnce = true;
  }

  tick(): DriverFrame {
    this.index();
    let steps = 0;
    if (this.stepOnce) {
      this.stepOnce = false;
      steps = 1;
    } else if (!this.paused) {
      this.acc += this.speed;
      steps = Math.floor(this.acc);
      this.acc -= steps;
    }
    const events: Array<{ e: SimEvent; resim: boolean }> = [];
    let advanced = false;
    for (let k = 0; k < steps && this.cursor < this.frames; k++) {
      this.lastInputs = this.inputsAt(this.cursor);
      step(this.ctx, this.world, this.lastInputs);
      this.cursor++;
      advanced = true;
      // At high speed only the last frame's sounds and effects play.
      for (const e of this.world.events) events.push({ e, resim: k < steps - 1 });
    }
    return { events, inputs: this.lastInputs, advanced };
  }

  checksum(): string {
    return worldHex(this.world);
  }

  finished(): boolean {
    return this.cursor >= this.frames;
  }

  replay(): ReplayFile | null {
    return this.file;
  }
}
