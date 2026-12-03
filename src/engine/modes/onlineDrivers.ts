/**
 * Match drivers for online play.
 *
 *   OnlineDriver     one RollbackSession over a real transport (WebRTC or
 *                    the server relay; a mesh of them for 3-4 fighters).
 *                    Waits for the server's "go", then runs rollback;
 *                    streams confirmed inputs for spectators; finishes only
 *                    on a fully confirmed final frame. Can start mid-match
 *                    from the server's input log after a reconnect.
 *   SpectatorDriver  plain deterministic stepping fed by the confirmed input
 *                    stream the server fans out, played back with a delay
 *                    buffer (catches up quickly when joining mid-match).
 */
import { RollbackSession, type RollbackStats } from '../net/rollback';
import { ReplayRecorder, type ReplayFile, type ReplayMeta } from '../net/replay';
import type { Transport } from '../net/transport';
import { step } from '../sim/simulate';
import { PHASE, type MatchContext, type SimEvent, type WorldState } from '../sim/types';
import { finalizeReplay, initialWorld, worldHex, type DriverFrame, type MatchDriver } from './matchDriver';

/**
 * Silence after which the others count as unreachable even though the server
 * still sees them (a broken P2P path with relay fallback off). Dropped server
 * connections are handled by the server's reconnect grace period instead.
 */
export const DISCONNECT_MS = 30000;
/** Confirmed inputs are uploaded for spectators in batches of this many frames. */
const SPEC_BATCH = 6;

export class OnlineDriver implements MatchDriver {
  readonly session: RollbackSession;
  started = false;
  private pending: Array<{ e: SimEvent; resim: boolean }> = [];
  private recorder: ReplayRecorder | null;
  private specStart = 1;
  private specBuf: number[] = [];

  constructor(
    readonly ctx: MatchContext,
    readonly slot: number,
    readonly transport: Transport,
    inputDelay: number,
    readonly label: string,
    meta: ReplayMeta | null,
    engineVersion: string,
    /** True once the server has signalled that both peers are connected. */
    private readonly go: () => boolean,
    /** Upload confirmed inputs (flattened per frame) for spectators. */
    private readonly uploadSpec: ((start: number, inputs: number[]) => void) | null = null,
    /** Rejoining a running match: the confirmed log so far and our inputs the others hold. */
    resume: { log: readonly number[]; own: { start: number; inputs: readonly number[] } } | null = null,
  ) {
    const init = initialWorld(ctx);
    this.recorder = meta ? new ReplayRecorder(meta, engineVersion) : null;
    if (resume) {
      // Fast-forward through every confirmed frame (no rendering, no events).
      const width = Math.max(...ctx.config.controls) + 1;
      for (let i = 0; i + width <= resume.log.length; i += width) {
        const ins = resume.log.slice(i, i + width);
        step(ctx, init, ins);
        this.recorder?.record(ins);
      }
      init.events = [];
      this.started = true;
      this.specStart = init.frame + 1;
    }
    this.session = new RollbackSession(ctx, init, slot, transport, inputDelay, (_f, ev, resim) => {
      for (const e of ev) this.pending.push({ e, resim });
    }, undefined, resume?.own ?? null);
    this.session.onConfirmed = (frame, inputs) => {
      this.recorder?.record(inputs);
      if (!this.uploadSpec) return;
      if (!this.specBuf.length) this.specStart = frame;
      for (const v of inputs) this.specBuf.push(v);
      if (this.specBuf.length >= SPEC_BATCH * inputs.length) this.flushSpec();
    };
  }

  private flushSpec(): void {
    if (!this.specBuf.length || !this.uploadSpec) return;
    this.uploadSpec(this.specStart, this.specBuf);
    this.specBuf = [];
  }

  get world(): WorldState {
    return this.session.world;
  }

  get rollback(): RollbackStats {
    return this.session.stats;
  }

  /** Session hooks for the online service (server collect / drop / reconnect). */
  hooks(): { known(slot: number, start: number): number[]; dropped(slot: number, start: number, inputs: number[]): void; back(slot: number): void } {
    return {
      known: (slot, start) => this.session.knownInputs(slot, start),
      dropped: (slot, start, inputs) => this.session.dropPlayer(slot, start, inputs),
      back: (slot) => this.session.resetPeer(slot),
    };
  }

  tick(local: readonly number[]): DriverFrame {
    this.pending = [];
    const idle = new Array(this.session.playerCount).fill(0);
    if (!this.started) {
      if (this.go()) this.started = true;
      else {
        this.session.pump();
        return { events: [], inputs: idle, advanced: false };
      }
    }
    if (this.endReached()) {
      // Hold on the (predicted) final frame: keep acknowledging and apply any
      // late correction; if a rollback changes the outcome we play on.
      this.session.pump();
      this.flushSpec();
      return { events: this.pending, inputs: idle, advanced: false };
    }
    const mine = local[0] ?? 0;
    const advanced = this.session.advance(mine);
    const confirmed = this.session.confirmedInputs(this.world.frame);
    const inputs = idle.map((_, i) => confirmed?.[i] ?? (i === this.slot ? mine : 0));
    if (this.finished()) this.flushSpec();
    return { events: this.pending, inputs, advanced };
  }

  /** Called while the scene lingers after the match (results screen). */
  pump(): void {
    this.session.pump();
    this.flushSpec();
  }

  checksum(): string {
    return this.session.stats.localChecksum;
  }

  private endReached(): boolean {
    const w = this.world;
    return w.phase === PHASE.MATCH_END && w.phaseTimer <= 0;
  }

  /** The final frame must be confirmed: a predicted KO could still roll back. */
  finished(): boolean {
    return this.endReached() && this.session.confirmedFrame >= this.world.frame;
  }

  /** Waiting on the opponent's packets (shown as a "waiting" banner). */
  waiting(): boolean {
    return this.started && this.session.stats.silentMs > 400;
  }

  /** Fighter slots we have not heard from for a while. */
  silentPeers(ms = 400): number[] {
    return [...this.session.peerSilence()].filter(([, v]) => v > ms).map(([k]) => k);
  }

  disconnected(): boolean {
    return this.session.stats.silentMs > DISCONNECT_MS;
  }

  desynced(): boolean {
    return this.session.stats.desyncFrame >= 0;
  }

  /** Team that won, or -1 for a draw. */
  winnerTeam(): number {
    return this.world.matchWinner;
  }

  /** Did our fighter's team win? */
  won(): boolean {
    const t = this.world.matchWinner;
    return t >= 0 && this.world.fighters[this.slot]?.team === t;
  }

  finalChecksum(): string {
    return worldHex(this.world);
  }

  replay(): ReplayFile | null {
    return this.recorder ? finalizeReplay(this.ctx, this.recorder) : null;
  }

  close(): void {
    this.transport.close();
  }
}

export class SpectatorDriver implements MatchDriver {
  world: WorldState;
  readonly rollback = null;
  /** Flattened confirmed inputs starting at frame 1. */
  private inputs: number[] = [];
  private readonly width: number;
  private recorder: ReplayRecorder | null;
  /** Set when the server reports the match is over. */
  ended = false;

  constructor(
    readonly ctx: MatchContext,
    readonly delayFrames: number,
    readonly label: string,
    meta: ReplayMeta | null = null,
    engineVersion = '',
  ) {
    this.world = initialWorld(ctx);
    this.width = Math.max(...ctx.config.controls) + 1;
    this.recorder = meta ? new ReplayRecorder(meta, engineVersion) : null;
  }

  /** Frames of input received so far. */
  get received(): number {
    return this.inputs.length / this.width;
  }

  /** Frames buffered ahead of what is being shown. */
  get buffered(): number {
    return this.received - this.world.frame;
  }

  feed(start: number, flat: number[]): void {
    const have = this.received;
    const frames = Math.floor(flat.length / this.width);
    if (start > have + 1 || start + frames - 1 <= have) return;
    const skip = have + 1 - start;
    for (let i = skip * this.width; i < frames * this.width; i++) this.inputs.push(flat[i]! | 0);
  }

  tick(): DriverFrame {
    const target = this.ended ? this.received : this.received - this.delayFrames;
    const behind = target - this.world.frame;
    // Normal speed inside the delay window; fast-forward when far behind.
    const steps = behind <= 0 ? 0 : behind > 240 ? 8 : behind > 60 ? 2 : 1;
    const events: Array<{ e: SimEvent; resim: boolean }> = [];
    let inputs: number[] = [0, 0];
    for (let s = 0; s < steps && !this.finished(); s++) {
      const f = this.world.frame + 1;
      inputs = this.inputs.slice((f - 1) * this.width, f * this.width);
      step(this.ctx, this.world, inputs);
      this.recorder?.record(inputs);
      // Fast-forwarded frames only keep their last frame's effects.
      const fast = steps > 1 && s < steps - 1;
      for (const e of this.world.events) events.push({ e, resim: fast });
    }
    return { events, inputs, advanced: steps > 0 };
  }

  checksum(): string {
    return worldHex(this.world);
  }

  finished(): boolean {
    return this.world.phase === PHASE.MATCH_END && this.world.phaseTimer <= 0;
  }

  /** The match ended (or was cancelled) and every received frame has been shown. */
  exhausted(): boolean {
    return this.ended && this.world.frame >= this.received;
  }

  replay(): ReplayFile | null {
    return this.recorder && this.finished() ? finalizeReplay(this.ctx, this.recorder) : null;
  }

  /** Whatever was watched so far (match cancelled, forfeited or left early). */
  partialReplay(): ReplayFile | null {
    return this.recorder && this.world.frame > 0 ? finalizeReplay(this.ctx, this.recorder) : null;
  }
}
